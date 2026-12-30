import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CopyRefused, create, formFor, giveName, organizationNameOf, repoNameOf, waitForFiles } from '../src/create.ts';
import { GitHub } from '../src/github.ts';
import { FakeGitHub, readFolder } from './fake-github.js';

const signal = new AbortController().signal;
function setUp() {
    const fake = new FakeGitHub(readFolder(new URL('../../../template', import.meta.url).pathname));
    globalThis.fetch = fake.fetch;
    return { fake, github: new GitHub(async () => 'token', 0) };
}

test('names for repos', () => {
    assert.equal(repoNameOf("  Brian's Café & Bar 2027! "), 'brians-cafe-bar-2027');
    assert.equal(repoNameOf('...'), '');
    assert.equal(organizationNameOf('Dead_Good. Design 2027'), 'dead-good-design-2027');
    assert.match(organizationNameOf(`${'a'.repeat(38)} b`), /^a{38}$/);
});

test('a new website gets its own name', async () => {
    const { fake, github } = setUp();
    const to = { owner: 'brian', name: 'my-conf' };
    await create(github, to);
    const { repo, snapshot } = await waitForFiles(github, to, signal, 3, 0);
    await giveName(github, repo, snapshot, 'Say "hi": $& 2027');
    const files = fake.files('brian/my-conf');
    assert.equal(JSON.parse(files['_data/site.json']).title, 'Say "hi": $& 2027');
    assert.match(files['pages/index.md'], /^title: "Say \\"hi\\": \$& 2027"$/m);
    assert.equal(JSON.parse(fake.files()['_data/site.json']).title, 'Permanent Collection', 'the template stays');
    await assert.rejects(create(github, to), /already has a repo/);
});

test('GitHub can refuse to copy', async () => {
    const { fake, github } = setUp();
    fake.allowsCopy = false;
    const to = { owner: 'brian', name: 'my-conf' };
    await assert.rejects(create(github, to), CopyRefused);
    assert.match(formFor(to), /template_name=cdcm-template&owner=brian&name=my-conf/);
    assert.equal(await waitForFiles(github, to, signal, 2, 0), undefined);
});
