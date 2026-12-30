// Runs on github.com. Puts an "Edit this website" button on repos that hold a
// CDCM website. The editor opens in its own tab.
import { showCode } from './code.ts';
import { closeTooltip, openTooltip } from './tooltip.ts';

/** the first part of addresses that are GitHub's own pages, not people */
const NOT_OWNERS = /^(settings|orgs|marketplace|topics|collections|sponsors|login|notifications|search|features|apps|new|explore|about|codespaces|pulls|issues|enterprise|users|organizations|trending|stars|dashboard)$/;

type Place = { repo: string; path: string; editing: boolean };

function placeOf(url: URL): Place | undefined {
    const [owner, name, view, , ...rest] = url.pathname.split('/').filter(Boolean).map(safeDecode);
    if (!owner || !name || NOT_OWNERS.test(owner)) return;
    if (view && !['tree', 'blob', 'edit', 'pull', 'pulls', 'issues', 'actions', 'settings'].includes(view)) return;
    const inFiles = ['tree', 'blob', 'edit'].includes(view ?? '');
    return { repo: `${owner}/${name}`, path: inFiles ? rest.join('/') : '', editing: view === 'edit' };
}

function safeDecode(part: string) {
    try {
        return decodeURIComponent(part);
    } catch {
        return part;
    }
}

/** a website is a folder with these settings in it: the repo itself, or a folder around the open file */
const known = new Map<string, Promise<boolean>>();
function hasWebsite(repo: string, folder: string) {
    const file = [...folder.split('/').filter(Boolean), '_data', 'site.json'].map(encodeURIComponent).join('/');
    const url = `https://github.com/${repo}/blob/HEAD/${file}`;
    let answer = known.get(url);
    if (!answer) {
        answer = fetch(url, { method: 'HEAD' }).then(({ ok }) => ok, () => false);
        known.set(url, answer);
    }
    return answer;
}

async function isWebsite({ repo, path }: Place) {
    const parts = path.split('/').filter(Boolean).slice(0, 3);
    const folders = ['', ...parts.map((_, i) => parts.slice(0, i + 1).join('/'))];
    return (await Promise.all(folders.map((folder) => hasWebsite(repo, folder)))).includes(true);
}

// ---------- the button ----------

let button: HTMLElement | undefined;
/** the website on this page */
let website: Place | undefined;

function drawButton() {
    button?.remove();
    button = undefined;
    if (!website) return;
    const place = website;
    button = document.createElement('div');
    // GitHub's styles stay out, and these stay in
    const root = button.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>
        :host { position: fixed; right: 24px; bottom: 24px; z-index: 99; }
        button { font: 600 15px/1 -apple-system, 'Segoe UI', system-ui, sans-serif; color: #fff; background: #0b6b2d; border: 0;
            border-radius: 8px; padding: 14px 18px; cursor: pointer; box-shadow: 0 2px 10px rgb(0 0 0 / .3); }
        button:hover { background: #095724; }
        button:focus-visible { outline: 3px solid #0b6b2d; outline-offset: 3px; }
    </style><button type="button">Edit this website</button>`;
    root.querySelector('button')!.addEventListener('click', () => openTooltip({ ...place, edit: true }));
    document.documentElement.append(button);
}

chrome.runtime.onMessage.addListener((message) => {
    if (message !== 'open') return;
    const place = placeOf(new URL(location.href));
    if (place) openTooltip({ ...place, edit: true });
});

// ---------- GitHub changes pages without loading them ----------

let last = '';
async function look() {
    const url = new URL(location.href);
    if (url.pathname === last) return;
    const isFirst = last === '';
    last = url.pathname;
    website = undefined;
    drawButton();
    closeTooltip();

    if (url.pathname.startsWith('/login/device')) return showCode();
    const place = placeOf(url);
    if (!place) return;
    // "Suggest a change" on the website leads here: offer the friendly editor
    const from = document.referrer && new URL(document.referrer).hostname;
    const [visit] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    const isSent = isFirst && from && from !== 'github.com' && visit?.type === 'navigate' && (place.editing || place.path);
    if (!(await isWebsite(place)) || url.pathname !== location.pathname) return;
    website = place;
    drawButton();
    if (isSent) openTooltip({ ...place, edit: false });
}

void look();
setInterval(() => void look(), 700);
