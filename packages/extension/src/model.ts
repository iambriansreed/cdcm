// The website being edited: what's on GitHub, with unsaved changes on top.
import { folderUrl, itemUrl, parseSite, type Field, type Item, type Problem, type Site } from '@iambriansreed/cdcm-core';
import { GitHubError, type FileChange, type GitHub, type Repo, type Saved, type Snapshot } from './github.ts';
import { isBlank, isEqual, mergeValues, writeJson, writePage, type Values } from './write.ts';

/** `base` is the version it was made from, to notice when somebody else changed it too */
export type Change = { base: string | null; text?: string; base64?: string; remove?: true };

export type Draft = { folder: string; changes: Record<string, Change> };

export type Storage = {
    load: (key: string) => Promise<Draft | undefined>;
    save: (key: string, draft: Draft | undefined) => Promise<void>;
};

/** one thing on the list of what will be saved */
export type Edit = { path: string; name: string; what: 'Added' | 'Changed' | 'Removed' };

const SITE = /^(?:(.*)\/)?_data\/site\.json$/;
const LAYOUTS = '_layouts/';
const isText = (path: string) => /\.(json|md|html|yml)$/.test(path);
export const isFolder = (item: Item) => !/\.(md|html|json)$/.test(item.path);

/** `known_for` is shown as `Known for` */
export function humanize(name: string) {
    const words = name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
}
export const labelOf = (name: string, field?: Field) => field?.label ?? humanize(name);

export const nameOf = (item: Item) =>
    [item.values.title, item.values.name].find((value) => typeof value === 'string' && value.trim()) as string ??
    humanize(item.id);

export const slugify = (text: string) =>
    text
        .normalize('NFKD')
        .replace(/[\u0300-\u036f'’]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60)
        .replace(/-$/, '');

/** the folders of a repo that hold a website */
export const websitesIn = (snapshot: Snapshot) =>
    snapshot.files
        .map(({ path }) => path.match(SITE))
        .filter((match) => match && !/(^|\/)(node_modules|_[^/]*)(\/|$)/.test(match[1] ?? ''))
        .map((match) => match![1] ?? '')
        .sort((a, b) => a.split('/').length - b.split('/').length || (a < b ? -1 : 1));

export class Model {
    readonly github: GitHub;
    readonly repo: Repo;
    readonly folder: string;
    readonly #storage: Storage;
    #snapshot: Snapshot;
    /** path in the website → the file in the repo */
    #files = new Map<string, { path: string; sha: string }>();
    #texts = new Map<string, string>();
    #pictures = new Map<string, Promise<string>>();
    changes = new Map<string, Change>();
    site!: Site;
    #before: Set<string> = new Set();
    #names = new Map<string, string>();
    /** drafts that no longer fit, because somebody changed the same file */
    dropped = 0;

    /** the repo has something that can publish it */
    get publishes() {
        return this.#snapshot.files.some(({ path }) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(path));
    }

    constructor(github: GitHub, repo: Repo, snapshot: Snapshot, folder: string, storage: Storage) {
        this.github = github;
        this.repo = repo;
        this.folder = folder;
        this.#snapshot = snapshot;
        this.#storage = storage;
    }

    get #key() {
        return `draft:${this.repo.owner}/${this.repo.name}:${this.folder}`;
    }

    async open() {
        this.#index();
        await this.#readTexts();
        this.site = await this.#parse(new Map());
        this.#remember();

        const draft = await this.#storage.load(this.#key);
        for (const [path, change] of Object.entries(draft?.changes ?? {})) {
            if ((this.#files.get(path)?.sha ?? null) === change.base) this.changes.set(path, change);
            else this.dropped++;
        }
        if (this.changes.size) this.site = await this.#parse(this.changes);
        if (this.dropped) await this.#store();
    }

    /** how the website is on GitHub, to compare with */
    #remember() {
        this.#before = new Set(this.site.problems.map(problemKey));
        this.#names = new Map(this.site.items.map((item) => [item.path, nameOf(item)]));
    }

    #index() {
        const root = this.folder ? `${this.folder}/` : '';
        const all = this.#snapshot.files;
        this.#files = new Map(
            all
                .filter(({ path }) => path.startsWith(root))
                .map((file) => [file.path.slice(root.length), file])
        );
        if (this.#files.has(`${LAYOUTS}index.html`)) return;

        // the design can be in a theme's folder: every theme edits content the same way
        const theme = [...all]
            .filter(({ path }) => path.endsWith(`/${LAYOUTS}index.html`))
            .sort((a, b) => Number(b.path.startsWith(root)) - Number(a.path.startsWith(root)))[0];
        if (!theme) return;
        const design = theme.path.slice(0, -'index.html'.length);
        for (const file of all)
            if (file.path.startsWith(design)) this.#files.set(LAYOUTS + file.path.slice(design.length), file);
    }

    /** only what the checker reads */
    async #readTexts() {
        const wanted = [...this.#files]
            .filter(([path]) => isText(path) && !/^(assets|\.[^/]*|_(?!data\/|layouts\/)[^/]*)\//.test(path))
            .map(([, { sha }]) => sha)
            .filter((sha) => !this.#texts.has(sha));
        for (const [sha, text] of await this.github.texts(this.repo, [...new Set(wanted)])) this.#texts.set(sha, text);
    }

    #parse(changes: Map<string, Change>): Promise<Site> {
        const removed = (path: string) => changes.get(path)?.remove;
        const paths = [...new Set([...this.#files.keys(), ...changes.keys()])].filter((path) => !removed(path));
        return parseSite({ paths, read: async (path) => changes.get(path)?.text ?? this.#original(path) });
    }

    #original(path: string): string {
        return this.#texts.get(this.#files.get(path)?.sha ?? '') ?? '';
    }

    // ---------- editing ----------

    #set(path: string, change: Omit<Change, 'base'>) {
        const file = this.#files.get(path);
        const undone =
            (change.remove && !file) || (change.text !== undefined && file && change.text === this.#original(path));
        if (undone) this.changes.delete(path);
        else this.changes.set(path, { ...change, base: file?.sha ?? null });
    }

    async #changed() {
        this.site = await this.#parse(this.changes);
        await this.#store();
    }

    #store() {
        const changes = Object.fromEntries(this.changes);
        return this.#storage.save(this.#key, this.changes.size ? { folder: this.folder, changes } : undefined);
    }

    /** write an item's values to its files */
    async editItem(item: Item, values: Values) {
        const files = new Map<string, Values>();
        for (const [name, field] of Object.entries(item.fields)) {
            const file = item.sources[name]!;
            if (isFolder(item) && field.file) {
                // pictures are saved when they're chosen
                if (field.type === 'image') continue;
                const text = isBlank(values[name]) ? '' : String(values[name]).trim();
                const old = this.#files.has(file) ? this.#original(file) : '';
                if (text === old.replace(/^\uFEFF/, '').trim()) this.#restore(file);
                else if (text) this.#set(file, { text: text + '\n' });
                else this.#set(file, { remove: true });
            } else {
                files.set(file, { ...files.get(file), [name]: values[name] });
            }
        }
        for (const [file, edited] of files) {
            const old = this.#files.has(file) ? this.#original(file) : '';
            if (!file.endsWith('.json')) this.#set(file, { text: writePage(old, edited) });
            else {
                const before = old ? (JSON.parse(old.replace(/^\uFEFF/, '')) as Values) : {};
                const merged = mergeValues(before, edited);
                if (old && isEqual(before, merged)) this.#restore(file);
                else this.#set(file, { text: writeJson(old, merged) });
            }
        }
        await this.#changed();
    }

    #restore(path: string) {
        this.changes.delete(path);
    }

    async editData(path: string, value: unknown) {
        this.#set(path, { text: writeJson(this.#original(path), value) });
        await this.#changed();
    }

    /** add an item stored the way the others in its folder are. Returns its path */
    async addItem(type: string, name: string): Promise<string> {
        const { fields } = this.site.types.find((other) => other.name === type)!;
        const others = this.site.items.filter((item) => item.type === type);
        const inFolders = others.length
            ? others.filter(isFolder).length * 2 >= others.length
            : Object.values(fields).some((field) => field.file);
        const kind = others.length && others.every(({ path }) => path.endsWith('.json')) ? 'json' : 'md';

        const taken = new Set(others.map(({ id }) => id.toLowerCase()));
        // these names mean something else in a content folder
        for (const word of ['index', 'layout', 'readme']) taken.add(word);
        const slug = slugify(name) || 'new';
        let id = slug;
        for (let n = 2; taken.has(id); n++) id = `${slug}-${n}`;

        const key = fields.title ? 'title' : fields.name ? 'name' : undefined;
        const values = key ? { [key]: name } : {};
        const path = `${type}/${id}`;
        if (inFolders) this.#set(`${path}/details.json`, { text: writeJson('', values) });
        else if (kind === 'json') this.#set(`${path}.json`, { text: writeJson('', values) });
        else this.#set(`${path}.md`, { text: writePage('', values) || '\n' });
        await this.#changed();
        return inFolders ? path : `${path}.${kind}`;
    }

    #filesOf(item: Item) {
        const all = [...new Set([...this.#files.keys(), ...this.changes.keys()])];
        return all.filter((path) => path === item.path || path.startsWith(`${item.path}/`));
    }

    async removeItem(item: Item) {
        for (const path of this.#filesOf(item)) this.#set(path, { remove: true });
        await this.#changed();
    }

    async undo(path: string) {
        for (const file of [...this.changes.keys()])
            if (file === path || file.startsWith(`${path}/`)) this.changes.delete(file);
        await this.#changed();
    }

    async undoAll() {
        this.changes.clear();
        await this.#changed();
    }

    // ---------- pictures ----------

    /** put a picture in an item's folder. `file: photo` keeps the name and takes any kind of picture */
    async setPicture(item: Item, name: string, picture: { base64: string; extension: string } | undefined) {
        const wanted = item.fields[name]!.file!;
        const exact = /\.[a-z]+$/i.test(wanted);
        const current = item.values[name] as string | undefined;
        const next = picture && `${item.path}/${exact ? wanted : `${wanted}.${picture.extension}`}`;
        if (current && current !== next) this.#set(current, { remove: true });
        if (next) this.#set(next, { base64: picture.base64 });
        await this.#changed();
    }

    /** a picture used in text. Returns its place in the website */
    async addPicture(name: string, picture: { base64: string; extension: string }): Promise<string> {
        const stem = slugify(name.replace(/\.[^.]+$/, '')) || 'picture';
        const path = (n: number) => `assets/uploads/${stem}${n > 1 ? `-${n}` : ''}.${picture.extension}`;
        let n = 1;
        while (this.#files.has(path(n)) || this.changes.has(path(n))) n++;
        this.#set(path(n), { base64: picture.base64 });
        await this.#store();
        return path(n);
    }

    /** an address that shows a picture of the website, saved or not */
    async picture(path: string): Promise<string | undefined> {
        const change = this.changes.get(path);
        if (change?.remove) return;
        if (change?.base64) return `data:${mimeOf(path)};base64,${change.base64}`;
        const file = this.#files.get(path);
        if (!file) return;
        let url = this.#pictures.get(file.sha);
        if (!url) {
            url = this.github
                .bytes(this.repo, file.sha)
                .then((bytes) => URL.createObjectURL(new Blob([bytes], { type: mimeOf(path) })));
            this.#pictures.set(file.sha, url);
        }
        return url;
    }

    // ---------- saving ----------

    /** mistakes that weren't there before */
    get problems(): Problem[] {
        return this.site.problems.filter((problem) => problem.level === 'error' && !this.#before.has(problemKey(problem)));
    }

    /** set once they try to save. Until then, a page they just added may have empty boxes */
    checked = false;

    problemsOf(path: string) {
        const isNew = this.edits.some((edit) => edit.path === path && edit.what === 'Added');
        return this.problems.filter(
            (problem) =>
                (problem.path === path || problem.path.startsWith(`${path}/`)) &&
                (this.checked || !isNew || problem.message !== 'is required')
        );
    }

    /** where something is on the published website, or its home page when that isn't sure */
    pathOnSite(at: { item: string } | { type: string } | undefined): string {
        const files = [...this.#files.keys()];
        // a repo with more websites, or one in more designs, has them under addresses of its own
        if (this.folder || !at || this.#snapshot.files.some(({ path }) => path.startsWith('_themes/'))) return '';
        if ('type' in at) return files.includes(`${at.type}/index.html`) ? folderUrl(at.type).slice(1) : '';
        const item = this.site.items.find(({ path }) => path === at.item);
        const isPublished = files.some((file) => file === at.item || file.startsWith(`${at.item}/`));
        // its address may be one of the changes
        if (!item || !isPublished || (item.values.slug && this.edits.some(({ path }) => path === at.item))) return '';
        return itemUrl(item).slice(1);
    }

    get edits(): Edit[] {
        const edits = new Map<string, Edit>();
        for (const [path, change] of this.changes) {
            const [folder, second] = path.split('/') as [string, string];
            if (folder === 'assets') continue;
            if (folder === '_data') {
                edits.set(path, { path, name: humanize(second.replace(/\.json$/, '')), what: 'Changed' });
                continue;
            }
            const inFolder = path.split('/').length > 2;
            const at = inFolder ? `${folder}/${second}` : path;
            const item = this.site.items.find((item) => item.path === at);
            const isNew = !(this.#files.has(at) || [...this.#files.keys()].some((file) => file.startsWith(`${at}/`)));
            const name = item ? nameOf(item) : (this.#names.get(at) ?? humanize(second.replace(/\.[^.]+$/, '')));
            if (!edits.has(at)) edits.set(at, { path: at, name, what: !item && change.remove ? 'Removed' : isNew ? 'Added' : 'Changed' });
        }
        return [...edits.values()];
    }

    /** pictures that were put in a text and taken out again */
    #unusedPictures() {
        const texts = [...this.changes.values()].map(({ text }) => text ?? '').join('\n');
        return new Set(
            [...this.changes.keys()].filter((path) => path.startsWith('assets/uploads/') && !texts.includes(path))
        );
    }

    async save(how: 'publish' | 'suggest', message: string, note: string): Promise<Saved> {
        const latest = await this.github.snapshot(this.repo);
        const root = this.folder ? `${this.folder}/` : '';
        const now = new Map(latest.files.map(({ path, sha }) => [path, sha]));

        const clashes = [...this.changes].filter(([path, { base }]) => (now.get(root + path) ?? null) !== base);
        if (clashes.length) {
            const names = this.edits
                .filter((edit) => clashes.some(([path]) => path === edit.path || path.startsWith(`${edit.path}/`)))
                .map((edit) => edit.name);
            throw new Error(
                `Somebody else changed ${names.join(' and ') || 'a picture'} while you were editing. Copy your text somewhere, close the editor and open it again, then make your change to the new version.`
            );
        }

        const unused = this.#unusedPictures();
        const files: FileChange[] = [...this.changes]
            .filter(([path]) => !unused.has(path))
            .map(([path, { base: _, ...change }]) => ({ ...change, path: root + path }));

        let saved: Saved;
        if (how === 'publish') {
            const text = note ? `${message}\n\n${note}` : message;
            saved = await this.github.publish(this.repo, latest, files, text);
        } else {
            saved = await this.github.suggest(this.repo, latest, files, message, note);
        }

        this.changes.clear();
        await this.#store();
        return saved;
    }

    async reload() {
        try {
            this.#snapshot = await this.github.snapshot(this.repo);
        } catch (error) {
            if (error instanceof GitHubError && error.status === 401) throw error;
        }
        this.#index();
        await this.#readTexts();
        this.site = await this.#parse(this.changes);
        this.#remember();
    }
}

const problemKey = ({ path, field, message }: Problem) => JSON.stringify([path, field, message]);

export function mimeOf(path: string) {
    const extension = path.split('.').pop()!.toLowerCase();
    return `image/${{ jpg: 'jpeg', svg: 'svg+xml' }[extension] ?? extension}`;
}
