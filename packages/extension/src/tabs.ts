// Opening the editor in a tab of its own, and GitHub's page for the code
import type { Code } from './auth.ts';

/** the web app has its own version of this file: web/tabs.ts */
export const IS_WEBSITE: boolean = false;
export const SIGN_IN = 'https://github.com/login/';

/** without a repo it's the form for a new website */
export type Target = { repo: string; path: string };

export const NEW: Target = { repo: '', path: '' };

export const addressOf = ({ repo, path }: Target) => `${chrome.runtime.getURL('editor.html')}?${new URLSearchParams({ repo, path })}`;

/** in the tab they already have for this website, or in `reuse`, or in a new one */
export async function openEditor(target: Target, reuse?: number) {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ['TAB' as chrome.runtime.ContextType] });
    const open = contexts.find(({ documentUrl, frameId }) => frameId === 0 && documentUrl && new URL(documentUrl).searchParams.get('repo') === target.repo);
    if (open) {
        await chrome.runtime.sendMessage({ cdcm: 'go', ...target }).catch(() => {});
        if (reuse !== undefined) await chrome.tabs.remove(reuse);
        // last, because the bubble at the icon stops running when it loses the focus
        await chrome.windows.update(open.windowId, { focused: true });
        await chrome.tabs.update(open.tabId, { active: true });
        return;
    }
    if (reuse !== undefined) await chrome.tabs.update(reuse, { url: addressOf(target), active: true });
    else {
        // the bubble at the icon isn't in a tab
        const here = (await chrome.tabs.getCurrent()) ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
        await chrome.tabs.create({ url: addressOf(target), ...(here && { openerTabId: here.id, index: here.index + 1 }) });
    }
}

/** the code waits on that page too: see code.ts */
export async function openGitHub(code: Code) {
    await chrome.storage.session.set({ code: { user: code.user, expires: code.expires } });
    const here = await chrome.tabs.getCurrent();
    const tab = await chrome.tabs.create({ url: code.url, ...(here && { openerTabId: here.id, index: here.index + 1 }) });
    return tab.id;
}
export const forgetCode = () => chrome.storage.session.remove('code');

/** GitHub's tab, unless they went somewhere else in it */
export async function gitHubTab(id: number | undefined) {
    const tab = id === undefined ? undefined : await chrome.tabs.get(id).catch(() => undefined);
    return tab?.url?.startsWith('https://github.com/login/device') ? id : undefined;
}

export const closeTab = (id: number) => chrome.tabs.remove(id);

/** something they have to do on GitHub's own pages. See guide.ts */
export type Guide = { kind: 'organization' | 'grant' | 'copy' | 'pages' | 'domain'; owner: string; name?: string; domain?: string };

export async function openGuide(guide: Guide, url: string) {
    await chrome.storage.session.set({ guide });
    const here = await chrome.tabs.getCurrent();
    await chrome.tabs.create({ url, ...(here && { openerTabId: here.id, index: here.index + 1 }) });
}
export const endGuide = () => chrome.storage.session.remove('guide');

export async function backToThisTab() {
    const tab = await chrome.tabs.getCurrent();
    if (tab?.id !== undefined) await chrome.tabs.update(tab.id, { active: true });
}

/** the button on GitHub was pressed again, maybe on another page */
export function onGo(go: (target: Target) => void) {
    const listen = (message: Partial<Target> & { cdcm?: string }) => {
        if (message.cdcm === 'go') go({ repo: message.repo ?? '', path: message.path ?? '' });
    };
    chrome.runtime.onMessage.addListener(listen);
    return () => chrome.runtime.onMessage.removeListener(listen);
}
