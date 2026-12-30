// Signing in with a code, so there's no server and no password to keep.
// The token stays in this browser.
import { CLIENT_ID, SCOPE } from './config.ts';

const KEY = 'signIn';

/** GitHub's tokens last eight hours. The second one gets the next pair */
type SignIn = { token: string; refresh?: string; expires?: number };
type Tokens = { access_token?: string; refresh_token?: string; expires_in?: number; error?: string };

const load = async () => (await chrome.storage.local.get(KEY))[KEY] as SignIn | undefined;
export const isSignedIn = async () => Boolean(await load());
/** and forget which organizations they used. See new.tsx */
export const signOut = () => chrome.storage.local.remove([KEY, 'organizations']);

async function keep(tokens: Tokens): Promise<string> {
    const signIn: SignIn = { token: tokens.access_token! };
    if (tokens.refresh_token) signIn.refresh = tokens.refresh_token;
    if (tokens.expires_in) signIn.expires = Date.now() + tokens.expires_in * 1000;
    await chrome.storage.local.set({ [KEY]: signIn });
    return signIn.token;
}

/** a token that still works. Each refresh works once, so two windows must not both use it */
export const currentToken = (): Promise<string> =>
    navigator.locks.request(KEY, async () => {
        const signIn = await load();
        if (!signIn) throw new SignedOut();
        if (!signIn.expires || signIn.expires > Date.now() + 60_000) return signIn.token;
        if (signIn.refresh) {
            const tokens = await post<Tokens>('oauth/access_token', {
                grant_type: 'refresh_token',
                refresh_token: signIn.refresh,
            });
            if (tokens.access_token) return keep(tokens);
        }
        await signOut();
        throw new SignedOut();
    });

export class SignedOut extends Error {
    constructor() {
        super('Sign in to GitHub again. Your changes are kept.');
    }
}

export type Code = { user: string; url: string; device: string; seconds: number; expires: number };

async function post<T>(path: string, body: Record<string, string>): Promise<T> {
    const response = await fetch(`https://github.com/login/${path}`, {
        method: 'POST',
        credentials: 'omit',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: CLIENT_ID, ...body }),
    });
    if (!response.ok) throw new Error(`GitHub answered with error ${response.status}. Try again.`);
    return response.json();
}

export async function askForCode(scope = SCOPE): Promise<Code> {
    type Answer = {
        device_code: string;
        user_code: string;
        expires_in: number;
        interval: number;
        error_description?: string;
    };
    const answer = await post<Answer>('device/code', { scope });
    if (!answer.device_code) throw new Error(answer.error_description ?? 'GitHub did not give a code.');
    return {
        user: answer.user_code,
        // always GitHub's own page, whatever the answer says
        url: 'https://github.com/login/device',
        device: answer.device_code,
        seconds: answer.interval,
        expires: Date.now() + answer.expires_in * 1000,
    };
}

/** wait until they type the code on GitHub */
export async function waitForSignIn(code: Code, signal: AbortSignal): Promise<void> {
    let { seconds } = code;
    while (!signal.aborted && Date.now() < code.expires) {
        await new Promise((done) => setTimeout(done, seconds * 1000));
        if (signal.aborted) break;
        const answer = await post<Tokens & { interval?: number; error_description?: string }>('oauth/access_token', {
            device_code: code.device,
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        });
        if (answer.access_token) return void (await keep(answer));
        if (answer.error === 'slow_down') seconds = answer.interval ?? seconds + 5;
        else if (answer.error === 'access_denied') throw new Error('You chose not to sign in.');
        else if (answer.error !== 'authorization_pending')
            throw new Error(answer.error_description ?? 'The code ran out. Get a new one.');
    }
    throw new Error('The code ran out. Get a new one.');
}
