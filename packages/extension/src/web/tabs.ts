// tabs.ts for the web app. A website can't see or change other tabs, and
// can't show anything on GitHub's pages, so most of it has nothing to do.
import type { Code } from '../auth.ts';
import type { Guide, Target } from '../tabs.ts';

export type { Guide, Target };

export const IS_WEBSITE = true;
/** GitHub doesn't let websites read its answers, so the server passes them on. See packages/web/server.js */
export const SIGN_IN = '/login/';

export const NEW: Target = { repo: '', path: '' };
export const addressOf = ({ repo, path }: Target) => (repo ? `/?${new URLSearchParams({ repo, path })}` : '/?new');

export const openEditor = async (target: Target, _reuse?: number) => location.assign(addressOf(target));
export async function openGitHub(code: Code): Promise<number | undefined> {
    window.open(code.url, '_blank', 'noopener');
    return undefined;
}
export const forgetCode = async () => {};
export const gitHubTab = async (_id: number | undefined): Promise<number | undefined> => undefined;
export const closeTab = async (_id: number) => {};
export const openGuide = async (_guide: Guide, url: string) => void window.open(url, '_blank', 'noopener');
export const endGuide = async () => {};
export const backToThisTab = async () => {};
export const onGo = (_go: (target: Target) => void) => () => {};
