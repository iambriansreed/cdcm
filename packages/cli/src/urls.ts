import { type Item, itemUrl } from '@iambriansreed/cdcm-core';

export { folderUrl, HOME, itemUrl } from '@iambriansreed/cdcm-core';

export const isFolderItem = (item: Item) => !/\.(md|html|json)$/.test(item.path);

const folderOf = (file: string) => file.split('/').slice(0, -1).join('/');

/** `people/ray-eames` and `../brian-reed` make `people/brian-reed` */
function join(folder: string, link: string) {
    const parts = folder ? folder.split('/') : [];
    for (const part of link.split('/')) {
        // above the top of the site, there's nothing to find
        if (part === '..' && parts.length && parts.at(-1) !== '..') parts.pop();
        else if (part && part !== '.') parts.push(part);
    }
    return parts.join('/');
}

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
            file = join(folderOf(from), decodeURIComponent(target));
        } catch {
            return link;
        }

        const item =
            byPath.get(file) ??
            // a text file inside an item's folder is part of its page
            (/\.(md|json)$/.test(file) ? byPath.get(folderOf(file)) : undefined);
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
