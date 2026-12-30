// Turns edited values back into files. Whatever wasn't edited keeps the exact
// text it had, so a suggestion shows only what somebody changed.
import { getNodeValue, parseTree, type Node } from 'jsonc-parser';
import { Document, isAlias, isCollection, isMap, isScalar, isSeq, parseDocument, type YAMLMap } from 'yaml';
import { parseHeader } from '@iambriansreed/cdcm-core';

export type Values = Record<string, unknown>;

export function isEqual(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const [one, two] = [a as Values, b as Values];
    const keys = Object.keys(one).filter((key) => one[key] !== undefined);
    return (
        keys.length === Object.keys(two).filter((key) => two[key] !== undefined).length &&
        keys.every((key) => isEqual(one[key], two[key]))
    );
}

/** an empty box is the same as a value that was never there */
export const isBlank = (value: unknown) =>
    value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);

/** the old values with the edited ones applied, in their old order */
export function mergeValues(old: Values, edited: Values): Values {
    const merged = { ...old };
    for (const [key, value] of Object.entries(edited)) {
        if (isEqual(old[key], value) || (isBlank(old[key]) && isBlank(value))) continue;
        if (isBlank(value)) delete merged[key];
        else merged[key] = value;
    }
    return merged;
}

// ---------- JSON ----------

type Style = { inline: boolean; padded: boolean };

export function writeJson(text: string, value: unknown): string {
    const tree = text.trim() ? parseTree(text) : undefined;
    if (!tree) return JSON.stringify(value, null, 4) + '\n';

    const unit = text.match(/\n([ \t]+)\S/)?.[1] ?? '    ';
    const source = (node: Node) => text.slice(node.offset, node.offset + node.length);

    /** is it on one line, and are there spaces inside its brackets? */
    function styleOf(node: Node | undefined): Style | undefined {
        if (!node?.children?.length) return;
        const open = source(node).slice(1).match(/^\s*/)![0];
        return { inline: !open.includes('\n'), padded: open !== '' };
    }

    function print(value: unknown, node: Node | undefined, depth: number, like?: Style): string {
        if (node && isEqual(getNodeValue(node), value)) return source(node);
        if (typeof value !== 'object' || value === null) return JSON.stringify(value);

        const isList = Array.isArray(value);
        const same = node?.type === (isList ? 'array' : 'object') ? node : undefined;
        const [open, close] = isList ? ['[', ']'] : ['{', '}'];

        const parts = isList ? printList(value, same, depth) : printGroup(value as Values, same, depth);
        if (parts.length === 0) return open + close;

        const plain = isList && value.every((entry) => typeof entry !== 'object');
        const style = styleOf(same) ?? like ?? { inline: plain, padded: false };
        if (style.inline) {
            const pad = style.padded ? ' ' : '';
            return open + pad + parts.join(', ') + pad + close;
        }
        const indent = unit.repeat(depth + 1);
        return `${open}\n${parts.map((part) => indent + part).join(',\n')}\n${unit.repeat(depth)}${close}`;
    }

    function printGroup(value: Values, node: Node | undefined, depth: number) {
        const old = new Map(node?.children?.map((pair) => [pair.children![0]!.value, pair.children![1]]));
        return Object.entries(value)
            .filter(([, entry]) => entry !== undefined)
            .map(([key, entry]) => `${JSON.stringify(key)}: ${print(entry, old.get(key), depth + 1)}`);
    }

    /** entries can move, so look for the same entry anywhere before comparing by place */
    function printList(value: unknown[], node: Node | undefined, depth: number) {
        const old = node?.children ?? [];
        const taken = new Set<Node>();
        const matches = value.map((entry) => {
            const match = old.find((child) => !taken.has(child) && isEqual(getNodeValue(child), entry));
            if (match) taken.add(match);
            return match;
        });
        const like = styleOf(old.find((child) => child.children?.length));
        return value.map((entry, index) => {
            const place = old[index];
            const from = matches[index] ?? (place && !taken.has(place) ? place : undefined);
            return print(entry, from, depth + 1, like);
        });
    }

    const [before] = text.match(/^\s*/)!;
    return before + print(value, tree, 0) + (text.match(/\s*$/)![0] || '\n');
}

// ---------- markdown and HTML with a header ----------

const HEADER = /^(\uFEFF?\s*---[ \t]*\r?\n)(?:([\s\S]*?)(\r?\n))?(---[ \t]*(?:\r?\n|$))/;
const YAML = { schema: 'core' } as const;
const PRINT = { lineWidth: 0, flowCollectionPadding: false } as const;

/** one `name: value` line, written the way the old one was */
function printLine(key: string, value: unknown, old: unknown): string {
    const line = new Document({ [key]: value }, YAML);
    const node = (line.contents as unknown as YAMLMap).items[0]!.value;
    if (isScalar(node) && isScalar(old) && typeof node.value === 'string' && /^QUOTE/.test(old.type ?? ''))
        node.type = old.type as typeof node.type;
    if (isSeq(node)) node.flow = isSeq(old) ? old.flow : !node.items.some(isCollection);
    return line.toString(PRINT).trimEnd();
}

function writeHeader(header: string, values: Values): string {
    const doc = parseDocument(header, YAML);
    const old = (doc.toJS() ?? {}) as Values;

    let text = header;
    if (isMap(doc.contents) && !doc.contents.flow) {
        // from the end, so earlier positions stay right
        for (const pair of [...doc.contents.items].reverse()) {
            const { key, value } = pair;
            if (!isScalar(key) || !key.range) continue;
            const name = String(key.value);
            if (isEqual(old[name], values[name])) continue;

            const node = isScalar(value) || isCollection(value) || isAlias(value) ? value : undefined;
            const start = key.range[0];
            let end = node?.range?.[1] ?? text.indexOf('\n', start);
            if (end < 0) end = text.length;

            if (values[name] === undefined) {
                const next = text.indexOf('\n', end - (text[end - 1] === '\n' ? 1 : 0));
                text = text.slice(0, start) + (next < 0 ? '' : text.slice(next + 1));
            } else {
                const line = printLine(name, values[name], value);
                text = text.slice(0, start) + line + (text[end - 1] === '\n' ? '\n' : '') + text.slice(end);
            }
        }
        text = text.replace(/\r?\n$/, '');
    }
    for (const [name, value] of Object.entries(values))
        if (!Object.hasOwn(old, name) && value !== undefined)
            text += (text.trim() ? '\n' : '') + printLine(name, value, undefined);

    // unusual headers are written again from scratch rather than wrongly
    const result = safely(() => parseDocument(text, YAML).toJS() ?? {});
    return isEqual(result, values) ? text : new Document(values, YAML).toString(PRINT).trimEnd();
}

function safely<T>(run: () => T): T | undefined {
    try {
        return run();
    } catch {
        return undefined;
    }
}

/** a page in one file: its values go in the header, its body below */
export function writePage(text: string, edited: Values): string {
    const { header, body } = parseHeader(text);
    const { body: newBody, ...rest } = edited;
    const values = mergeValues(header, rest);

    const match = text.match(HEADER);
    let below = match ? text.slice(match[0].length) : text;
    if (typeof newBody === 'string' && newBody.trim() !== body.trim()) {
        const gap = match ? (below.match(/^(\s*\n)?/)![0] || '\n') : '';
        below = newBody.trim() ? gap + newBody.trim() + '\n' : '';
    }

    if (isEqual(values, header)) return (match?.[0] ?? '') + below;
    const top = writeHeader(match?.[2] ?? '', values);
    if (!match) return `---\n${top}\n---\n${below && !below.startsWith('\n') ? '\n' : ''}${below}`;
    if (!top) return below.trimStart();
    return `${match[1]}${top}${match[3] ?? '\n'}${match[4]}${below}`;
}
