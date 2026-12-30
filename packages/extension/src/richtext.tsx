// The text editor. It reads and writes markdown.
import { baseKeymap, setBlockType, toggleMark, wrapIn, lift } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { inputRules, textblockTypeInputRule, wrappingInputRule } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import type { MarkType, NodeType } from 'prosemirror-model';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { EditorState, type Command } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { useEffect, useRef, useState } from 'preact/hooks';
import { readMarkdown, schema, writeMarkdown } from './markdown.ts';
import { ACCEPT } from './pictures.ts';

const { nodes, marks } = schema;
const node = (name: string) => nodes[name] as NodeType;
const mark = (name: string) => marks[name] as MarkType;

export type RichTextProps = {
    id: string;
    label: string;
    value: string;
    onChange: (value: string) => void;
    /** where a picture in the text can be seen */
    pictureUrl: (src: string) => Promise<string | undefined>;
    /** keep a new picture, and give back how the text refers to it */
    addPicture: (file: File) => Promise<string>;
    /** the other pages, for links */
    pages: { name: string; kind: string; link: string }[];
};

const rules = inputRules({
    rules: [
        wrappingInputRule(/^\s*>\s$/, node('blockquote')),
        wrappingInputRule(/^(\d+)\.\s$/, node('ordered_list'), (match) => ({ order: Number(match[1]), tight: true })),
        wrappingInputRule(/^\s*[-*]\s$/, node('bullet_list'), { tight: true }),
        textblockTypeInputRule(/^(#{2,4})\s$/, node('heading'), (match) => ({ level: match[1]!.length })),
    ],
});

const newLine: Command = (state, dispatch) => {
    dispatch?.(state.tr.replaceSelectionWith(node('hard_break').create()).scrollIntoView());
    return true;
};

const keys = keymap({
    'Mod-z': undo,
    'Mod-y': redo,
    'Shift-Mod-z': redo,
    'Mod-b': toggleMark(mark('strong')),
    'Mod-i': toggleMark(mark('em')),
    'Shift-Enter': newLine,
    Enter: splitListItem(node('list_item')),
    'Mod-]': sinkListItem(node('list_item')),
    'Mod-[': liftListItem(node('list_item')),
});

function inside(state: EditorState, name: string, attrs: Record<string, unknown> = {}) {
    const { $from } = state.selection;
    for (let depth = $from.depth; depth > 0; depth--) {
        const parent = $from.node(depth);
        if (parent.type.name === name) return Object.entries(attrs).every(([key, value]) => parent.attrs[key] === value);
    }
    return false;
}

function hasMark(state: EditorState, name: string) {
    const { from, to, empty, $from } = state.selection;
    return empty
        ? Boolean(mark(name).isInSet(state.storedMarks ?? $from.marks()))
        : state.doc.rangeHasMark(from, to, mark(name));
}

/** the whole link around the cursor, so it can be changed without selecting it */
function linkAt(state: EditorState) {
    const { $from, from, to } = state.selection;
    const link = mark('link').isInSet($from.marks()) ?? mark('link').isInSet($from.nodeAfter?.marks ?? []);
    if (!link) return { from, to, href: '' };
    let start = $from.start();
    let found = { from, to, href: link.attrs.href as string };
    let open: number | undefined;
    $from.parent.forEach((child) => {
        const end = start + child.nodeSize;
        if (link.isInSet(child.marks)) {
            open ??= start;
            if (open <= from && end >= from) found = { ...found, from: open, to: end };
        } else open = undefined;
        start = end;
    });
    return found;
}

const icon = (path: string) => (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
        <path d={path} fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
);
const ICONS = {
    bullets: icon('M8 5h9M8 10h9M8 15h9M3.5 5h.01M3.5 10h.01M3.5 15h.01'),
    numbers: icon('M9 5h8M9 10h8M9 15h8M3 4l1.5-1v4M3 12.2c.3-1.4 2.6-1.2 2.4.2-.1.8-2.4 2.6-2.4 2.6h2.6'),
    quote: icon('M4 4v12M8 6h9M8 10h9M8 14h5'),
    link: icon('M8.5 11.5a3.5 3.5 0 0 0 5 0l2.5-2.5a3.5 3.5 0 0 0-5-5l-1 1M11.500 8.500a3.500 3.500 0 0 0-5 0L4 11a3.500 3.500 0 0 0 5 5l1-1'),
    picture: icon('M3 4h14v12H3zM3 13l4-4 4 4 2-2 4 4M13 7.500h.010'),
    undo: icon('M7 4 3.500 7.500 7 11M4 7.500h8a4 4 0 0 1 0 8H8'),
    redo: icon('M13 4l3.500 3.500L13 11M16 7.500H8a4 4 0 0 0 0 8h4'),
};

export function RichText({ id, label, value, onChange, pictureUrl, addPicture, pages }: RichTextProps) {
    const place = useRef<HTMLDivElement>(null);
    const view = useRef<EditorView>(null);
    const chooser = useRef<HTMLInputElement>(null);
    const latest = useRef({ onChange, pictureUrl });
    latest.current = { onChange, pictureUrl };

    const [state, setState] = useState<EditorState>();
    const [asText, setAsText] = useState(false);
    const [link, setLink] = useState<{ from: number; to: number; href: string }>();
    const [error, setError] = useState('');

    useEffect(() => {
        if (asText) return;
        const markdown = readMarkdown(value);
        const editor = new EditorView(place.current, {
            state: EditorState.create({ doc: markdown.doc, plugins: [rules, history(), keys, keymap(baseKeymap)] }),
            attributes: { id, role: 'textbox', 'aria-multiline': 'true', 'aria-label': label, class: 'prose' },
            nodeViews: {
                image: (image) => {
                    const dom = document.createElement('img');
                    dom.alt = image.attrs.alt ?? '';
                    void latest.current.pictureUrl(image.attrs.src).then((url) => url && (dom.src = url), () => {});
                    return { dom };
                },
            },
            dispatchTransaction(change) {
                const next = editor.state.apply(change);
                editor.updateState(next);
                setState(next);
                if (change.docChanged) latest.current.onChange(writeMarkdown(next.doc, markdown));
            },
        });
        view.current = editor;
        setState(editor.state);
        return () => {
            editor.destroy();
            view.current = null;
        };
    }, [asText]);

    const run = (command: Command) => {
        const editor = view.current;
        if (!editor) return;
        command(editor.state, editor.dispatch);
        editor.focus();
    };

    const list = (name: string): Command => {
        const other = name === 'bullet_list' ? 'ordered_list' : 'bullet_list';
        if (state && inside(state, name) && !inside(state, other)) return liftListItem(node('list_item'));
        return wrapInList(node(name), { tight: true });
    };

    const block = !state ? 'p' : [2, 3, 4].find((level) => inside(state, 'heading', { level })) ?? 'p';
    const setBlock = (value: string) =>
        run(value === 'p' ? setBlockType(node('paragraph')) : setBlockType(node('heading'), { level: Number(value) }));

    function saveLink(href: string) {
        const editor = view.current;
        if (!editor || !link) return;
        const target = href && !/^([a-z][a-z\d+.-]*:|\/|#|\.)/i.test(href) ? `https://${href}` : href;
        let { tr } = editor.state;
        if (link.from === link.to && target) {
            tr = tr.replaceWith(link.from, link.to, schema.text(pages.find((page) => page.link === href)?.name ?? href, [mark('link').create({ href: target })]));
        } else {
            tr = tr.removeMark(link.from, link.to, mark('link'));
            if (target) tr = tr.addMark(link.from, link.to, mark('link').create({ href: target }));
        }
        editor.dispatch(tr);
        setLink(undefined);
        editor.focus();
    }

    async function insertPicture(file: File | undefined) {
        const editor = view.current;
        if (!file || !editor) return;
        setError('');
        try {
            const src = await addPicture(file);
            const image = node('image').create({ src, alt: '' });
            editor.dispatch(editor.state.tr.replaceSelectionWith(image).scrollIntoView());
        } catch (problem) {
            setError((problem as Error).message);
        }
    }

    const button = (name: string, content: preact.ComponentChildren, action: () => void, active = false) => (
        <button type="button" class="tool" title={name} aria-label={name} aria-pressed={active}
            onMouseDown={(event) => event.preventDefault()} onClick={action}>
            {content}
        </button>
    );

    const selected = state?.selection && 'node' in state.selection
        ? (state.selection as unknown as { node: import('prosemirror-model').Node }).node
        : undefined;

    return (
        <div class="richtext">
            <div class="tools" role="toolbar" aria-label={`${label} tools`}>
                {!asText && state && (
                    <>
                        <select aria-label="Kind of text" value={String(block)} onChange={(event) => setBlock(event.currentTarget.value)}>
                            <option value="p">Text</option>
                            <option value="2">Heading</option>
                            <option value="3">Small heading</option>
                            {block === 4 && <option value="4">Smallest heading</option>}
                        </select>
                        {button('Bold', <b>B</b>, () => run(toggleMark(mark('strong'))), hasMark(state, 'strong'))}
                        {button('Italic', <i>I</i>, () => run(toggleMark(mark('em'))), hasMark(state, 'em'))}
                        {button('Link', ICONS.link, () => setLink(link ? undefined : linkAt(state)), hasMark(state, 'link'))}
                        {button('Bulleted list', ICONS.bullets, () => run(list('bullet_list')), inside(state, 'bullet_list'))}
                        {button('Numbered list', ICONS.numbers, () => run(list('ordered_list')), inside(state, 'ordered_list'))}
                        {button('Quote', ICONS.quote, () => run(inside(state, 'blockquote') ? lift : wrapIn(node('blockquote'))), inside(state, 'blockquote'))}
                        {button('Picture', ICONS.picture, () => chooser.current?.click())}
                        {button('Undo', ICONS.undo, () => run(undo))}
                        {button('Redo', ICONS.redo, () => run(redo))}
                    </>
                )}
                <button type="button" class="tool words" aria-pressed={asText} onClick={() => setAsText(!asText)}>
                    Markdown
                </button>
            </div>
            <input ref={chooser} type="file" accept={ACCEPT} hidden
                onChange={(event) => {
                    void insertPicture(event.currentTarget.files?.[0]);
                    event.currentTarget.value = '';
                }} />
            {link && <LinkForm key={link.from} href={link.href} pages={pages} onSave={saveLink} onClose={() => setLink(undefined)} />}
            {selected?.type.name === 'image' && (
                <div class="popup">
                    <label>
                        Describe the picture for people who can't see it
                        <input type="text" value={selected.attrs.alt ?? ''}
                            onChange={(event) => {
                                const at = state!.selection.from;
                                const editor = view.current!;
                                editor.dispatch(editor.state.tr.setNodeAttribute(at, 'alt', event.currentTarget.value));
                            }} />
                    </label>
                </div>
            )}
            {selected?.type.name === 'raw' && (
                <div class="popup">This part can't be shown the way it will look. Press Markdown to change it.</div>
            )}
            {asText ? (
                <textarea id={id} class="code" value={value} rows={Math.max(12, value.split('\n').length + 2)}
                    spellcheck={false} onInput={(event) => onChange(event.currentTarget.value)} />
            ) : (
                <div ref={place} />
            )}
            {error && <p class="mistake" role="alert">{error}</p>}
        </div>
    );
}

function LinkForm({ href, pages, onSave, onClose }: {
    href: string;
    pages: RichTextProps['pages'];
    onSave: (href: string) => void;
    onClose: () => void;
}) {
    const [address, setAddress] = useState(href);
    const input = useRef<HTMLInputElement>(null);
    useEffect(() => input.current?.focus(), []);
    return (
        <div class="popup" onKeyDown={(event) => {
            if (event.key === 'Escape') onClose();
            if (event.key === 'Enter') {
                event.preventDefault();
                onSave(address.trim());
            }
        }}>
            <label>
                Web address
                <input ref={input} type="text" value={address} placeholder="https://" onInput={(event) => setAddress(event.currentTarget.value)} />
            </label>
            <label>
                or a page here
                <select value={pages.some(({ link }) => link === address) ? address : ''} onChange={(event) => setAddress(event.currentTarget.value)}>
                    <option value="">Choose one</option>
                    {pages.map(({ name, kind, link }) => <option key={link} value={link}>{name} ({kind})</option>)}
                </select>
            </label>
            <div class="row">
                <button type="button" class="small primary" onClick={() => onSave(address.trim())}>Save link</button>
                {href && <button type="button" class="small" onClick={() => onSave('')}>Remove link</button>}
                <button type="button" class="small" onClick={onClose}>Cancel</button>
            </div>
        </div>
    );
}
