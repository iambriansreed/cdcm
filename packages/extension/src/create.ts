// Making a new website: a copy of the template in somebody's account
import { TEMPLATE } from './config.ts';
import { GitHubError, NotAllowed, type FileChange, type GitHub, type Repo, type Snapshot } from './github.ts';
import { writeJson } from './write.ts';

const SETTINGS = '_data/site.json';
const HOME = 'pages/index.md';

type Name = { owner: string; name: string };

/** a name for the repo, from what they call the website */
export const repoNameOf = (title: string) =>
    title
        .normalize('NFD')
        .replace(/[\u0300-\u036f'’]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9._]+/g, '-')
        .replace(/^[-.]+|[-.]+$/g, '')
        .slice(0, 100);

/** a name for an organization, which GitHub is stricter about */
export const organizationNameOf = (title: string) =>
    repoNameOf(title)
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 39)
        .replace(/^-+|-+$/g, '');

/** the repo that gets the short address. An account has one */
export const homeOf = (owner: string) => `${owner.toLowerCase()}.github.io`;

/** GitHub wouldn't let the editor do it. They can do it themselves */
export class CopyRefused extends Error {}

export async function exists(github: GitHub, { owner, name }: Name) {
    try {
        await github.repo(owner, name);
        return true;
    } catch (error) {
        if (error instanceof GitHubError && error.status === 404) return false;
        throw error;
    }
}

export async function create(github: GitHub, to: Name) {
    if (await exists(github, to)) throw new Error(`${to.owner} already has a repo called ${to.name}. Choose another name.`);
    try {
        await github.copy(TEMPLATE, to);
    } catch (error) {
        if (error instanceof GitHubError && !(error instanceof NotAllowed) && [403, 404, 422].includes(error.status))
            throw new CopyRefused(error.message);
        throw error;
    }
}

/** GitHub fills a new repo a moment after it makes it */
export async function waitForFiles(github: GitHub, { owner, name }: Name, signal: AbortSignal, tries = 30, pause = 1500): Promise<{ repo: Repo; snapshot: Snapshot } | undefined> {
    for (let i = 0; i < tries && !signal.aborted; i++) {
        try {
            const repo = await github.repo(owner, name);
            const snapshot = await github.snapshot(repo);
            if (snapshot.files.some(({ path }) => path === SETTINGS)) return { repo, snapshot };
        } catch (error) {
            if (!(error instanceof GitHubError) || ![0, 404, 409].includes(error.status)) throw error;
        }
        await new Promise((done) => setTimeout(done, pause));
    }
}

/** the example's name makes place for theirs, in the settings and on the home page */
export async function giveName(github: GitHub, repo: Repo, snapshot: Snapshot, title: string) {
    const files = snapshot.files.filter(({ path }) => path === SETTINGS || path === HOME);
    const texts = await github.texts(repo, files.map(({ sha }) => sha));
    const textOf = (path: string) => texts.get(files.find((file) => file.path === path)?.sha ?? '') ?? '';

    const settings = JSON.parse(textOf(SETTINGS)) as { title?: string };
    const old = settings.title;
    if (!old || old === title) return;
    const changes: FileChange[] = [{ path: SETTINGS, text: writeJson(textOf(SETTINGS), { ...settings, title }) }];
    const line = `\ntitle: ${old}\n`;
    if (textOf(HOME).includes(line)) changes.push({ path: HOME, text: textOf(HOME).replace(line, () => `\ntitle: ${JSON.stringify(title)}\n`) });
    await github.publish(repo, snapshot, changes, `Name the website ${title}`);
}

/** GitHub's own form, filled in */
export const formFor = ({ owner, name }: Name) =>
    `https://github.com/new?${new URLSearchParams({ template_owner: TEMPLATE.owner, template_name: TEMPLATE.name, owner, name, visibility: 'public' })}`;
