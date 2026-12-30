// A small stand-in for GitHub's API that keeps repos in memory, for tests.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const hash = (kind, data) => createHash('sha1').update(`${kind} ${data.length}\0`).update(data).digest('hex');

export function readFolder(folder) {
    return Object.fromEntries(
        fs
            .readdirSync(folder, { recursive: true, withFileTypes: true })
            .filter((entry) => entry.isFile() && !entry.parentPath.includes('_site'))
            .map((entry) => path.join(entry.parentPath, entry.name))
            .map((file) => [path.relative(folder, file), fs.readFileSync(file)])
    );
}

export class FakeGitHub {
    blobs = new Map();
    trees = new Map();
    commits = new Map();
    /** `owner/name` → branch → commit */
    repos = new Map();
    pulls = [];
    calls = [];
    /** what GitHub says about a build, one answer after the other. The last one stays */
    builds = [{}];
    hasPages = true;
    /** GitHub lets the editor change settings */
    allowsPages = true;
    allowsCopy = true;
    /** the website's domain, whether it leads to GitHub, and the certificate */
    domain = null;
    leadsHere = undefined;
    certificate = undefined;
    isSecure = false;
    /** organizations that keep the app out */
    closed = new Set();
    organizations = ['acme'];
    /** the ones only a token that may read them gets to see. undefined: it may not */
    hidden = undefined;

    constructor(files, { user = 'brian', canPublish = true } = {}) {
        this.user = user;
        this.canPublish = canPublish;
        this.repos.set('owner/site', new Map());
        this.commit('owner/site', files);
    }

    blob(data) {
        const bytes = Buffer.from(data);
        const sha = hash('blob', bytes);
        this.blobs.set(sha, bytes);
        return sha;
    }

    /** change files as somebody else would. null removes one */
    commit(repo, files, branch = 'main') {
        const refs = this.repos.get(repo);
        const parent = refs.get(branch);
        const tree = new Map(parent ? this.trees.get(this.commits.get(parent).tree) : []);
        for (const [name, data] of Object.entries(files)) data === null ? tree.delete(name) : tree.set(name, this.blob(data));
        refs.set(branch, this.save(tree, parent ? [parent] : [], 'commit'));
    }

    saveTree(tree) {
        const sha = hash('tree', JSON.stringify([...tree].sort()));
        this.trees.set(sha, tree);
        return sha;
    }

    save(tree, parents, message) {
        const commit = { tree: this.saveTree(tree), parents, message };
        const sha = hash('commit', JSON.stringify(commit) + this.commits.size);
        this.commits.set(sha, commit);
        return sha;
    }

    /** a new repo with the same files */
    copy({ owner, name }) {
        this.hasPages = false;
        this.repos.set(`${owner}/${name}`, new Map(this.repos.get('owner/site')));
    }

    /** a branch's files as text */
    files(repo = 'owner/site', branch = 'main') {
        const { tree } = this.commits.get(this.repos.get(repo).get(branch));
        return Object.fromEntries([...this.trees.get(tree)].map(([name, sha]) => [name, this.blobs.get(sha).toString()]));
    }

    answer(method, address, body) {
        const { pathname } = new URL(address);
        this.calls.push(`${method} ${pathname}`);
        const ok = (json, status = 200) => ({ status, json });
        const fail = (status, message) => ({ status, json: { message } });

        if (pathname === '/user') return ok({ login: this.user, avatar_url: '' });
        if (pathname === `/users/${this.user}/orgs`) return ok(this.organizations.map((login) => ({ login })));
        if (pathname === '/user/orgs') return this.hidden ? ok([...this.organizations, ...this.hidden].map((login) => ({ login }))) : fail(403, 'You need at least read:org scope');
        if (pathname === '/user/repos') return ok([{ owner: { login: this.user, type: 'User' } }, ...['acme', 'studio-loom'].map((login) => ({ owner: { login, type: 'Organization' } }))]);
        if (/^\/users\/[^/]+$/.test(pathname)) return this.organizations.includes(pathname.slice(7)) ? ok({ type: 'Organization' }) : fail(404, 'Not Found');
        if (pathname.endsWith('/generate') && this.closed.has(body.owner))
            return fail(403, `Although you appear to have the correct authorization credentials, the \`${body.owner}\` organization has enabled OAuth App access restrictions, meaning that data access to third-parties is limited.`);
        if (pathname.endsWith('/generate')) return this.allowsCopy ? (this.copy(body), ok({}, 201)) : fail(422, 'Could not clone');
        if (pathname === '/graphql') {
            const repository = {};
            for (const [, name, sha] of body.query.matchAll(/(f\d+): object\(oid: "(\w+)"\)/g))
                repository[name] = { text: this.blobs.get(sha).toString(), isTruncated: false };
            return ok({ data: { repository } });
        }

        const [, repo, rest] = pathname.match(/^\/repos\/([^/]+\/[^/]+)\/?(.*)$/) ?? [];
        const refs = this.repos.get(repo);
        if (!refs) return fail(404, 'Not Found');
        const mine = repo.startsWith(`${this.user}/`);
        const canPush = mine || this.canPublish;
        const [owner, name] = repo.split('/');

        if (!rest)
            return ok({ name, owner: { login: owner }, default_branch: 'main', archived: false, has_pages: this.hasPages, permissions: { push: canPush, admin: canPush } });
        if (rest === 'forks') {
            const fork = `${this.user}/${name}`;
            if (!this.repos.has(fork)) this.repos.set(fork, new Map(refs));
            return ok({ name, owner: { login: this.user } }, 202);
        }
        if (rest === 'merge-upstream') {
            refs.set('main', this.repos.get('owner/site').get('main'));
            return ok({});
        }
        if (rest === 'pulls') {
            this.pulls.push(body);
            return ok({ html_url: `https://github.com/${repo}/pull/${this.pulls.length}` }, 201);
        }
        if (rest === 'actions/runs') {
            const { run } = this.builds.length > 1 ? this.builds.shift() : this.builds[0];
            const tests = { id: 0, name: 'Test', path: '.github/workflows/test.yml', status: 'completed', conclusion: 'success', html_url: 'https://github.com/tests' };
            const publish = { name: 'Publish website', path: '.github/workflows/publish.yml', html_url: `https://github.com/${repo}/actions/runs/1`, id: 1 };
            return ok({ workflow_runs: run ? [tests, { ...publish, conclusion: null, ...run }] : [] });
        }
        if (rest === 'actions/workflows') return ok({ workflows: [{ id: 4, name: 'Test', path: '.github/workflows/test.yml' }, { id: 5, name: 'Publish website', path: '.github/workflows/publish.yml' }] });
        if (rest === 'actions/workflows/5/dispatches') return canPush ? ok({}) : fail(403, 'Must have admin rights');
        if (rest === 'pages/health') return this.leadsHere === undefined ? ok({}, 202) : ok({ domain: { is_valid: this.leadsHere, is_served_by_pages: this.leadsHere } });
        if (rest === 'pages') {
            if (!this.allowsPages && method !== 'GET') return fail(403, 'Resource not accessible');
            if (method === 'GET')
                return ok({ cname: this.domain, html_url: this.domain ? `http://${this.domain}/` : `https://${owner}.github.io/${name}/`, https_enforced: this.isSecure, ...(this.certificate && { https_certificate: { state: this.certificate } }) });
            if (method === 'PUT') {
                if ('cname' in body) this.domain = body.cname;
                if ('https_enforced' in body) this.isSecure = body.https_enforced;
                return ok({});
            }
            if (method === 'POST' && this.hasPages) return fail(409, 'GitHub Pages is already enabled.');
            this.hasPages = true;
            return ok({}, 201);
        }
        if (rest === 'deployments') return ok(this.builds[0].upload ? [{ id: 7 }] : []);
        if (rest === 'deployments/7/statuses') return ok([{ environment_url: '', ...this.builds[0].upload }]);
        if (method === 'GET' && rest.startsWith('git/ref/heads/')) {
            const sha = refs.get(rest.slice(14));
            return sha ? ok({ object: { sha } }) : fail(404, 'Not Found');
        }
        if (method === 'GET' && rest.startsWith('git/trees/')) {
            const { tree } = this.commits.get(rest.slice(10));
            return ok({
                sha: tree,
                truncated: false,
                tree: [...this.trees.get(tree)].map(([path, sha]) => ({ path, sha, type: 'blob', mode: '100644' })),
            });
        }
        if (method === 'GET' && rest.startsWith('git/blobs/'))
            return ok({ content: this.blobs.get(rest.slice(10)).toString('base64'), encoding: 'base64' });

        if (!canPush) return fail(403, 'Resource not accessible');
        if (rest === 'git/blobs') return ok({ sha: this.blob(Buffer.from(body.content, 'base64')) }, 201);
        if (rest === 'git/trees') {
            const tree = new Map(this.trees.get(body.base_tree));
            for (const { path, sha, content } of body.tree) {
                if (sha === null && !tree.has(path)) return fail(422, `${path} does not exist`);
                sha === null ? tree.delete(path) : tree.set(path, sha ?? this.blob(content));
            }
            return ok({ sha: this.saveTree(tree) }, 201);
        }
        if (rest === 'git/commits') return ok({ sha: this.save(this.trees.get(body.tree), body.parents, body.message) }, 201);
        if (rest === 'git/refs') {
            refs.set(body.ref.slice(11), body.sha);
            return ok({}, 201);
        }
        if (method === 'PATCH' && rest.startsWith('git/refs/heads/')) {
            const branch = rest.slice(15);
            if (!this.commits.get(body.sha).parents.includes(refs.get(branch))) return fail(422, 'Update is not a fast forward');
            refs.set(branch, body.sha);
            return ok({});
        }
        return fail(404, 'Not Found');
    }

    /** take the place of `fetch` */
    fetch = async (address, { method = 'GET', body } = {}) => {
        const { status, json } = this.answer(method, String(address), body && JSON.parse(body));
        return new Response(JSON.stringify(json), { status });
    };
}
