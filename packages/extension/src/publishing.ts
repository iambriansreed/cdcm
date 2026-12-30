// What GitHub is doing with a change after it's published
import { GitHubError, type GitHub, type Repo } from './github.ts';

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

export async function progressOf(github: GitHub, repo: Repo, commit: string): Promise<Progress> {
    const runs = await github.runs(repo, commit);
    // a repo can do more than publish, such as run tests
    const run = runs.find(({ name, path }) => PUBLISHES.test(`${name} ${path}`)) ?? runs[0];
    if (!run) return { stage: 'waiting' };

    const at = { run: run.html_url };
    const upload = await github.upload(repo, commit);
    if (upload?.state === 'success' || upload?.state === 'inactive') return { ...at, stage: 'live', ...(upload.site && { site: upload.site }) };
    if (run.status !== 'completed') return { ...at, stage: upload ? 'uploading' : 'building' };
    if (run.conclusion === 'cancelled') return { ...at, stage: 'replaced' };
    if (run.conclusion !== 'success') return { ...at, stage: 'failed' };
    // the build says it's done a moment before the website does
    return { ...at, stage: upload ? 'uploading' : 'off' };
}

export const isOver = ({ stage }: Progress) => !['waiting', 'building', 'uploading'].includes(stage);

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
