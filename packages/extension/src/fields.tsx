// One input for each kind of value a layout can ask for.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Field, Fields, Item, Problem } from '@iambriansreed/cdcm-core';
import { humanize, isFolder, labelOf, nameOf, type Model } from './model.ts';
import { ACCEPT, readPicture } from './pictures.ts';
import { RichText } from './richtext.tsx';
import type { Values } from './write.ts';

export type Context = {
    model: Model;
    /** the file the text is in, which its links and pictures start from */
    fileOf: (name: string) => string;
    problems: Problem[];
    item?: Item;
    refresh: () => void;
};

type Props = {
    field: Field;
    /** where it is, such as `schedule[2].room` */
    path: string;
    name: string;
    value: unknown;
    onChange: (value: unknown) => void;
    context: Context;
};

const folderOf = (path: string) => path.split('/').slice(0, -1);

/** how a text in one file refers to another file: `../people/brian-reed` */
export function relative(from: string, to: string) {
    const [start, end] = [folderOf(from), to.split('/')];
    while (start.length && end.length > 1 && start[0] === end[0]) {
        start.shift();
        end.shift();
    }
    return [...start.map(() => '..'), ...end.map(encodeURIComponent)].join('/');
}

function follow(from: string, link: string) {
    if (link.startsWith('/')) return link.slice(1);
    const parts = folderOf(from);
    for (const part of decodeURIComponent(link).split('/'))
        if (part === '..') parts.pop();
        else if (part !== '.') parts.push(part);
    return parts.join('/');
}

export function readableProblem(message: string) {
    if (message === 'is required') return 'This is required.';
    const text = message.replaceAll('`', '').replace(/, without quotes$/, '');
    return `This ${text}.`;
}

export function FieldInput(props: Props) {
    const { field, path, name, context, value } = props;
    const id = `field-${path}`;
    const label = labelOf(name, field);
    const mistakes = context.problems.filter((problem) => {
        if (problem.field === path) return true;
        // a list's or group's own inputs show the rest
        const plain = field.type === 'select' || field.type === 'reference' || (field.type === 'list' && !field.fields);
        return plain && problem.field?.startsWith(`${path}[`);
    });
    const isMany = field.type === 'group' || field.type === 'list' || (field.type === 'select' && field.multiple) || field.type === 'image';
    const Label = isMany ? 'div' : 'label';
    const length = typeof value === 'string' ? value.length : 0;

    if (field.type === 'boolean')
        return (
            <div class="field">
                <label class="check">
                    <input id={id} type="checkbox" checked={value === true} onChange={(event) => props.onChange(event.currentTarget.checked)} />
                    {label}
                </label>
                <Help field={field} />
            </div>
        );

    return (
        <div class={`field ${field.type}`} {...(isMany && { role: 'group', 'aria-labelledby': `${id}-label` })}>
            <div class="top">
                <Label class="label" id={`${id}-label`} {...(!isMany && { htmlFor: id })}>
                    {label}
                    {!field.required && field.type !== 'group' && <span class="optional"> optional</span>}
                </Label>
                {field.max && field.type !== 'list' && length > field.max * 0.8 && (
                    <span class={length > field.max ? 'count over' : 'count'}>{field.max - length} left</span>
                )}
            </div>
            <Help field={field} />
            <Input {...props} id={id} label={label} />
            {mistakes.map((problem) => (
                <p class="mistake" role="alert" key={problem.message}>{readableProblem(problem.message)}</p>
            ))}
        </div>
    );
}

const Help = ({ field }: { field: Field }) => (field.help ? <p class="help">{field.help}</p> : null);

function Input(props: Props & { id: string; label: string }) {
    const { field, id, value, onChange, context, name, label } = props;
    const text = value === undefined || value === null ? '' : String(value);
    const plain = { id, value: text, required: field.required, onInput: (event: { currentTarget: { value: string } }) => onChange(event.currentTarget.value) };

    switch (field.type) {
        case 'textarea':
            return <TextArea {...plain} />;
        case 'code':
            return <textarea {...plain} class="code" rows={Math.max(10, text.split('\n').length + 2)} spellcheck={false} />;
        case 'number':
            return (
                <input {...plain} type="number" step="any"
                    onInput={(event) => onChange(event.currentTarget.value === '' ? undefined : event.currentTarget.valueAsNumber)} />
            );
        case 'date':
            // a date the calendar can't show stays visible, so it can be fixed
            return !text || /^\d{4}-\d\d-\d\d$/.test(text) ? <input {...plain} type="date" /> : <input {...plain} type="text" />;
        case 'datetime': {
            const simple = !text || /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d$/.test(text);
            return simple ? <input {...plain} value={text.replace(' ', 'T')} type="datetime-local" /> : <input {...plain} type="text" />;
        }
        case 'color':
            return <Color {...plain} label={label} />;
        case 'email':
            return <input {...plain} type="email" />;
        case 'url':
            return <input {...plain} type="text" inputMode="url" placeholder="https://" />;
        case 'select':
            return field.multiple ? <Checks {...props} /> : <Choice {...props} options={(field.options ?? []).map((option) => ({ id: option, name: option }))} />;
        case 'reference':
            return <Reference {...props} />;
        case 'list':
            return field.fields ? <Groups {...props} /> : <Texts {...props} />;
        case 'group':
            return <Group {...props} fields={field.fields ?? {}} />;
        case 'image':
            return context.item && isFolder(context.item) && field.file ? <Picture {...props} /> : <PicturePath {...props} />;
        case 'wysiwyg': {
            const { model } = context;
            const file = context.fileOf(name);
            return (
                <RichText id={id} label={label} value={text} onChange={onChange}
                    pictureUrl={async (src) => (/^(https?:|data:image\/)/.test(src) ? src : model.picture(follow(file, src)))}
                    addPicture={async (chosen) => relative(file, await model.addPicture(chosen.name, await readPicture(chosen)))}
                    pages={model.site.items
                        .filter((item) => item !== context.item)
                        .map((item) => ({ name: nameOf(item), kind: humanize(item.type), link: relative(file, item.path) }))
                        .sort((a, b) => a.name.localeCompare(b.name))} />
            );
        }
        default:
            return <input {...plain} type="text" />;
    }
}

function TextArea(props: { id: string; value: string; onInput: (event: { currentTarget: { value: string } }) => void }) {
    const ref = useRef<HTMLTextAreaElement>(null);
    useEffect(() => {
        const box = ref.current!;
        box.style.height = 'auto';
        box.style.height = `${box.scrollHeight + 2}px`;
    }, [props.value]);
    return <textarea ref={ref} rows={3} {...props} />;
}

type Option = { id: string; name: string };

function Choice({ id, value, onChange, options, field }: Props & { id: string; options: Option[] }) {
    const text = value === undefined || value === null ? '' : String(value);
    return (
        <select id={id} value={text} onChange={(event) => onChange(event.currentTarget.value)}>
            <option value="">{field.required ? 'Choose one' : 'None'}</option>
            {text && !options.some((option) => option.id === text) && <option value={text}>{text}</option>}
            {options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
        </select>
    );
}

const asList = (value: unknown) => (Array.isArray(value) ? value : value === undefined || value === null || value === '' ? [] : [value]);

/** the box works for a color somebody copied, and the square for one they pick */
function Color({ id, value, label, required, onInput }: { id: string; value: string; label: string; required?: boolean; onInput: (event: { currentTarget: { value: string } }) => void }) {
    return (
        <div class="row color">
            <input type="color" aria-label={`Pick ${label}`} value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff'} onInput={onInput} />
            <input id={id} type="text" value={value} required={required} placeholder="#000000" spellcheck={false} maxLength={7} onInput={onInput} />
        </div>
    );
}

function Checks(props: Props) {
    const { value, onChange, field } = props;
    const chosen = asList(value).map(String);
    if (field.ordered && field.multiple)
        return (
            <div class="ordered">
                {[...chosen, ...(field.options ?? []).filter((option) => !chosen.includes(option))].map((option, index) => (
                    <div class="row" key={option}>
                        <label class="check">
                            <input type="checkbox" checked={index < chosen.length} onChange={(event) => onChange(event.currentTarget.checked ? [...chosen, option] : chosen.filter((other) => other !== option))} />
                            {option}
                        </label>
                        {index < chosen.length && (
                            <span class="order">
                                <button type="button" class="tool" disabled={index === 0} aria-label={`Move ${option} up`} title="Move up" onClick={() => onChange(move(chosen, index, index - 1))}>↑</button>
                                <button type="button" class="tool" disabled={index === chosen.length - 1} aria-label={`Move ${option} down`} title="Move down" onClick={() => onChange(move(chosen, index, index + 1))}>↓</button>
                            </span>
                        )}
                    </div>
                ))}
            </div>
        );
    return (
        <div class="checks">
            {(field.options ?? []).map((option) => (
                <label class="check" key={option}>
                    <input type="checkbox" checked={chosen.includes(option)}
                        onChange={(event) => onChange(event.currentTarget.checked ? [...chosen, option] : chosen.filter((other) => other !== option))} />
                    {option}
                </label>
            ))}
        </div>
    );
}

function Reference(props: Props & { id: string }) {
    const { field, value, onChange, context, id } = props;
    const options = context.model.site.items
        .filter((item) => item.type === field.to)
        .map((item) => ({ id: item.id, slug: item.values.slug, name: nameOf(item) }))
        .sort((a, b) => a.name.localeCompare(b.name));
    if (!field.multiple) return <Choice {...props} options={options} />;

    const chosen = asList(value).map(String);
    const left = options.filter((option) => !chosen.includes(option.id) && !chosen.includes(String(option.slug)));
    return (
        <div class="chosen">
            {chosen.map((entry, index) => (
                <span class="chip" key={entry}>
                    {options.find((option) => option.id === entry || option.slug === entry)?.name ?? entry}
                    <button type="button" aria-label={`Remove ${entry}`} onClick={() => onChange(chosen.filter((_, i) => i !== index))}>×</button>
                </span>
            ))}
            <select id={id} value="" onChange={(event) => {
                if (event.currentTarget.value) onChange([...chosen, event.currentTarget.value]);
                event.currentTarget.value = '';
            }}>
                <option value="">{chosen.length ? 'Add another' : 'Choose one'}</option>
                {left.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
        </div>
    );
}

export const move = <T,>(list: T[], from: number, to: number) => {
    const next = [...list];
    next.splice(to, 0, ...next.splice(from, 1));
    return next;
};

export function Order({ index, count, onMove, onRemove, name }: { index: number; count: number; onMove: (to: number) => void; onRemove?: () => void; name: string }) {
    return (
        <span class="order">
            <button type="button" class="tool" disabled={index === 0} aria-label={`Move ${name} up`} title="Move up" onClick={() => onMove(index - 1)}>↑</button>
            <button type="button" class="tool" disabled={index === count - 1} aria-label={`Move ${name} down`} title="Move down" onClick={() => onMove(index + 1)}>↓</button>
            <button type="button" class="tool" aria-label={`Remove ${name}`} title="Remove" disabled={!onRemove} onClick={onRemove}>×</button>
        </span>
    );
}

export function Texts({ value, onChange, label }: Pick<Props, 'value' | 'onChange'> & { label: string }) {
    const list = asList(value).map(String);
    return (
        <div class="texts">
            {list.map((entry, index) => (
                <div class="row" key={index}>
                    <input type="text" aria-label={`${label} ${index + 1}`} value={entry}
                        onInput={(event) => onChange(list.map((other, i) => (i === index ? event.currentTarget.value : other)))} />
                    <Order index={index} count={list.length} name={`${label} ${index + 1}`}
                        onMove={(to) => onChange(move(list, index, to))} onRemove={() => onChange(list.filter((_, i) => i !== index))} />
                </div>
            ))}
            <button type="button" class="small" onClick={() => onChange([...list, ''])}>Add a line</button>
        </div>
    );
}

export function Group({ fields, value, onChange, path, context }: Pick<Props, 'value' | 'onChange' | 'path' | 'context'> & { fields: Fields }) {
    const values = (value ?? {}) as Values;
    return (
        <div class="group">
            {Object.entries(fields).map(([name, field]) => (
                <FieldInput key={name} name={name} field={field} path={path ? `${path}.${name}` : name} value={values[name]} context={context}
                    onChange={(next) => {
                        const { [name]: _, ...rest } = values;
                        // an emptied box is left out of the file, and a filled one keeps its place
                        const isGone = next === undefined || next === '' || (Array.isArray(next) && next.length === 0);
                        onChange(isGone ? rest : { ...values, [name]: next });
                    }} />
            ))}
        </div>
    );
}

/** what a closed row says: the first thing that names it, and when it happens */
function summary(entry: Values, fields: Fields, model: Model) {
    let title = '';
    let when = '';
    for (const [name, field] of Object.entries(fields)) {
        const value = entry[name];
        if (typeof value !== 'string' || !value) continue;
        if (field.type === 'date' || field.type === 'datetime') {
            const date = new Date(field.type === 'date' ? `${value}T00:00` : value);
            if (!when && !Number.isNaN(date.getTime()))
                when = date.toLocaleString(undefined, {
                    weekday: 'short', month: 'short', day: 'numeric',
                    ...(field.type === 'datetime' && { hour: 'numeric', minute: '2-digit' }),
                });
        } else if (!title) {
            const item = field.type === 'reference' && model.site.items.find((item) => item.type === field.to && (item.id === value || item.values.slug === value));
            title = item ? nameOf(item) : value;
        }
    }
    return { title: title || 'New entry', when };
}

function Groups({ field, value, onChange, path, context }: Props) {
    const list = asList(value) as Values[];
    const fields = field.fields!;
    const [open, setOpen] = useState<number>();
    return (
        <div class="groups">
            {list.map((entry, index) => {
                const { title, when } = summary(entry, fields, context.model);
                const mistakes = context.problems.some((problem) => problem.field?.startsWith(`${path}[${index}]`));
                return (
                    <div class="entry" key={index}>
                        <div class="row">
                            <button type="button" class="title" aria-expanded={open === index} onClick={() => setOpen(open === index ? undefined : index)}>
                                <span>{title}</span>
                                {mistakes && <span class="badge bad">Fix this</span>}
                                <span class="when">{when}</span>
                            </button>
                            <Order index={index} count={list.length} name={title}
                                onMove={(to) => {
                                    onChange(move(list, index, to));
                                    if (open === index) setOpen(to);
                                    else if (open === to) setOpen(index);
                                }}
                                onRemove={() => {
                                    onChange(list.filter((_, i) => i !== index));
                                    setOpen(undefined);
                                }} />
                        </div>
                        {open === index && (
                            <Group fields={fields} value={entry} path={`${path}[${index}]`} context={context}
                                onChange={(next) => onChange(list.map((other, i) => (i === index ? (next as Values) : other)))} />
                        )}
                    </div>
                );
            })}
            <button type="button" class="small" onClick={() => {
                onChange([...list, {}]);
                setOpen(list.length);
            }}>Add an entry</button>
        </div>
    );
}

function usePicture(model: Model, path: string | undefined, version: unknown) {
    const [url, setUrl] = useState<string>();
    useEffect(() => {
        let current = true;
        setUrl(undefined);
        if (path) model.picture(path).then((next) => current && setUrl(next), () => {});
        return () => void (current = false);
    }, [path, version]);
    return url;
}

export function Thumbnail({ model, path }: { model: Model; path: string | undefined }) {
    const url = usePicture(model, path, path && model.changes.get(path));
    return <span class="thumbnail">{url && <img src={url} alt="" />}</span>;
}

function PictureBox({ url, id, onFile, onRemove, has }: { url: string | undefined; id: string; has: boolean; onFile: (file: File) => Promise<void>; onRemove: () => void }) {
    const chooser = useRef<HTMLInputElement>(null);
    const [error, setError] = useState('');
    const [over, setOver] = useState(false);
    const take = async (file: File | undefined) => {
        if (!file) return;
        setError('');
        try {
            await onFile(file);
        } catch (problem) {
            setError((problem as Error).message);
        }
    };
    return (
        <div class={over ? 'picture over' : 'picture'}
            onDragOver={(event) => { event.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(event) => { event.preventDefault(); setOver(false); void take(event.dataTransfer?.files[0]); }}>
            {url ? <img src={url} alt="The current picture" /> : <span class="empty">{has ? 'Loading' : 'Drop a picture here'}</span>}
            <div class="row">
                <button type="button" class="small" id={id} onClick={() => chooser.current?.click()}>{has ? 'Replace picture' : 'Choose a picture'}</button>
                {has && <button type="button" class="small" onClick={onRemove}>Remove</button>}
            </div>
            <input ref={chooser} type="file" accept={ACCEPT} hidden onChange={(event) => {
                void take(event.currentTarget.files?.[0]);
                event.currentTarget.value = '';
            }} />
            {error && <p class="mistake" role="alert">{error}</p>}
        </div>
    );
}

function Picture({ id, name, context }: Props & { id: string }) {
    const { model, refresh } = context;
    // chosen pictures are saved by themselves, so the form's own copy can be behind
    const item = model.site.items.find((item) => item.path === context.item!.path) ?? context.item!;
    const path = item.values[name] as string | undefined;
    const url = usePicture(model, path, path && model.changes.get(path));
    return (
        <PictureBox id={id} url={url} has={Boolean(path)}
            onFile={async (file) => {
                await model.setPicture(item, name, await readPicture(file));
                refresh();
            }}
            onRemove={() => void model.setPicture(item, name, undefined).then(refresh)} />
    );
}

/** a picture kept in the shared folder, with its address in the page */
function PicturePath({ id, value, onChange, context, name }: Props & { id: string }) {
    const { model } = context;
    const text = typeof value === 'string' ? value : '';
    const isElsewhere = /^https?:/.test(text);
    const url = usePicture(model, text && !isElsewhere ? follow(context.fileOf(name), text) : undefined, model.changes.size);
    return (
        <PictureBox id={id} url={isElsewhere ? text : url} has={Boolean(text)}
            onFile={async (file) => onChange(`/${await model.addPicture(file.name, await readPicture(file))}`)}
            onRemove={() => onChange('')} />
    );
}
