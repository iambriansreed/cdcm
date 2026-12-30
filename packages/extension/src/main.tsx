// The tooltip on GitHub's page, and the editor in its own tab: signing in, the list of content, the forms, and saving.
import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { DataFile, Item, Problem } from '@iambriansreed/cdcm-core';
import { Mistake } from './mistake.tsx';
import { askForCode, currentToken, isSignedIn, SignedOut, signOut, waitForSignIn, type Code } from './auth.ts';
import { filtersOf, groupsOf } from './sift.ts';
import { BulkBar, CsvPage } from './bulk.tsx';
import { CodePage, DESIGN, DesignPage } from './design.tsx';
import { Preview } from './preview.tsx';
import { pageFor } from './render.ts';
import { FormPage, FormsPage } from './forms.tsx';
import { AddressPage } from './address.tsx';
import { Home } from './home.tsx';
import { NewWebsite } from './new.tsx';
import { FieldInput, Group, readableProblem, Thumbnail, type Context } from './fields.tsx';
import { GitHub, GitHubError, type Saved, type Snapshot, type Repo } from './github.ts';
import { codeName, humanize, isCode, labelOf, Model, nameOf, websitesIn, type Draft } from './model.ts';
import { addressOfSite, buildNow, follow, isOver, progressOf, Refused, turnOn, type Progress } from './publishing.ts';
import * as store from './store.ts';
import { addressOf, backToThisTab, closeTab, endGuide, forgetCode, gitHubTab, IS_WEBSITE, onGo, openEditor, openGitHub, openGuide } from './tabs.ts';
import type { Values } from './write.ts';

const params = new URLSearchParams(location.search);
const [owner = '', name = ''] = (params.get('repo') ?? '').split('/');
const startPath = params.get('path') ?? '';

const repoName = params.get('repo') ?? '';

/** the same page is the tooltip on GitHub, and the editor in a tab */
const isTooltip = window.parent !== window;
const tell = (message: { cdcm: 'close' } | { cdcm: 'show'; height: number }) => window.parent.postMessage(message, 'https://github.com');
const close = () => tell({ cdcm: 'close' });

const storage = {
    load: (key: string) => store.load<Draft>(key),
    save: async (key: string, draft: Draft | undefined) =>
        draft ? store.save(key, draft) : store.forget(key),
};

const isSignOut = (error: unknown) =>
    error instanceof SignedOut || (error instanceof GitHubError && error.status === 401);

function App() {
    const [signedIn, setSignedIn] = useState<boolean>();
    useEffect(() => void isSignedIn().then(setSignedIn), []);
    if (signedIn === undefined) return null;
    if (!signedIn) return <SignInPage onDone={() => setSignedIn(true)} />;
    const leave = () => void signOut().then(() => setSignedIn(false));
    if (!owner && IS_WEBSITE && !params.has('new')) return <Home onSignOut={leave} />;
    if (!owner) return <NewWebsite onSignOut={leave} />;
    return <Loader onSignOut={leave} />;
}

// ---------- the tooltip ----------

function Tooltip() {
    const [signedIn, setSignedIn] = useState<boolean>();
    const edit = async (tab?: number) => {
        await openEditor({ repo: repoName, path: startPath }, tab);
        close();
    };
    useEffect(() => {
        void isSignedIn().then((signedIn) => {
            // they pressed the button, so there's nothing left to ask
            if (signedIn && params.has('edit')) void edit();
            else setSignedIn(signedIn);
        });
    }, []);
    if (signedIn === undefined) return null;
    // GitHub's tab has done its work, so the editor opens there
    if (!signedIn) return <SignInPage onDone={(tab) => void edit(tab)} />;
    return (
        <Notice>
            <h1>Skip the code</h1>
            <p>You can change this page by filling in a form.</p>
            <button type="button" class="primary" onClick={() => void edit()}>Edit this page</button>
        </Notice>
    );
}

// ---------- signing in ----------

/** a few words and a button, in the tooltip or in the middle of the tab */
function Notice({ children }: { children: preact.ComponentChildren }) {
    const box = useRef<HTMLElement>(null);
    useEffect(() => {
        if (!isTooltip) return;
        const main = box.current!;
        // two more for the line around it
        const watch = new ResizeObserver(() => tell({ cdcm: 'show', height: main.offsetHeight + 2 }));
        watch.observe(main);
        return () => watch.disconnect();
    }, []);
    return (
        <main class={isTooltip ? 'tooltip' : 'notice'} ref={box}>
            {isTooltip && (
                <button type="button" class="tool leave" aria-label="Close" title="Close" onClick={close}>
                    <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>
                </button>
            )}
            <div>{children}</div>
        </main>
    );
}

/** `onDone` gets GitHub's tab, if it's still there */
function SignInPage({ onDone }: { onDone: (tab?: number) => void }) {
    const [code, setCode] = useState<Code>();
    const [error, setError] = useState('');
    const stop = useRef<AbortController>(null);
    const tab = useRef<number | undefined>(undefined);
    useEffect(() => {
        const leave = () => {
            stop.current?.abort();
            void forgetCode();
        };
        window.addEventListener('pagehide', leave);
        return () => {
            window.removeEventListener('pagehide', leave);
            leave();
        };
    }, []);

    async function start() {
        setError('');
        stop.current?.abort();
        const control = (stop.current = new AbortController());
        try {
            const code = await askForCode();
            if (control.signal.aborted) return;
            setCode(code);
            // a website opens it from the button that copies the code
            if (!IS_WEBSITE) tab.current = await openGitHub(code);
            await waitForSignIn(code, control.signal);
            const done = await gitHubTab(tab.current);
            // from the editor's own tab, closing GitHub's leads back here
            if (!isTooltip && done !== undefined) await closeTab(done);
            onDone(done);
        } catch (problem) {
            if (control.signal.aborted) return;
            void forgetCode();
            setCode(undefined);
            setError((problem as Error).message);
        }
    }

    return (
        <Notice>
            {code ? (
                <>
                    <h1>Finish on GitHub</h1>
                    <p>{IS_WEBSITE ? 'GitHub asks for this code. Copy it, and paste it there.' : 'GitHub is open in a new tab. It asks for this code, which is there for you to copy too.'}</p>
                    <p class="signin-code">{code.user}</p>
                    <p role="status">When GitHub says yes, the editor opens by itself.</p>
                    {IS_WEBSITE ? (
                        <button type="button" class="primary" onClick={() => void navigator.clipboard.writeText(code.user).catch(() => {}).then(() => openGitHub(code))}>Copy it and open GitHub</button>
                    ) : (
                        <button type="button" onClick={() => void openGitHub(code).then((id) => (tab.current = id))}>Open GitHub again</button>
                    )}
                </>
            ) : (
                <>
                    <h1>{owner ? `Edit ${name}` : IS_WEBSITE && !params.has('new') ? 'Edit your websites' : 'Make a website'}</h1>
                    <p>
                        {owner
                            ? 'Connect the editor to your GitHub account once. Then you can fix a page and send it in without touching any code.'
                            : 'Your website lives in your GitHub account. Connect it once, and the rest happens here.'}
                    </p>
                    <button type="button" class="primary" onClick={() => void start()}>Connect to GitHub</button>
                    <p class="fine">It can change public repos you have access to, and only does when you say so. It can't see private ones. It can see which organizations you're in, so you can pick one for a new website. Your sign-in and unsent changes stay in this browser and go only to GitHub. <a href="https://cdcm.iambrian.com/privacy/" target="_blank" rel="noopener">Privacy policy</a></p>
                </>
            )}
            {error && <p class="mistake" role="alert">{error}</p>}
        </Notice>
    );
}

// ---------- opening the website ----------

type Opened = { repo: Repo; snapshot: Snapshot; github: GitHub; folders: string[] };

function Loader({ onSignOut }: { onSignOut: () => void }) {
    const [opened, setOpened] = useState<Opened>();
    const [model, setModel] = useState<Model>();
    const [error, setError] = useState('');

    async function openFolder({ github, repo, snapshot }: Opened, folder: string) {
        const next = new Model(github, repo, snapshot, folder, storage);
        await next.open();
        setModel(next);
    }

    async function load() {
        setError('');
        try {
            const github = new GitHub(currentToken);
            const repo = await github.repo(owner, name);
            const snapshot = await github.snapshot(repo);
            const folders = websitesIn(snapshot);
            const next = { repo, snapshot, github, folders };
            setOpened(next);
            const here = folders.filter((folder) => folder && startPath.startsWith(`${folder}/`)).at(-1);
            const folder = here ?? (folders.includes('') ? '' : folders.length === 1 ? folders[0] : undefined);
            if (folder !== undefined) await openFolder(next, folder);
        } catch (problem) {
            if (isSignOut(problem)) onSignOut();
            else if (problem instanceof GitHubError && problem.status === 404)
                setError("The editor can't open this repo. It may be private, or your account may not have access.");
            else setError((problem as Error).message);
        }
    }
    useEffect(() => void load(), []);

    if (error)
        return (
            <Notice>
                <h1>This website didn't open</h1>
                <p>{error}</p>
                <button type="button" class="primary" onClick={() => void load()}>Try again</button>
            </Notice>
        );
    if (model) return <Editor model={model} onSignOut={onSignOut} />;
    if (opened?.folders.length === 0)
        return (
            <Notice>
                <h1>This isn't a CDCM website</h1>
                <p>The editor works on websites made with CDCM. <a href="https://cdcm.iambrian.com/start/" target="_blank" rel="noopener">Make one</a></p>
            </Notice>
        );
    if (opened && opened.folders.length > 1)
        return (
            <Notice>
                <h1>Which website?</h1>
                <p>This repo has more than one.</p>
                {opened.folders.map((folder) => (
                    <button type="button" class="choice" key={folder} onClick={() => void openFolder(opened, folder).catch((problem) => setError(problem.message))}>{folder}</button>
                ))}
            </Notice>
        );
    return <Notice><p role="status">Opening the website</p></Notice>;
}

// ---------- the editor ----------

type Place =
    | { at: 'list'; type: string }
    | { at: 'csv'; type: string }
    | { at: 'item'; path: string }
    | { at: 'data'; path: string }
    | { at: 'design' }
    | { at: 'code'; path: string; /** the item the preview shows */ show?: string }
    | { at: 'forms' }
    | { at: 'form'; path: string }
    | { at: 'save' }
    | { at: 'publishing' }
    | { at: 'online' }
    | { at: 'address' };

function findStart(model: Model, from = startPath): Place {
    const path = model.folder ? from.slice(model.folder.length + 1) : from;
    const item = model.site.items.find((item) => item.path === path || path.startsWith(`${item.path}/`));
    if (item) return { at: 'item', path: item.path };
    if (model.canEditForms && path === DESIGN) return { at: 'design' };
    if (model.canEditForms && model.forms.some((form) => form.path === path)) return { at: 'form', path };
    if (model.site.data.some((file) => file.path === path && file.field)) return { at: 'data', path };
    const type = model.site.types.find(({ name }) => name === path.split('/')[0]) ?? typesOf(model)[0];
    return { at: 'list', type: type?.name ?? '' };
}

/** pages first, then the rest by name */
const typesOf = (model: Model) =>
    [...model.site.types].sort((a, b) => Number(b.name === 'pages') - Number(a.name === 'pages'));

const dataName = (file: DataFile) => (file.path === '_data/site.json' ? 'Site settings' : (file.field?.label ?? humanize(file.name)));

function Editor({ model, onSignOut }: { model: Model; onSignOut: () => void }) {
    const [place, setPlace] = useState<Place>(() =>
        // a new website goes on to its address right away. They saw it in the form
        params.has('new') && !model.repo.isOnline ? { at: 'online' } : findStart(model)
    );
    const [version, setVersion] = useState(0);
    const refresh = () => setVersion((version) => version + 1);
    const waiting = useRef<{ timer: number; run: () => Promise<void> }>(null);
    const main = useRef<HTMLElement>(null);
    const publishing = usePublishing(model);
    const goHome = () => go({ at: 'list', type: typesOf(model)[0]?.name ?? '' });

    /** keep what was typed a moment after the last key, or right away when they leave */
    const flush = async () => {
        const last = waiting.current;
        if (!last) return;
        clearTimeout(last.timer);
        waiting.current = null;
        await last.run();
        refresh();
    };
    const later = (run: () => Promise<void>) => {
        if (waiting.current) clearTimeout(waiting.current.timer);
        waiting.current = { run, timer: window.setTimeout(() => void flush(), 250) };
    };
    const go = async (next: Place) => {
        await flush();
        setPlace(next);
        main.current?.scrollTo(0, 0);
    };
    useEffect(() => {
        const leave = () => void flush();
        window.addEventListener('blur', leave);
        window.addEventListener('pagehide', leave);
        return () => {
            window.removeEventListener('blur', leave);
            window.removeEventListener('pagehide', leave);
        };
    }, []);

    const title = (model.site.data.find((file) => file.path === '_data/site.json')?.value as Values | undefined)?.title;
    const inFolder = 'type' in place ? place.type : 'path' in place ? place.path : '';
    const here = [model.folder, inFolder].filter(Boolean).join('/');
    // so reloading the tab leads to the same place
    useEffect(() => {
        if (!('path' in place || 'type' in place)) return;
        history.replaceState(null, '', addressOf({ repo: repoName, path: here }));
    }, [here]);
    useEffect(() => {
        document.title = `Edit ${title ?? model.repo.name}`;
        return onGo(({ repo, path }) => {
            if (repo === repoName && path) void go(findStart(model, path));
        });
    }, []);

    // it moves when they give it a domain
    const [site, setSite] = useState('');
    const { isOnline } = model.repo;
    useEffect(() => {
        if (!isOnline) return;
        const show = (url: string) => setSite(url.replace(/\/?$/, '/'));
        void model.github.website(model.repo).then(({ url }) => show(url), () => show(`https://${addressOfSite(model.repo)}`));
    }, [isOnline, publishing.now?.since]);

    const { edits, canEditForms } = model;
    const settings = model.site.data.filter((file) => file.field && file.path !== DESIGN);

    // on a small window the two would only get in each other's way
    const [isLooking, setLooking] = useState(() => (localStorage.getItem('preview') ?? (window.innerWidth >= 1200 ? 'on' : 'off')) === 'on');
    const look = (next: boolean) => {
        setLooking(next);
        localStorage.setItem('preview', next ? 'on' : 'off');
    };
    const typeOf = (layout: string) => model.site.types.find((type) => type.layout === layout)?.name;
    const example = (layout: string) => {
        const type = typeOf(layout);
        return type === 'pages' ? undefined : model.site.items.filter((item) => item.type === type).sort((a, b) => nameOf(a).localeCompare(nameOf(b)))[0]?.path;
    };
    const page =
        place.at === 'item' ? pageFor(model, { item: place.path })
        : place.at === 'data' || place.at === 'design' ? '/'
        : place.at === 'form' ? pageFor(model, { item: example(place.path) })
        : place.at === 'code' ? pageFor(model, { item: place.show ?? example(place.path), type: place.path.match(/^([^_/]+)\/index\.html$/)?.[1] })
        : undefined;
    const isAt = (at: Place['at'], key: string) =>
        (at === 'data' && place.at === 'data' && place.path === key) ||
        (at === 'list' && (((place.at === 'list' || place.at === 'csv') && place.type === key) || (place.at === 'item' && place.path.startsWith(`${key}/`))));

    return (
        <div class={page && isLooking ? 'app looking' : 'app'}>
            <header>
                <span class="mark" aria-hidden="true">+</span>
                <strong>{String(title ?? model.repo.name)}</strong>
                <span class="space" />
                {publishing.now && place.at !== 'publishing' && <PublishingBadge now={publishing.now} onOpen={() => void go({ at: 'publishing' })} />}
                <button type="button" class={edits.length ? 'primary' : ''} disabled={!edits.length} onClick={() => void go({ at: 'save' })}>
                    {edits.length ? `Save ${edits.length === 1 ? '1 change' : `${edits.length} changes`}` : 'No changes yet'}
                </button>
                {page && <button type="button" class="toggle" aria-pressed={isLooking} onClick={() => look(!isLooking)}>Preview</button>}
                {site && (
                    <a class="button plain" href={site + model.pathOnSite(place.at === 'item' ? { item: place.path } : place.at === 'list' ? { type: place.type } : undefined)} target="_blank" rel="noopener" title="Opens the published website in a new tab">View site</a>
                )}
                <a class="tool github" href={`https://github.com/${repoName}`} target="_blank" rel="noopener" aria-label="See the repo on GitHub" title="See the repo on GitHub">
                    <svg width="22" height="22" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" /></svg>
                </a>
            </header>
            <nav aria-label="Content">
                {typesOf(model).map(({ name }) => (
                    <button type="button" key={name} aria-current={isAt('list', name)} onClick={() => void go({ at: 'list', type: name })}>
                        {humanize(name)}
                        <span class="number">{model.site.items.filter((item) => item.type === name).length}</span>
                    </button>
                ))}
                {settings.length > 0 && <hr />}
                {settings.map((file) => (
                    <button type="button" key={file.path} aria-current={isAt('data', file.path)} onClick={() => void go({ at: 'data', path: file.path })}>
                        {dataName(file)}
                    </button>
                ))}
                {(canEditForms || (model.repo.canManage && model.repo.isOnline)) && <hr />}
                {canEditForms && <button type="button" aria-current={place.at === 'design' || place.at === 'code'} onClick={() => void go({ at: 'design' })}>Design</button>}
                {canEditForms && <button type="button" aria-current={place.at === 'forms' || place.at === 'form'} onClick={() => void go({ at: 'forms' })}>Forms</button>}
                {model.repo.canManage && model.repo.isOnline && (
                    <button type="button" aria-current={place.at === 'address'} onClick={() => void go({ at: 'address' })}>Web address</button>
                )}
                <span class="space" />
                <button type="button" class="quiet" onClick={() => void flush().then(onSignOut)}>Sign out</button>
            </nav>
            <main ref={main}>
                {model.dropped > 0 && (
                    <p class="note" role="status">
                        Some changes you hadn't saved were let go, because somebody else changed the same thing first.
                    </p>
                )}
                {model.repo.archived && <p class="note">This website is archived, so changes can't be saved.</p>}
                {place.at === 'list' && !model.repo.isOnline && model.repo.canManage && model.publishes && (
                    <div class="note offer">
                        <p>This website isn't online yet. It'll be at <strong>{addressOfSite(model.repo)}</strong>, where anybody can see it.</p>
                        <button type="button" class="primary" onClick={() => void go({ at: 'online' })}>Put it online</button>
                    </div>
                )}
                {place.at === 'list' && <List key={place.type} model={model} type={place.type} go={go} refresh={refresh} />}
                {place.at === 'csv' && <CsvPage key={place.type} model={model} type={place.type} refresh={refresh} onBack={() => void go({ at: 'list', type: place.type })} onDone={() => void go({ at: 'list', type: place.type })} />}
                {place.at === 'item' && <ItemPage key={place.path} model={model} path={place.path} go={go} later={later} flush={flush} refresh={refresh} />}
                {place.at === 'data' && <DataPage key={place.path} model={model} path={place.path} later={later} refresh={refresh} />}
                {place.at === 'forms' && <FormsPage model={model} onOpen={(path) => void go({ at: 'form', path })} />}
                {place.at === 'form' && <FormPage key={place.path} model={model} path={place.path} later={later} flush={flush} refresh={refresh} onBack={() => void go({ at: 'forms' })} onCode={(path) => void go({ at: 'code', path })} />}
                {place.at === 'design' && <DesignPage model={model} later={later} refresh={refresh} onCode={(path) => void go({ at: 'code', path })} />}
                {place.at === 'code' && <CodePage key={place.path} model={model} path={place.path} show={place.show ?? example(place.path) ?? 'pages/index.md'} later={later} flush={flush} refresh={refresh} onShow={(show) => setPlace({ ...place, show })} onBack={() => void go({ at: 'design' })} />}
                {place.at === 'save' && <SavePage model={model} go={go} refresh={refresh} onSignOut={onSignOut} onPublish={(commit, url) => publishing.start({ commit, url })} />}
                {place.at === 'online' && (
                    <OnlinePage
                        model={model}
                        onStart={(start) => {
                            publishing.start({ ...start, isFirst: true, url: `https://github.com/${repoName}/actions` });
                            void go({ at: 'publishing' });
                        }}
                    />
                )}
                {place.at === 'address' && <AddressPage model={model} onBuild={(start) => publishing.start({ ...start, url: `https://github.com/${repoName}/actions` })} />}
                {place.at === 'publishing' && publishing.now && (
                    <PublishingPage
                        model={model}
                        onTurnOn={() => void go({ at: 'online' })}
                        onAddress={() => void go({ at: 'address' })}
                        now={publishing.now}
                        onDone={() => {
                            // once they've seen how it ended, the header can let go of it
                            if (isOver(publishing.now!.progress)) publishing.forget();
                            void goHome();
                        }}
                    />
                )}
            </main>
            {page && isLooking && <Preview model={model} page={page} place={'path' in place ? `${place.at} ${place.path}` : place.at} version={version} onEdit={(at) => void go(at.item ? { at: 'item', path: at.item } : { at: 'list', type: at.type! })} />}
        </div>
    );
}

// ---------- publishing ----------

type Publishing = { commit: string; after?: number; /** the first time, so there's no change to talk about */ isFirst?: boolean; since: number; url: string; progress: Progress };

/** follows the last change they published, also after the tab is loaded again */
function usePublishing(model: Model) {
    const key = `publishing ${repoName}`;
    const [now, setNow] = useState<Publishing | undefined>(() => JSON.parse(sessionStorage.getItem(key) ?? 'null') ?? undefined);
    useEffect(() => {
        if (now) sessionStorage.setItem(key, JSON.stringify(now));
        else sessionStorage.removeItem(key);
    }, [now]);
    useEffect(() => {
        if (!now || isOver(now.progress)) return;
        const control = new AbortController();
        const show = (progress: Progress) => setNow((now) => now && { ...now, progress });
        void follow(() => progressOf(model.github, model.repo, now.commit, now.after), show, control.signal, now.since);
        return () => control.abort();
    }, [now?.commit, now?.since]);
    return {
        now,
        start: (start: Omit<Publishing, 'since' | 'progress'>) => setNow({ ...start, since: Date.now(), progress: { stage: 'waiting' } }),
        forget: () => setNow(undefined),
    };
}

const Busy = () => <span class="busy" aria-hidden="true" />;

/** in the header, while they carry on with something else */
function PublishingBadge({ now, onOpen }: { now: Publishing; onOpen: () => void }) {
    const { stage } = now.progress;
    const words = { live: 'Live', failed: 'Not published', replaced: 'Newer change', off: 'Not published', unknown: 'Published' }[stage as string] ?? 'Publishing';
    return (
        <button type="button" class={`state ${stage === 'failed' || stage === 'off' ? 'bad' : ''}`} onClick={onOpen}>
            {!isOver(now.progress) && <Busy />}
            {words}
        </button>
    );
}

const STEPS = [
    ['waiting', 'Saved on GitHub'],
    ['building', 'Building the website'],
    ['uploading', 'Putting it online'],
] as const;

const LIVE_FIRST: [title: string, text: string] = ['Your website is online', 'From now on, every change you publish goes online by itself.'];

const ENDS: Partial<Record<Progress['stage'], [title: string, text: string]>> = {
    live: ["It's live", 'Anybody who visits the website sees your change. If you still see the old version, reload the page.'],
    failed: ["The website couldn't be built", "Your change is saved on GitHub, but the website still shows the old version. GitHub's page about the build says what went wrong."],
    replaced: ['A newer change took over', 'Somebody published after you. Their version has your change in it too.'],
    off: ["The website isn't turned on yet", 'Your change is saved and it builds. An owner has to turn on Pages in the settings of the repo before anybody can see it.'],
    unknown: ['Your change is saved', 'This takes longer than it should. GitHub can tell you how far it is.'],
};

function PublishingPage({ model, now, onDone, onTurnOn, onAddress }: { model: Model; now: Publishing; onDone: () => void; onTurnOn: () => void; onAddress: () => void }) {
    const { stage, run, site } = now.progress;
    const top = useRef<HTMLHeadingElement>(null);
    useEffect(() => top.current?.focus(), []);
    const at = stage === 'live' ? STEPS.length : STEPS.findIndex(([name]) => name === stage);
    const end = stage === 'live' && now.isFirst ? LIVE_FIRST : ENDS[stage];
    const { repo } = model;
    return (
        <div class="done">
            <h1 ref={top} tabIndex={-1}>{end?.[0] ?? (now.isFirst ? 'Putting it online' : 'Publishing')}</h1>
            {at >= 0 && (
                <ol class="steps">
                    {STEPS.map(([name, words], i) => {
                        // the first step is done by the time they see this
                        const state = i < at || i === 0 ? 'ready' : i === Math.max(at, 1) ? 'now' : 'later';
                        return (
                            <li key={name} class={state} aria-current={state === 'now' ? 'step' : undefined}>
                                {state === 'ready' ? <span class="tick" aria-hidden="true">✓</span> : state === 'now' ? <Busy /> : <span class="dot" aria-hidden="true" />}
                                {i === 0 && now.isFirst ? 'Turned on publishing' : words}
                                {state === 'ready' && <span class="hidden">, done</span>}
                            </li>
                        );
                    })}
                </ol>
            )}
            <p role="status">{end?.[1] ?? 'This usually takes about a minute. You can keep editing, and the top of the page tells you when it\'s live.'}</p>
            <div class="row">
                {stage === 'off' && repo.canManage && <button type="button" class="primary" onClick={onTurnOn}>Put it online</button>}
                {stage === 'live' && <a class="button primary" href={site ?? `https://${addressOfSite(repo)}`} target="_blank" rel="noopener">See the website</a>}
                <button type="button" onClick={onDone}>Keep editing</button>
                {stage === 'live' && now.isFirst && repo.canManage && <button type="button" onClick={onAddress}>Use your own domain</button>}
                <a href={run ?? now.url} target="_blank" rel="noopener">See it on GitHub</a>
            </div>
        </div>
    );
}

/** turning on the website the first time */
function OnlinePage({ model, onStart }: { model: Model; onStart: (start: { commit: string; after: number }) => void }) {
    const { github, repo } = model;
    const [refused, setRefused] = useState(false);
    const [error, setError] = useState<Error>();
    const [round, setRound] = useState(0);
    const top = useRef<HTMLHeadingElement>(null);
    useEffect(() => top.current?.focus(), [refused]);

    async function build() {
        setError(undefined);
        try {
            const start = await buildNow(github, repo);
            repo.isOnline = true;
            onStart(start);
        } catch (problem) {
            setError(problem as Error);
        }
    }
    useEffect(() => {
        setError(undefined);
        void turnOn(github, repo).then(build, (problem) => {
            if (problem instanceof Refused) setRefused(true);
            else setError(problem);
        });
    }, [round]);
    // they're turning it on in GitHub's settings. Carry on as soon as it's done
    useEffect(() => {
        if (!refused) return;
        const timer = setInterval(async () => {
            const now = await github.repo(repo.owner, repo.name).catch(() => undefined);
            if (!now?.isOnline) return;
            clearInterval(timer);
            void backToThisTab().catch(() => {});
            void build();
        }, 3000);
        return () => {
            clearInterval(timer);
            void endGuide();
        };
    }, [refused]);

    if (refused)
        return (
            <div class="done">
                <h1 ref={top} tabIndex={-1}>One step on GitHub</h1>
                <p>GitHub wants you to turn this on yourself. It takes two clicks, and CDCM points at both of them: the menu under <strong>Source</strong>, and <strong>GitHub Actions</strong> in it.</p>
                <p role="status">Then come back here. The rest goes by itself.</p>
                {error && <Mistake error={error} />}
                <div class="row">
                    <button type="button" class="primary" onClick={() => void openGuide({ kind: 'pages', owner: repo.owner, name: repo.name }, `https://github.com/${repo.owner}/${repo.name}/settings/pages`)}>Open the settings</button>
                    <button type="button" onClick={() => void build()}>I've done it</button>
                </div>
            </div>
        );
    return (
        <div class="done">
            <h1 ref={top} tabIndex={-1}>Putting it online</h1>
            {error ? (
                <>
                    <Mistake error={error} />
                    <button type="button" onClick={() => setRound(round + 1)}>Try again</button>
                </>
            ) : (
                <p role="status">Turning on publishing</p>
            )}
        </div>
    );
}

type Go = (place: Place) => Promise<void>;

function List({ model, type, go, refresh }: { model: Model; type: string; go: Go; refresh: () => void }) {
    const [search, setSearch] = useState('');
    const [show, setShow] = useState('');
    const [adding, setAdding] = useState<string>();
    /** the ones they checked */
    const [picked, setPicked] = useState(new Set<string>());
    const lastPicked = useRef(0);
    const found = model.site.types.find(({ name }) => name === type);
    if (!found) return <p>There's nothing to edit here yet.</p>;

    const picture = Object.entries(found.fields).find(([, field]) => field.type === 'image')?.[0];
    const states = new Map(model.edits.map((edit) => [edit.path, edit.what]));
    const filters = filtersOf(model.site, type, states);
    const filter = filters.find(({ key }) => key === show);
    // or it would come back by itself after the next change
    if (show && !filter) setShow('');
    const items = model.site.items
        .filter((item) => item.type === type && (!filter || filter.fits(item)) && nameOf(item).toLowerCase().includes(search.toLowerCase()))
        .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    const count = model.site.items.filter((item) => item.type === type).length;

    /** with shift, everything between the last one and this one too */
    function pick(index: number, isShift: boolean) {
        const isOn = !picked.has(items[index]!.path);
        const [from, to] = isShift ? [Math.min(index, lastPicked.current), Math.max(index, lastPicked.current)] : [index, index];
        const next = new Set(picked);
        for (const { path } of items.slice(from, to + 1)) isOn ? next.add(path) : next.delete(path);
        lastPicked.current = index;
        setPicked(next);
    }
    // a search can hide some of them. Those stay out of it
    const chosen = items.filter(({ path }) => picked.has(path));

    async function add(event: Event) {
        event.preventDefault();
        if (!adding?.trim()) return;
        const path = await model.addItem(type, adding.trim());
        refresh();
        await go({ at: 'item', path });
    }

    return (
        <>
            <div class="heading">
                <h1>{humanize(type)}</h1>
                {adding === undefined && (
                    <div class="row">
                        <button type="button" class="quiet" onClick={() => void go({ at: 'csv', type })}>Spreadsheet</button>
                        <button type="button" onClick={() => setAdding('')}>Add new</button>
                    </div>
                )}
            </div>
            {adding !== undefined && (
                <form class="adding" onSubmit={(event) => void add(event)}>
                    <label class="label" for="new-name">{found.fields.title ? 'Title' : 'Name'}</label>
                    <div class="row">
                        <input id="new-name" type="text" value={adding} ref={(input) => void (input && !adding && input.focus())} onInput={(event) => setAdding(event.currentTarget.value)} />
                        <button type="submit" class="primary" disabled={!adding.trim()}>Add</button>
                        <button type="button" onClick={() => setAdding(undefined)}>Cancel</button>
                    </div>
                </form>
            )}
            {(count > 8 || (count > 1 && filters.length > 0)) && (
                <div class="row sift">
                    {count > 8 && <input type="search" class="search" aria-label={`Search ${humanize(type)}`} placeholder="Search" value={search} onInput={(event) => setSearch(event.currentTarget.value)} />}
                    {filters.length > 0 && (
                        <select aria-label="Show" value={filter ? show : ''} onChange={(event) => setShow(event.currentTarget.value)}>
                            <option value="">Show everything</option>
                            {groupsOf(filters).map(({ group, filters }) => {
                                const options = filters.map(({ key, label, count }) => <option key={key} value={key}>{label} ({count})</option>);
                                return group ? <optgroup key={group} label={group}>{options}</optgroup> : options;
                            })}
                        </select>
                    )}
                </div>
            )}
            {items.length > 0 && (
                <BulkBar model={model} type={type} chosen={chosen} shown={items.length} refresh={refresh}
                    onAll={() => setPicked(new Set([...picked, ...items.map(({ path }) => path)]))} onNone={() => setPicked(new Set())} />
            )}
            <ul class="items">
                {items.map((item, index) => {
                    const row = (
                        <>
                            {picture && <Thumbnail model={model} path={typeof item.values[picture] === 'string' ? (item.values[picture] as string).replace(/^\//, '') : undefined} />}
                            <span class="name">{nameOf(item)}</span>
                            {model.problemsOf(item.path).length > 0 && <span class="badge bad">Fix this</span>}
                            {states.has(item.path) && <span class="badge">{states.get(item.path)}</span>}
                        </>
                    );
                    return (
                        <li key={item.path} class="pickable">
                            <label class="pick"><input type="checkbox" aria-label={`Select ${nameOf(item)}`} checked={picked.has(item.path)} onClick={(event) => pick(index, event.shiftKey)} /></label>
                            <button type="button" onClick={() => void go({ at: 'item', path: item.path })}>{row}</button>
                        </li>
                    );
                })}
            </ul>
            {items.length === 0 && <p>{search || filter ? 'Nothing matches.' : 'Nothing here yet.'}</p>}
        </>
    );
}

type PageProps = { model: Model; path: string; later: (run: () => Promise<void>) => void; refresh: () => void };

function ItemPage({ model, path, go, later, flush, refresh }: PageProps & { go: Go; flush: () => Promise<void> }) {
    const item = model.site.items.find((item) => item.path === path);
    const first = useRef(item);
    const [values, setValues] = useState<Values>(item?.values ?? {});
    const [asking, setAsking] = useState(false);
    const [round, setRound] = useState(0);
    if (!item || !first.current) return <p>This was removed.</p>;

    const isEdited = model.edits.some((edit) => edit.path === path && edit.what === 'Changed');
    const context: Context = { model, item, refresh, problems: model.problemsOf(path), fileOf: (name) => item.sources[name] ?? path };

    const change = (name: string, value: unknown) => {
        const next = { ...values, [name]: value };
        setValues(next);
        later(() => model.editItem(item, next));
    };
    async function undo() {
        await flush();
        await model.undo(path);
        setValues(model.site.items.find((item) => item.path === path)?.values ?? {});
        setRound(round + 1);
        refresh();
    }
    async function remove() {
        await flush();
        await model.removeItems([item!]);
        refresh();
        await go({ at: 'list', type: item!.type });
    }

    return (
        <>
            <button type="button" class="back" onClick={() => void go({ at: 'list', type: item.type })}>← {humanize(item.type)}</button>
            <div class="heading">
                <h1>{nameOf({ ...item, values })}</h1>
                {isEdited && <button type="button" onClick={() => void undo()}>Undo my changes</button>}
            </div>
            <div key={round}>
                {Object.entries(item.fields).map(([name, field]) => (
                    <FieldInput key={name} name={name} path={name} field={field} value={values[name]} context={context} onChange={(value) => change(name, value)} />
                ))}
            </div>
            <div class="danger">
                {asking ? (
                    <>
                        <p>Remove {nameOf(item)} from the website?</p>
                        <div class="row">
                            <button type="button" class="bad" onClick={() => void remove()}>Remove</button>
                            <button type="button" onClick={() => setAsking(false)}>Keep it</button>
                        </div>
                    </>
                ) : (
                    <button type="button" class="quiet" onClick={() => setAsking(true)}>Remove this from the website</button>
                )}
            </div>
        </>
    );
}

function DataPage({ model, path, later, refresh }: PageProps) {
    const file = model.site.data.find((file) => file.path === path);
    const [value, setValue] = useState(file?.value);
    if (!file?.field) return <p>This was removed.</p>;

    const context: Context = { model, refresh, problems: model.problemsOf(path), fileOf: () => path };
    const change = (next: unknown) => {
        setValue(next);
        later(() => model.editData(path, next));
    };
    return (
        <>
            <div class="heading"><h1>{dataName(file)}</h1></div>
            {file.field.type === 'group' ? (
                <Group fields={file.field.fields ?? {}} path={file.name} value={value} onChange={change} context={context} />
            ) : (
                <FieldInput name={file.name} path={file.name} field={{ ...file.field, required: true }} value={value} onChange={change} context={context} />
            )}
        </>
    );
}

// ---------- saving ----------

type SaveProps = { model: Model; go: Go; refresh: () => void; onSignOut: () => void; onPublish: (commit: string, url: string) => void };

function SavePage({ model, go, refresh, onSignOut, onPublish }: SaveProps) {
    const { edits } = model;
    const suggested = useMemo(() => {
        const [first] = edits;
        if (!first) return '';
        const word = { Added: 'Add', Changed: 'Update', Removed: 'Remove' }[first.what];
        return `${word} ${first.name}${edits.length > 1 ? ` and ${edits.length - 1} more` : ''}`;
    }, []);
    const [message, setMessage] = useState(suggested);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<Error>();
    const [saved, setSaved] = useState<Saved>();
    const [undoing, setUndoing] = useState(false);
    const { canPublish, archived } = model.repo;
    const top = useRef<HTMLHeadingElement>(null);
    useEffect(() => void (model.checked = true), []);
    useEffect(() => top.current?.focus(), [saved]);

    async function save(how: 'publish' | 'suggest') {
        setBusy(true);
        setError(undefined);
        try {
            const done = await model.save(how, message.trim() || suggested, note.trim());
            if (done.kind === 'published') onPublish(done.commit, done.url);
            else setSaved(done);
            // GitHub has it. Not being able to load it again is no reason to say it failed
            await model.reload().catch(() => {});
            if (done.kind === 'published') await go({ at: 'publishing' });
        } catch (problem) {
            if (isSignOut(problem)) return onSignOut();
            setError(problem as Error);
        } finally {
            setBusy(false);
            refresh();
        }
    }

    const [broken, setBroken] = useState<Problem[]>();
    useEffect(() => {
        let isCurrent = true;
        // a layout with a mistake would stop the website from being published
        void model.designProblems().then((found) => isCurrent && setBroken(found), () => isCurrent && setBroken([]));
        return () => void (isCurrent = false);
    }, [edits.length]);

    const problems = [...model.problems, ...(broken ?? [])];
    const open = (path: string) => {
        if (isCode(path) && (model.isCodeEdited(path) || !model.forms.some((form) => form.path === path))) return go({ at: 'code', path });
        if (path === DESIGN && model.canEditForms) return go({ at: 'design' });
        if (model.forms.some((form) => form.path === path)) return go({ at: 'form', path });
        if (path.startsWith('_data/')) return go({ at: 'data', path });
        return model.site.items.some((item) => item.path === path) ? go({ at: 'item', path }) : undefined;
    };

    if (saved)
        return (
            <div class="done">
                <h1 ref={top} tabIndex={-1}>Sent</h1>
                <p>The owners of the website will look at your suggestion. GitHub tells you when they answer.</p>
                <p><a href={saved.url} target="_blank" rel="noopener">See it on GitHub</a></p>
                <button type="button" onClick={() => void go({ at: 'list', type: typesOf(model)[0]?.name ?? '' })}>Keep editing</button>
            </div>
        );
    if (!edits.length) return <p>There are no changes to save.</p>;

    return (
        <>
            <div class="heading">
                <h1>Save your changes</h1>
                {edits.length > 1 && !undoing && <button type="button" class="quiet" onClick={() => setUndoing(true)}>Undo all</button>}
            </div>
            {undoing && (
                <div class="note offer" role="alert">
                    <p>All {edits.length} changes go away, and the website stays as it is.</p>
                    <button type="button" class="bad" onClick={() => void model.undoAll().then(() => { setUndoing(false); refresh(); })}>Undo all</button>
                    <button type="button" onClick={() => setUndoing(false)}>Keep them</button>
                </div>
            )}
            <ul class="items">
                {edits.map((edit) => (
                    <li key={edit.path} class="row">
                        <button type="button" onClick={() => void open(edit.path)}>
                            <span class="name">{edit.name}</span>
                            <span class="badge">{edit.what}</span>
                        </button>
                        <button type="button" class="small" onClick={() => void model.undo(edit.path).then(refresh)}>Undo</button>
                    </li>
                ))}
            </ul>
            {problems.length > 0 ? (
                <div class="problems" role="alert">
                    <h2>Fix {problems.length === 1 ? 'this' : 'these'} first</h2>
                    <ul>
                        {problems.map((problem) => {
                            const item = model.site.items.find((item) => problem.path === item.path || problem.path.startsWith(`${item.path}/`));
                            const file = model.site.data.find((file) => file.path === problem.path);
                            const top = problem.field?.split(/[.[]/)[0] ?? '';
                            const label = item ? labelOf(top, item.fields[top]) : '';
                            const form = model.forms.find((form) => form.path === problem.path);
                            const code = isCode(problem.path) && problem.message.startsWith("can't be used");
                            const at = code ? problem.path : (item?.path ?? file?.path ?? form?.path);
                            return (
                                <li key={problem.path + problem.field + problem.message}>
                                    {at ? <button type="button" class="link" onClick={() => void open(at)}>{code ? `The design of ${codeName(problem.path)}` : item ? nameOf(item) : file ? dataName(file) : `The form for ${form!.name}`}</button> : problem.path}
                                    {': '}{label} {problem.message.replaceAll('`', '')}
                                </li>
                            );
                        })}
                    </ul>
                </div>
            ) : (
                <>
                    <div class="field">
                        <label class="label" for="save-message">What did you change?</label>
                        <input id="save-message" type="text" value={message} onInput={(event) => setMessage(event.currentTarget.value)} />
                    </div>
                    <div class="field">
                        <label class="label" for="save-note">Anything the owners should know?<span class="optional"> optional</span></label>
                        <textarea id="save-note" rows={3} value={note} onInput={(event) => setNote(event.currentTarget.value)} />
                    </div>
                    <div class="row">
                        {canPublish && <button type="button" class="primary" disabled={busy || archived || !broken} onClick={() => void save('publish')}>Publish now</button>}
                        <button type="button" class={canPublish ? '' : 'primary'} disabled={busy || archived || !broken} onClick={() => void save('suggest')}>
                            {canPublish ? 'Suggest it instead' : 'Send suggestion'}
                        </button>
                        {busy && <span role="status">Sending to GitHub</span>}
                    </div>
                    {!canPublish && <p class="help">The owners look at it before it goes on the website.</p>}
                </>
            )}
            {error && <Mistake error={error} />}
        </>
    );
}

render(isTooltip ? <Tooltip /> : <App />, document.getElementById('app')!);
