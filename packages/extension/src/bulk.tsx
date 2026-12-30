// Changing many things at once. Like everything else in the editor, it all
// waits with the other changes until they save.
import type { Item } from '@iambriansreed/cdcm-core';
import { useEffect, useRef, useState } from 'preact/hooks';
import { exportCsv, fitsCell, isMany, parseCsv, plan, readFile, type Plan } from './csv.ts';
import { FieldInput } from './fields.tsx';
import { humanize, labelOf, nameOf, type Model } from './model.ts';
import { replaceIn } from './sift.ts';
import { isBlank, type Values } from './write.ts';

const things = (count: number) => (count === 1 ? '1 thing' : `${count} things`);
const few = (names: string[]) => (names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ').replace(/, ([^,]*)$/, ' and $1'));

export function download(model: Model, type: string, items: Item[]) {
    const url = URL.createObjectURL(new Blob([exportCsv(model.site, type, items)], { type: 'text/csv;charset=utf-8' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: `${type}.csv` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

type BarProps = { model: Model; type: string; chosen: Item[]; /** how many the list shows */ shown: number; onAll: () => void; onNone: () => void; onDone: () => void; refresh: () => void };

/** what to do with the ones they checked */
export function BulkBar({ model, type, chosen, shown, onAll, onNone, onDone, refresh }: BarProps) {
    const [open, setOpen] = useState<'change' | 'replace' | 'remove'>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    useEffect(() => void (chosen.length || setOpen(undefined)), [chosen.length]);

    async function run(action: () => Promise<void>) {
        setBusy(true);
        setError('');
        try {
            await action();
            onNone();
            setOpen(undefined);
            refresh();
        } catch (problem) {
            setError((problem as Error).message);
        } finally {
            setBusy(false);
        }
    }
    const toggle = (what: 'change' | 'replace' | 'remove', words: string) => (
        <button type="button" class="small" disabled={!chosen.length} aria-expanded={open === what} onClick={() => setOpen(open === what ? undefined : what)}>{words}</button>
    );
    const edited = new Set(model.edits.map(({ path }) => path));
    const unsaved = chosen.map(({ path }) => path).filter((path) => edited.has(path));
    const mentions = open === 'remove' ? model.mentionsOf(chosen) : [];
    return (
        <div class="bulk" role="group" aria-label="Change several at once">
            <div class="row">
                <label class="check all">
                    <input type="checkbox" checked={shown > 0 && chosen.length === shown} disabled={!shown}
                        indeterminate={chosen.length > 0 && chosen.length < shown}
                        onChange={() => (chosen.length === shown ? onNone() : onAll())} />
                    Select all {shown}
                </label>
                <span class="space" />
                <strong role="status">{chosen.length} selected</strong>
                <button type="button" class="small" onClick={onDone}>Done</button>
            </div>
            <div class="row acts">
                {toggle('change', 'Change')}
                {toggle('replace', 'Replace text')}
                <button type="button" class="small" disabled={!chosen.length || busy} onClick={() => void run(() => model.duplicate(chosen))}>Duplicate</button>
                <button type="button" class="small" disabled={!chosen.length} onClick={() => download(model, type, chosen)}>Download CSV</button>
                {unsaved.length > 0 && <button type="button" class="small" disabled={busy} onClick={() => void run(() => model.undo(...unsaved))}>Undo changes</button>}
                {toggle('remove', 'Remove')}
            </div>
            {error && <p class="mistake" role="alert">{error}</p>}
            {open === 'replace' && <ReplaceText chosen={chosen} busy={busy} onApply={(edits) => void run(() => model.editItems(edits))} />}
            {open === 'change' && <ChangeMany model={model} type={type} chosen={chosen} busy={busy} refresh={refresh} onApply={(edits) => void run(() => model.editItems(edits))} />}
            {open === 'remove' && (
                <div class="panel">
                    <p>Remove {few(chosen.map(nameOf))} from the website? You can undo this until you save.</p>
                    {mentions.length > 0 && <p class="mistake">{few(mentions)} {mentions.length === 1 ? 'refers' : 'refer'} to {chosen.length === 1 ? 'it' : 'some of these'}. You'll have to change that too before you can save.</p>}
                    <div class="row">
                        <button type="button" class="bad" disabled={busy} onClick={() => void run(() => model.removeItems(chosen))}>Remove {chosen.length}</button>
                        <button type="button" onClick={() => setOpen(undefined)}>Keep {chosen.length === 1 ? 'it' : 'them'}</button>
                    </div>
                </div>
            )}
        </div>
    );
}

function ReplaceText({ chosen, busy, onApply }: { chosen: Item[]; busy: boolean; onApply: (edits: { item: Item; values: Values }[]) => void }) {
    const [find, setFind] = useState('');
    const [replacement, setReplacement] = useState('');
    const edits = chosen.map((item) => ({ item, ...replaceIn(item, find, replacement) })).filter(({ count }) => count);
    const total = edits.reduce((sum, { count }) => sum + count, 0);
    return (
        <form class="panel" onSubmit={(event) => {
            event.preventDefault();
            if (total && !busy) onApply(edits);
        }}>
            <div class="field">
                <label class="label" for="bulk-find">Find</label>
                <input id="bulk-find" type="text" value={find} onInput={(event) => setFind(event.currentTarget.value)} />
            </div>
            <div class="field">
                <label class="label" for="bulk-replacement">Replace with</label>
                <input id="bulk-replacement" type="text" value={replacement} onInput={(event) => setReplacement(event.currentTarget.value)} />
            </div>
            <p role="status">{!find ? 'Capitals count, so "Loom" doesn\'t find "loom".' : total ? `Found ${total === 1 ? 'once' : `${total} times`} in ${few(edits.map(({ item }) => nameOf(item)))}.` : 'Not found in the ones you selected.'}</p>
            <button type="submit" class="primary" disabled={busy || !total}>{total && !replacement ? 'Take it out of' : 'Replace in'} {things(edits.length)}</button>
        </form>
    );
}

type How = 'add' | 'remove' | 'replace';

function ChangeMany({ model, type, chosen, busy, refresh, onApply }: { model: Model; type: string; chosen: Item[]; busy: boolean; refresh: () => void; onApply: (edits: { item: Item; values: Values }[]) => void }) {
    const { fields } = model.site.types.find(({ name }) => name === type)!;
    // a name or a whole text is never the same for all of them
    const choices = Object.entries(fields).filter(([name, field]) => fitsCell(field) && !['title', 'name', 'slug'].includes(name) && !['wysiwyg', 'code'].includes(field.type));
    const [name, setName] = useState('');
    const [value, setValue] = useState<unknown>();
    const [how, setHow] = useState<How>('add');
    const field = fields[name];
    if (!choices.length) return <div class="panel"><p>Nothing here can be the same for several of them.</p></div>;

    const list = (value: unknown) => (Array.isArray(value) ? value : isBlank(value) ? [] : [value]).filter((entry) => entry !== '');
    const next = (item: Item) => {
        if (!field || !isMany(field) || how === 'replace') return value;
        const [old, wanted] = [list(item.values[name]), list(value)];
        return how === 'add' ? [...old, ...wanted.filter((entry) => !old.includes(entry))] : old.filter((entry) => !wanted.includes(entry));
    };
    const isEmptying = Boolean(field) && isBlank(value);
    const isUseless = isEmptying && ((isMany(field!) && how !== 'replace') || field!.required);
    const label = field && labelOf(name, field);
    return (
        <form class="panel" onSubmit={(event) => {
            event.preventDefault();
            if (field && !isUseless) onApply(chosen.filter((item) => item.fields[name]).map((item) => ({ item, values: { ...item.values, [name]: next(item) } })));
        }}>
            <div class="field">
                <label class="label" for="bulk-field">What should change?</label>
                <select id="bulk-field" value={name} onChange={(event) => {
                    const chosen = event.currentTarget.value;
                    setName(chosen);
                    setValue(fields[chosen]?.type === 'boolean' ? false : undefined);
                }}>
                    <option value="">Choose one</option>
                    {choices.map(([name, field]) => <option key={name} value={name}>{labelOf(name, field)}</option>)}
                </select>
            </div>
            {field && isMany(field) && (
                <div class="checks how" role="radiogroup" aria-label={`What to do with ${label}`}>
                    {([['add', 'Add to what they have'], ['remove', 'Take away'], ['replace', 'Replace everything']] as const).map(([key, words]) => (
                        <label class="check" key={key}><input type="radio" name="how" checked={how === key} onChange={() => setHow(key)} />{words}</label>
                    ))}
                </div>
            )}
            {field && (
                <FieldInput key={name} name={name} path={`bulk-${name}`} field={field} value={value} onChange={setValue}
                    context={{ model, problems: [], refresh, fileOf: () => chosen[0]?.path ?? '' }} />
            )}
            {field && <button type="submit" class="primary" disabled={busy || isUseless}>{isEmptying ? `Empty ${label} in ${things(chosen.length)}` : `Change ${things(chosen.length)}`}</button>}
        </form>
    );
}

// ---------- spreadsheets ----------

export function CsvPage({ model, type, onBack, onDone, refresh }: { model: Model; type: string; onBack: () => void; onDone: () => void; refresh: () => void }) {
    const [rows, setRows] = useState<{ file: string; rows: string[][] }>();
    const [clears, setClears] = useState(false);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [over, setOver] = useState(false);
    const chooser = useRef<HTMLInputElement>(null);
    const title = humanize(type);
    const items = model.site.items.filter((item) => item.type === type).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));

    async function take(file: File | undefined) {
        if (!file) return;
        setError('');
        setRows(undefined);
        try {
            const rows = parseCsv(await readFile(file));
            plan(model.site, type, rows, { locale: navigator.language });
            setRows({ file: file.name, rows });
        } catch (problem) {
            setError((problem as Error).message);
        }
    }
    const planned = rows && plan(model.site, type, rows.rows, { clears, locale: navigator.language });
    async function apply({ added, changed }: Plan) {
        setBusy(true);
        try {
            await model.importRows(type, [...changed, ...added]);
            refresh();
            onDone();
        } catch (problem) {
            setBusy(false);
            setError((problem as Error).message);
        }
    }

    return (
        <>
            <button type="button" class="back" onClick={onBack}>← {title}</button>
            <div class="heading"><h1>{title} in a spreadsheet</h1></div>
            {!planned && (
                <>
                    <h2>Download</h2>
                    <p>{items.length ? `You get a CSV file with all ${items.length}, for Excel, Numbers or Google Sheets. Pictures aren't in it.` : 'The list is empty. You get a CSV file with the names of the columns, to fill in.'}</p>
                    <p><button type="button" onClick={() => download(model, type, items)}>Download CSV</button></p>
                    <h2 class="next">Upload</h2>
                    <p>Rows with the same ID or name change what's here. The other rows are added. You see what happens before anything changes, and nothing is ever removed.</p>
                </>
            )}
            <div class={over ? 'picture over' : 'picture'} hidden={Boolean(planned)}
                onDragOver={(event) => { event.preventDefault(); setOver(true); }}
                onDragLeave={() => setOver(false)}
                onDrop={(event) => { event.preventDefault(); setOver(false); void take(event.dataTransfer?.files[0]); }}>
                <span class="empty">Drop a CSV file here</span>
                <button type="button" class="small" onClick={() => chooser.current?.click()}>Choose a file</button>
                <input ref={chooser} type="file" accept=".csv,.tsv,.txt,text/csv" hidden onChange={(event) => {
                    void take(event.currentTarget.files?.[0]);
                    event.currentTarget.value = '';
                }} />
            </div>
            {error && <p class="mistake" role="alert">{error}</p>}
            {planned && <Preview plan={planned} file={rows.file} clears={clears} busy={busy} onClears={setClears} onApply={() => void apply(planned)} onCancel={() => setRows(undefined)} />}
        </>
    );
}

function Preview({ plan, file, clears, busy, onClears, onApply, onCancel }: { plan: Plan; file: string; clears: boolean; busy: boolean; onClears: (clears: boolean) => void; onApply: () => void; onCancel: () => void }) {
    const { added, changed, same, skipped, unknown } = plan;
    const top = useRef<HTMLHeadingElement>(null);
    useEffect(() => top.current?.focus(), []);
    const count = added.length + changed.length;
    const parts = [added.length && `${added.length} new`, changed.length && `${changed.length} changed`, same && `${same} the same`, skipped.length && `${skipped.length} skipped`].filter(Boolean);
    return (
        <div class="preview">
            <h2 ref={top} tabIndex={-1}>{file}: {parts.join(', ')}</h2>
            {unknown.length > 0 && <p class="note">{unknown.length === 1 ? 'One column has' : `${unknown.length} columns have`} no place here and won't be used: {unknown.join(', ')}.</p>}
            {skipped.length > 0 && (
                <div class="problems">
                    <ul>{skipped.map(({ number, reason }) => <li key={number}>Row {number} {reason}.</li>)}</ul>
                </div>
            )}
            {count > 0 && (
                <ul class="items">
                    {[...added.map((row) => ({ row, what: 'New' })), ...changed.map((row) => ({ row, what: 'Changed' }))].map(({ row, what }) => (
                        <li key={row.number} class="planned">
                            <span class="name">{row.name}{what === 'Changed' && <small>{row.changed.join(', ')}</small>}</span>
                            <span class="badge">{what}</span>
                        </li>
                    ))}
                </ul>
            )}
            <label class="check"><input type="checkbox" checked={clears} onChange={(event) => onClears(event.currentTarget.checked)} />Empty cells empty what's there. Otherwise they're left alone.</label>
            <div class="row actions">
                <button type="button" class="primary" disabled={busy || !count} onClick={onApply}>{busy ? 'Working on it' : count ? `Use ${count === 1 ? 'this row' : `these ${count} rows`}` : 'Nothing to change'}</button>
                <button type="button" disabled={busy} onClick={onCancel}>Choose another file</button>
            </div>
            <p class="help">This doesn't publish anything yet. You can look everything over and undo it before you save.</p>
        </div>
    );
}
