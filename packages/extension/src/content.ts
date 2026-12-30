// Runs on github.com. Puts an "Edit this website" button on repos that hold a
// CDCM website, and opens the editor over the page.

const EDITOR = chrome.runtime.getURL('editor.html');
const ORIGIN = new URL(EDITOR).origin;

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

// ---------- the button and the editor ----------

let button: HTMLElement | undefined;
let editor: HTMLIFrameElement | undefined;

function showButton(place: Place) {
    hideButton();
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
    root.querySelector('button')!.addEventListener('click', () => openEditor(place));
    document.body.append(button);
}

function hideButton() {
    button?.remove();
    button = undefined;
}

function openEditor({ repo, path }: Pick<Place, 'repo' | 'path'>) {
    if (editor) return;
    editor = document.createElement('iframe');
    editor.src = `${EDITOR}?${new URLSearchParams({ repo, path })}`;
    editor.title = 'CDCM editor';
    editor.allow = 'clipboard-write';
    editor.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483647;background:Canvas;color-scheme:normal';
    document.body.append(editor);
    document.documentElement.style.overflow = 'hidden';
    editor.focus();
}

function closeEditor() {
    editor?.remove();
    editor = undefined;
    document.documentElement.style.overflow = '';
}

window.addEventListener('message', ({ origin, source, data }) => {
    if (origin === ORIGIN && source === editor?.contentWindow && data?.cdcm === 'close') closeEditor();
});

chrome.runtime.onMessage.addListener((message) => {
    if (message !== 'open') return;
    const place = placeOf(new URL(location.href));
    if (place) openEditor(place);
});

// ---------- GitHub changes pages without loading them ----------

let last = '';
async function look() {
    const url = new URL(location.href);
    if (url.pathname === last) return;
    const isFirst = last === '';
    last = url.pathname;
    hideButton();

    const place = placeOf(url);
    if (!place || !(await isWebsite(place)) || url.pathname !== location.pathname) return;
    showButton(place);

    // "Suggest a change" on the website leads here: go straight to the friendly editor
    const from = document.referrer && new URL(document.referrer).hostname;
    if (isFirst && from && from !== 'github.com') if (place.editing || place.path) openEditor(place);
}

void look();
setInterval(() => void look(), 700);
