import { overrideFields, readField, readFields } from './fields.js';
import { isRecord, parseHeader, parseJson, parseYaml } from './header.js';
import { ContentType, DataFile, Field, Fields, Item, Problem, Site, Source } from './types.js';
import { isEmpty, validateValue, validateValues } from './validate.js';

const OWN_LAYOUT = /^[^._/][^/]*\/layout\.html$/;
const SHARED_LAYOUT = /^_layouts\/([^/]+)\.html$/;
const MAIN_LAYOUT = '_layouts/index.html';

/** a file in a content folder, or in an item's own folder */
const CONTENT = /^[^/]+\/([^/]+\/)?[^/]+\.(md|html|json)$/;

/** the one public folder that never holds content: styles, scripts and shared images */
const ASSETS = 'assets';
const DATA = /^_data\/([^/]+)\.json$/;
const DETAILS = 'details.json';

/** in a content folder: the design of one item, and the page that lists them all */
const NOT_ITEMS = ['layout.html', 'index.html'];

const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg)$/i;

const SITE = '_data/site.json';

/** what every site has, whether or not `site.edit.yml` adds more */
const SITE_FIELDS: Fields = {
    title: { type: 'text', required: true },
    description: { type: 'textarea' },
    url: { type: 'url' },
};

/** how to edit an item when the main layout doesn't say */
const MAIN_FIELDS: Fields = { title: { type: 'text' }, description: { type: 'textarea' } };

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const stem = (name: string) => name.replace(/\.[^.]+$/, '');

/** files and folders starting with `.` or `_`, and readmes, are never items */
const isIgnored = (path: string) =>
    path.split('/').some((part) => /^[._]/.test(part) || /^readme\.md$/i.test(part));

/** read and check everything. Broken content is reported, never thrown */
export async function parseSite(source: Source): Promise<Site> {
    const paths = [...source.paths].sort();
    const problems: Problem[] = [];

    const problem = (
        path: string,
        text: string,
        field?: string,
        level: Problem['level'] = 'error'
    ) => void problems.push({ level, path, ...(field && { field }), message: text });

    /** read a file and parse it, or report why that failed */
    async function load<T>(path: string, parse: (text: string) => T): Promise<T | undefined> {
        try {
            return parse(await source.read(path));
        } catch (error) {
            problem(path, `can't be read: ${message(error)}`);
        }
    }

    const types = await readTypes();
    const items = (await Promise.all(types.map(readItems))).flat();
    const data = await readData();

    checkStructure();
    checkItems();
    checkData();
    problems.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

    return { types, items, data, problems };

    /** the folders and files every site needs */
    function checkStructure() {
        if (!paths.includes(MAIN_LAYOUT))
            problem(MAIN_LAYOUT, 'is required. Add this file, with the design of the site');

        if (!paths.includes(SITE))
            problem(SITE, 'is required. Add this file, with at least a `title`');

        if (types.length === 0)
            problem('.', 'needs at least one content folder, such as `pages`');

        for (const { name, layout } of types)
            if (!items.some(({ type }) => type === name))
                problem(layout, `is ready, but \`${name}\` has no content yet`, undefined, 'warning');

        for (const path of paths) {
            const name = path.match(SHARED_LAYOUT)?.[1];
            if (!name || path === MAIN_LAYOUT) continue;
            const type = types.find((type) => type.name === name);
            if (!type) problem(path, `is not used: there is no \`${name}\` folder`, undefined, 'warning');
            else if (type.layout !== path)
                problem(path, `is not used: ${type.layout} comes first`, undefined, 'warning');
        }
    }

    /** the folders at the top of the repo that hold content */
    function contentFolders() {
        const names = paths
            .filter((path) => OWN_LAYOUT.test(path) || (CONTENT.test(path) && !isIgnored(path)))
            .map((path) => path.split('/')[0]!);
        return [...new Set(names)].filter((name) => name !== ASSETS);
    }

    /** use the folder's own layout, then the shared one named after it, then the main one */
    async function readTypes() {
        const found = new Map<string, ContentType>();
        const read = new Map<string, Promise<Fields>>();

        for (const name of contentFolders()) {
            const layout =
                [`${name}/layout.html`, `_layouts/${name}.html`].find((path) =>
                    paths.includes(path)
                ) ?? MAIN_LAYOUT;

            // several folders can share the main layout: report its mistakes once
            if (!read.has(layout)) read.set(layout, readLayout(layout));
            found.set(name, { name, layout, fields: await read.get(layout)! });
        }

        // only now are all the names known
        for (const type of found.values()) checkReferences(type.fields, type.layout, found);
        return [...found.values()];
    }

    async function readLayout(path: string): Promise<Fields> {
        const header = paths.includes(path) ? (await load(path, parseHeader))?.header : undefined;
        if (path === MAIN_LAYOUT && header?.edit === undefined) return MAIN_FIELDS;
        return readFields(header?.edit ?? {}, (text, field) => problem(path, text, field));
    }

    function checkReferences(fields: Fields, path: string, found: Map<string, ContentType>) {
        for (const [name, field] of Object.entries(fields)) {
            if (field.to && !found.has(field.to))
                problem(path, `points to \`${field.to}\`, which is not a content folder`, name);
            if (field.fields) checkReferences(field.fields, path, found);
        }
    }

    async function readItems(type: ContentType) {
        const folders = new Map<string, string[]>();
        const files: string[] = [];

        for (const path of paths) {
            if (!path.startsWith(`${type.name}/`) || isIgnored(path)) continue;
            const [, first, ...rest] = path.split('/') as [string, string, ...string[]];
            if (rest.length === 0) {
                if (/\.(md|html|json)$/.test(first) && !NOT_ITEMS.includes(first)) files.push(path);
            } else {
                folders.set(first, [...(folders.get(first) ?? []), rest.join('/')]);
            }
        }

        return Promise.all([
            ...files.map((path) => readFile(type, path)),
            ...[...folders].map(([id, names]) => readFolder(type, id, names)),
        ]);
    }

    /** an item in one file: `posts/hello.md` or `people/brian-reed.json` */
    async function readFile(type: ContentType, path: string): Promise<Item> {
        const values: Item['values'] = {};
        let fields = type.fields;

        if (path.endsWith('.json')) {
            Object.assign(values, await loadDetails(path));
        } else {
            const file = await load(path, parseHeader);
            if (file) {
                Object.assign(values, file.header, { body: file.body });
                fields = overrideFields(fields, file.header.edit, (text, field) =>
                    problem(path, text, field)
                );
                delete values.edit;
                // every page has a body, whether or not the layout mentions it
                fields = {
                    ...fields,
                    body: fields.body ?? { type: path.endsWith('.md') ? 'wysiwyg' : 'code' },
                };
            }
        }

        const sources = Object.fromEntries(Object.keys(fields).map((key) => [key, path]));
        return { type: type.name, id: stem(path.split('/').pop()!), path, values, fields, sources };
    }

    /** an item with several files: `people/brian-reed/` */
    async function readFolder(type: ContentType, id: string, names: string[]): Promise<Item> {
        const path = `${type.name}/${id}`;
        const values: Item['values'] = {};
        const sources: Item['sources'] = {};

        if (names.includes(DETAILS)) {
            Object.assign(values, await loadDetails(`${path}/${DETAILS}`));
        } else if (Object.values(type.fields).some((field) => field.required && !field.file)) {
            problem(path, `has no ${DETAILS}`);
        }

        const fields = { ...type.fields };
        if (!fields.body && names.includes('body.md'))
            fields.body = { type: 'wysiwyg', file: 'body.md' };

        for (const [key, field] of Object.entries(fields)) {
            if (!field.file) {
                sources[key] = `${path}/${DETAILS}`;
                continue;
            }

            if (Object.hasOwn(values, key))
                problem(
                    `${path}/${DETAILS}`,
                    `is ignored here, because it belongs in ${field.file}`,
                    key,
                    'warning'
                );
            delete values[key];

            const name = findFile(names, field, path, key);
            sources[key] = `${path}/${name ?? field.file}`;
            if (!name) continue;
            values[key] =
                field.type === 'image'
                    ? `${path}/${name}`
                    : await load(`${path}/${name}`, (text) => text.replace(/^\uFEFF/, '').trim());
        }

        return { type: type.name, id, path, values, fields, sources };
    }

    /** `file: profile` accepts any image type, `file: profile.png` only that name */
    function findFile(names: string[], field: Field, path: string, key: string) {
        const wanted = field.file!;
        const anyImage = field.type === 'image' && !IMAGE.test(wanted);
        const compare = (name: string) => (anyImage && IMAGE.test(name) ? stem(name) : name);

        const exact = names.filter((name) => compare(name) === wanted);
        if (exact.length > 1)
            problem(path, `has more than one file: ${exact.join(', ')}`, key, 'warning');
        if (exact[0]) return exact[0];

        // works on a Mac, breaks on the web
        const close = names.find((name) => compare(name).toLowerCase() === wanted.toLowerCase());
        if (close) problem(`${path}/${close}`, `must be named \`${wanted}\`, in that exact case`, key);
        return close;
    }

    async function loadDetails(path: string) {
        const details = await load(path, parseJson);
        if (details === undefined || isRecord(details)) return details;
        problem(path, 'must be a group of named values, starting with {');
    }

    /** site settings, menus and other content there is only one of */
    async function readData() {
        const files: DataFile[] = [];

        for (const path of paths) {
            const name = path.match(DATA)?.[1];
            if (!name) continue;

            const file: DataFile = { name, path, value: await load(path, parseJson) };
            const editPath = `_data/${name}.edit.yml`;
            if (paths.includes(editPath)) {
                const settings = await load(editPath, parseYaml);
                const report = (text: string, field?: string) => problem(editPath, text, field);
                if (settings !== undefined) file.field = readField(name, settings, report);
            }
            if (path === SITE)
                file.field = {
                    ...file.field,
                    type: 'group',
                    required: true,
                    fields: { ...SITE_FIELDS, ...file.field?.fields, title: SITE_FIELDS.title! },
                };
            files.push(file);
        }
        return files;
    }

    function checkItems() {
        const ids = new Map(types.map(({ name }) => [name, new Set<string>()]));
        const slugs = new Map<string, string>();

        for (const { type, id, path, values } of items) {
            const slug = typeof values.slug === 'string' && values.slug ? values.slug : id;
            ids.get(type)!.add(id).add(slug);

            const other = slugs.get(`${type}/${slug}`);
            if (other) problem(path, `has the same address, \`${slug}\`, as ${other}`, 'slug');
            else slugs.set(`${type}/${slug}`, path);
        }

        for (const item of items) {
            // its file is already reported as unreadable: a list of missing fields would only add noise
            const broken = new Set(problems.filter((p) => !p.field).map((p) => p.path));
            const source = (field: string) =>
                item.sources[field.match(/^[^.[]+/)?.[0] ?? ''] ??
                (paths.includes(item.path) ? item.path : `${item.path}/${DETAILS}`);

            validateValues(item.values, item.fields, {
                exists: (type, id) => ids.get(type)?.has(id) ?? true,
                report: (text, field, level) => {
                    const path = source(field);
                    if (!broken.has(path) && !broken.has(item.path)) problem(path, text, field, level);
                },
            });
        }
    }

    function checkData() {
        const exists = (type: string, id: string) =>
            !types.some(({ name }) => name === type) ||
            items.some((item) => item.type === type && (item.id === id || item.values.slug === id));

        for (const { name, path, value, field } of data) {
            if (!field || value === undefined) continue;
            if (isEmpty(value) && !field.required) continue;
            validateValue(value, field, name, {
                exists,
                report: (text, key, level) => problem(path, text, key, level),
            });
        }
    }
}
