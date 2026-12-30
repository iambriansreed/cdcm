// The content script runs inside github.com, so it doesn't get to see the sign-in.
void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

chrome.action.onClicked.addListener(async (tab) => {
    // a tab that isn't a repo on GitHub has nothing to edit: show what this is instead
    const isRepo = /^https:\/\/github\.com\/[^/]+\/[^/]+/.test(tab.url ?? '');
    const opened = isRepo && tab.id !== undefined && (await chrome.tabs.sendMessage(tab.id, 'open').then(() => true, () => false));
    if (!opened) await chrome.tabs.create({ url: 'https://cdcm.iambrian.com/extension/' });
});

// GitHub's page for the code asks if there is one to show. It never gets the part that signs in.
chrome.runtime.onMessage.addListener((message, _sender, answer) => {
    if (message !== 'code') return;
    void chrome.storage.session.get('code').then((stored) => {
        const code = stored.code as { user: string; expires: number } | undefined;
        answer(code && code.expires > Date.now() ? { user: code.user } : undefined);
    });
    return true;
});
