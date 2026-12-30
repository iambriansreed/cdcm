// The form for a new website. It copies the template, and the editor of the
// new repo puts it online.
import { useEffect, useRef, useState } from 'preact/hooks';
import { currentToken, SignedOut } from './auth.ts';
import { CopyRefused, create, exists, formFor, giveName, homeOf, repoNameOf, waitForFiles } from './create.ts';
import { GitHub, GitHubError } from './github.ts';
import { Mistake } from './mistake.tsx';
import { addressOfSite } from './publishing.ts';
import { addressOf } from './tabs.ts';

const github = new GitHub(currentToken);
const OTHER = ' other';

type State = 'form' | 'making' | 'refused';

export function NewWebsite({ onSignOut }: { onSignOut: () => void }) {
    const [me, setMe] = useState('');
    const [organizations, setOrganizations] = useState<string[]>([]);
    const [choice, setChoice] = useState('');
    const [other, setOther] = useState('');
    const [title, setTitle] = useState('');
    const [isShort, setShort] = useState(false);
    /** the accounts whose short address is in use */
    const [taken, setTaken] = useState<Record<string, boolean>>({});
    const [state, setState] = useState<State>('form');
    const [error, setError] = useState<Error>();
    const stop = useRef(new AbortController());
    const first = useRef<HTMLInputElement>(null);

    const fail = (problem: unknown) => {
        if (problem instanceof SignedOut || (problem instanceof GitHubError && problem.status === 401)) return onSignOut();
        setError(problem as Error);
    };
    useEffect(() => {
        document.title = 'Make a website';
        void (async () => {
            const { login } = await github.user();
            setMe(login);
            setChoice(login);
            setOrganizations(await github.organizations(login).catch(() => []));
        })().catch(fail);
        return () => stop.current.abort();
    }, []);
    useEffect(() => void (me && first.current?.focus()), [me]);

    const owner = choice === OTHER ? other.trim() : choice;
    const name = isShort ? homeOf(owner) : repoNameOf(title);
    const isTaken = Boolean(taken[owner]);
    useEffect(() => {
        if (!owner || owner in taken) return;
        const timer = setTimeout(() => {
            void exists(github, { owner, name: homeOf(owner) }).then((found) => {
                setTaken((taken) => ({ ...taken, [owner]: found }));
                if (found) setShort(false);
            }, () => {});
        }, choice === OTHER ? 500 : 0);
        return () => clearTimeout(timer);
    }, [owner]);

    async function goOn(tries?: number) {
        const made = await waitForFiles(github, { owner, name }, stop.current.signal, tries);
        if (stop.current.signal.aborted) return;
        if (!made) throw new Error(`GitHub is still copying the files. Open ${owner}/${name} on GitHub in a minute, and press the button there.`);
        await giveName(github, made.repo, made.snapshot, title.trim());
        location.replace(`${addressOf({ repo: `${owner}/${name}`, path: '' })}&new=1`);
    }

    async function make(event: Event) {
        event.preventDefault();
        setError(undefined);
        setState('making');
        try {
            await create(github, { owner, name });
            await goOn();
        } catch (problem) {
            if (problem instanceof CopyRefused) {
                setState('refused');
                // about half an hour to fill in GitHub's form
                void goOn(1200).catch(fail);
                return;
            }
            setState('form');
            fail(problem);
        }
    }

    if (!me) return <main class="new">{error ? <Mistake error={error} /> : <p role="status">Getting ready</p>}</main>;
    if (state === 'refused')
        return (
            <main class="new">
                <h1>One step on GitHub</h1>
                <p>GitHub wants you to make the copy yourself. Its form is filled in, so you only have to press <strong>Create repository</strong>.</p>
                <p role="status">Then come back here. The rest goes by itself.</p>
                {error && <Mistake error={error} />}
                <a class="button primary" href={formFor({ owner, name })} target="_blank" rel="noopener">Open GitHub's form</a>
            </main>
        );

    const busy = state === 'making';
    const long = addressOfSite({ owner: owner || 'your-name', name: repoNameOf(title) || 'your-website' });
    return (
        <main class="new">
            <h1>Make a website</h1>
            <p>You get a conference website with example speakers, talks and a schedule. Change all of it to yours afterwards.</p>
            <form onSubmit={(event) => void make(event)}>
                <div class="field">
                    <label class="label" for="new-title">What's it called?</label>
                    <input ref={first} id="new-title" type="text" value={title} disabled={busy} required placeholder="My conference" onInput={(event) => setTitle(event.currentTarget.value)} />
                </div>
                <div class="field">
                    <label class="label" for="new-owner">Who does it belong to?</label>
                    <select id="new-owner" value={choice} disabled={busy} onChange={(event) => setChoice(event.currentTarget.value)}>
                        <option value={me}>{me} (you)</option>
                        {organizations.map((login) => <option key={login} value={login}>{login}</option>)}
                        <option value={OTHER}>Another organization</option>
                    </select>
                    {choice === OTHER && (
                        <div class="other">
                            <label class="label" for="new-other">The organization's name on GitHub</label>
                            <input id="new-other" type="text" value={other} disabled={busy} required pattern="[A-Za-z0-9\-]+" onInput={(event) => setOther(event.currentTarget.value)} />
                            <p class="help">Don't have one? <a href="https://github.com/account/organizations/new" target="_blank" rel="noopener">Make one for free</a></p>
                        </div>
                    )}
                </div>
                <fieldset disabled={busy}>
                    <legend>Its address</legend>
                    <label class="check">
                        <input type="radio" name="address" checked={!isShort} onChange={() => setShort(false)} />
                        <span>{long}</span>
                    </label>
                    <label class="check">
                        <input type="radio" name="address" checked={isShort} disabled={isTaken} onChange={() => setShort(true)} />
                        <span>
                            {homeOf(owner || 'your-name')}
                            <small>{isTaken ? 'Already in use. An account has one of these.' : 'An account has one of these.'}</small>
                        </span>
                    </label>
                </fieldset>
                {error && <Mistake error={error} />}
                <button type="submit" class="primary" disabled={busy || !name || !owner}>{busy ? 'Making it' : 'Make it and put it online'}</button>
                <p class="fine">This makes a public repo in {owner || 'your account'}, and anybody can see the website.</p>
            </form>
        </main>
    );
}
