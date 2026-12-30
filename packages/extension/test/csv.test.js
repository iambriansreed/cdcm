import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { exportCsv, parseCsv, plan, readFile } from '../src/csv.ts';
import { GitHub } from '../src/github.ts';
import { Model } from '../src/model.ts';
import { filtersOf, replaceIn } from '../src/sift.ts';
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
const of = (model, type) => model.site.items.filter((item) => item.type === type);
const csv = (text) => parseCsv(text);

test('the ways a spreadsheet writes a file', () => {
    assert.deepEqual(csv('\uFEFFa,b\r\n"1, 2","say ""hi""\nthere"\r\n\r\n,\r\n'), [['a', 'b'], ['1, 2', 'say "hi"\nthere']]);
    assert.deepEqual(csv('a;b\n1,5;2'), [['a', 'b'], ['1,5', '2']]);
    assert.deepEqual(csv('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);
    assert.throws(() => csv('a,b\n"1,2'), /quote/);
});

test('files from Excel', async () => {
    assert.equal(await readFile(new Blob([new Uint8Array([0x63, 0x61, 0x66, 0xe9])])), 'café');
    await assert.rejects(readFile(new Blob(['PK\x03\x04'])), /Save it as CSV/);
});

test('downloading and uploading changes nothing', async () => {
    const { model } = await open({ 'talks/tricky.md': '---\ntitle: "=1+1"\nspeakers: anni-albers\nkind: Talk\nsummary: "-5; \\"or\\" so"\n---\n\nOne\n\n- two\n' });
    for (const { name } of model.site.types) {
        const rows = parseCsv(exportCsv(model.site, name, of(model, name)));
        const { added, changed, same, skipped, unknown } = plan(model.site, name, rows, { clears: true });
        assert.deepEqual([added, changed.map((row) => [row.name, row.values]), skipped, unknown], [[], [], [], []], name);
        assert.equal(same, of(model, name).length);
    }
    assert.match(exportCsv(model.site, 'talks', of(model, 'talks')), /,'=1\+1,Anni Albers,/, "a spreadsheet doesn't run it");
});

test('a spreadsheet changes some and adds others', async () => {
    const { model, fake } = await open();
    const before = fake.files();
    const rows = csv('Title,Speakers,kind,Summary,Room\nStart with the thread,anni albers; Brian Reed,talk,,3\nA new talk,Brian Reed,Talk,Short.,4\nA new talk,,,,\n,,Talk,,\n');
    const planned = plan(model.site, 'talks', rows);
    assert.deepEqual(planned.unknown, ['Room']);
    assert.deepEqual(planned.skipped.map(({ number }) => number), [4, 5]);
    assert.deepEqual(planned.changed.map(({ values }) => values), [{ speakers: ['anni-albers', 'brian-reed'], kind: 'Talk' }], 'an empty cell is left alone');
    await model.importRows('talks', [...planned.changed, ...planned.added]);
    assert.deepEqual(model.problems, []);
    await model.save('publish', 'Import', '');
    const after = fake.files();
    assert.deepEqual(Object.keys(after).filter((name) => before[name] !== after[name]).sort(), ['talks/a-new-talk.md', 'talks/start-with-the-thread.md']);
    assert.match(after['talks/a-new-talk.md'], /speakers: \[brian-reed\]/);
});

test('people get a folder each, and an ID is kept', async () => {
    const { model } = await open();
    const planned = plan(model.site, 'people', csv('ID,Name\nray,Ray Eames\npaul-rand,Paul R.\nnobody,\n'));
    assert.deepEqual([planned.added[0].id, planned.changed[0].name, planned.skipped.length], ['ray', 'Paul R.', 1]);
    await model.importRows('people', [...planned.changed, ...planned.added]);
    assert.equal(model.site.items.find(({ path }) => path === 'people/ray').values.name, 'Ray Eames');
    assert.equal(model.site.items.find(({ path }) => path === 'people/paul-rand').values.name, 'Paul R.');
});

test('empty cells can empty things, and dates are read as people write them', async () => {
    const layout = '---\nedit:\n  title: { type: text, required: true }\n  day: { type: date }\n  start: { type: datetime }\n  open: { type: boolean }\n  seats: { type: number }\n---\n';
    const { model } = await open({ 'events/layout.html': layout, 'events/one.md': '---\ntitle: One\nseats: 4\n---\n' });
    const read = (text, options) => plan(model.site, 'events', csv(text), options);
    assert.equal(read('title,seats\nOne,').same, 1);
    assert.deepEqual(read('title,seats\nOne,', { clears: true }).changed[0].values, { seats: undefined });
    const [two] = read('title,day,start,open,seats\nTwo,12/31/2026,12/31/2026 2:05 PM,yes,12', { locale: 'en-GB' }).added;
    assert.deepEqual(two.values, { title: 'Two', day: '2026-12-31', start: '2026-12-31T14:05', open: true, seats: 12 });
    const day = (locale) => read('title,day\nTwo,1/2/2026', { locale }).added[0].values.day;
    assert.deepEqual([day('en-US'), day('en-GB')], ['2026-01-02', '2026-02-01']);
});

test('a file that makes no sense says so', async () => {
    const { model } = await open();
    assert.throws(() => plan(model.site, 'talks', csv('Kind\nTalk')), /column called Title/);
    assert.throws(() => plan(model.site, 'talks', csv('Title')), /no rows/);
});

test('changing and removing many', async () => {
    const { model } = await open();
    const talks = of(model, 'talks').slice(0, 3);
    await model.editItems(talks.map((item) => ({ item, values: { ...item.values, kind: 'Workshop' } })));
    assert.ok(of(model, 'talks').filter(({ values }) => values.kind === 'Workshop').length >= 3);
    await model.undoAll();
    const person = model.site.items.find(({ path }) => path === 'people/anni-albers');
    assert.ok(model.mentionsOf([person]).includes('Start with the thread'));
    await model.removeItems(of(model, 'sponsors'));
    assert.equal(of(model, 'sponsors').length, 0);
});

test('copies bring their pictures and get their own name', async () => {
    const { model, fake } = await open();
    const [person] = of(model, 'people').filter(({ path }) => path === 'people/anni-albers');
    await model.duplicate([person, of(model, 'talks')[0]]);
    await model.duplicate([person]);
    assert.deepEqual(of(model, 'people').filter(({ path }) => path.startsWith('people/anni')).map(({ path, values }) => [path, values.name]).sort(), [
        ['people/anni-albers', 'Anni Albers'],
        ['people/anni-albers-copy', 'Anni Albers (copy)'],
        ['people/anni-albers-copy-2', 'Anni Albers (copy)'],
    ]);
    assert.deepEqual(model.problems, []);
    const before = fake.files();
    await model.save('publish', 'Copies', '');
    const after = fake.files();
    const picture = Object.keys(before).find((path) => /^people\/anni-albers\/.*\.(jpg|png|webp|svg)$/.test(path));
    assert.ok(picture);
    assert.deepEqual(after[picture.replace('anni-albers', 'anni-albers-copy')], before[picture]);
    for (const path of Object.keys(before)) assert.deepEqual(after[path], before[path], path);
});

test('undo a few, and leave the rest', async () => {
    const { model } = await open();
    const [one, two] = of(model, 'talks');
    await model.editItems([one, two].map((item) => ({ item, values: { ...item.values, summary: 'New' } })));
    await model.undo(one.path);
    assert.deepEqual(model.edits.map(({ path }) => path), [two.path]);
});

test('parts of a list', async () => {
    const { model } = await open();
    const filters = filtersOf(model.site, 'talks', new Map([[of(model, 'talks')[0].path, 'Changed']]));
    assert.equal(filters[0].count, 1);
    const anni = filters.find(({ label }) => label === 'Anni Albers');
    assert.ok(of(model, 'talks').filter(anni.fits).every(({ values }) => [values.speakers].flat().includes('anni-albers')));
    assert.ok(filters.every(({ count }) => count > 0));
});

test('words are replaced in text, not in choices or addresses', async () => {
    const { model } = await open({ 'talks/t.md': '---\ntitle: Talk one\nspeakers: anni-albers\nkind: Talk\nsummary: A Talk, a talk\n---\n\nTalk $1 *Talk*\n' });
    const item = model.site.items.find(({ path }) => path === 'talks/t.md');
    const { values, count } = replaceIn(item, 'Talk', '$& x');
    assert.equal(count, 4);
    assert.deepEqual([values.title, values.kind, values.summary, values.body.trim()], ['$& x one', 'Talk', 'A $& x, a talk', '$& x $1 *$& x*']);
    assert.equal(replaceIn(item, '', 'x').count, 0);
});
