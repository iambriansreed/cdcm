// The content script runs inside github.com, so it doesn't get to see the sign-in.
void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

// GitHub's page for the code asks if there is one to show. It never gets the part that signs in.
chrome.runtime.onMessage.addListener((message, _sender, answer) => {
    if (message !== 'code') return;
    void chrome.storage.session.get('code').then((stored) => {
        const code = stored.code as { user: string; expires: number } | undefined;
        answer(code && code.expires > Date.now() ? { user: code.user } : undefined);
    });
    return true;
});

// GitHub's pages ask what the editor waits for there
chrome.runtime.onMessage.addListener((message, _sender, answer) => {
    if (message !== 'guide') return;
    void chrome.storage.session.get('guide').then(({ guide }) => answer(guide));
    return true;
});
