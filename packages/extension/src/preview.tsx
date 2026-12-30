// The website next to the form, changing as they type.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Problem } from '@iambriansreed/cdcm-core';
import { codeName, nameOf, type Model } from './model.ts';
import { pagesOf, renderPage } from './render.ts';

const EMPTY = '<!doctype html><html><head></head><body></body></html>';
const SIZES = { computer: 1180, phone: 390 };

type Props = {
    model: Model;
    /** the page that belongs to what they're editing */
    page: string;
    /** where they are in the editor */
    place: string;
    version: number;
    onEdit: (at: { item?: string; type?: string }) => void;
};

export function Preview({ model, page, place, version, onEdit }: Props) {
    // links in the page lead to other pages, until they go somewhere else in the editor
    const [visit, setVisit] = useState<{ place: string; to: string }>();
    const here = `${place} ${page}`;
    const url = visit?.place === here ? visit.to : page;
    const go = (to: string) => setVisit(to === page ? undefined : { place: here, to });
    useEffect(() => setVisit(undefined), [here]);

    const [size, setSize] = useState<keyof typeof SIZES>('computer');
    const [problems, setProblems] = useState<Problem[]>([]);
    const [state, setState] = useState<'loading' | 'shown' | 'missing'>('loading');
    const frame = useRef<HTMLIFrameElement>(null);
    const [ready, setReady] = useState(false);
    const shown = useRef('');

    useEffect(() => {
        if (!ready) return;
        let isCurrent = true;
        // several changes at once are one picture
        const timer = setTimeout(async () => {
            try {
                const made = await renderPage(model, url);
                if (!isCurrent) return;
                setProblems(made.problems);
                if (made.page) show(frame.current!.contentDocument!, made.page, shown.current !== url);
                if (made.page) shown.current = url;
                setState(made.page ? 'shown' : 'missing');
            } catch (error) {
                if (!isCurrent) return;
                setProblems([{ level: 'error', path: '', message: (error as Error).message }]);
                setState('missing');
            }
        }, 60);
        return () => {
            isCurrent = false;
            clearTimeout(timer);
        };
    }, [ready, url, version, model]);

    function start() {
        const page = frame.current?.contentDocument;
        if (!page) return;
        page.addEventListener('click', (event) => {
            const link = (event.target as Element).closest?.('a[href], area[href]')?.getAttribute('href');
            if (!link || link.startsWith('#')) return;
            event.preventDefault();
            if (/^(https?:)?\/\//.test(link)) return void window.open(link, '_blank', 'noopener');
            const { pathname } = new URL(link, `https://website.invalid${current.current}`);
            const to = pathname.endsWith('/') ? pathname : `${pathname}/`;
            if (pagesOf(model).has(to)) goTo.current(to);
        });
        setReady(true);
    }
    // the listener is added once
    const current = useRef(url);
    current.current = url;
    const goTo = useRef(go);
    goTo.current = go;

    const box = useRef<HTMLDivElement>(null);
    const [space, setSpace] = useState({ width: 0, height: 0 });
    useEffect(() => {
        const observer = new ResizeObserver(([entry]) => setSpace(entry!.contentRect));
        observer.observe(box.current!);
        return () => observer.disconnect();
    }, []);
    const width = Math.max(SIZES[size], size === 'computer' ? space.width : 0);
    const scale = Math.min(1, space.width / width) || 1;

    const at = pagesOf(model).get(url);
    const item = at?.item && model.site.items.find(({ path }) => path === at.item);
    return (
        <aside class="look" aria-label="Preview">
            <div class="row look-bar">
                <strong>Preview</strong>
                {url !== page ? (
                    <>
                        <button type="button" class="link" onClick={() => setVisit(undefined)}>Back</button>
                        {at && <button type="button" class="link" onClick={() => onEdit(at)}>Edit {item ? nameOf(item) : 'this page'}</button>}
                    </>
                ) : null}
                <span class="space" />
                <span class="sizes" role="group" aria-label="Screen">
                    {(['computer', 'phone'] as const).map((key) => (
                        <button type="button" class="small" key={key} aria-pressed={size === key} onClick={() => setSize(key)}>{key === 'computer' ? 'Computer' : 'Phone'}</button>
                    ))}
                </span>
            </div>
            {problems.length > 0 && (
                <div class="problems" role="alert">
                    <ul>{problems.map(({ path, message }) => <li key={path + message}>{path && `The design of ${codeName(path)} `}{message}</li>)}</ul>
                </div>
            )}
            <div class="look-box" ref={box}>
                {state === 'loading' && <p class="look-note" role="status">Getting the design</p>}
                {state === 'missing' && !problems.length && <p class="look-note">This page can't be shown yet.</p>}
                {/* no scripts: the page is only looked at */}
                <iframe ref={frame} title="Preview of the website" sandbox="allow-same-origin" srcdoc={EMPTY} onLoad={start} hidden={state !== 'shown'}
                    style={{ width: `${width}px`, height: `${space.height / scale}px`, transform: `scale(${scale})`, marginLeft: `${Math.max(0, (space.width - width * scale) / 2)}px` }} />
            </div>
        </aside>
    );
}

/** swap what's different, so the page doesn't blink or jump while they type */
function show(page: Document, next: Document, isOther: boolean) {
    const top = page.documentElement.scrollTop;
    if (page.head.innerHTML !== next.head.innerHTML) page.head.replaceWith(page.importNode(next.head, true));
    page.body.replaceWith(page.importNode(next.body, true));
    const [root, from] = [page.documentElement, next.documentElement];
    for (const { name } of [...root.attributes]) root.removeAttribute(name);
    for (const { name, value } of from.attributes) root.setAttribute(name, value);
    root.scrollTop = isOther ? 0 : top;
}
