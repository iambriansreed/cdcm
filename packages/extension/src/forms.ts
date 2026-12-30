// The settings behind each form: which boxes it has, and what they take. They
// live in the header of a layout or in an `.edit.yml` file, and the rest of
// that file stays exactly as it was.
import { Document, isCollection, isMap, isScalar, parseDocument } from 'yaml';
import type { Field, Fields, FieldType } from '@iambriansreed/cdcm-core';
import { humanize, slugify } from './model.ts';
import type { Values } from './write.ts';

const YAML = { schema: 'core' } as const;
const HEADER = /^(\uFEFF?\s*---[ \t]*\r?\n)([\s\S]*?\r?\n)?(---[ \t]*(?:\r?\n|$))/;

/** the settings at the top of a file with their `---` lines, and what comes after */
export function splitHeader(text: string): [head: string, body: string] {
    const head = text.match(HEADER)?.[0] ?? '';
    return [head, text.slice(head.length)];
}

const isGroup = (value: unknown): value is Values => typeof value === 'object' && value !== null && !Array.isArray(value);

/** `website: url` and `website: { type: url }` are the same */
function normal(raw: unknown): Fields {
    if (!isGroup(raw)) return {};
    return Object.fromEntries(
        Object.entries(raw).map(([name, value]) => {
            const field = isGroup(value) ? value : { type: value };
            return [name, { ...field, ...(field.fields !== undefined && { fields: normal(field.fields) }) }];
        })
    ) as Fields;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** `undefined` when the file doesn't say */
export function readForm(text: string, isLayout: boolean): Fields | undefined {
    const yaml = isLayout ? (text.match(HEADER)?.[2] ?? '') : text;
    const all: unknown = parseDocument(yaml, YAML).toJS();
    const raw = isGroup(all) ? all[isLayout ? 'edit' : 'fields'] : undefined;
    return raw === undefined || raw === null ? undefined : normal(raw);
}

export function writeForm(text: string, isLayout: boolean, fields: Fields): string {
    if (!isLayout) return writeFields(text || 'type: group\n', 'fields', fields);
    const match = text.match(HEADER);
    if (!match) return `---\n${writeFields('', 'edit', fields)}---\n${text}`;
    return `${match[1]}${writeFields(match[2] ?? '', 'edit', fields)}${match[3]}${text.slice(match[0].length)}`;
}

function writeFields(text: string, key: string, wanted: Fields): string {
    const fields = JSON.parse(JSON.stringify(wanted)) as Fields;
    const doc = parseDocument(text, YAML);
    const old = normal((doc.toJS() as Values | null)?.[key]);
    if (same(old, fields)) return text;

    const lineOf = (offset: number) => text.lastIndexOf('\n', offset - 1) + 1;
    /** with the comments above it */
    const startOf = (offset: number) => {
        let start = lineOf(offset);
        while (start > 0 && /^\s*#/.test(text.slice(lineOf(start - 1), start))) start = lineOf(start - 1);
        return start;
    };
    const keyAt = (pair: { key: unknown }) => (isScalar(pair.key) && pair.key.range ? pair.key.range[0] : 0);

    const pairs = isMap(doc.contents) && !doc.contents.flow ? doc.contents.items : [];
    const at = pairs.findIndex((pair) => isScalar(pair.key) && pair.key.value === key);
    const map = pairs[at]?.value;
    const end = at >= 0 && pairs[at + 1] ? startOf(keyAt(pairs[at + 1]!)) : text.length;

    const kept = new Map<string, string>();
    let indent = '  ';
    let from = at < 0 ? text.length : lineOf(keyAt(pairs[at]!));
    let top = `${key}:\n`;
    if (isMap(map) && !map.flow && map.items.length) {
        const starts = map.items.map((pair, i) => (i ? startOf(keyAt(pair)) : lineOf(keyAt(pair))));
        indent = text.slice(starts[0], keyAt(map.items[0]!));
        map.items.forEach((pair, i) => kept.set(String((pair.key as { value: unknown }).value), withEnd(text.slice(starts[i], starts[i + 1] ?? end))));
        from = starts[0]!;
        top = '';
    }
    const names = Object.keys(fields);
    const lines = names.map((name) => (kept.has(name) && same(old[name], fields[name]) ? kept.get(name)! : printField(name, fields[name]!, indent)));
    const before = text.slice(0, from);
    const block = names.length ? top + lines.join('') : top ? `${key}: {}\n` : `${indent}{}\n`;
    const result = withEnd(before) + block + text.slice(end);

    // unusual files are written again from scratch rather than wrongly
    const check = parseDocument(result, YAML);
    if (!check.errors.length && same(normal((check.toJS() as Values)?.[key]), fields)) return result;
    doc.set(key, doc.createNode(fields));
    return withEnd(doc.toString({ lineWidth: 0 }));
}
const withEnd = (text: string) => (text && !text.endsWith('\n') ? `${text}\n` : text);

function printField(name: string, { fields, ...settings }: Field, indent: string): string {
    const entries = Object.entries(settings);
    const start = `${indent}${inline(name)}:`;
    if (fields)
        return [`${start}\n`, ...entries.map(([key, value]) => `${indent}  ${key}: ${inline(value)}\n`), `${indent}  fields:${Object.keys(fields).length ? '' : ' {}'}\n`,
            ...Object.entries(fields).map(([name, field]) => printField(name, field, `${indent}    `))].join('');
    if (entries.length === 1) return `${start} ${inline(settings.type)}\n`;
    return `${start} { ${entries.map(([key, value]) => `${key}: ${inline(value)}`).join(', ')} }\n`;
}

/** a value that can stand inside `{ }` */
function inline(value: unknown) {
    const doc = new Document([value], YAML);
    if (isCollection(doc.contents)) doc.contents.flow = true;
    return doc.toString({ lineWidth: 0, flowCollectionPadding: false }).trim().slice(1, -1);
}

// ---------- the kinds of boxes ----------

export const KINDS: Record<FieldType, string> = {
    text: 'One line of text',
    textarea: 'A few lines of text',
    wysiwyg: 'Text with headings, links and pictures',
    select: 'A choice',
    reference: 'Something from another list',
    image: 'A picture',
    date: 'A date',
    datetime: 'A date and time',
    url: 'A link',
    email: 'An email address',
    number: 'A number',
    boolean: 'Yes or no',
    color: 'A color',
    list: 'A list',
    group: 'A few boxes together',
    code: 'Code',
};

const WORDS: FieldType[] = ['text', 'textarea', 'wysiwyg', 'code', 'select', 'date', 'datetime', 'url', 'email', 'number'];

/** what a box can become without losing what people already put in it */
export function kindsFor(field: Field, isNew: boolean, isInside: boolean): FieldType[] {
    const all = Object.keys(KINDS) as FieldType[];
    if (isNew) return all.filter((type) => !isInside || !['list', 'group'].includes(type));
    if (field.file) return field.type === 'image' ? ['image'] : ['wysiwyg', 'textarea', 'code'];
    return WORDS.includes(field.type) ? all.filter((type) => WORDS.includes(type)) : [field.type];
}

/** the same box as another kind, without the settings that kind doesn't have */
export function asKind(name: string, field: Field, type: FieldType, { isInside, inFolders, lists }: { isInside: boolean; inFolders: boolean; lists: string[] }): Field {
    const { label, help, required, max } = field;
    const isText = ['text', 'textarea', 'wysiwyg', 'code'].includes(type);
    const file = field.file && field.type !== 'image' && type !== 'image' && isText ? field.file : type === 'image' && !isInside && inFolders ? name : type === 'wysiwyg' && !isInside && inFolders && !field.file ? `${name}.md` : undefined;
    return {
        type,
        ...(label !== undefined && { label }),
        ...(help !== undefined && { help }),
        ...(required && { required }),
        ...(max && ['text', 'textarea'].includes(type) && { max }),
        ...(type === 'select' && { options: field.options ?? [] }),
        ...(type === 'reference' && { to: field.to ?? lists[0] ?? '' }),
        ...((type === 'select' || type === 'reference') && field.multiple && { multiple: true }),
        ...(type === 'select' && field.multiple && field.ordered && { ordered: true }),
        ...((type === 'list' || type === 'group') && field.fields && { fields: field.fields }),
        ...(type === 'group' && !field.fields && { fields: {} }),
        ...(file && { file }),
    };
}

/** these mean something else in a page */
const RESERVED = ['body', 'slug', 'edit', 'url', 'id', 'edit_url', 'content', 'site', 'page'];

/** what the design calls a box. It's never changed again, or what people filled in would get lost */
export function keyFor(label: string, taken: string[], isInside: boolean) {
    const words = slugify(label).replaceAll('-', '_') || 'box';
    const stem = /^\d/.test(words) ? `box_${words}` : words;
    const used = [...taken, ...(isInside ? [] : RESERVED)];
    let key = stem;
    for (let n = 2; used.includes(key); n++) key = `${stem}_${n}`;
    return key;
}

export const newBox = (key: string, label: string): Field => ({ type: 'text', ...(humanize(key) !== label.trim() && { label: label.trim() }) });
