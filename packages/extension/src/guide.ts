// Some of the setup only happens on GitHub's own pages. While the editor waits
// for that, this points at the next box or button there. It fills in names, but
// never presses anything, and never answers for them.
import { STYLE } from './bubble.ts';
import type { Guide } from './tabs.ts';

type Step = {
    /** what it's about, if it's on the page now */
    find: () => HTMLElement | null | undefined;
    say: string;
    /** they've done this one */
    isDone?: (element: HTMLElement) => boolean;
    /** what to fill in, if they haven't */
    fill?: string;
};

const all = <T extends HTMLElement>(selector: string, parent: ParentNode = document) => [...parent.querySelectorAll<T>(selector)];
const isVisible = (element: HTMLElement) => element.checkVisibility({ visibilityProperty: true }) && element.getClientRects().length > 0;
const button = (words: RegExp, parent?: ParentNode) =>
    all('button, input[type="submit"]', parent).find((element) => words.test((element.innerText || (element as HTMLInputElement).value || '').trim()) && isVisible(element));
/** by its name, or else by the words above it. GitHub's own labels don't always lead to their box */
const box = (name: string, words: RegExp) => {
    const named = all(`input[name="${name}"]`).find(isVisible);
    if (named) return named;
    const label = all<HTMLLabelElement>('label').find((label) => words.test(label.innerText.trim()) && isVisible(label));
    return label?.control ?? (label && all('input').find((input) => isVisible(input) && label.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING));
};

const isFilled = (element: HTMLElement) => (element as HTMLInputElement).value.trim() !== '' && (element as HTMLInputElement).validity.valid;
const isEmail = (element: HTMLElement) => /^\S+@\S+\.\S+$/.test((element as HTMLInputElement).value.trim());
const isChecked = (element: HTMLElement) => (element as HTMLInputElement).checked;
const settings = (guide: Guide) => `/${guide.owner}/${guide.name}/settings/pages`;
const formTo = (end: string) => all<HTMLFormElement>('form').find((form) => form.getAttribute('action')?.split('?')[0]!.endsWith(end));

const GUIDES: Record<Guide['kind'], { path: (guide: Guide) => string; steps: (guide: Guide) => Step[] }> = {
    organization: {
        path: () => '/account/organizations/new',
        steps: ({ owner }) => {
            const radios = () => all<HTMLInputElement>('input[type="radio"][name*="terms_of_service_type"]').filter(isVisible);
            return [
                { find: () => box('organization[display_name]', /^organization name/i), say: 'Type a name for the organization.', isDone: isFilled, fill: owner },
                { find: () => box('organization[billing_email]', /^contact email/i), say: 'Type your email address. GitHub writes to it about this organization.', isDone: isEmail },
                {
                    find: () => radios().find(isChecked) ?? radios()[0],
                    say: 'Choose who it belongs to. For most people that\'s "My personal account".',
                    isDone: isChecked,
                },
                {
                    find: () => box('agreed_to_terms', /accept the terms/i),
                    say: "Read GitHub's terms, and check this box if you agree.",
                    isDone: isChecked,
                },
                { find: () => button(/^next$/i), say: 'Press Next. CDCM makes the website as soon as GitHub is ready.' },
            ];
        },
    },
    grant: {
        path: () => '/settings/connections/applications/',
        steps: ({ owner }) => {
            const inside = (words: RegExp) => () =>
                all<HTMLFormElement>('form[action*="/policies/applications/"]')
                    .filter((form) => form.getAttribute('action')!.toLowerCase().startsWith(`/orgs/${owner.toLowerCase()}/`))
                    .map((form) => button(words, form))
                    .find(Boolean);
            return [
                { find: inside(/^grant$/i), say: `Press Grant. This lets CDCM work on the websites of ${owner}.` },
                { find: inside(/^request$/i), say: `Press Request. An owner of ${owner} has to say yes before you can go on.` },
            ];
        },
    },
    copy: {
        path: () => '/new',
        steps: () => [
            { find: () => document.querySelector<HTMLElement>('#repository-name-input'), say: 'Type a name for the website. It becomes part of the address.', isDone: isFilled },
            { find: () => button(/^create repository$/i), say: "Everything's filled in. Press this button." },
        ],
    },
    pages: {
        path: settings,
        steps: () => {
            const form = () => formTo('/pages/build_type');
            return [
                { find: () => form() && all('[role^="menuitem"]', form()!).find((item) => /^github actions/i.test(item.innerText.trim()) && isVisible(item)), say: 'Choose GitHub Actions.' },
                {
                    find: () => form()?.querySelector<HTMLElement>('button[aria-haspopup]'),
                    say: 'Open this menu.',
                    isDone: (menu) => /github actions/i.test(menu.innerText),
                },
            ];
        },
    },
    domain: {
        path: settings,
        steps: ({ domain = '' }) => {
            const form = () => formTo('/pages/cname');
            const field = () => form()?.querySelector<HTMLInputElement>('input[name="cname"]');
            return [
                { find: field, say: 'Type your domain.', isDone: isFilled, fill: domain },
                // it can't be pressed once the domain is saved
                { find: () => form() && button(/^save$/i, form()!), say: 'Press Save.', isDone: (save) => (save as HTMLButtonElement).disabled },
            ];
        },
    },
};

const SIZE = { width: 236, gap: 18 };

/** beside the box, where there's room. Its own words are above it, so that comes last */
function placeOfCard(at: DOMRect, height: number): { left: number; top: number; side: 'beside' | 'before' | 'below' | 'above'; arrow: number } {
    const { width, gap } = SIZE;
    const clamp = (value: number, max: number) => Math.max(8, Math.min(value, max - 8));
    const top = clamp(at.top + at.height / 2 - height / 2, innerHeight - height);
    const middle = at.top + at.height / 2 - top;
    if (at.right + gap + width + 8 < innerWidth) return { left: at.right + gap, top, side: 'beside', arrow: middle };
    if (at.left - gap - width > 8) return { left: at.left - gap - width, top, side: 'before', arrow: middle };
    const left = clamp(at.left + at.width / 2 - width / 2, innerWidth - width);
    const arrow = at.left + at.width / 2 - left;
    if (at.bottom + gap + height + 8 < innerHeight) return { left, top: at.bottom + gap, side: 'below', arrow };
    return { left, top: at.top - gap - height, side: 'above', arrow };
}

let stop: (() => void) | undefined;

export async function guide() {
    stop?.();
    const guide: Guide | undefined = await chrome.runtime.sendMessage('guide').catch(() => undefined);
    if (!guide) return;
    const { path, steps: stepsOf } = GUIDES[guide.kind];
    const start = path(guide).toLowerCase();
    const isHere = () => {
        const here = location.pathname.toLowerCase();
        return start.endsWith('/') ? here.startsWith(start) : here === start;
    };
    if (!isHere()) return;
    const steps = stepsOf(guide);

    // GitHub's menus are above everything else on the page. A popover can be too
    const layer = document.createElement('div');
    layer.popover = 'manual';
    const root = layer.attachShadow({ mode: 'closed' });
    root.innerHTML = `${STYLE}<style>
        :host { position: fixed; inset: 0; width: auto; height: auto; margin: 0; padding: 0; border: 0; background: none; overflow: visible; pointer-events: none; }
        .card { position: fixed; pointer-events: auto; padding-right: 40px; }
        .card::before { left: auto; top: auto; }
        .beside::before { left: -7px; top: calc(var(--arrow) - 6px); border-width: 0 0 1px 1px; }
        .before::before { right: -7px; top: calc(var(--arrow) - 6px); border-width: 1px 1px 0 0; }
        .below::before { top: -7px; left: calc(var(--arrow) - 6px); border-width: 1px 0 0 1px; }
        .above::before { bottom: -7px; left: calc(var(--arrow) - 6px); border-width: 0 1px 1px 0; }
        .ring { position: fixed; width: auto; padding: 0; background: none; border: 2px solid light-dark(#0b7a33, #7ee29a); border-radius: 8px; box-shadow: none; pointer-events: none; }
        .ring::before { content: none; }
        .count { font-size: 12.5px; color: light-dark(#59626e, #a0a9b4); margin-bottom: 4px; }
        .say { font-size: 15px; font-weight: 600; }
        .hide { all: unset; position: absolute; right: 8px; top: 8px; width: 26px; height: 26px; display: grid; place-items: center; border-radius: 6px; cursor: pointer; }
        .hide:hover { background: light-dark(#f3f5f7, #2d353e); }
        .hide:focus-visible { outline: 3px solid light-dark(#0b6b2d, #7ee29a); }
    </style><div class="ring"></div><div class="card"><p class="count">CDCM</p><p class="say" role="status"></p>
        <button type="button" class="hide" aria-label="Hide this help" title="Hide this help"><svg width="14" height="14" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg></button></div>`;
    const card = root.querySelector<HTMLElement>('.card')!;
    const ring = root.querySelector<HTMLElement>('.ring')!;
    document.documentElement.append(layer);

    let shown: { step: Step; element: HTMLElement } | undefined;
    const filled = new Set<Step>();

    const place = () => {
        if (!shown) return;
        const at = shown.element.getBoundingClientRect();
        const to = placeOfCard(at, card.offsetHeight);
        card.className = `card ${to.side}`;
        card.style.cssText = `left: ${to.left}px; top: ${to.top}px; --arrow: ${to.arrow}px`;
        ring.style.cssText = `left: ${at.left - 4}px; top: ${at.top - 4}px; width: ${at.width + 8}px; height: ${at.height + 8}px`;
    };
    /** a box is done when they leave it, not at its first letter */
    const isBusyWith = (element: HTMLElement) => shown?.element === element && document.activeElement === element && element.matches('input:not([type="radio"], [type="checkbox"])');

    const look = () => {
        if (!isHere()) return stop?.();
        let next: typeof shown;
        for (const step of steps) {
            const element = step.find();
            if (!element || !isVisible(element)) continue;
            if (step.fill && !filled.has(step)) {
                filled.add(step);
                const field = element as HTMLInputElement;
                if (!field.value) {
                    field.value = step.fill;
                    for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }));
                }
            }
            if (step.isDone?.(element) && !isBusyWith(element)) continue;
            next = { step, element };
            break;
        }
        if (next?.element !== shown?.element || next?.step !== shown?.step) {
            shown = next;
            layer.hidePopover();
            if (!next) return;
            // again, so it's above a menu that opened since
            layer.showPopover();
            root.querySelector('.say')!.textContent = next.step.say;
            const { top, bottom } = next.element.getBoundingClientRect();
            if (top < 80 || bottom > innerHeight - 40) next.element.scrollIntoView({ block: 'center' });
        }
        place();
    };
    const timer = setInterval(look, 250);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    stop = () => {
        clearInterval(timer);
        window.removeEventListener('scroll', place, true);
        window.removeEventListener('resize', place);
        layer.remove();
        stop = undefined;
    };
    root.querySelector('.hide')!.addEventListener('click', () => stop?.());
    look();
}
