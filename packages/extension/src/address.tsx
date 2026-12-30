// Where the website is, and giving it a domain of its own. What can be done on
// GitHub happens here. The records are for wherever they bought the domain.
import { useEffect, useRef, useState } from 'preact/hooks';
import { domainOf, domainStage, recordsFor, type DomainStage } from './domain.ts';
import { GitHubError, NotAllowed, type Website } from './github.ts';
import { Mistake } from './mistake.tsx';
import type { Model } from './model.ts';
import { addressOfSite, buildNow } from './publishing.ts';
import { backToThisTab, endGuide, openGuide } from './tabs.ts';

type Props = { model: Model; onBuild: (start: { commit: string; after: number }) => void };

const isRefusal = (problem: unknown) => problem instanceof GitHubError && !(problem instanceof NotAllowed) && [403, 404].includes(problem.status);
const plain = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

export function AddressPage({ model, onBuild }: Props) {
    const { github, repo } = model;
    const [website, setWebsite] = useState<Website>();
    const [text, setText] = useState('');
    const [state, setState] = useState<'ready' | 'busy' | 'refused' | 'removing'>('ready');
    const [error, setError] = useState<Error>();
    const top = useRef<HTMLHeadingElement>(null);
    const domain = domainOf(text);
    const settings = `https://github.com/${repo.owner}/${repo.name}/settings/pages`;

    const load = () => github.website(repo).then(setWebsite, setError);
    useEffect(() => void load(), []);
    useEffect(() => top.current?.focus(), [state === 'refused', website?.domain]);

    /** the website is built for its address */
    async function changed() {
        await load();
        setState('ready');
        setText('');
        onBuild(await buildNow(github, repo));
    }
    async function change(next: string | null) {
        setError(undefined);
        setState('busy');
        try {
            await github.useDomain(repo, next);
            await changed();
        } catch (problem) {
            if (next && isRefusal(problem)) return setState('refused');
            setState('ready');
            setError(problem as Error);
        }
    }
    // they're doing it in GitHub's settings
    useEffect(() => {
        if (state !== 'refused') return;
        const timer = setInterval(async () => {
            const now = await github.website(repo).catch(() => undefined);
            if (now?.domain !== domain) return;
            clearInterval(timer);
            void endGuide();
            void backToThisTab().catch(() => {});
            await changed().catch((problem) => {
                setState('ready');
                setError(problem);
            });
        }, 3000);
        return () => {
            clearInterval(timer);
            void endGuide();
        };
    }, [state]);

    if (state === 'refused')
        return (
            <div class="done">
                <h1 ref={top} tabIndex={-1}>One step on GitHub</h1>
                <p>GitHub wants you to save the domain yourself. CDCM fills in <strong>{domain}</strong> and shows you which button to press.</p>
                <p role="status">Then come back here. The rest goes by itself.</p>
                <div class="row">
                    <button type="button" class="primary" onClick={() => void openGuide({ kind: 'domain', owner: repo.owner, name: repo.name, domain: domain! }, settings)}>Open the settings</button>
                    <button type="button" onClick={() => setState('ready')}>Cancel</button>
                </div>
            </div>
        );
    if (!website)
        return (
            <>
                <h1 ref={top} tabIndex={-1}>Web address</h1>
                {error ? <Mistake error={error} /> : <p role="status">Looking it up</p>}
            </>
        );
    const busy = state === 'busy';
    return (
        <div class="address">
            <h1 ref={top} tabIndex={-1}>Web address</h1>
            {website.domain && !website.isSecure ? (
                <p>Your website is moving to <strong>{website.domain}</strong>.</p>
            ) : (
                <p>Your website is at <a href={website.url} target="_blank" rel="noopener">{plain(website.url)}</a>.</p>
            )}
            {website.domain ? (
                <>
                    <DomainSteps key={website.domain} model={model} domain={website.domain} settings={settings} onReady={() => void load()} />
                    <div class="danger">
                        {state === 'removing' ? (
                            <>
                                <p>The website goes back to {addressOfSite(repo)}, and {website.domain} stops working.</p>
                                <div class="row">
                                    <button type="button" class="bad" onClick={() => void change(null)}>Stop using it</button>
                                    <button type="button" onClick={() => setState('ready')}>Keep it</button>
                                </div>
                            </>
                        ) : (
                            <button type="button" class="quiet" disabled={busy} onClick={() => setState('removing')}>Stop using this domain</button>
                        )}
                    </div>
                </>
            ) : (
                <form onSubmit={(event) => { event.preventDefault(); if (domain) void change(domain); }}>
                    <h2>Use a domain of your own</h2>
                    <p>The website can live at a domain you own. If you don't have one yet, buy it first at a registrar such as Porkbun or Namecheap.</p>
                    <label class="label" for="domain">Your domain</label>
                    <input id="domain" type="text" inputMode="url" autocomplete="off" spellcheck={false} value={text} placeholder="my-conference.com" disabled={busy} aria-describedby="domain-help" onInput={(event) => setText(event.currentTarget.value)} />
                    <p class="help" id="domain-help">{text.trim() && !domain ? 'A domain looks like my-conference.com or talks.my-conference.com.' : 'After this, visitors can\'t reach the website until you\'ve added a few records at your registrar. The next page shows them. It usually takes minutes.'}</p>
                    <button type="submit" class="primary" disabled={busy || !domain}>{busy ? 'Setting it up' : domain ? `Use ${domain}` : 'Use this domain'}</button>
                </form>
            )}
            {error && <Mistake error={error} />}
        </div>
    );
}

const WORDS: Record<DomainStage, string> = {
    records: "CDCM keeps looking while this page is open. It usually takes a few minutes, and sometimes a day. You can close this and come back.",
    certificate: "Your domain leads to GitHub. Now GitHub makes it secure, which can take up to an hour.",
    ready: 'All done. Visitors always get the secure version.',
    unknown: "GitHub doesn't let CDCM look at this one. Its settings page tells you how far it is, and has a box to turn on HTTPS at the end.",
};

function DomainSteps({ model, domain, settings, onReady }: { model: Model; domain: string; settings: string; onReady: () => void }) {
    const { github, repo } = model;
    const [stage, setStage] = useState<DomainStage>();
    const [error, setError] = useState<Error>();
    const { root, records } = recordsFor(domain, repo.owner);
    useEffect(() => {
        let timer = 0;
        let isOver = false;
        const look = async () => {
            let next: DomainStage | undefined;
            try {
                next = await domainStage(github, repo);
                if (isOver) return;
                setStage(next);
                setError(undefined);
                if (next === 'ready') onReady();
            } catch (problem) {
                if (isOver) return;
                setError(problem as Error);
            }
            if (next !== 'ready' && next !== 'unknown') timer = window.setTimeout(() => void look(), 15_000);
        };
        void look();
        return () => {
            isOver = true;
            clearTimeout(timer);
        };
    }, []);

    if (!stage) return error ? <Mistake error={error} /> : <p role="status">Checking {domain}</p>;
    const at = ['records', 'certificate', 'ready'].indexOf(stage);
    const steps = ['Saved on GitHub', 'Your domain leads to GitHub', 'Secure connection'];
    return (
        <>
            {at >= 0 && (
                <ol class="steps">
                    {steps.map((words, i) => (
                        <li key={words} class={i <= at ? 'ready' : i === at + 1 ? 'now' : 'later'}>
                            {i <= at ? <span class="tick" aria-hidden="true">✓</span> : i === at + 1 ? <span class="busy" aria-hidden="true" /> : <span class="dot" aria-hidden="true" />}
                            {words}
                            {i <= at && <span class="hidden">, done</span>}
                        </li>
                    ))}
                </ol>
            )}
            {(stage === 'records' || stage === 'unknown') && (
                <>
                    <h2>Add {records.length === 1 ? 'this record' : 'these records'} where you bought {root}</h2>
                    <p>Sign in there, find <strong>DNS</strong> for {root}, and add {records.length === 1 ? 'a new record' : `${records.length} new records`}. {records.length === 1 ? `If ${records[0]!.host} has a record already, remove that one first.` : 'If @ has A records already, or www has a record, remove those first.'} Leave the others alone, because your email may need them.</p>
                    <table class="records">
                        <thead><tr><th>Type</th><th>Name</th><th>Value</th></tr></thead>
                        <tbody>
                            {records.map(({ type, host, value }) => (
                                <tr key={host + value}>
                                    <td>{type}</td>
                                    <td><Copy text={host} /></td>
                                    <td><Copy text={value} /></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    {records.some(({ host }) => host === '@') && <p class="help">Some registrars want the name left empty instead of @.</p>}
                </>
            )}
            <p role="status">{WORDS[stage]}</p>
            {stage === 'unknown' && <p><a href={settings} target="_blank" rel="noopener">Open the settings</a></p>}
            {error && <Mistake error={error} />}
        </>
    );
}

function Copy({ text }: { text: string }) {
    const [isCopied, setCopied] = useState(false);
    return (
        <button type="button" class="copy" aria-label={`Copy ${text}`} onClick={() => void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>
            <span class="code">{text}</span>
            <span class="what" aria-hidden="true">{isCopied ? 'Copied' : 'Copy'}</span>
        </button>
    );
}
