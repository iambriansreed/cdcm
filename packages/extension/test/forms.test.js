import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { asKind, keyFor, kindsFor, readForm, writeForm } from '../src/forms.ts';
import { GitHub } from '../src/github.ts';
import { Model } from '../src/model.ts';
import { FakeGitHub, readFolder } from './fake-github.js';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));

async function open(more = {}) {
    const layouts = Object.fromEntries(Object.entries(readFolder(`${ROOT}/themes/loom/_layouts`)).map(([name, data]) => [`_layouts/${name}`, data]));
    const fake = new FakeGitHub({ ...readFolder(`${ROOT}/template`), ...layouts, ...more });
    globalThis.fetch = fake.fetch;
    const github = new GitHub(async () => 'token', 0);
    const repo = await github.repo('owner', 'site');
    const model = new Model(github, repo, await github.snapshot(repo), '', { load: async () => undefined, save: async () => {} });
    await model.open();
    return { model, fake };
}

const changedLines = (before, after) => {
    const old = before.split('\n');
    return after.split('\n').filter((line) => !old.includes(line));
};

test('one change is one line, in every form of the template', async () => {
    const { model, fake } = await open();
    assert.ok(model.canEditForms);
    assert.deepEqual(model.forms.map(({ name }) => name), ['Pages', 'People', 'Sponsors', 'Talks', 'Menu', 'Schedule', 'Site settings']);
    for (const form of model.forms) {
        const text = fake.files()[form.path];
        const write = (fields) => writeForm(text, form.isLayout, fields);
        assert.equal(write(form.fields), text);
        const [first, ...rest] = Object.entries(form.fields);
        assert.deepEqual(changedLines(text, write({ ...form.fields, phone: { type: 'text', help: 'With "+1", and dashes: always' } })), [`  phone: { type: text, help: 'With "+1", and dashes: always' }`]);
        assert.deepEqual(changedLines(text, write(Object.fromEntries([...rest, first]))), []);
        assert.deepEqual(changedLines(text, write(Object.fromEntries(rest))), []);
        for (const next of [{ ...form.fields, phone: { type: 'text' } }, Object.fromEntries([...rest, first]), Object.fromEntries(rest), {}])
            assert.deepEqual(readForm(write(next), form.isLayout), next);
    }
});

test('files written in other ways', () => {
    const fields = { a: { type: 'select', options: ['One, two', 'yes', '3'] }, b: { type: 'list', fields: { c: { type: 'text' }, d: { type: 'url', required: true } } } };
    const layouts = ['<p>Hi</p>\n', '---\n---\n<p>', '---\nx: 1\n---\n', '---\nedit: { t: text }\nx: 1\n---\n', '---\nedit: {}\n---\n', '---\r\nedit:\r\n  t: text\r\n---\r\n<p>', '---\nedit:\n    # the name\n    t: text # here\n\n    u:\n        type: url\n# next\nx: 1\n---\n<p>'];
    for (const text of layouts) {
        const next = writeForm(text, true, fields);
        assert.deepEqual(readForm(next, true), fields, text);
        assert.equal(next.endsWith(text.replace(/^---[\s\S]*---\r?\n/, '')), true);
        if (/x: 1/.test(text)) assert.match(next, /^x: 1$/m);
    }
    assert.match(writeForm(layouts.at(-1), true, { t: { type: 'text' }, z: { type: 'text' } }), /    # the name\n    t: text # here\n\n    z: text\n# next\nx: 1/);
    assert.equal(writeForm('', false, { a: { type: 'text' } }), 'type: group\nfields:\n  a: text\n');
});

test('kinds and names of boxes', () => {
    const at = { isInside: false, inFolders: true, lists: ['people'] };
    assert.deepEqual(asKind('cv', { type: 'text', label: 'CV', max: 9 }, 'image', at), { type: 'image', label: 'CV', file: 'cv' });
    assert.deepEqual(asKind('bio', { type: 'wysiwyg', file: 'about.md' }, 'textarea', at), { type: 'textarea', file: 'about.md' });
    assert.deepEqual(asKind('who', { type: 'text' }, 'reference', at), { type: 'reference', to: 'people' });
    assert.deepEqual(kindsFor({ type: 'image', file: 'photo' }, false, false), ['image']);
    assert.ok(!kindsFor({ type: 'text' }, true, true).includes('list'));
    assert.equal(keyFor('Phone number', [], false), 'phone_number');
    assert.equal(keyFor('URL', [], false), 'url_2');
    assert.equal(keyFor('URL', [], true), 'url');
    assert.equal(keyFor('2nd', [], false), 'box_2nd');
});

test('a form that changes asks for what is missing', async () => {
    const { model, fake } = await open();
    const form = model.forms.find(({ name }) => name === 'People');
    await model.editForm(form.path, { ...form.fields, phone: { type: 'text', required: true } });
    assert.ok(model.misfitsOf(form, 'phone').length > 5);
    assert.deepEqual(model.edits, [{ path: form.path, name: 'The form for People', what: 'Changed' }]);
    await model.editForm(form.path, { ...form.fields, phone: { type: 'select', options: [] } });
    assert.ok(model.problems.some(({ path, field }) => path === form.path && field === 'phone'));
    await model.editForm(form.path, { ...form.fields, phone: { type: 'text' } });
    assert.deepEqual(model.problems, []);
    const before = fake.files();
    await model.save('publish', 'Phone', '');
    const after = fake.files();
    assert.deepEqual(Object.keys(after).filter((path) => before[path] !== after[path]), [form.path]);
    assert.deepEqual(changedLines(before[form.path], after[form.path]), ['  phone: text']);
    await model.editForm(form.path, form.fields);
    await model.undoAll();
    assert.deepEqual(model.edits, []);
});
