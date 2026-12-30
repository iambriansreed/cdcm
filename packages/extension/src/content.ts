// Runs on github.com. Puts an "Edit this website" button on repos that hold a
// CDCM website. The editor opens in its own tab.
import { showCode } from './code.ts';
import { guide } from './guide.ts';
import { isTemplate, isWebsite, placeOf, type Place } from './place.ts';
import { closeTooltip, openTooltip } from './tooltip.ts';

// ---------- the button ----------

const open = (place: Place) => openTooltip(isTemplate(place) ? { repo: '', path: '', edit: true } : { ...place, edit: true });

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
    </style><button type="button">${isTemplate(place) ? 'Make your own website' : 'Edit this website'}</button>`;
    root.querySelector('button')!.addEventListener('click', () => open(place));
    document.documentElement.append(button);
}

chrome.runtime.onMessage.addListener((message) => {
    if (message !== 'open') return;
    const place = placeOf(new URL(location.href));
    if (place) open(place);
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
    void guide();
    const place = placeOf(url);
    if (!place) return;
    // "Suggest a change" on the website leads here: offer the friendly editor
    const from = document.referrer && new URL(document.referrer).hostname;
    const [visit] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    const isSent = isFirst && from && from !== 'github.com' && visit?.type === 'navigate' && (place.editing || place.path);
    if (!(await isWebsite(place)) || url.pathname !== location.pathname) return;
    website = place;
    drawButton();
    if (isSent && !isTemplate(place)) openTooltip({ ...place, edit: false });
}

void look();
setInterval(() => void look(), 700);
