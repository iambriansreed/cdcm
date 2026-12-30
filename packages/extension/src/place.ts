// Which repo a page on GitHub is about, and whether it holds a CDCM website
import { TEMPLATE } from './config.ts';

/** the first part of addresses that are GitHub's own pages, not people */
const NOT_OWNERS = /^(settings|orgs|marketplace|topics|collections|sponsors|login|notifications|search|features|apps|new|explore|about|codespaces|pulls|issues|enterprise|users|organizations|trending|stars|dashboard)$/;

export type Place = { repo: string; path: string; editing: boolean };

export function placeOf(url: URL): Place | undefined {
    if (url.hostname !== 'github.com') return;
    const [owner, name, view, , ...rest] = url.pathname.split('/').filter(Boolean).map(safeDecode);
    if (!owner || !name || NOT_OWNERS.test(owner)) return;
    if (view && !['tree', 'blob', 'edit', 'pull', 'pulls', 'issues', 'actions', 'settings'].includes(view)) return;
    const inFiles = ['tree', 'blob', 'edit'].includes(view ?? '');
    return { repo: `${owner}/${name}`, path: inFiles ? rest.join('/') : '', editing: view === 'edit' };
}

function safeDecode(part: string) {
    try {
        return decodeURIComponent(part);
    } catch {
        return part;
    }
}

/** a website is a folder with these settings in it: the repo itself, or a folder around the open file */
const known = new Map<string, Promise<boolean | undefined>>();
function hasWebsite(repo: string, folder: string) {
    const file = [...folder.split('/').filter(Boolean), '_data', 'site.json'].map(encodeURIComponent).join('/');
    const url = `https://github.com/${repo}/blob/HEAD/${file}`;
    let answer = known.get(url);
    if (!answer) {
        answer = fetch(url, { method: 'HEAD' }).then(({ ok, status }) => ok || (status === 404 ? false : undefined), () => undefined);
        known.set(url, answer);
    }
    return answer;
}

/** undefined when GitHub didn't say */
export async function isWebsite({ repo, path }: Place): Promise<boolean | undefined> {
    const parts = path.split('/').filter(Boolean).slice(0, 3);
    const folders = ['', ...parts.map((_, i) => parts.slice(0, i + 1).join('/'))];
    const answers = await Promise.all(folders.map((folder) => hasWebsite(repo, folder)));
    return answers.includes(true) || (answers.includes(undefined) ? undefined : false);
}

/** nobody edits the template. They make their own website from it */
export const isTemplate = ({ repo }: Place) => repo.toLowerCase() === `${TEMPLATE.owner}/${TEMPLATE.name}`;
