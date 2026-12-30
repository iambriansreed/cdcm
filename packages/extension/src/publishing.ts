// What GitHub is doing with a change after it's published
import { GitHubError, NotAllowed, type GitHub, type Repo, type Workflow } from './github.ts';

export type Stage =
    /** GitHub has the change, and hasn't started on it */
    | 'waiting'
    | 'building'
    | 'uploading'
    | 'live'
    | 'failed'
    /** a newer change took its turn. That one has this change in it too */
    | 'replaced'
    /** built, but nobody turned on the website */
    | 'off'
    /** it takes too long to keep asking */
    | 'unknown';

export type Progress = { stage: Stage; /** the build on GitHub */ run?: string; /** the website */ site?: string };

const PUBLISHES = /publish|deploy|pages|site/i;

const isPublisher = ({ name, path }: { name: string; path: string }) => PUBLISHES.test(`${name} ${path}`);

/** `after` is the last build from before, when the same commit is built again */
export async function progressOf(github: GitHub, repo: Repo, commit: string, after = 0): Promise<Progress> {
    const all = await github.runs(repo, commit);
    const runs = all.filter(({ id }) => id > after);
    // a repo can do more than publish, such as run tests
    let run = runs.find((run) => isPublisher(run) && run.conclusion !== 'cancelled') ?? runs.find(isPublisher) ?? runs[0];
    // GitHub drops a build when it gets another one for the same change, which happens in a new repo. Follow that one
    if (run?.conclusion === 'cancelled') run = all.find((run) => isPublisher(run) && run.conclusion !== 'cancelled') ?? run;
    if (!run) return { stage: 'waiting' };

    const at = { run: run.html_url };
    const upload = await github.upload(repo, commit);
    if (upload?.state === 'success' || upload?.state === 'inactive') return { ...at, stage: 'live', ...(upload.site && { site: upload.site }) };
    if (run.status !== 'completed') return { ...at, stage: upload ? 'uploading' : 'building' };
    if (run.conclusion === 'cancelled') return { ...at, stage: (await github.head(repo)) === commit ? 'waiting' : 'replaced' };
    if (run.conclusion !== 'success') return { ...at, stage: 'failed' };
    // the build says it's done a moment before the website does
    return { ...at, stage: upload ? 'uploading' : 'off' };
}

export const isOver = ({ stage }: Progress) => !['waiting', 'building', 'uploading'].includes(stage);

/** where GitHub puts a website, unless it has a domain of its own */
export function addressOfSite({ owner, name }: Pick<Repo, 'owner' | 'name'>) {
    const home = `${owner.toLowerCase()}.github.io`;
    return name.toLowerCase() === home ? home : `${home}/${name}/`;
}

/** GitHub wouldn't let the editor do it. They can do it themselves */
export class Refused extends Error {}

export async function turnOn(github: GitHub, repo: Repo) {
    try {
        await github.turnOn(repo);
    } catch (error) {
        if (error instanceof GitHubError && !(error instanceof NotAllowed) && [403, 404].includes(error.status)) throw new Refused(error.message);
        throw error;
    }
}

/** build the website as it is now. Gives what `progressOf` needs to follow it */
export async function buildNow(github: GitHub, repo: Repo, pause = 2000): Promise<{ commit: string; after: number }> {
    const { commit } = await github.snapshot(repo);
    let workflow: Workflow | undefined;
    // GitHub needs a moment to find the workflows of a new repo
    for (let tries = 0; !workflow && tries < 10; tries++) {
        if (tries) await new Promise((done) => setTimeout(done, pause));
        workflow = (await github.workflows(repo)).find(isPublisher);
    }
    if (!workflow) throw new Error('This repo has no workflow that publishes it. The CDCM template has one to copy.');
    const before = await github.runs(repo, commit);
    const run = await github.start(repo, workflow.id);
    return { commit, after: run ? run - 1 : Math.max(0, ...before.map(({ id }) => id)) };
}

const MINUTE = 60_000;

/** ask until it's over. Asks less often when it takes long */
export async function follow(
    ask: () => Promise<Progress>,
    onChange: (progress: Progress) => void,
    signal: AbortSignal,
    since = Date.now(),
    pause = 3000
): Promise<void> {
    let last: Progress = { stage: 'waiting' };
    while (!signal.aborted) {
        try {
            last = await ask();
            if (signal.aborted) return;
            onChange(last);
            if (isOver(last)) return;
        } catch (error) {
            // one lost answer is no reason to stop, but being signed out is
            if (error instanceof GitHubError ? error.status === 401 : true) return onChange({ ...last, stage: 'unknown' });
        }
        const passed = Date.now() - since;
        if (passed > (last.stage === 'waiting' ? 3 : 20) * MINUTE) return onChange({ ...last, stage: 'unknown' });
        await new Promise((done) => setTimeout(done, passed > 3 * MINUTE ? pause * 4 : pause));
    }
}
