import path from 'node:path/posix';
import { Item } from '@iambriansreed/cdcm-core';

/** `pages` is the root of the site: pages/about.md is /about/, and pages/index.md is the home page */
export const HOME = 'pages';

/** the address of a content folder */
export const folderUrl = (type: string) => (type === HOME ? '/' : `/${encodeURIComponent(type)}/`);

/** the address of an item, always ending in `/` */
export function itemUrl({ type, id, values }: Item): string {
    const slug = typeof values.slug === 'string' && values.slug ? values.slug : id;
    return folderUrl(type) + (slug === 'index' ? '' : `${encodeURIComponent(slug)}/`);
}

export const isFolderItem = (item: Item) => !/\.(md|html|json)$/.test(item.path);

const isExternal = (url: string) => /^([a-z][a-z\d+.-]*:|\/\/|#|\/)/i.test(url);

/**
 * Links in markdown are written the way GitHub follows them, from one file to
 * another: `../people/brian-reed/bio.md`. On the site they go to the page.
 */
export function createLinkResolver(items: Item[], files: Map<string, string>) {
    const byPath = new Map<string, Item>();
    for (const item of items) byPath.set(item.path, item);

    return (link: string, from: string): string => {
        if (!link || isExternal(link)) return link;

        const [, target = '', suffix = ''] = link.match(/^([^?#]*)(.*)$/s) ?? [];
        let file: string;
        try {
            file = path.join(path.dirname(from), decodeURIComponent(target)).replace(/\/$/, '');
        } catch {
            return link;
        }

        const item =
            byPath.get(file) ??
            // a text file inside an item's folder is part of its page
            (/\.(md|json)$/.test(file) ? byPath.get(path.dirname(file)) : undefined);
        const url = item ? itemUrl(item) : files.get(file);
        return url === undefined ? link : url + suffix;
    };
}

/**
 * A project site lives at `/<repo>/`, so links that start at the top of the
 * site need that in front. Doing it to the finished page means layouts, menus
 * and content can all just say `/about/`.
 */
export function addBase(html: string, base: string): string {
    if (!base) return html;
    return html
        .replace(
            /(<[^<>]*?\s(?:href|src|action|poster|data-src)\s*=\s*)(["'])\/(?!\/)/gi,
            (_, before, quote) => `${before}${quote}${base}/`
        )
        .replace(
            /(\ssrcset\s*=\s*)(["'])(.*?)\2/gis,
            (_, before, quote, value) =>
                `${before}${quote}${value.replace(/(^|,\s*)\/(?!\/)/g, `$1${base}/`)}${quote}`
        )
        .replace(/(<[^<>]*?\sstyle\s*=\s*)(["'])(.*?)\2/gis, (_, before, quote, value) => {
            const style = value.replace(/(url\(\s*["']?)\/(?!\/)/gi, `$1${base}/`);
            return `${before}${quote}${style}${quote}`;
        });
}
