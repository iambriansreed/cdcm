import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { renderSite } from '@iambriansreed/cdcm-cli/site';
import { snippetFor } from '../src/snippets.ts';
import { GitHub } from '../src/github.ts';
import { Model } from '../src/model.ts';
import { FakeGitHub, readFolder } from './fake-github.js';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));

async function open(more = {}) {
    const fake = new FakeGitHub({ ...readFolder(`${ROOT}/template`), ...readFolder(`${ROOT}/themes/loom`), ...more });
    globalThis.fetch = fake.fetch;
    const github = new GitHub(async () => 'token', 0);
    const repo = await github.repo('owner', 'site');
    const model = new Model(github, repo, await github.snapshot(repo), '', { load: async () => undefined, save: async () => {} });
    await model.open();
    return { model, fake };
}


const LAYOUT = '_layouts/people.html';

test('the form and the code of one file keep out of each other\'s way', async () => {
    const { model } = await open();
    const names = () => model.edits.map(({ name }) => name);
    const before = model.textOf(LAYOUT);
    const form = model.forms.find(({ path }) => path === LAYOUT);
    const code = model.codeIn(LAYOUT);
    assert.ok(!code.includes('edit:'));

    await model.editCode(LAYOUT, `<p>Hi</p>\n${code}`);
    assert.deepEqual(names(), ['The design of one page in People']);
    await model.editForm(LAYOUT, { ...form.fields, phone: { type: 'text' } });
    assert.deepEqual(names(), ['The form and design for People']);
    assert.match(model.textOf(LAYOUT), /  phone: text\n---\n<p>Hi<\/p>\n/);
    await model.undoCode(LAYOUT);
    assert.deepEqual(names(), ['The form for People']);
    await model.editForm(LAYOUT, form.fields);
    assert.deepEqual(names(), []);
    assert.equal(model.textOf(LAYOUT), before);
});

test('mistakes in code are found before they are published', async () => {
    const { model } = await open();
    assert.deepEqual(await model.designProblems(), []);
    await model.editCode(LAYOUT, '{% if page.name %}');
    assert.deepEqual((await model.designProblems()).map(({ path }) => path), [LAYOUT]);
    await model.editCode(LAYOUT, '{% include nothing.html %}');
    assert.equal((await model.designProblems()).length, 1);
    await model.editCode(LAYOUT, '{{ page.name }}');
    assert.deepEqual(await model.designProblems(), []);
});

test('one page is made even when others have mistakes, from changes that are not saved', async () => {
    const { model } = await open({ 'talks/bad.md': '---\nspeakers: [nobody]\n---\n' });
    await model.readDesign();
    const person = model.site.items.find(({ path }) => path === 'people/ray-eames');
    await model.editItem(person, { ...person.values, name: 'Ray & Co' });
    const { outputs } = await renderSite(model.source, { only: '/people/ray-eames/' });
    assert.deepEqual([...outputs].filter(([, output]) => 'text' in output).map(([name]) => name), ['people/ray-eames/index.html']);
    assert.match(outputs.get('people/ray-eames/index.html').text, /<h1>Ray &amp; Co<\/h1>/);
});

test('a design in a theme has its own pieces and styles', async () => {
    const theme = Object.fromEntries(Object.entries(readFolder(`${ROOT}/themes/poster`)).map(([name, data]) => [`_themes/poster/${name}`, data]));
    const fake = new FakeGitHub({ ...readFolder(`${ROOT}/template`), ...theme });
    globalThis.fetch = fake.fetch;
    const github = new GitHub(async () => 'token', 0);
    const repo = await github.repo('owner', 'site');
    const model = new Model(github, repo, await github.snapshot(repo), '', { load: async () => undefined, save: async () => {} });
    await model.open();
    await model.readDesign();
    assert.equal(model.canEditForms, false);
    const { outputs, problems } = await renderSite(model.source);
    assert.deepEqual(problems.filter(({ level }) => level === 'error'), []);
    assert.ok(outputs.has('assets/style.css') && outputs.has('talks/index.html'));
    assert.ok(model.textOf('assets/style.css').length > 1000);
});

test('what to write to show a box', () => {
    const fieldsOf = () => ({ name: { type: 'text' } });
    assert.equal(snippetFor('name', { type: 'text', required: true }, fieldsOf), '{{ page.name }}');
    assert.equal(snippetFor('photo', { type: 'image' }, fieldsOf), '{% if page.photo %}<img src="{{ page.photo }}" alt="" />{% endif %}');
    assert.equal(snippetFor('by', { type: 'reference', to: 'people', multiple: true }, fieldsOf), '{% for entry in page.by %}<a href="{{ entry.url }}">{{ entry.name }}</a>{% endfor %}');
});
