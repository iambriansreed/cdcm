import type { Item } from './types.js';

/** `pages` is the root of the site: pages/about.md is /about/, and pages/index.md is the home page */
export const HOME = 'pages';

/** the address of a content folder */
export const folderUrl = (type: string) => (type === HOME ? '/' : `/${encodeURIComponent(type)}/`);

/** the address of an item, always ending in `/` */
export function itemUrl({ type, id, values }: Item): string {
    const slug = typeof values.slug === 'string' && values.slug ? values.slug : id;
    return folderUrl(type) + (slug === 'index' ? '' : `${encodeURIComponent(slug)}/`);
}
