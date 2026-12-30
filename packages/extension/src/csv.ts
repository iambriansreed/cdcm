// A list as a spreadsheet, and back. Nothing here changes the website: `plan`
// says what a file would do, and the model does it after they've seen that.
import type { Field, Item, Site } from '@iambriansreed/cdcm-core';
import { labelOf, nameOf, slugify } from './model.ts';
import { isBlank, isEqual, type Values } from './write.ts';

// ---------- the file ----------

/** Excel uses `;` in many countries, and a copy from a sheet has tabs */
function separatorOf(text: string) {
    const line = text.replace(/"[^"]*"/g, '').split(/\r?\n/, 1)[0]!;
    const count = (separator: string) => line.split(separator).length;
    return [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0]!;
}

export function parseCsv(file: string): string[][] {
    const text = file.replace(/^\uFEFF/, '');
    const separator = separatorOf(text);
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let isQuoted = false;
    const endCell = () => {
        row.push(cell);
        cell = '';
    };
    const endRow = () => {
        endCell();
        if (row.some((cell) => cell.trim())) rows.push(row);
        row = [];
    };
    for (let i = 0; i < text.length; i++) {
        const char = text[i]!;
        if (isQuoted) {
            if (char !== '"') cell += char;
            else if (text[i + 1] === '"') cell += text[++i];
            else isQuoted = false;
        } else if (char === '"' && !cell.trim()) {
            cell = '';
            isQuoted = true;
        } else if (char === separator) endCell();
        else if (char === '\n') endRow();
        else if (char !== '\r') cell += char;
    }
    if (isQuoted) throw new Error("This file has a quote that never ends, so its rows can't be told apart.");
    if (cell || row.length) endRow();
    return rows;
}

/** a spreadsheet runs a cell that starts like this. The quote keeps it text, and comes off again in `plan` */
const RUNS = /^[=+\-@\t\r]/;
const guard = (text: string) => (RUNS.test(text) && Number.isNaN(Number(text)) ? `'${text}` : text);
const unguard = (text: string) => (text.startsWith("'") && RUNS.test(text.slice(1)) ? text.slice(1) : text);

const writeCell = (text: string) => (/[",;\t\r\n]|^\s|\s$/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);

/** the mark at the start tells Excel which alphabet it is */
const writeCsv = (rows: string[][]) => `\uFEFF${rows.map((row) => row.map(writeCell).join(',')).join('\r\n')}\r\n`;

// ---------- values ----------

/** pictures, and groups inside groups, don't fit in a cell */
export const fitsCell = (field: Field) => !['image', 'group'].includes(field.type) && !(field.type === 'list' && field.fields);

export const isMany = (field: Field) => field.type === 'list' || Boolean(field.multiple && ['select', 'reference'].includes(field.type));

const asList = (value: unknown) => (Array.isArray(value) ? value : isBlank(value) ? [] : [value]).map(String);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const isIt = (item: Item, reference: string) => item.id === reference || item.values.slug === reference;

function toCell(value: unknown, field: Field, site: Site): string {
    if (isBlank(value)) return '';
    const others = site.items.filter((item) => item.type === field.to);
    const show = (entry: string) => {
        const item = field.type === 'reference' && others.find((item) => isIt(item, entry));
        const name = item && nameOf(item);
        return name && !name.includes(';') && others.filter((other) => same(nameOf(other), name)).length === 1 ? name : entry;
    };
    if (!isMany(field)) return field.type === 'reference' ? show(String(value)) : String(value);
    const list = asList(value).map(show);
    // with a `;` inside one of them, each gets a line
    return list.some((entry) => entry.includes(';')) ? `${list.join('\n')}\n` : list.join('; ');
}

const DAY = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T,]+(.+))?$/;

/** a spreadsheet writes dates its own way. Is the day first in this column? */
function isDayFirst(cells: string[], locale: string | undefined) {
    const dates = cells.map((cell) => cell.trim().match(DAY)).filter((match) => match !== null);
    if (dates.some((match) => Number(match[1]) > 12)) return true;
    if (dates.some((match) => Number(match[2]) > 12)) return false;
    const parts = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'numeric' }).formatToParts(new Date());
    return parts.find(({ type }) => type === 'day' || type === 'month')?.type === 'day';
}

function readTime(text: string) {
    const match = text.trim().match(/^(\d{1,2}):(\d\d)(?::\d\d)?\s*([ap])?\.?m?\.?$/i);
    if (!match) return;
    let hour = Number(match[1]);
    if (match[3]) hour = (hour % 12) + (match[3].toLowerCase() === 'p' ? 12 : 0);
    return `${String(hour).padStart(2, '0')}:${match[2]}`;
}

function readDate(text: string, isTimed: boolean, dayFirst: boolean) {
    const match = text.match(DAY);
    const iso = text.match(/^(\d{4}-\d\d-\d\d)(?:[ T]+(.+))?$/);
    if (!match && !iso) return text;
    // written as it should be, with a space or a T
    if (isTimed && iso?.[2] && /^\d\d:\d\d/.test(iso[2]) && !/m\.?$/i.test(iso[2])) return text;
    const two = (part: string) => part.padStart(2, '0');
    const day = iso ? iso[1]! : `${match![3]}-${two(match![dayFirst ? 2 : 1]!)}-${two(match![dayFirst ? 1 : 2]!)}`;
    const rest = iso ? iso[2] : match![4];
    if (!isTimed) return rest && !/^0?0:00/.test(rest) ? text : day;
    // a time zone stays as it is
    const time = rest && (readTime(rest) ?? (iso ? rest : undefined));
    return time ? `${day}T${time}` : text;
}

/** what a cell means. What it can't read stays as it is, and the form says what's wrong with it */
function fromCell(cell: string, field: Field, site: Site, dayFirst: boolean): unknown {
    const text = unguard(cell.replaceAll('\r\n', '\n')).trim();
    if (!text) return undefined;
    if (isMany(field)) {
        const parts = (/\n/.test(cell.trimStart()) ? cell.split(/\r?\n/) : text.split(';')).map((part) => part.trim()).filter(Boolean);
        return [...new Set(parts.map((part) => readOne(part, field, site)))];
    }
    switch (field.type) {
        case 'number': {
            const number = Number(text);
            return Number.isNaN(number) ? text : number;
        }
        case 'boolean':
            return /^(true|yes|y|1|x|on)$/i.test(text) ? true : /^(false|no|n|0|off)$/i.test(text) ? false : text;
        case 'date':
        case 'datetime':
            return readDate(text, field.type === 'datetime', dayFirst);
        default:
            return readOne(text, field, site);
    }
}

function readOne(text: string, field: Field, site: Site): string {
    if (field.type === 'select') return field.options?.find((option) => same(option, text)) ?? text;
    if (field.type !== 'reference') return text;
    const others = site.items.filter((item) => item.type === field.to);
    const named = others.filter((item) => same(nameOf(item), text));
    return others.find((item) => isIt(item, text))?.id ?? (named.length === 1 ? named[0]!.id : text);
}

// ---------- a whole list ----------

const ID = 'ID';

export function exportCsv(site: Site, type: string, items: Item[]): string {
    const fields = Object.entries(site.types.find(({ name }) => name === type)!.fields).filter(([, field]) => fitsCell(field));
    const labels = fields.map(([name, field]) => labelOf(name, field));
    const isUnique = (label: string) => label !== ID && labels.filter((other) => same(other, label)).length === 1;
    const head = [ID, ...labels.map((label, i) => (isUnique(label) ? label : fields[i]![0]))];
    const rows = items.map((item) => [item.id, ...fields.map(([name, field]) => guard(toCell(item.values[name], field, site)))]);
    return writeCsv([head, ...rows]);
}

export type Row = {
    /** its number in the spreadsheet */
    number: number;
    name: string;
    /** what's there already. Without it, it's new */
    item?: Item;
    /** the file name for a new one, if the sheet has it */
    id?: string;
    values: Values;
    /** what's different */
    changed: string[];
};

export type Plan = {
    added: Row[];
    changed: Row[];
    /** how many are the same already */
    same: number;
    skipped: { number: number; reason: string }[];
    /** columns that don't belong to anything here */
    unknown: string[];
};

export const MOST_ROWS = 1000;

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

export function plan(site: Site, type: string, rows: string[][], { clears = false, locale }: { clears?: boolean; locale?: string } = {}): Plan {
    const [head = [], ...body] = rows;
    if (!body.length) throw new Error('This file has no rows. The first line has the names of the columns, and the rest goes below it.');
    if (body.length > MOST_ROWS) throw new Error(`This file has ${body.length} rows. Split it in files of at most ${MOST_ROWS}.`);
    const { fields } = site.types.find(({ name }) => name === type)!;
    const items = site.items.filter((item) => item.type === type);
    const key = fields.title ? 'title' : fields.name ? 'name' : undefined;

    const unknown: string[] = [];
    let idColumn = -1;
    const columns: { index: number; name: string; field: Field; dayFirst: boolean }[] = [];
    head.forEach((title, index) => {
        const wanted = plain(title);
        const [name, field] =
            Object.entries(fields).find(([name]) => plain(name) === wanted) ??
            Object.entries(fields).find(([name, field]) => plain(labelOf(name, field)) === wanted) ??
            [];
        if (!field && wanted === 'id' && idColumn < 0) idColumn = index;
        else if (!name || !field || !fitsCell(field) || columns.some((column) => column.name === name)) title.trim() && unknown.push(title.trim());
        else columns.push({ index, name, field, dayFirst: isDayFirst(body.map((row) => row[index] ?? ''), locale) });
    });
    const named = columns.find(({ name }) => name === key);
    if (idColumn < 0 && !named)
        throw new Error(`This file needs a column called ${key ? labelOf(key, fields[key]) : ID}, on its first line. Download the list to see what the columns are called.`);

    const result: Plan = { added: [], changed: [], same: 0, skipped: [], unknown };
    const seen = new Set<string>();
    body.forEach((row, at) => {
        const number = at + 2;
        const skip = (reason: string) => void result.skipped.push({ number, reason });
        const id = idColumn < 0 ? '' : (row[idColumn] ?? '').trim();
        const title = named ? String(fromCell(row[named.index] ?? '', named.field, site, false) ?? '') : '';
        const byName = id ? [] : items.filter((item) => same(nameOf(item), title));
        if (!id && !title) return skip('has no name');
        if (byName.length > 1) return skip(`could be more than one thing called ${title}. Fill in its ID`);
        const item = id ? items.find((item) => item.id === id) : byName[0];
        if (!item && !title && key) return skip(`has an ID that isn't here, and no name to add it with`);
        const mark = item ? item.path : `new ${plain(id || title)}`;
        if (seen.has(mark)) return skip(`is about ${title || id} again`);
        seen.add(mark);

        const values: Values = {};
        const changed: string[] = [];
        for (const { index, name, field, dayFirst } of columns) {
            if (item && !item.fields[name]) continue;
            const value = fromCell(row[index] ?? '', field, site, dayFirst);
            const old = item?.values[name];
            // a page can use another item's address instead of its file name
            const plainly = (value: unknown) => asList(value).map((entry) => (field.type === 'reference' ? readOne(entry, field, site) : entry));
            const isSame = isEqual(value, old) || (isBlank(value) && isBlank(old)) ||
                (typeof value === 'string' && typeof old === 'string' && value === old.replaceAll('\r\n', '\n').trim()) ||
                // one value or a list with one, and a year with or without quotes: the page has it either way
                (typeof old !== 'object' || isMany(field) ? isEqual(plainly(value), plainly(old)) : false);
            if (isSame || (isBlank(value) && (!clears || !item))) continue;
            values[name] = value;
            changed.push(labelOf(name, field));
        }
        const found: Row = { number, name: title || (item ? nameOf(item) : id), values, changed, ...(item && { item }), ...(id && !item && { id: slugify(id) }) };
        if (!item) result.added.push(found);
        else if (changed.length) result.changed.push(found);
        else result.same++;
    });
    return result;
}

/** the text of a file, also from an Excel that doesn't use UTF-8 */
export async function readFile(file: Blob): Promise<string> {
    if (file.size > 5_000_000) throw new Error('This file is too big. The limit is 5 MB.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) throw new Error('This is an Excel or Numbers file. Save it as CSV first, then choose that one.');
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        return new TextDecoder('windows-1252').decode(bytes);
    }
}
