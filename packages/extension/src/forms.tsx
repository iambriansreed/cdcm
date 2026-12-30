// Changing the forms themselves: which boxes there are for a person, a talk or
// a setting. Only for people who run the website.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Field, Fields, FieldType } from '@iambriansreed/cdcm-core';
import { Order, Texts, move, readableProblem } from './fields.tsx';
import { asKind, keyFor, KINDS, kindsFor, newBox } from './forms.ts';
import { few, humanize, labelOf, nameOf, type Form, type Model } from './model.ts';

export function FormsPage({ model, onOpen }: { model: Model; onOpen: (path: string) => void }) {
    const edited = new Set(model.edits.map(({ path }) => path));
    return (
        <>
            <div class="heading"><h1>Forms</h1></div>
            <p>Each kind of content has a form with boxes to fill in. Here you choose which boxes there are and what they take.</p>
            <ul class="items">
                {model.forms.map((form) => (
                    <li key={form.path}>
                        <button type="button" onClick={() => onOpen(form.path)}>
                            <span class="name">{form.name}<small>{few(Object.entries(form.fields).map(([name, field]) => labelOf(name, field))) || 'No boxes yet'}</small></span>
                            {edited.has(form.path) && <span class="badge">Changed</span>}
                        </button>
                    </li>
                ))}
            </ul>
        </>
    );
}

export function FormPage({ model, path, later, flush, refresh, onBack, onCode }: { model: Model; path: string; onCode: (path: string) => void; later: (run: () => Promise<void>) => void; flush: () => Promise<void>; refresh: () => void; onBack: () => void }) {
    const form = model.forms.find((form) => form.path === path);
    const [fields, setFields] = useState<Fields>(form?.fields ?? {});
    const [round, setRound] = useState(0);
    if (!form) return <p>This was removed.</p>;

    async function undo() {
        await flush();
        await model.undo(path);
        setFields(model.forms.find((form) => form.path === path)?.fields ?? {});
        setRound(round + 1);
        refresh();
    }
    return (
        <>
            <button type="button" class="back" onClick={onBack}>← Forms</button>
            <div class="heading">
                <h1>The form for {form.name}</h1>
                {model.edits.some((edit) => edit.path === path) && <button type="button" onClick={() => void undo()}>Undo my changes</button>}
            </div>
            {form.path === '_data/site.edit.yml' && <p class="help">The title, description and address are always there.</p>}
            <Boxes key={round} model={model} form={form} fields={fields} old={form.before} isInside={false} path=""
                onChange={(next) => {
                    setFields(next);
                    later(() => model.editForm(path, next));
                }} />
            <p class="help after">
                Removing a box doesn't delete what people wrote in it, and the design may still show it.
                {form.isLayout && <> A new box shows up on the website once the design uses it. <button type="button" class="link" onClick={() => onCode(path)}>Edit the design</button></>}
            </p>
        </>
    );
}

type BoxesProps = { model: Model; form: Form; fields: Fields; old: Fields; isInside: boolean; path: string; onChange: (fields: Fields) => void };

function Boxes({ model, form, fields, old, isInside, path, onChange }: BoxesProps) {
    const [open, setOpen] = useState<string>();
    const [adding, setAdding] = useState<string>();
    const entries = Object.entries(fields);
    const set = (entries: [string, Field][]) => onChange(Object.fromEntries(entries));

    function add(event: Event) {
        event.preventDefault();
        event.stopPropagation();
        if (!adding?.trim()) return;
        const key = keyFor(adding, [...Object.keys(fields), ...Object.keys(old)], isInside);
        set([...entries, [key, newBox(key, adding)]]);
        setAdding(undefined);
        setOpen(key);
    }
    return (
        <div class="groups boxes">
            {entries.map(([name, field], index) => {
                const full = path ? `${path}.${name}` : name;
                const label = labelOf(name, field);
                const mistakes = model.problems.filter((problem) => problem.path === form.path && (form.isLayout ? problem.field : problem.field?.replace(/^[^.]+\./, '')) === full);
                const misfits = isInside ? [] : model.misfitsOf(form, name);
                // every list shows its items by this one
                const isName = !isInside && form.isLayout && (name === 'title' || (name === 'name' && !fields.title));
                return (
                    <div class="entry" key={name}>
                        <div class="row">
                            <button type="button" class="title" aria-expanded={open === name} onClick={() => setOpen(open === name ? undefined : name)}>
                                <span>{label}</span>
                                {(mistakes.length > 0 || misfits.length > 0) && <span class="badge bad">Fix this</span>}
                                <span class="when">{KINDS[field.type] ?? field.type}</span>
                            </button>
                            <Order index={index} count={entries.length} name={label} onMove={(to) => set(move(entries, index, to))}
                                {...(!isName && { onRemove: () => set(entries.filter((_, i) => i !== index)) })} />
                        </div>
                        {open === name && (
                            <div class="group">
                                <Box model={model} form={form} name={name} field={field} old={old[name]} isInside={isInside} path={full}
                                    onChange={(next) => set(entries.map((entry, i) => (i === index ? [name, next] : entry)))} />
                                {mistakes.map(({ message }) => <p class="mistake" role="alert" key={message}>{readableProblem(message)}</p>)}
                                {misfits.length > 0 && <p class="mistake" role="alert">{few(misfits)} {misfits.length === 1 ? "doesn't" : "don't"} fit this yet. You'll have to fix {misfits.length === 1 ? 'it' : 'them'} before you can save.</p>}
                                {form.isLayout && !isInside && <p class="help code-name">In the design: <code>{`{{ page.${name} }}`}</code></p>}
                            </div>
                        )}
                    </div>
                );
            })}
            {adding === undefined ? (
                <button type="button" class={isInside ? 'small' : ''} onClick={() => setAdding('')}>Add a box</button>
            ) : (
                <form class="adding" onSubmit={add}>
                    <label class="label" for={`new-box-${path}`}>What's it called?</label>
                    <div class="row">
                        <NameInput id={`new-box-${path}`} value={adding} onInput={setAdding} />
                        <button type="submit" class="primary" disabled={!adding.trim()}>Add</button>
                        <button type="button" onClick={() => setAdding(undefined)}>Cancel</button>
                    </div>
                </form>
            )}
        </div>
    );
}

function NameInput({ id, value, onInput }: { id: string; value: string; onInput: (text: string) => void }) {
    const box = useRef<HTMLInputElement>(null);
    useEffect(() => box.current?.focus(), []);
    return <input ref={box} id={id} type="text" value={value} placeholder="Such as Phone number" onInput={(event) => onInput(event.currentTarget.value)} />;
}

function Box({ model, form, name, field, old, isInside, path, onChange }: { model: Model; form: Form; name: string; field: Field; old: Field | undefined; isInside: boolean; path: string; onChange: (field: Field) => void }) {
    const id = `box-${path}`;
    const lists = model.site.types.map(({ name }) => name);
    /** an emptied setting is left out of the file */
    const set = (key: keyof Field, value: unknown) => {
        const { [key]: _, ...rest } = field;
        onChange((value === undefined || value === '' || value === false ? rest : { ...field, [key]: value }) as Field);
    };
    const isName = !isInside && form.isLayout && ['title', 'name'].includes(name);
    const kinds = isName ? [field.type] : kindsFor(old ?? field, !old, isInside);
    return (
        <>
            <div class="field">
                <label class="label" for={`${id}-label`}>Name</label>
                {/* the empty box is the name it had to begin with */}
                <input id={`${id}-label`} type="text" value={field.label ?? humanize(name)} onInput={(event) => set('label', event.currentTarget.value === humanize(name) ? undefined : event.currentTarget.value)} />
            </div>
            <div class="field">
                <label class="label" for={`${id}-type`}>What goes in it?</label>
                <select id={`${id}-type`} value={field.type} disabled={kinds.length < 2}
                    onChange={(event) => onChange(asKind(name, field, event.currentTarget.value as FieldType, { isInside, inFolders: form.inFolders, lists }))}>
                    {[...new Set([...kinds, field.type])].map((type) => <option key={type} value={type}>{KINDS[type]}</option>)}
                </select>
            </div>
            {field.type === 'select' && (
                <div class="field" role="group" aria-label="Choices">
                    <div class="label">Choices</div>
                    <Texts label="Choice" value={field.options} onChange={(options) => onChange({ ...field, options: options as string[] })} />
                </div>
            )}
            {field.type === 'reference' && (
                <div class="field">
                    <label class="label" for={`${id}-to`}>From which list?</label>
                    <select id={`${id}-to`} value={field.to} disabled={Boolean(old)} onChange={(event) => set('to', event.currentTarget.value)}>
                        {lists.map((name) => <option key={name} value={name}>{humanize(name)}</option>)}
                    </select>
                </div>
            )}
            {(field.type === 'list' || field.type === 'group') && (field.type === 'group' || field.fields || !old) && (
                <div class="field" role="group" aria-label={`Boxes in ${labelOf(name, field)}`}>
                    <div class="label">{field.type === 'list' ? 'Boxes in each entry' : 'Boxes in it'}</div>
                    {field.type === 'list' && !field.fields && <p class="help">Without any, each entry is a line of text.</p>}
                    <Boxes model={model} form={form} fields={field.fields ?? {}} old={old?.fields ?? {}} isInside path={path}
                        onChange={(fields) => set('fields', field.type === 'list' && !Object.keys(fields).length ? undefined : fields)} />
                </div>
            )}
            <div class="field">
                <label class="label" for={`${id}-help`}>Help<span class="optional"> optional</span></label>
                <input id={`${id}-help`} type="text" value={field.help ?? ''} placeholder="A tip shown above the box" onInput={(event) => set('help', event.currentTarget.value)} />
            </div>
            {['text', 'textarea'].includes(field.type) && (
                <div class="field">
                    <label class="label" for={`${id}-max`}>Longest it can be<span class="optional"> optional</span></label>
                    <input id={`${id}-max`} type="number" min={1} step={1} value={field.max ?? ''} placeholder="Letters and spaces" onInput={(event) => set('max', event.currentTarget.valueAsNumber > 0 ? event.currentTarget.valueAsNumber : undefined)} />
                </div>
            )}
            <div class="field checks">
                {field.type !== 'boolean' && <label class="check"><input type="checkbox" checked={Boolean(field.required)} disabled={isName} onChange={(event) => set('required', event.currentTarget.checked)} />Has to be filled in</label>}
                {(field.type === 'select' || field.type === 'reference') && <label class="check"><input type="checkbox" checked={Boolean(field.multiple)} onChange={(event) => set('multiple', event.currentTarget.checked)} />Can have more than one</label>}
                {field.type === 'select' && field.multiple && <label class="check"><input type="checkbox" checked={Boolean(field.ordered)} onChange={(event) => set('ordered', event.currentTarget.checked)} />People choose the order</label>}
            </div>
        </>
    );
}
