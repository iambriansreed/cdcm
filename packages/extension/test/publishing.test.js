import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GitHub, GitHubError } from '../src/github.ts';
import { follow, progressOf } from '../src/publishing.ts';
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
