// The small tooltip above the button on GitHub's page. It asks whether to edit,
// and connects the account. The editor itself opens in its own tab.

const EDITOR = chrome.runtime.getURL('editor.html');
const ORIGIN = new URL(EDITOR).origin;

let tooltip: HTMLElement | undefined;
let frame: HTMLIFrameElement | undefined;

/** `edit` when they pressed the button. If they're connected, the editor opens and there's nothing to show here */
export function openTooltip({ repo, path, edit }: { repo: string; path: string; edit: boolean }) {
    closeTooltip();
    tooltip = document.createElement('div');
    // see-through until it has something to say, not hidden: Chrome doesn't run a hidden page inside the page
    tooltip.style.cssText =
        'position:fixed;right:24px;bottom:84px;width:min(340px,calc(100vw - 48px));z-index:2147483647;color-scheme:light dark;opacity:0;pointer-events:none';

    const arrow = document.createElement('i');
    arrow.style.cssText =
        'position:absolute;right:64px;bottom:-7px;width:14px;height:14px;rotate:45deg;background:light-dark(#fff,#0f1317);border:solid light-dark(#7d8692,#6d7783);border-width:0 1px 1px 0;box-sizing:border-box';

    frame = document.createElement('iframe');
    frame.src = `${EDITOR}?${new URLSearchParams({ repo, path, ...(edit && { edit: '1' }) })}`;
    frame.title = 'CDCM';
    frame.style.cssText =
        'display:block;width:100%;height:200px;max-height:calc(100vh - 110px);box-sizing:border-box;border:1px solid light-dark(#7d8692,#6d7783);border-radius:10px;box-shadow:0 8px 32px rgb(0 0 0 / .3);background:light-dark(#fff,#0f1317);color-scheme:light dark';
    tooltip.append(frame, arrow);
    // GitHub swaps the whole body when you click a link. Next to it, the tooltip stays
    document.documentElement.append(tooltip);
}

export function closeTooltip() {
    tooltip?.remove();
    tooltip = frame = undefined;
}

window.addEventListener('message', ({ origin, source, data }) => {
    if (!tooltip || !frame || origin !== ORIGIN || source !== frame.contentWindow) return;
    if (data?.cdcm === 'close') closeTooltip();
    if (data?.cdcm === 'show') {
        frame.style.height = `${Number(data.height)}px`;
        tooltip.style.opacity = '1';
        tooltip.style.pointerEvents = 'auto';
    }
});
