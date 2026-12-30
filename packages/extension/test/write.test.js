import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { writeJson, writePage } from '../src/write.ts';
import { readMarkdown, schema, writeMarkdown } from '../src/markdown.ts';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const files = (folder, end) =>
    fs
        .readdirSync(path.join(ROOT, folder), { recursive: true })
        .filter((name) => name.endsWith(end) && !name.includes('_site'))
        .map((name) => [name, fs.readFileSync(path.join(ROOT, folder, name), 'utf-8')]);

const PAGE = `---
title: Start with the thread # a comment
speakers: [anni-albers]
summary: "Two hours."
date: 2027-06-03
---

One.

Two.
`;

test('a page changes only where it was edited', () => {
    assert.equal(writePage(PAGE, { title: 'Start with the thread', body: 'One.\n\nTwo.' }), PAGE);
    assert.equal(writePage(PAGE, { summary: 'A "short" one' }), PAGE.replace('"Two hours."', '"A \\"short\\" one"'));
    assert.equal(
        writePage(PAGE, { speakers: ['anni-albers', 'paul-rand'] }),
        PAGE.replace('[anni-albers]', '[anni-albers, paul-rand]')
    );
    assert.equal(writePage(PAGE, { summary: '' }), PAGE.replace('summary: "Two hours."\n', ''));
    assert.equal(writePage(PAGE, { room: 'Hall: 1' }), PAGE.replace('06-03\n', '06-03\nroom: "Hall: 1"\n'));
    assert.equal(writePage(PAGE, { body: 'New.' }), PAGE.replace('One.\n\nTwo.', 'New.'));
});

test('headers of every shape survive an edit', () => {
    assert.equal(writePage('Hello.\n', { title: 'Hi' }), '---\ntitle: Hi\n---\n\nHello.\n');
    assert.equal(writePage('', { title: 'Hi', body: 'Yo' }), '---\ntitle: Hi\n---\n\nYo\n');
    assert.equal(writePage('---\n---\nx', { title: 'a' }), '---\ntitle: a\n---\nx');
    assert.equal(
        writePage('---\ntext: |\n  one\n  two\nlist:\n  - a\nlast: 1\n---\n', { text: 'new', list: ['a', 'b'] }),
        '---\ntext: new\nlist:\n  - a\n  - b\nlast: 1\n---\n'
    );
    assert.equal(writePage('---\n{ a: 1, b: 2 }\n---\n', { a: 3 }), '---\na: 3\nb: 2\n---\n');
    assert.equal(writePage('---\na:\nb: 1\n---\n', { a: 'x' }), '---\na: x\nb: 1\n---\n');
});

test('JSON changes only where it was edited', () => {
    const text = '[\n    {"title": "Doors", "room": "Foyer"},\n    {"title": "Lunch", "room": "Hall"}\n]\n';
    const [doors, lunch] = JSON.parse(text);
    assert.equal(writeJson(text, [doors, lunch]), text);
    assert.equal(writeJson(text, [doors, { ...lunch, room: 'Bar' }]), text.replace('Hall', 'Bar'));
    assert.equal(
        writeJson(text, [lunch, doors]),
        '[\n    {"title": "Lunch", "room": "Hall"},\n    {"title": "Doors", "room": "Foyer"}\n]\n'
    );
    assert.equal(
        writeJson(text, [doors, { title: 'New' }, lunch]),
        text.replace('},\n', '},\n    {"title": "New"},\n')
    );
    assert.equal(writeJson('{\n  "a": 1\n}', { a: 1, b: { c: [1, 2] } }), '{\n  "a": 1,\n  "b": {\n    "c": [1, 2]\n  }\n}\n');
    assert.equal(writeJson('', { a: 1 }), '{\n    "a": 1\n}\n');
});

test('every file of the example sites comes back unchanged', () => {
    for (const folder of ['template', 'site', 'docs']) {
        for (const [name, text] of files(folder, '.json')) assert.equal(writeJson(text, JSON.parse(text)), text, name);
        for (const [name, text] of files(folder, '.md')) {
            assert.equal(writePage(text, {}), text, name);
            const body = text.replace(/^---\n[\s\S]*?\n---\n/, '').trim();
            const markdown = readMarkdown(body);
            assert.equal(writeMarkdown(markdown.doc, markdown), body, name);
        }
    }
});

/** replace one block of the document */
const edit = (text, index, node) => {
    const markdown = readMarkdown(text);
    const { doc } = markdown;
    const nodes = [];
    doc.forEach((child, _, i) => nodes.push(i === index ? node(child) : child));
    return writeMarkdown(doc.copy(doc.content.constructor.fromArray(nodes)), markdown);
};
const paragraph = (text) => () => schema.nodes.paragraph.create(null, schema.text(text));

test('editing one paragraph leaves the others alone', () => {
    const text = '# Hi\n* one\n* two\n\n\nSome *text*  \nhere\n\n<div>html</div>\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n[x]: http://x.y';
    assert.equal(edit(text, 2, paragraph('New')), text.replace('Some *text*  \nhere', 'New').replace('two\n\n\n', 'two\n\n'));
    assert.equal(edit(text, 0, paragraph('New')), text.replace('# Hi\n', 'New\n\n'));
});

test('what the editor can not show is kept as text', () => {
    const kinds = (text) => readMarkdown(text).doc.content.content.map((node) => node.type.name);
    assert.deepEqual(kinds('<b>x</b> y\n\n~~z~~\n\n- [ ] task\n\nplain'), ['raw', 'raw', 'raw', 'paragraph']);
    assert.deepEqual(kinds(''), ['paragraph']);
    assert.equal(writeMarkdown(readMarkdown('').doc, readMarkdown('')), '');
});
