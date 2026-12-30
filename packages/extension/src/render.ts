// A page of the website the way it will look, made here from what's on GitHub
// and the changes that aren't saved yet.
import { renderSite } from '@iambriansreed/cdcm-cli/site';
import { folderUrl, HOME, itemUrl, type Problem } from '@iambriansreed/cdcm-core';
import type { Model } from './model.ts';

/** what the preview shows for a place in the editor. undefined: nothing to see there */
export function pageFor(model: Model, at: { item?: string; type?: string }): string {
    const { items } = model.site;
    const item = at.item && items.find(({ path }) => path === at.item);
    if (item) return itemUrl(item);
    if (at.type) {
        const url = folderUrl(at.type);
        if (at.type !== HOME && model.source.paths.includes(`${at.type}/index.html`)) return url;
        const first = items.find(({ type }) => type === at.type);
        if (first && at.type !== HOME) return itemUrl(first);
    }
    return '/';
}

/** the addresses of all pages, for links in the preview and to choose from */
export function pagesOf(model: Model): Map<string, { item?: string; type?: string }> {
    const pages = new Map<string, { item?: string; type?: string }>();
    for (const item of model.site.items) pages.set(itemUrl(item), { item: item.path });
    for (const path of model.source.paths) {
        const type = path.match(/^([^._/][^/]*)\/index\.html$/)?.[1];
        if (type && model.site.types.some(({ name }) => name === type)) pages.set(folderUrl(type), { type });
    }
    return pages;
}

const HERE = 'https://website.invalid';

export async function renderPage(model: Model, url: string): Promise<{ page?: Document; problems: Problem[] }> {
    await model.readDesign();
    const { outputs, problems } = await renderSite(model.source, { only: url });
    const name = url.endsWith('.html') ? url.slice(1) : `${decodeURIComponent(url).slice(1)}index.html`;
    const output = outputs.get(name);
    const broken = problems.filter(({ level, message }) => level === 'error' && message.startsWith("can't be"));
    if (!output || !('text' in output)) return { problems: broken };

    const files = new Map<string, string>();
    for (const [name, output] of outputs) if ('copy' in output) files.set(`/${name}`, output.copy);
    const page = new DOMParser().parseFromString(output.text, 'text/html');
    await bringFiles(model, page, url, files);
    return { page, problems: broken };
}

/** the page isn't on the website yet, so its pictures and styles have to come along */
async function bringFiles(model: Model, page: Document, url: string, files: Map<string, string>) {
    const pathOf = (link: string, from: string) => {
        try {
            const { origin, pathname } = new URL(link, HERE + from);
            return origin === HERE ? files.get(decodeURIComponent(pathname)) : undefined;
        } catch {
            return undefined;
        }
    };
    const bring = async (link: string, from: string) => {
        const path = pathOf(link, from);
        return (path && (await model.picture(path))) ?? link;
    };
    const styles = async (css: string, from: string, depth = 0): Promise<string> => {
        const imports = [...css.matchAll(/@import\s+(?:url\()?\s*["']?([^"')\s;]+)["']?\s*\)?([^;]*);/g)];
        for (const [all, link, media] of imports) {
            const path = depth < 5 ? pathOf(link!, from) : undefined;
            if (!path) continue;
            const inner = await styles(model.textOf(path), new URL(link!, HERE + from).pathname, depth + 1);
            css = css.replace(all, () => (media!.trim() ? `@media ${media} {${inner}}` : inner));
        }
        const links = [...new Set([...css.matchAll(/url\(\s*(["']?)((?!data:|blob:|#)[^"')]+)\1\s*\)/g)].map((match) => match[2]!))];
        const urls = new Map(await Promise.all(links.map(async (link) => [link, await bring(link, from)] as const)));
        return css.replace(/url\(\s*(["']?)((?!data:|blob:|#)[^"')]+)\1\s*\)/g, (_, _quote, link) => `url("${urls.get(link) ?? link}")`);
    };

    // the preview shows the page. It doesn't run it
    for (const element of page.querySelectorAll('script, base, meta[http-equiv], link[rel=preload], link[rel=modulepreload]')) element.remove();
    const all = [...page.querySelectorAll<HTMLElement>('*')];
    await Promise.all(
        all.map(async (element) => {
            const link = element.getAttribute('href');
            if (element.matches('link[rel~=stylesheet]') && link) {
                const path = pathOf(link, url);
                if (!path) return;
                const style = page.createElement('style');
                const media = element.getAttribute('media');
                if (media) style.setAttribute('media', media);
                style.textContent = await styles(model.textOf(path), new URL(link, HERE + url).pathname);
                element.replaceWith(style);
                return;
            }
            if (element.localName === 'style') element.textContent = await styles(element.textContent ?? '', url);
            for (const name of ['src', 'poster', ...(['image', 'use'].includes(element.localName) ? ['href'] : [])]) {
                const value = element.getAttribute(name);
                if (value && !value.startsWith('data:')) element.setAttribute(name, await bring(value, url));
            }
            const set = element.getAttribute('srcset');
            if (set)
                element.setAttribute('srcset', (await Promise.all(set.split(/,\s+/).map(async (entry) => {
                    const [link, ...size] = entry.trim().split(/\s+/);
                    return [await bring(link!, url), ...size].join(' ');
                }))).join(', '));
            const style = element.getAttribute('style');
            if (style?.includes('url(')) element.setAttribute('style', await styles(style, url));
        })
    );
}
