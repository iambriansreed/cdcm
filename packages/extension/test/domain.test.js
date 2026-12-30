import assert from 'node:assert/strict';
import { test } from 'node:test';
import { domainOf, domainStage, recordsFor } from '../src/domain.ts';
import { GitHub } from '../src/github.ts';
import { FakeGitHub } from './fake-github.js';

test('a domain, however they write it', () => {
    assert.equal(domainOf(' https://WWW.Iambrian.com/about?x '), 'www.iambrian.com');
    assert.equal(domainOf('demo.cdcm.iambrian.com.'), 'demo.cdcm.iambrian.com');
    for (const text of ['', 'iambrian', 'brian reed.com', 'a@b.com', '-a.com', '1.2.3.4', 'brian.github.io']) assert.equal(domainOf(text), undefined, text);
});

test('the records for a domain', () => {
    const own = recordsFor('iambrian.com', 'Brian');
    assert.deepEqual(own.records.map(({ type, host }) => `${type} ${host}`), ['A @', 'A @', 'A @', 'A @', 'CNAME www']);
    assert.deepEqual(recordsFor('www.iambrian.com', 'Brian'), own);
    assert.deepEqual(recordsFor('demo.cdcm.iambrian.com', 'Brian'), { root: 'iambrian.com', records: [{ type: 'CNAME', host: 'demo.cdcm', value: 'brian.github.io' }] });
    assert.equal(recordsFor('example.co.uk', 'brian').root, 'example.co.uk');
    assert.equal(recordsFor('talks.example.co.uk', 'brian').records[0].host, 'talks');
});

test('from the records to a secure website', async () => {
    const fake = new FakeGitHub({});
    globalThis.fetch = fake.fetch;
    const github = new GitHub(async () => 'token', 0);
    const repo = { owner: 'owner', name: 'site', branch: 'main' };
    await github.useDomain(repo, 'iambrian.com');
    assert.equal(await domainStage(github, repo), 'records'); // GitHub is still looking
    fake.leadsHere = false;
    assert.equal(await domainStage(github, repo), 'records');
    fake.leadsHere = true;
    assert.equal(await domainStage(github, repo), 'certificate');
    fake.certificate = 'approved';
    assert.equal(await domainStage(github, repo), 'ready');
    assert.ok(fake.isSecure);
});
