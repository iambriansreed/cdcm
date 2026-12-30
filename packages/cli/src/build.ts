import fs from 'node:fs/promises';
import path from 'node:path';
import { Liquid } from 'liquidjs';
import { Marked } from 'marked';
import {
    Field,
    Fields,
    Item,
    parseHeader,
    parseSite,
    Problem,
    Site,
} from '@iambriansreed/cdcm-core';
import { fromDirectory, withTheme } from '@iambriansreed/cdcm-core/node';
import { addBase, createLinkResolver, folderUrl, HOME, isFolderItem, itemUrl } from './urls.js';

const MAIN_LAYOUT = '_layouts/index.html';
/** files at the top of the repo that belong at the top of the site */
const ROOT_FILE = /^[^._/][^/]*\.(ico|png|svg|txt|xml|webmanifest)$/i;
const TEXT = /\.(md|html|json)$/;

/** HTML made here, which must not be escaped again. Everything else is */
class Html {
    constructor(private readonly html: string) {}
    toString() {
        return this.html;
    }
}

const escapeHtml = (value: unknown) =>
    value instanceof Html
        ? value.toString()
        : String(value ?? '').replace(
              /[&<>"']/g,
              (char) =>
                  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&#34;', "'": '&#39;' })[char]!
          );

/** what goes at each path of the site: text, or a file to copy */
export type Output = { text: string } | { copy: string };
export type Build = { site: Site; problems: Problem[]; outputs: Map<string, Output> };

type Page = Record<string, unknown> & { url: string; id: string };

export async function buildSite(root: string, base = '', theme?: string): Promise<Build> {
    const source = await (theme ? withTheme(root, theme) : fromDirectory(root));
    const site = await parseSite(source);
    const problems = [...site.problems];
    const outputs = new Map<string, Output>();
    const origins = new Map<string, string>();

    const problem = (path: string, message: string, level: Problem['level'] = 'error') =>
        void problems.push({ level, path, message });

    const failed = () => problems.some(({ level }) => level === 'error');
    const result = () => ({ site, problems, outputs });

    // half a site is worse than the last good one
    if (failed()) return result();

    const engine = new Liquid({
        root: path.join(theme ?? root, '_includes'),
        partials: path.join(theme ?? root, '_includes'),
        jekyllInclude: true,
        outputEscape: escapeHtml,
        // dates are days, not moments, so they must not shift with the computer's time zone
        timezoneOffset: 0,
    });
    const { date } = engine.filters;
    engine.registerFilter('date', function (value: unknown, ...args: unknown[]) {
        const filter = typeof date === 'function' ? date : date!.handler;
        // a time without a zone is the time on the clock at the venue: leave it alone
        const isLocal = typeof value === 'string' && /^\d{4}-\d\d-\d\d[T ][\d:.]+$/.test(value);
        return filter.call(this, isLocal ? `${value.replace(' ', 'T')}Z` : value, ...args);
    });

    const files = placeFiles();
    const resolveLink = createLinkResolver(site.items, files);
    const pages = new Map<Item, Page>();
    for (const item of site.items) pages.set(item, { url: itemUrl(item), id: item.id });
    for (const item of site.items) fillPage(item, pages.get(item)!);

    const scope = siteScope();
    const layouts = new Map<string, Promise<string>>();

    for (const item of site.items) await renderItem(item);
    for (const file of source.paths) await renderListPage(file);
    if (source.paths.includes('404.html')) await renderFile('404.html', '/404.html', '404.html');

    if (!outputs.has('index.html'))
        problem('pages/index.md', 'is missing, so the site has no home page', 'warning');

    return result();

    /** record what goes at a path. Two things in one place is a mistake */
    function place(name: string, output: Output, from: string) {
        const other = origins.get(name.toLowerCase());
        if (other) return problem(from, `has the same address, /${name}, as ${other}`);
        origins.set(name.toLowerCase(), from);
        outputs.set(name, output);
    }

    /** styles, images and downloads. Returns the address of each file */
    function placeFiles() {
        const types = new Set(site.types.map(({ name }) => name));
        const folders = new Map(
            site.items.filter(isFolderItem).map((item) => [item.path, itemUrl(item)])
        );
        const urls = new Map<string, string>();

        for (const file of source.paths) {
            const parts = file.split('/');
            const top = parts[0]!;
            if (parts.some((part) => part.startsWith('.'))) continue;

            let url: string | undefined;
            if (parts.length === 1) {
                if (ROOT_FILE.test(file)) url = `/${file}`;
            } else if (top === 'assets') {
                url = `/${file}`;
            } else if (types.has(top) && !TEXT.test(file) && !parts.some((p) => p.startsWith('_'))) {
                const folder = folders.get(parts.slice(0, 2).join('/'));
                // a picture in an item's folder sits next to its page
                url = folder ? folder + parts.slice(2).join('/') : `/${file}`;
            } else if (!top.startsWith('_') && !types.has(top) && !TEXT.test(file)) {
                // folders with only images or downloads in them
                if (/\.(png|jpe?g|gif|webp|avif|svg|pdf|css|js|woff2?|mp4|webm|mp3)$/i.test(file))
                    url = `/${file}`;
            }
            if (!url) continue;

            const encoded = url.split('/').map(safeEncode).join('/');
            urls.set(file, encoded);
            place(decodeURIComponent(encoded).slice(1), { copy: source.locate(file) }, file);
        }
        return urls;
    }

    function markdown(text: string, from: string) {
        const marked = new Marked({
            walkTokens(token) {
                if (token.type === 'link' || token.type === 'image')
                    token.href = resolveLink(token.href, from);
            },
        });
        return new Html(marked.parse(text, { async: false }));
    }

    function fillPage(item: Item, page: Page) {
        const { url, id } = page;
        for (const [key, value] of Object.entries(item.values)) {
            const from = item.sources[key] ?? item.path;
            page[key] = present(value, item.fields[key], from);
        }
        // these are facts about the page, whatever its values say
        Object.assign(page, { url, id, edit_url: editUrl(root, item) });
    }

    /** turn a stored value into what a layout shows */
    function present(value: unknown, field: Field | undefined, from: string): unknown {
        if (!field || value === undefined || value === null) return value;
        if (Array.isArray(value) && field.type !== 'list')
            return value.map((entry) => present(entry, field, from));

        switch (field.type) {
            case 'wysiwyg':
                return markdown(String(value), from);
            case 'code':
                // hand-written HTML in a body is meant as HTML, in other fields it's text
                return from.endsWith('.html') || from.endsWith('.md') ? new Html(String(value)) : value;
            case 'image':
                return files.get(String(value)) ?? resolveLink(String(value), from);
            case 'reference':
                return findPage(field.to!, String(value)) ?? value;
            case 'group':
                return presentGroup(value, field.fields ?? {}, from);
            case 'list':
                return field.fields && Array.isArray(value)
                    ? value.map((entry) => presentGroup(entry, field.fields!, from))
                    : value;
            default:
                return value;
        }
    }

    function presentGroup(value: unknown, fields: Fields, from: string) {
        return Object.fromEntries(
            Object.entries(value as object).map(([key, entry]) => [
                key,
                present(entry, fields[key], from),
            ])
        );
    }

    function findPage(type: string, id: string) {
        const item = site.items.find(
            (item) => item.type === type && (item.id === id || item.values.slug === id)
        );
        return item && pages.get(item);
    }

    /** what layouts know as `site`: the settings, the data files, and a list for each folder */
    function siteScope() {
        const data = Object.fromEntries(
            site.data.map(({ name, value, field, path }) => [name, present(value, field, path)])
        );
        const lists = Object.fromEntries(
            site.types.map(({ name }) => [
                name,
                site.items
                    .filter((item) => item.type === name)
                    .map((item) => pages.get(item)!)
                    .sort(byDateThenName),
            ])
        );
        return { ...lists, ...(data.site as object), data };
    }

    function layoutBody(file: string) {
        if (!layouts.has(file))
            layouts.set(
                file,
                source.read(file).then((text) => parseHeader(text).body)
            );
        return layouts.get(file)!;
    }

    async function renderItem(item: Item) {
        const page = pages.get(item)!;
        const layout = site.types.find(({ name }) => name === item.type)!.layout;
        let content = page.body instanceof Html ? page.body : new Html('');

        if (layout !== MAIN_LAYOUT) {
            const html = await render(await layoutBody(layout), layout, page, content);
            if (html === undefined) return;
            content = new Html(html);
        }
        await wrap(content, page, item.path);
    }

    /** `people/index.html` lists everybody, and `index.html` can be the home page */
    async function renderListPage(file: string) {
        const folder = file.match(/^(?:([^/]+)\/)?index\.html$/);
        if (!folder) return;
        const type = folder[1];
        if (type && !site.types.some(({ name }) => name === type)) return;
        const url = folderUrl(type ?? HOME);
        await renderFile(file, url, `${decodeURIComponent(url).slice(1)}index.html`);
    }

    /** a page written as a layout, with its settings in its header */
    async function renderFile(file: string, url: string, name: string) {
        let parsed;
        try {
            parsed = parseHeader(await source.read(file));
        } catch (error) {
            return problem(file, `can't be read: ${(error as Error).message}`);
        }
        const page: Page = { ...parsed.header, url, id: 'index' };
        const html = await render(parsed.body, file, page, new Html(''));
        if (html !== undefined) await wrap(new Html(html), page, file, name);
    }

    /** put finished content inside the main layout */
    async function wrap(content: Html, page: Page, from: string, name?: string) {
        const html = await render(await layoutBody(MAIN_LAYOUT), MAIN_LAYOUT, page, content);
        if (html === undefined) return;
        name ??= `${decodeURIComponent(page.url).slice(1)}index.html`;
        place(name, { text: addBase(html, base) }, from);
    }

    async function render(template: string, file: string, page: Page, content: Html) {
        try {
            return (await engine.parseAndRender(template, { page, site: scope, content })) as string;
        } catch (error) {
            const message = `can't be used: ${(error as Error).message}`;
            // one broken layout breaks every page that uses it: say so once
            if (!problems.some((other) => other.path === file && other.message === message))
                problem(file, message);
        }
    }
}

/** where somebody can suggest a change to an item. Only known when GitHub runs the build */
function editUrl(root: string, item: Item): string | undefined {
    const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_REF_NAME, GITHUB_WORKSPACE } = process.env;
    if (!GITHUB_REPOSITORY || !GITHUB_REF_NAME) return;
    // the website can be in a folder of the repo
    const folder = GITHUB_WORKSPACE ? path.relative(GITHUB_WORKSPACE, path.resolve(root)) : '';
    const inside = !folder.startsWith('..') && !path.isAbsolute(folder);
    const parts = [...(inside ? folder.split(path.sep) : []), ...item.path.split('/')];
    const file = parts.filter(Boolean).map(encodeURIComponent).join('/');
    // a folder has several files to choose from
    const action = isFolderItem(item) ? 'tree' : 'edit';
    return `${GITHUB_SERVER_URL ?? 'https://github.com'}/${GITHUB_REPOSITORY}/${action}/${GITHUB_REF_NAME}/${file}`;
}

const safeEncode = (part: string) => {
    try {
        return encodeURIComponent(decodeURIComponent(part));
    } catch {
        return encodeURIComponent(part);
    }
};

/** newest first when there are dates, otherwise in alphabetical order */
function byDateThenName(a: Page, b: Page) {
    const date = (page: Page) => (typeof page.date === 'string' ? page.date : '');
    const name = (page: Page) => String(page.title || page.name || page.id);
    if (date(a) !== date(b)) return date(a) < date(b) ? 1 : -1;
    return name(a).localeCompare(name(b), 'en') || (a.url < b.url ? -1 : 1);
}

/** write a build to disk */
export async function writeSite(outputs: Build['outputs'], out: string) {
    for (const [name, output] of outputs) {
        const target = path.join(out, name);
        if (!target.startsWith(path.resolve(out) + path.sep)) throw new Error(`Bad path: ${name}`);
        await fs.mkdir(path.dirname(target), { recursive: true });
        if ('text' in output) await fs.writeFile(target, output.text);
        else await fs.copyFile(output.copy, target);
    }
}
