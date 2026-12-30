import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { GitHub } from '../src/github.ts';
import { Model, slugify, websitesIn } from '../src/model.ts';
import { FakeGitHub, readFolder } from './fake-github.js';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const conference = () => {
    const themes = readFolder(`${ROOT}/themes/loom/_layouts`);
    const layouts = Object.fromEntries(Object.entries(themes).map(([name, data]) => [`_layouts/${name}`, data]));
    return { ...readFolder(`${ROOT}/template`), ...layouts };
};

const drafts = new Map();
const storage = {
    load: async (key) => drafts.get(key),
    save: async (key, draft) => void (draft ? drafts.set(key, structuredClone(draft)) : drafts.delete(key)),
};

async function open(fake, folder = '', keep = false) {
    if (!keep) drafts.clear();
    globalThis.fetch = fake.fetch;
    const github = new GitHub(async () => 'token', 0);
    const repo = await github.repo('owner', 'site');
    const model = new Model(github, repo, await github.snapshot(repo), folder, storage);
    await model.open();
    return model;
}
const find = (model, path) => model.site.items.find((item) => item.path === path);

/** the files that differ, by name */
const diff = (before, after) =>
    [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((name) => before[name] !== after[name]).sort();

test('an owner publishes a small change', async () => {
    const fake = new FakeGitHub(conference());
    const before = fake.files();
    const model = await open(fake);
    assert.deepEqual(model.site.problems.filter(({ level }) => level === 'error'), []);

    const talk = find(model, 'talks/start-with-the-thread.md');
    await model.editItem(talk, talk.values);
    assert.deepEqual(model.edits, [], 'opening a page changes nothing');
    await model.editItem(talk, { ...talk.values, kind: 'Talk' });
    assert.deepEqual(model.edits, [{ path: talk.path, name: 'Start with the thread', what: 'Changed' }]);

    await model.save('publish', 'Update it', '');
    const after = fake.files();
    assert.deepEqual(diff(before, after), [talk.path]);
    assert.equal(after[talk.path], before[talk.path].replace('kind: Workshop', 'kind: Talk'));
    assert.equal(drafts.size, 0);
    await model.reload();
    assert.equal(find(model, talk.path).values.kind, 'Talk');
});

test('nothing changes when every page is opened', async () => {
    const model = await open(new FakeGitHub(conference()));
    for (const item of [...model.site.items]) await model.editItem(item, item.values);
    for (const file of model.site.data) await model.editData(file.path, file.value);
    assert.deepEqual([...model.changes.keys()], []);
});

test('somebody else suggests a new speaker, a picture and their talk in one go', async () => {
    const fake = new FakeGitHub(conference(), { user: 'guest', canPublish: false });
    const before = fake.files();
    const model = await open(fake);

    const person = await model.addItem('people', 'Brian Reed');
    assert.equal(person, 'people/brian-reed-2', 'the name is taken');
    assert.ok(model.problems.length, 'a role is still needed');
    await model.editItem(find(model, person), { name: 'Brian Reed', role: ['Speaker'], bio: 'Hello.' });
    await model.setPicture(find(model, person), 'photo', { base64: btoa('one'), extension: 'png' });
    await model.setPicture(find(model, person), 'photo', { base64: btoa('two'), extension: 'jpg' });

    const talk = await model.addItem('talks', 'Café & Crème');
    assert.equal(talk, 'talks/cafe-creme.md');
    await model.editItem(find(model, talk), { title: 'Café & Crème', speakers: ['brian-reed-2'], kind: 'Talk', summary: 'S', body: 'B' });
    assert.deepEqual(model.problems, []);

    const { kind, url } = await model.save('suggest', 'Add a talk', 'Please');
    assert.deepEqual([kind, url], ['suggested', 'https://github.com/owner/site/pull/1']);
    assert.deepEqual(fake.files(), before, 'the website is untouched');
    const [pull] = fake.pulls;
    assert.match(pull.head, /^guest:cdcm-\d+$/);
    const after = fake.files('guest/site', pull.head.slice(6));
    assert.deepEqual(diff(before, after), [
        'people/brian-reed-2/bio.md',
        'people/brian-reed-2/details.json',
        'people/brian-reed-2/photo.jpg',
        'talks/cafe-creme.md',
    ]);
    assert.equal(after['people/brian-reed-2/photo.jpg'], 'two');
    assert.equal(after['people/brian-reed-2/bio.md'], 'Hello.\n');
});

test('a new picture replaces one of another kind, and undo brings it back', async () => {
    const model = await open(new FakeGitHub(conference()));
    const albers = find(model, 'people/anni-albers');
    await model.setPicture(albers, 'photo', { base64: 'eA==', extension: 'jpg' });
    assert.deepEqual([...model.changes].map(([path, { remove }]) => [path, remove]), [
        ['people/anni-albers/photo.svg', true],
        ['people/anni-albers/photo.jpg', undefined],
    ]);
    await model.undo('people/anni-albers');
    assert.equal(model.changes.size, 0);
});

test('removing somebody a talk needs is a mistake', async () => {
    const model = await open(new FakeGitHub(conference()));
    await model.removeItems([find(model, 'people/anni-albers')]);
    assert.deepEqual(model.edits.map(({ what, name }) => [what, name]), [['Removed', 'Anni Albers']]);
    assert.ok(model.problems.some(({ path }) => path === 'talks/start-with-the-thread.md'));
});

test('unsaved changes come back, unless somebody else changed the same file', async () => {
    const fake = new FakeGitHub(conference());
    const path = 'talks/start-with-the-thread.md';
    let model = await open(fake);
    const talk = find(model, path);
    await model.editItem(talk, { ...talk.values, title: 'Mine' });

    model = await open(fake, '', true);
    assert.equal(find(model, path).values.title, 'Mine');

    fake.commit('owner/site', { [path]: fake.files()[path] + '\nMore.\n' });
    await assert.rejects(model.save('publish', 'x', ''), /Somebody else changed Mine while/);
    model = await open(fake, '', true);
    assert.deepEqual([model.dropped, model.changes.size], [1, 0]);
});

test('a change somewhere else in the repo is kept', async () => {
    const fake = new FakeGitHub(conference());
    const model = await open(fake);
    const talk = find(model, 'talks/start-with-the-thread.md');
    await model.editItem(talk, { ...talk.values, title: 'Mine' });
    fake.commit('owner/site', { 'README.md': 'new' });
    await model.save('publish', 'x', '');
    assert.equal(fake.files()['README.md'], 'new');
    assert.match(fake.files()[talk.path], /^title: Mine$/m);
});

test('an old copy of the repo is brought up to date first', async () => {
    const fake = new FakeGitHub(conference(), { user: 'guest', canPublish: false });
    const model = await open(fake);
    const talk = find(model, 'talks/start-with-the-thread.md');
    await model.editItem(talk, { ...talk.values, title: 'Mine' });
    const answer = fake.answer.bind(fake);
    let synced = false;
    fake.answer = (method, address, body) => {
        if (address.endsWith('merge-upstream')) synced = true;
        if (!synced && address.endsWith('guest/site/git/trees')) return { status: 404, json: { message: 'Not Found' } };
        return answer(method, address, body);
    };
    await model.save('suggest', 'x', '');
    assert.ok(synced);
    assert.equal(fake.pulls.length, 1);
});

test('pictures taken out of a text again are not saved', async () => {
    const fake = new FakeGitHub(conference());
    const model = await open(fake);
    const venue = find(model, 'pages/venue.md');
    const kept = await model.addPicture('My photo.PNG', { base64: 'eA==', extension: 'png' });
    await model.addPicture('My photo.PNG', { base64: 'eQ==', extension: 'png' });
    assert.equal(kept, 'assets/uploads/my-photo.png');
    await model.editItem(venue, { ...venue.values, body: `![](../${kept})` });
    await model.save('publish', 'x', '');
    assert.deepEqual(Object.keys(fake.files()).filter((name) => name.includes('uploads')), [kept]);
});

test('a website in a folder, with its design in a theme', async () => {
    const inFolder = Object.fromEntries(Object.entries(readFolder(`${ROOT}/template`)).map(([name, data]) => [`demo/${name}`, data]));
    const layouts = Object.fromEntries(
        Object.entries(readFolder(`${ROOT}/themes/loom/_layouts`)).map(([name, data]) => [`demo/_themes/loom/_layouts/${name}`, data])
    );
    const fake = new FakeGitHub({ ...inFolder, ...layouts, 'README.md': 'x' });
    const model = await open(fake, 'demo');
    assert.deepEqual(websitesIn(await model.github.snapshot(model.repo)), ['demo']);
    assert.ok(find(model, 'talks/start-with-the-thread.md').fields.speakers);
    await model.editData('_data/site.json', { ...model.site.data.find(({ name }) => name === 'site').value, place: 'Leith' });
    await model.save('publish', 'x', '');
    assert.equal(JSON.parse(fake.files()['demo/_data/site.json']).place, 'Leith');
});

test('names become file names', () => {
    assert.equal(slugify("Brian's Ünusual  Talk!"), 'brians-unusual-talk');
    assert.equal(slugify('???'), '');
});
