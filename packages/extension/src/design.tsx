// What the website looks like: the settings of its theme, the order of the home
// page, and for those who know how, the code.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Fields, Item } from '@iambriansreed/cdcm-core';
import type { CodeBox } from './codebox.ts';
import { FieldInput, Group, type Context } from './fields.tsx';
import { codeName, humanize, labelOf, nameOf, type Model } from './model.ts';
import { snippetFor } from './snippets.ts';
import type { Values } from './write.ts';

export const DESIGN = '_data/design.json';

type PageProps = { model: Model; later: (run: () => Promise<void>) => void; refresh: () => void };

const kindOf = (path: string) =>
    path.endsWith('.css') ? 'Styles' : path.startsWith('_includes/') ? 'Pieces that pages share' : path.startsWith('_layouts/') || path.endsWith('/layout.html') ? 'Layouts' : 'Pages with a list';
const KINDS = ['Layouts', 'Pages with a list', 'Pieces that pages share', 'Styles'];
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function DesignPage({ model, later, refresh, onCode }: PageProps & { onCode: (path: string) => void }) {
    const file = model.site.data.find(({ path, field }) => path === DESIGN && field);
    const [value, setValue] = useState((file?.value ?? {}) as Values);
    const [round, setRound] = useState(0);
    const home = model.site.items.find(({ path }) => path === 'pages/index.md' || path === 'pages/index.html' || path === 'pages/index');
    const edited = new Set(model.edits.map(({ path }) => path));
    const context: Context = { model, refresh, problems: model.problemsOf(DESIGN), fileOf: () => DESIGN };

    async function undo() {
        await model.undo(DESIGN);
        setValue((model.site.data.find(({ path }) => path === DESIGN)?.value ?? {}) as Values);
        setRound(round + 1);
        refresh();
    }
    return (
        <>
            <div class="heading">
                <h1>Design</h1>
                {edited.has(DESIGN) && <button type="button" onClick={() => later(undo)}>Undo my changes</button>}
            </div>
            {file ? (
                <div key={round}>
                    <Group fields={file.field!.fields ?? {}} path="design" value={value} context={context}
                        onChange={(next) => {
                            setValue(next as Values);
                            later(() => model.editData(DESIGN, next));
                        }} />
                    <Contrast values={value} />
                </div>
            ) : (
                <p>This website's theme has no colors or fonts to choose here. You can change its code below.</p>
            )}
            {home && <Sections model={model} home={home} later={later} refresh={refresh} />}
            <h2 class="next">Code</h2>
            <p>This is HTML with <a href="https://liquidjs.com/tutorials/intro-to-liquid.html" target="_blank" rel="noopener">Liquid</a>, and CSS. You see what it does before you publish.</p>
            {KINDS.map((kind) => {
                const files = model.codeFiles.filter((path) => kindOf(path) === kind);
                return files.length > 0 && (
                    <details key={kind} open={kind === 'Layouts'}>
                        <summary>{kind}</summary>
                        <ul class="items">
                            {files.map((path) => (
                                <li key={path}>
                                    <button type="button" onClick={() => onCode(path)}>
                                        <span class="name">{upper(codeName(path))}</span>
                                        {edited.has(path) && <span class="badge">Changed</span>}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </details>
                );
            })}
        </>
    );
}

/** what the home page shows, when its form has something people can put in order */
function Sections({ model, home, later, refresh }: PageProps & { home: Item }) {
    const [values, setValues] = useState(home.values);
    const fields = Object.entries(home.fields).filter(([, field]) => field.ordered);
    const context: Context = { model, item: home, refresh, problems: model.problemsOf(home.path), fileOf: () => home.path };
    if (!fields.length) return null;
    return (
        <>
            <h2 class="next">Home page</h2>
            {fields.map(([name, field]) => (
                <FieldInput key={name} name={name} path={name} field={field} value={values[name]} context={context}
                    onChange={(value) => {
                        const next = { ...values, [name]: value };
                        setValues(next);
                        later(() => model.editItem(home, next));
                    }} />
            ))}
        </>
    );
}

function brightness(color: unknown) {
    if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return;
    const [r, g, b] = [1, 3, 5].map((at) => {
        const part = parseInt(color.slice(at, at + 2), 16) / 255;
        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** text nobody can read is the one mistake a color picker makes easy */
function Contrast({ values }: { values: Values }) {
    const [text, background] = [brightness(values.text), brightness(values.background)];
    if (text === undefined || background === undefined) return null;
    const ratio = (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05);
    return ratio < 4.5 ? <p class="mistake" role="status">This text is hard to read on this background. Make one lighter or the other darker.</p> : null;
}

// ---------- code ----------

export function CodePage({ model, path, later, refresh, show, onShow, onBack, flush }: PageProps & { path: string; show: string; onShow: (item: string) => void; onBack: () => void; flush: () => Promise<void> }) {
    const parent = useRef<HTMLDivElement>(null);
    const box = useRef<CodeBox>(null);
    const [round, setRound] = useState(0);
    const [error, setError] = useState('');
    const types = model.site.types.filter(({ layout }) => layout === path);
    const isMain = path === '_layouts/index.html';

    useEffect(() => {
        let isCurrent = true;
        Promise.all([import('./codebox.ts'), model.readDesign()]).then(
            ([{ codeBox }]) => {
                if (!isCurrent) return;
                box.current = codeBox(parent.current!, model.codeIn(path), {
                    isCss: path.endsWith('.css'),
                    label: `The code of ${codeName(path)}`,
                    onChange: (text) => later(() => model.editCode(path, text)),
                });
            },
            (problem) => isCurrent && setError((problem as Error).message)
        );
        return () => {
            isCurrent = false;
            box.current?.destroy();
            box.current = null;
        };
    }, [round]);

    async function undo() {
        await flush();
        await model.undoCode(path);
        setRound(round + 1);
        refresh();
    }
    const fieldsOf = (type: string) => model.site.types.find(({ name }) => name === type)?.fields ?? {};
    const groups: { name: string; choices: [label: string, code: string][] }[] = [];
    if (types.length && !isMain) {
        // every page has a text, even when its form doesn't say so
        const fields: Fields = { ...types[0]!.fields };
        if (!fields.body && model.site.items.some((item) => item.type === types[0]!.name && item.fields.body)) fields.body = { type: 'wysiwyg', label: 'Text' };
        groups.push({ name: `From the form for ${types.map(({ name }) => humanize(name)).join(' and ')}`, choices: Object.entries(fields).map(([name, field]) => [labelOf(name, field), snippetFor(name, field, fieldsOf)]) });
    }
    const settings = model.site.data.find((file) => file.path === '_data/site.json')?.field?.fields ?? {};
    groups.push({ name: 'From the site settings', choices: Object.entries(settings).map(([name, field]) => [labelOf(name, field), snippetFor(name, field, fieldsOf, 'site')]) });
    groups.push({
        name: 'A list',
        choices: model.site.types.map(({ name, fields }) => [humanize(name), `<ul>\n    {% for entry in site.${name} %}\n    <li><a href="{{ entry.url }}">{{ entry.${fields.title ? 'title' : 'name'} }}</a></li>\n    {% endfor %}\n</ul>`]),
    });
    const examples = model.site.items.filter((item) => types.some(({ name }) => name === item.type)).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));

    return (
        <div class="coding">
            <button type="button" class="back" onClick={onBack}>← Design</button>
            <div class="heading">
                <h1>{upper(codeName(path))}</h1>
                {model.isCodeEdited(path) && <button type="button" onClick={() => void undo()}>Undo my changes</button>}
            </div>
            <div class="row code-bar">
                {!path.endsWith('.css') && (
                    <select aria-label="Insert" value="" onChange={(event) => {
                        if (event.currentTarget.value) box.current?.insert(event.currentTarget.value);
                        event.currentTarget.value = '';
                    }}>
                        <option value="">Insert</option>
                        {groups.map(({ name, choices }) => <optgroup key={name} label={name}>{choices.map(([label, code]) => <option key={label} value={code}>{label}</option>)}</optgroup>)}
                    </select>
                )}
                {examples.length > 1 && (
                    <select aria-label="Show in the preview" value={show} onChange={(event) => onShow(event.currentTarget.value)}>
                        {examples.map((item) => <option key={item.path} value={item.path}>Preview: {nameOf(item)}</option>)}
                    </select>
                )}
            </div>
            {error && <p class="mistake" role="alert">{error}</p>}
            <div class="codebox" ref={parent} />
        </div>
    );
}
