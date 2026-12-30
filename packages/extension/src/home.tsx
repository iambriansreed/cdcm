// The web app's front page: the websites somebody can edit, so nobody has to type a name.
import { useEffect, useState } from 'preact/hooks';
import { currentToken, SignedOut } from './auth.ts';
import { GitHub, GitHubError, type Listed } from './github.ts';
import { Mistake } from './mistake.tsx';
import { addressOf, NEW } from './tabs.ts';

export function Home({ onSignOut }: { onSignOut: () => void }) {
    const [websites, setWebsites] = useState<Listed[]>();
    const [error, setError] = useState<Error>();
    const load = () => {
        setError(undefined);
        new GitHub(currentToken).websites().then(setWebsites, (problem) => {
            if (problem instanceof SignedOut || (problem instanceof GitHubError && problem.status === 401)) onSignOut();
            else setError(problem);
        });
    };
    useEffect(load, []);
    return (
        <main class="notice">
            <div>
                <h1>Your websites</h1>
                {!websites && !error && <p role="status">Looking for them on GitHub</p>}
                {websites?.length === 0 && <p>You don't have one yet. Make one, or follow an "Edit this page" link on somebody else's.</p>}
                {websites?.map(({ owner, name }) => (
                    <a class="choice" key={`${owner}/${name}`} href={addressOf({ repo: `${owner}/${name}`, path: '' })}>{name} <span>{owner}</span></a>
                ))}
                {error && <><Mistake error={error} /><button type="button" onClick={load}>Try again</button></>}
                <div class="row">
                    <a class="button" href={addressOf(NEW)}>Make a new website</a>
                    <button type="button" class="quiet" onClick={onSignOut}>Sign out</button>
                </div>
            </div>
        </main>
    );
}
