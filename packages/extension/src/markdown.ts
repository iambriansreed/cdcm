// Markdown to rich text and back. Paragraphs nobody touched keep the exact
// text they had, and anything the editor can't show is kept as it is.
import MarkdownIt from 'markdown-it';
import { Schema, type Node } from 'prosemirror-model';
import {
    defaultMarkdownParser,
    defaultMarkdownSerializer,
    MarkdownParser,
    MarkdownSerializer,
    schema as basic,
} from 'prosemirror-markdown';

export const schema = new Schema({
    nodes: basic.spec.nodes.addToEnd('raw', {
        group: 'block',
        atom: true,
        attrs: { source: {} },
        toDOM: (node) => ['pre', { class: 'raw' }, node.attrs.source as string],
        // pasted text never becomes one
    }),
    marks: basic.spec.marks,
});

const reader = new MarkdownIt('default', { html: true, linkify: false });
type Token = ReturnType<typeof reader.parse>[number];

/** what the editor can show */
const KNOWN = new Set(
    'paragraph blockquote bullet_list ordered_list list_item heading em strong link'
        .split(' ')
        .flatMap((name) => [`${name}_open`, `${name}_close`])
        .concat('inline text softbreak hardbreak image code_inline code_block fence hr'.split(' '))
);

const TASK = /^\s*([-*+]|\d+[.)])\s+\[[ xX]\]\s/m;

type Block = { node: Node; source: string; gap: string };

export type Markdown = { doc: Node; blocks: Block[] };

export function readMarkdown(text: string): Markdown {
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    const blocks: Block[] = [];
    let line = 0;

    const add = (end: number, read: (source: string) => Node) => {
        let start = line;
        while (start < end && !lines[start]!.trim()) start++;
        let last = end;
        while (last > start && !lines[last - 1]!.trim()) last--;
        if (last === start) return;
        const source = lines.slice(start, last).join('\n');
        blocks.push({ node: read(source), source, gap: '\n'.repeat(start - line) });
        line = last;
    };
    const raw = (source: string) => schema.nodes.raw!.create({ source });

    for (const tokens of splitBlocks(reader.parse(lines.join('\n'), {}))) {
        const [start, end] = tokens[0]!.map ?? [line, line];
        // link definitions leave no token behind
        add(start, raw);
        add(end, (source) => {
            const known = tokens.every(
                (token) =>
                    KNOWN.has(token.type) && (token.children ?? []).every((child) => KNOWN.has(child.type))
            );
            if (!known || TASK.test(source)) return raw(source);
            return readTokens(tokens) ?? raw(source);
        });
    }
    add(lines.length, raw);

    const nodes = blocks.map(({ node }) => node);
    const doc = schema.nodes.doc!.create(null, nodes.length ? nodes : [schema.nodes.paragraph!.create()]);
    return { doc, blocks };
}

function splitBlocks(tokens: Token[]): Token[][] {
    const blocks: Token[][] = [];
    let depth = 0;
    for (const token of tokens) {
        if (depth === 0) blocks.push([]);
        blocks.at(-1)!.push(token);
        depth += token.nesting;
    }
    return blocks;
}

/** the parser wants to split the text itself, so hand it what is already split */
function readTokens(tokens: Token[]): Node | undefined {
    const tokenizer = { parse: () => tokens };
    const parser = new MarkdownParser(schema, tokenizer as never, defaultMarkdownParser.tokens);
    const doc = parser.parse('');
    return doc?.childCount === 1 ? doc.child(0) : undefined;
}

const serializer = new MarkdownSerializer(
    {
        ...defaultMarkdownSerializer.nodes,
        bullet_list: (state, node) => state.renderList(node, '  ', () => '- '),
        horizontal_rule: (state, node) => {
            state.write('---');
            state.closeBlock(node);
        },
        raw: (state, node) => {
            state.text(node.attrs.source as string, false);
            state.closeBlock(node);
        },
    },
    defaultMarkdownSerializer.marks
);

export function writeMarkdown(doc: Node, { blocks }: Markdown): string {
    const unused = new Set(blocks);
    let text = '';
    let previous: Block | undefined;

    doc.forEach((node) => {
        if (node.type.name === 'paragraph' && node.childCount === 0) return;
        const block = [...unused].find((block) => block.node.eq(node));
        if (block) unused.delete(block);
        const source = block?.source ?? serializer.serialize(schema.nodes.doc!.create(null, node), { tightLists: true }).trim();

        const together = block && previous && blocks[blocks.indexOf(previous) + 1] === block;
        if (text) text += together ? '\n' + block.gap : '\n\n';
        text += source;
        previous = block;
    });
    return text;
}
