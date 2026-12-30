import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GitHub, GitHubError, NotAllowed } from '../src/github.ts';
import { addressOfSite, buildNow, follow, progressOf, Refused, turnOn } from '../src/publishing.ts';
import { FakeGitHub } from './fake-github.js';

const repo = { owner: 'owner', name: 'site', branch: 'main', canPublish: true, archived: false };
const running = { status: 'in_progress' };
const done = { status: 'completed', conclusion: 'success' };

async function stageOf(build) {
    const fake = new FakeGitHub({});
    fake.builds = [build];
    globalThis.fetch = fake.fetch;
    return progressOf(new GitHub(async () => 'token', 0), repo, 'abc');
}

test('what GitHub says becomes a step', async () => {
    assert.deepEqual(await stageOf({}), { stage: 'waiting' });
    const run = 'https://github.com/owner/site/actions/runs/1';
    assert.deepEqual(await stageOf({ run: { status: 'queued' } }), { stage: 'building', run });
    assert.deepEqual(await stageOf({ run: running, upload: { state: 'in_progress' } }), { stage: 'uploading', run });
    const site = 'https://demo.example/';
    assert.deepEqual(await stageOf({ run: done, upload: { state: 'success', environment_url: site } }), { stage: 'live', run, site });
    assert.equal((await stageOf({ run: done, upload: { state: 'in_progress' } })).stage, 'uploading');
});

test('it can end in other ways', async () => {
    assert.equal((await stageOf({ run: { status: 'completed', conclusion: 'failure' } })).stage, 'failed');
    assert.equal((await stageOf({ run: { status: 'completed', conclusion: 'cancelled' } })).stage, 'replaced');
    assert.equal((await stageOf({ run: done })).stage, 'off');
    assert.equal((await stageOf({ run: { status: 'completed', conclusion: 'failure' }, upload: { state: 'failure' } })).stage, 'failed');
});

test('following goes on after a lost answer, and stops at the end', async () => {
    const answers = [{ stage: 'waiting' }, new GitHubError('offline', 0), { stage: 'building' }, { stage: 'live' }, { stage: 'failed' }];
    const seen = [];
    const ask = async () => {
        const answer = answers.shift();
        if (answer instanceof Error) throw answer;
        return answer;
    };
    await follow(ask, ({ stage }) => seen.push(stage), new AbortController().signal, Date.now(), 1);
    assert.deepEqual(seen, ['waiting', 'building', 'live']);
});

test('following gives up when it takes too long, or when signed out', async () => {
    const seen = [];
    await follow(async () => ({ stage: 'waiting' }), ({ stage }) => seen.push(stage), new AbortController().signal, Date.now() - 4 * 60_000, 1);
    await follow(async () => { throw new GitHubError('Sign in', 401); }, ({ stage }) => seen.push(stage), new AbortController().signal, Date.now(), 1);
    assert.deepEqual(seen, ['waiting', 'unknown', 'unknown']);
});

test('a build that made way for another one of the same change', async () => {
    const fake = new FakeGitHub({});
    globalThis.fetch = fake.fetch;
    const hub = new GitHub(async () => 'token', 0);
    const commit = await hub.head(repo);
    const run = (id, more) => ({ id, name: 'Publish website', path: 'publish.yml', html_url: `#${id}`, ...more });
    const dropped = run(5, { status: 'completed', conclusion: 'cancelled' });
    // the other one isn't in GitHub's list yet
    hub.runs = async () => [dropped];
    assert.equal((await progressOf(hub, repo, commit, 4)).stage, 'waiting');
    for (const id of [4, 6]) {
        hub.runs = async () => [dropped, run(id, { ...running, conclusion: null })];
        assert.deepEqual(await progressOf(hub, repo, commit, 4), { stage: 'building', run: `#${id}` });
    }
});

const github = (fake) => {
    globalThis.fetch = fake.fetch;
    return new GitHub(async () => 'token', 0);
};

test('a website is turned on and built', async () => {
    const fake = new FakeGitHub({});
    fake.hasPages = false;
    fake.builds = [{ run: done }];
    const hub = github(fake);
    await turnOn(hub, repo);
    assert.ok(fake.hasPages);
    const start = await buildNow(hub, repo);
    assert.ok(fake.calls.includes('POST /repos/owner/site/actions/workflows/5/dispatches'), 'the one that publishes');
    // the build from before doesn't count
    assert.deepEqual(await progressOf(hub, repo, start.commit, start.after), { stage: 'waiting' });
    await turnOn(hub, repo); // twice is fine
});

test('GitHub can refuse to turn it on', async () => {
    const fake = new FakeGitHub({});
    fake.allowsPages = false;
    await assert.rejects(turnOn(github(fake), repo), Refused);
});

test("an organization that hasn't allowed the app is its own problem", async () => {
    const message = 'Although you appear to have the correct authorization credentials, the `acme` organization has enabled OAuth App access restrictions';
    globalThis.fetch = async () => new Response(JSON.stringify({ message }), { status: 403 });
    await assert.rejects(turnOn(new GitHub(async () => 'token', 0), repo), NotAllowed);
});

test('the address of a website', () => {
    assert.equal(addressOfSite({ owner: 'Brian', name: 'my-conference' }), 'brian.github.io/my-conference/');
    assert.equal(addressOfSite({ owner: 'Brian', name: 'brian.github.io' }), 'brian.github.io');
});
