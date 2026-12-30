// The form for a new website. It copies the template, and the editor of the
// new repo puts it online. A new organization has to be made on GitHub itself:
// its API can't do that. The form leads there and carries on afterwards.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { currentToken, SignedOut } from './auth.ts';
import { CopyRefused, create, exists, formFor, giveName, homeOf, organizationNameOf, repoNameOf, waitForFiles } from './create.ts';
import { GitHub, GitHubError, NotAllowed } from './github.ts';
import { Mistake } from './mistake.tsx';
import { addressOfSite } from './publishing.ts';
import { CLIENT_ID } from './config.ts';
import { addressOf, backToThisTab, endGuide, openGuide } from './tabs.ts';

const github = new GitHub(currentToken);
const OTHER = ' other';
const FRESH = ' new';

type State =
    | 'form'
    | 'making'
    /** they're letting the app see all their organizations */
    | 'asking'
    /** they're making the organization on GitHub */
    | 'organization'
    /** the organization has to let the app in */
    | 'grant'
    /** they're copying the template on GitHub */
    | 'refused';

/** a later sign-in may show fewer organizations, so the form keeps the ones it saw */
async function allOrganizations(login: string, more: string[] = []): Promise<{ names: string[]; isAll: boolean }> {
    const { organizations = [] } = (await chrome.storage.local.get('organizations')) as { organizations?: string[] };
    const { names, isAll } = await github.organizations(login);
    const all = [...new Set([...names, ...organizations, ...more])].sort((a, b) => a.localeCompare(b));
    await chrome.storage.local.set({ organizations: all });
    return { names: all, isAll };
}

/** a moment, or until they come back to this tab */
const pause = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve) => {
        const done = () => {
            clearTimeout(timer);
            window.removeEventListener('focus', done);
            signal.removeEventListener('abort', done);
            resolve();
        };
        const timer = setTimeout(done, ms);
        window.addEventListener('focus', done);
        signal.addEventListener('abort', done);
    });

type Props = {
    onSignOut: () => void;
    /** the page for signing in again, to see more organizations */
    askAgain: (onDone: () => void, onBack: () => void) => ComponentChildren;
};

export function NewWebsite({ onSignOut, askAgain }: Props) {
    const [me, setMe] = useState('');
    const [organizations, setOrganizations] = useState<string[]>([]);
    const [choice, setChoice] = useState('');
    const [isAll, setAll] = useState(false);
    /** undefined until they change what the title suggests */
    const [fresh, setFresh] = useState<string>();
    const [isFreshTaken, setFreshTaken] = useState(false);
    const [title, setTitle] = useState('');
    const [isShort, setShort] = useState(false);
    /** the accounts whose short address is in use */
    const [taken, setTaken] = useState<Record<string, boolean>>({});
    const [state, setState] = useState<State>('form');
    const stateNow = useRef(state);
    stateNow.current = state;
    const [error, setError] = useState<Error>();
    const stop = useRef(new AbortController());
    const first = useRef<HTMLInputElement>(null);

    const fail = (problem: unknown) => {
        if (problem instanceof SignedOut || (problem instanceof GitHubError && problem.status === 401)) return onSignOut();
        setError(problem as Error);
    };
    async function listOrganizations(login: string) {
        const { names, isAll } = await allOrganizations(login);
        setOrganizations(names);
        setAll(isAll);
        return names;
    }
    useEffect(() => {
        document.title = 'Make a website';
        void (async () => {
            const { login } = await github.user();
            setMe(login);
            setChoice(login);
            await listOrganizations(login);
        })().catch(fail);
        return () => stop.current.abort();
    }, []);
    useEffect(() => void (me && first.current?.focus()), [me]);

    const isFresh = choice === FRESH;
    const isOther = choice === OTHER;
    const freshName = fresh ?? organizationNameOf(title);
    const owner = isFresh ? freshName : isOther ? '' : choice;
    const name = isShort ? homeOf(owner) : repoNameOf(title);
    const isTaken = !isFresh && Boolean(taken[owner]);
    useEffect(() => {
        if (!owner || isFresh || owner in taken) return;
        void exists(github, { owner, name: homeOf(owner) }).then((found) => {
            setTaken((taken) => ({ ...taken, [owner]: found }));
            if (found) setShort(false);
        }, () => {});
    }, [owner, isFresh]);
    useEffect(() => {
        setFreshTaken(false);
        if (!isFresh || !owner) return;
        let isOld = false;
        const timer = setTimeout(() => void github.account(owner).then((account) => !isOld && setFreshTaken(Boolean(account)), () => {}), 400);
        return () => {
            isOld = true;
            clearTimeout(timer);
        };
    }, [owner, isFresh]);

    // they may have let the app into one on GitHub
    useEffect(() => {
        if (!isOther) return;
        const look = () => void listOrganizations(me).then(chooseNew(organizations), () => {});
        window.addEventListener('focus', look);
        return () => window.removeEventListener('focus', look);
    }, [isOther, organizations]);
    const chooseNew = (before: string[]) => (now: string[]) => {
        const added = now.filter((name) => !before.includes(name));
        if (added.length) setChoice(added[0]!);
        // with more than one, they choose
        if (added.length > 1) setTimeout(() => document.getElementById('new-owner')?.focus());
    };

    /** wait for the organization's yes as often as it takes */
    async function withAccess<T>(signal: AbortSignal, action: () => Promise<T>): Promise<T> {
        for (;;) {
            try {
                const done = await action();
                if (!signal.aborted) carryOn();
                return done;
            } catch (problem) {
                if (!(problem instanceof NotAllowed) || signal.aborted) throw problem;
                setState('grant');
                await pause(8000, signal);
                if (signal.aborted) throw problem;
            }
        }
    }

    async function waitForOrganization(signal: AbortSignal) {
        if (await github.account(owner)) throw new Error(`Somebody already uses the name ${owner} on GitHub. Choose another one.`);
        setState('organization');
        await openOrganizationForm();
        while (!signal.aborted) {
            await pause(4000, signal);
            // one lost answer is no reason to stop
            const account = signal.aborted ? undefined : await github.account(owner).catch(() => undefined);
            if (account === 'Organization') break;
        }
        if (!signal.aborted) carryOn();
    }
    const openOrganizationForm = () => openGuide({ kind: 'organization', owner }, 'https://github.com/account/organizations/new?plan=free');

    /** whatever they had to do on GitHub is done */
    function carryOn() {
        if (stateNow.current === 'making') return;
        setState('making');
        void endGuide();
        void backToThisTab().catch(() => {});
    }

    async function copy(signal: AbortSignal): Promise<number | undefined> {
        try {
            await withAccess(signal, () => create(github, { owner, name }));
        } catch (problem) {
            if (!(problem instanceof CopyRefused) || signal.aborted) throw problem;
            setState('refused');
            // about half an hour to fill in GitHub's form
            return 1200;
        }
    }

    async function make(event: Event) {
        event.preventDefault();
        setError(undefined);
        setState('making');
        const { signal } = (stop.current = new AbortController());
        try {
            if (isFresh && (await github.account(owner)) !== 'Organization') await waitForOrganization(signal);
            if (signal.aborted) return;
            const tries = await copy(signal);
            const made = await waitForFiles(github, { owner, name }, signal, tries);
            if (signal.aborted) return;
            carryOn();
            if (!made) throw new Error(`GitHub is still copying the files. Open ${owner}/${name} on GitHub in a minute, and press the button there.`);
            await withAccess(signal, () => giveName(github, made.repo, made.snapshot, title.trim()));
            if (isFresh) await allOrganizations(me, [owner]);
            if (!signal.aborted) location.replace(`${addressOf({ repo: `${owner}/${name}`, path: '' })}&new=1`);
        } catch (problem) {
            if (signal.aborted) return;
            setState('form');
            fail(problem);
        }
    }
    const goBack = () => {
        stop.current.abort();
        void endGuide();
        setState('form');
    };

    if (!me) return <main class="new">{error ? <Mistake error={error} /> : <p role="status">Getting ready</p>}</main>;
    if (state === 'asking')
        return askAgain(
            () => {
                setState('form');
                void listOrganizations(me).then(chooseNew(organizations), fail);
            },
            () => setState('form')
        );
    if (state === 'organization')
        return (
            <OnGitHub title="Make the organization on GitHub" onBack={goBack}>
                <p>GitHub's form is open in a new tab, with <strong>{owner}</strong> filled in. CDCM points at what's next, one step at a time.</p>
                <p role="status">As soon as it exists, the website gets made in it.</p>
                <button type="button" onClick={() => void openOrganizationForm()}>Open the form again</button>
            </OnGitHub>
        );
    if (state === 'grant')
        return (
            <OnGitHub title={`Let CDCM into ${owner}`} onBack={goBack}>
                <p>GitHub keeps apps out of an organization until an owner lets them in. On the access page, press <strong>Grant</strong> next to <strong>{owner}</strong>.</p>
                <p role="status">Then come back here. The rest goes by itself.</p>
                <button type="button" class="primary" onClick={() => void openGuide({ kind: 'grant', owner }, `https://github.com/settings/connections/applications/${CLIENT_ID}`)}>Open the access page</button>
            </OnGitHub>
        );
    if (state === 'refused')
        return (
            <OnGitHub title="One step on GitHub" onBack={goBack}>
                <p>GitHub wants you to make the copy yourself. Its form is filled in, so you only have to press <strong>Create repository</strong>.</p>
                <p role="status">Then come back here. The rest goes by itself.</p>
                <button type="button" class="primary" onClick={() => void openGuide({ kind: 'copy', owner, name }, formFor({ owner, name }))}>Open GitHub's form</button>
            </OnGitHub>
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
                    <select id="new-owner" value={choice} disabled={busy} onChange={(event) => {
                        setChoice(event.currentTarget.value);
                        // a new organization is made for this website, so it gets the short address
                        setShort(event.currentTarget.value === FRESH);
                    }}>
                        <option value={me}>{me} (you)</option>
                        {organizations.map((login) => <option key={login} value={login}>{login}</option>)}
                        <option value={OTHER}>Another organization</option>
                        <option value={FRESH}>A new organization</option>
                    </select>
                    {isOther && (
                        <div class="other">
                            {isAll ? (
                                <>
                                    <p>Your organization isn't in the list? Then it keeps apps out. On the access page, press <strong>Grant</strong> next to it and come back here.</p>
                                    <a href={`https://github.com/settings/connections/applications/${CLIENT_ID}`} target="_blank" rel="noopener">Open the access page</a>
                                </>
                            ) : (
                                <>
                                    <p>GitHub keeps some of your organizations to itself until you say CDCM may see them. You only do this once.</p>
                                    <button type="button" onClick={() => setState('asking')}>Show all my organizations</button>
                                </>
                            )}
                        </div>
                    )}
                    {isFresh && (
                        <div class="other">
                            <label class="label" for="new-fresh">A name for the organization</label>
                            <input id="new-fresh" type="text" value={freshName} disabled={busy} required maxLength={39} pattern="[A-Za-z0-9]+(-[A-Za-z0-9]+)*" onInput={(event) => setFresh(event.currentTarget.value)} />
                            {isFreshTaken ? (
                                <p class="mistake" role="alert">Somebody already uses this name on GitHub.</p>
                            ) : (
                                <p class="help">Letters, numbers and hyphens. It's free, and you make it on GitHub in the next step.</p>
                            )}
                        </div>
                    )}
                </div>
                {!isOther && <fieldset disabled={busy}>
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
                </fieldset>}
                {error && <Mistake error={error} />}
                {!isOther && <>
                <button type="submit" class="primary" disabled={busy || !name || !owner || (isFresh && isFreshTaken)}>{busy ? 'Making it' : 'Make it and put it online'}</button>
                <p class="fine">This makes a public repo in {owner || 'your account'}, and anybody can see the website.</p>
                </>}
            </form>
        </main>
    );
}

/** something only GitHub's own pages can do */
const OnGitHub = ({ title, onBack, children }: { title: string; onBack: () => void; children: ComponentChildren }) => (
    <main class="new">
        <h1>{title}</h1>
        {children}
        <p class="after"><button type="button" class="link" onClick={onBack}>Go back to the form</button></p>
    </main>
);
