import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSite } from '../dist/index.js';

const parseOnly = (files) =>
    parseSite({ paths: Object.keys(files), read: async (path) => files[path] });

/** with the settings file every site needs */
const parse = (files) => parseOnly({ '_data/site.json': '{"title":"Test"}', ...files });

const lines = ({ problems }) =>
    problems.map(({ level, path, field, message }) => `${level} ${path} ${field ?? '-'} ${message}`);

const person = `---
layout: page
content: people
edit:
  name: { type: text, required: true }
  role: { type: select, options: [Speaker, Organizer], multiple: true }
  site: url
  photo: { type: image, file: profile }
  bio: { type: wysiwyg, file: bio.md }
---
<h1>{{ page.name }}</h1>`;

const post = `---
content: posts
edit:
  title: { type: text, required: true, max: 20 }
  date: date
  author: { type: reference, to: people }
---
{{ content }}`;

const brian = {
    'people/brian-reed/details.json': '{"name":"Brian Reed","role":["Speaker"],"site":"https://example.com"}',
    'people/brian-reed/bio.md': 'Writes *code*.\n',
    'people/brian-reed/profile.jpg': '',
};

test('reads an item made of several files', async () => {
    const site = await parse({ '_layouts/person.html': person, ...brian });
    assert.deepEqual(lines(site), []);
    assert.equal(site.items.length, 1);
    const [item] = site.items;
    assert.equal(item.id, 'brian-reed');
    assert.deepEqual(item.values, {
        name: 'Brian Reed',
        role: ['Speaker'],
        site: 'https://example.com',
        photo: 'people/brian-reed/profile.jpg',
        bio: 'Writes *code*.',
    });
    assert.equal(item.sources.name, 'people/brian-reed/details.json');
    assert.equal(item.sources.bio, 'people/brian-reed/bio.md');
});

test('reads an item in one file, and links it to another', async () => {
    const site = await parse({
        '_layouts/person.html': person,
        '_layouts/post.html': post,
        ...brian,
        'posts/hello.md': '---\ntitle: Hello\ndate: 2026-12-29\nauthor: brian-reed\n---\n\n# Hi\n\n---\n\nBye',
    });
    assert.deepEqual(lines(site), []);
    const item = site.items.find(({ type }) => type === 'posts');
    // the date stays text, and a rule in the body is not a second header
    assert.equal(item.values.date, '2026-12-29');
    assert.equal(item.values.body, '# Hi\n\n---\n\nBye');
    assert.equal(item.fields.body.type, 'wysiwyg');
});

test('a page can choose its own editor', async () => {
    const site = await parse({
        '_layouts/post.html': post.replace('  author: { type: reference, to: people }\n', ''),
        'posts/a.md': '---\ntitle: A\nedit: code\n---\n<b>x</b>',
        'posts/b.md': '---\ntitle: B\nmood: happy\nedit:\n  mood: text\n---\nx',
        'posts/c.md': '---\ntitle: C\nedit: crayon\n---\nx',
    });
    const [a, b] = site.items;
    assert.equal(a.fields.body.type, 'code');
    assert.equal(a.values.edit, undefined);
    assert.equal(b.fields.mood.type, 'text');
    assert.equal(b.fields.title.required, true);
    assert.equal(lines(site).length, 1);
    assert.match(lines(site)[0], /posts\/c.md body has an unknown editor `crayon`/);
});

test('reports each kind of bad value where it can be fixed', async () => {
    const site = await parse({
        '_layouts/person.html': person,
        '_layouts/post.html': post,
        'people/brian-reed/details.json': '{"role":"Speaker","site":"javascript:alert(1)","age":4}',
        'people/brian-reed/Profile.png': '',
        'posts/x.md': '---\ntitle: This title is far too long\ndate: 2026-02-30\nauthor: nobody\n---\n',
    });
    assert.deepEqual(lines(site).sort(), [
        'error people/brian-reed/Profile.png photo must be named `profile`, in that exact case',
        'error people/brian-reed/details.json name is required',
        'error people/brian-reed/details.json role must be a list',
        'error people/brian-reed/details.json site `javascript:alert(1)` is not a web address. Start it with https://',
        'error posts/x.md author `nobody` does not match anything in `people`',
        'error posts/x.md date `2026-02-30` is not a date like 2026-12-31',
        'error posts/x.md title is 26 characters long. The limit is 20',
        'warning people/brian-reed/details.json age has no field that describes it, so nobody can edit it',
    ]);
});

test('a broken file is reported once and does not stop the rest', async () => {
    const site = await parse({
        '_layouts/person.html': person,
        ...brian,
        'people/bad/details.json': '{"name": "Bad" "x": 1}',
        'people/list/details.json': '[]',
        'people/none/bio.md': 'No details',
    });
    assert.equal(site.items.length, 4);
    assert.equal(site.problems.length, 3);
    assert.match(lines(site)[0], /^error people\/bad\/details.json - can't be read: /);
    assert.match(lines(site)[1], /people\/list\/details.json - must be a group/);
    assert.match(lines(site)[2], /people\/none - has no details.json/);
});

test('ignores templates, readmes and private folders', async () => {
    const site = await parse({
        '_layouts/person.html': person,
        'people/README.md': '# People',
        'people/.template/details.json': '{}',
        'people/_drafts/details.json': '{}',
        'other/thing.md': 'x',
    });
    assert.deepEqual(site.items, []);
    assert.deepEqual(lines(site), [
        'warning _layouts/person.html content describes the folder `people`, which is missing or has nothing in it',
    ]);
});

test('finds two items with the same address', async () => {
    const site = await parse({
        '_layouts/p.html': '---\ncontent: p\nedit:\n  slug: text\n---\n',
        'p/a.json': '{"slug":"same"}',
        'p/b.json': '{"slug":"same"}',
    });
    assert.deepEqual(lines(site), ['error p/b.json slug has the same address, `same`, as p/a.json']);
});

test('reports mistakes in a layout', async () => {
    const site = await parse({
        '_layouts/a.html': '---\ncontent: a\nedit:\n  x: txt\n  y: select\n  z: { type: text, requird: true }\n  w: { type: reference, to: ghosts }\n  v: { type: image, file: ../../secret }\n---\n',
        '_layouts/b.html': '---\ncontent: a\n---\n',
        '_layouts/c.html': '---\ncontent: ../up\n---\n',
        '_layouts/d.html': '---\nfoo: [\n---\n',
        '_layouts/page.html': '<html>{{ content }}</html>',
    });
    const found = lines(site).join('\n');
    assert.match(found, /a.html x has an unknown editor `txt`/);
    assert.match(found, /a.html y needs `options`/);
    assert.match(found, /a.html z has an unknown setting `requird`/);
    assert.match(found, /a.html w points to `ghosts`/);
    assert.match(found, /a.html v has an invalid value for `file`/);
    assert.match(found, /b.html content `a` is already described by _layouts\/a.html/);
    assert.match(found, /c.html content must be the name of a folder/);
    assert.match(found, /d.html - can't be read/);
    assert.equal(site.problems.filter(({ level }) => level === 'error').length, 8);
});

test('checks data files, including lists of groups', async () => {
    const site = await parse({
        '_layouts/person.html': person,
        ...brian,
        '_data/menu.edit.yml': 'type: list\nfields:\n  label: { type: text, required: true }\n  url: url\n  who: { type: reference, to: people }\n',
        '_data/menu.json': '[{"label":"Home","url":"/"},{"url":"nope","who":"ghost"}]',
        '_data/free.json': '{"anything":true}',
    });
    assert.deepEqual(lines(site), [
        'error _data/menu.json menu[1].label is required',
        'error _data/menu.json menu[1].url `nope` is not a web address. Start it with https://',
        'error _data/menu.json menu[1].who `ghost` does not match anything in `people`',
    ]);
    assert.deepEqual(site.data.find(({ name }) => name === 'free').value, { anything: true });
});

test('requires layouts and a titled site', async () => {
    assert.deepEqual(lines(await parseOnly({ 'README.md': '' })), [
        'error _data/site.json - is required. Add this file, with at least a `title`',
        'error _layouts - is required. Add this folder, with a layout for each content folder',
    ]);
    assert.deepEqual(lines(await parse({ '_layouts/page.html': '<html></html>' })), [
        'error _layouts - needs at least one layout with a `content` setting',
    ]);
    const site = { '_layouts/person.html': person, ...brian };
    for (const empty of ['{}', '', 'null', '[]'])
        assert.equal(lines(await parse({ ...site, '_data/site.json': empty })).length, 1, empty);
});

test('site settings can be added to, but always need a title', async () => {
    const site = await parse({
        '_layouts/person.html': person,
        ...brian,
        '_data/site.edit.yml': 'type: group\nfields:\n  title: text\n  color: { type: text, required: true }\n',
        '_data/site.json': '{"url":"https://example.com","extra":1}',
    });
    assert.deepEqual(lines(site), [
        'error _data/site.json site.title is required',
        'error _data/site.json site.color is required',
        'warning _data/site.json site.extra has no field that describes it, so nobody can edit it',
    ]);
});
