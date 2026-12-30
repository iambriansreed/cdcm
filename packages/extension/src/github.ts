// Everything the editor asks GitHub to do.

export class GitHubError extends Error {
    readonly status: number;
    constructor(message: string, status: number) {
        super(message);
        this.status = status;
    }
}

/** organizations decide for themselves which apps may change their repos */
export class NotAllowed extends GitHubError {
    constructor() {
        super("This organization hasn't allowed CDCM yet. One of its owners can grant it access on GitHub. Then try again.", 403);
    }
}

export type Repo = {
    owner: string;
    name: string;
    /** the published branch */
    branch: string;
    canPublish: boolean;
    /** may change the repo's settings */
    canManage: boolean;
    /** the website is turned on */
    isOnline: boolean;
    archived: boolean;
};

export type Listed = { owner: string; name: string };

export type TreeFile = { path: string; sha: string };
export type Snapshot = { commit: string; tree: string; files: TreeFile[] };

/** text, a picture as base64, or null to remove the file */
export type FileChange = { path: string; text?: string; base64?: string; remove?: true };

export type Saved = { kind: 'published'; url: string; commit: string } | { kind: 'suggested'; url: string };

export type Website = { url: string; domain?: string; /** GitHub has a certificate for the domain */ isCertified: boolean; /** always https */ isSecure: boolean };

export type Workflow = { id: number; name: string; path: string };
export type Run = { id: number; name: string; path: string; status: string; conclusion: string | null; html_url: string };

const API = 'https://api.github.com';
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export class GitHub {
    readonly #token: () => Promise<string>;
    readonly #pause: number;

    constructor(token: () => Promise<string>, pause = 1500) {
        this.#token = token;
        this.#pause = pause;
    }

    async #call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
        const token = await this.#token();
        let response: Response;
        try {
            response = await fetch(API + path, {
                method,
                cache: 'no-store',
                credentials: 'omit',
                headers: {
                    Accept: 'application/vnd.github+json',
                    Authorization: `Bearer ${token}`,
                    'X-GitHub-Api-Version': '2022-11-28',
                },
                ...(body !== undefined && { body: JSON.stringify(body) }),
            });
        } catch {
            throw new GitHubError("GitHub can't be reached. Check your connection and try again.", 0);
        }
        const answer = response.status === 204 ? undefined : await response.json().catch(() => undefined);
        if (response.ok) return answer as T;

        const reason = answer?.errors?.[0]?.message ?? answer?.message ?? `error ${response.status}`;
        if (response.status === 401) throw new GitHubError('Sign in to GitHub again.', 401);
        if (response.headers.get('x-ratelimit-remaining') === '0' || response.status === 429)
            throw new GitHubError('GitHub is limiting requests. Try again in a while.', 429);
        if (response.status === 403 && /OAuth App access restrictions/i.test(reason)) throw new NotAllowed();
        throw new GitHubError(`GitHub said: ${reason}`, response.status);
    }

    user = () => this.#call<{ login: string; avatar_url: string }>('/user');

    /** the public CDCM websites somebody can change, the newest work first */
    async websites(): Promise<Listed[]> {
        type Node = { name: string; owner: { login: string }; site: unknown };
        const query = `query { viewer { repositories(first: 100, privacy: PUBLIC, isArchived: false, orderBy: { field: PUSHED_AT, direction: DESC },
            affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]) {
            nodes { name owner { login } site: object(expression: "HEAD:_data/site.json") { __typename } } } } }`;
        type Answer = { data?: { viewer: { repositories: { nodes: Node[] } } }; errors?: { message: string }[] };
        const answer = await this.#call<Answer>('/graphql', 'POST', { query });
        if (!answer.data) throw new GitHubError(`GitHub said: ${answer.errors?.[0]?.message ?? 'nothing'}`, 0);
        return answer.data.viewer.repositories.nodes.filter(({ site }) => site).map(({ name, owner }) => ({ owner: owner.login, name }));
    }

    /** whose name this is on GitHub, if anybody's */
    async account(name: string): Promise<'User' | 'Organization' | undefined> {
        try {
            return (await this.#call<{ type: 'User' | 'Organization' }>(`/users/${encodeURIComponent(name)}`)).type;
        } catch (error) {
            if (error instanceof GitHubError && error.status === 404) return;
            throw error;
        }
    }

    /** the organizations somebody is in. Without `isAll` some may be missing: GitHub keeps private memberships from apps that didn't ask */
    async organizations(login: string): Promise<{ names: string[]; isAll: boolean }> {
        type Owned = { owner: { login: string; type: string } };
        const [all, shown, repos] = await Promise.all([
            this.#call<{ login: string }[]>('/user/orgs?per_page=100').catch(() => undefined),
            this.#call<{ login: string }[]>(`/users/${login}/orgs?per_page=100`).catch(() => []),
            this.#call<Owned[]>('/user/repos?affiliation=organization_member&sort=pushed&per_page=100').catch(() => []),
        ]);
        const names = [...(all ?? []), ...shown, ...repos.filter(({ owner }) => owner.type === 'Organization').map(({ owner }) => owner)].map(({ login }) => login);
        return { names: [...new Set(names)], isAll: Boolean(all) };
    }

    /** a new public repo with the template's files */
    async copy(template: { owner: string; name: string }, to: { owner: string; name: string }): Promise<void> {
        await this.#call(`/repos/${template.owner}/${template.name}/generate`, 'POST', { ...to, private: false });
    }

    async repo(owner: string, name: string): Promise<Repo> {
        type Answer = {
            name: string;
            owner: { login: string };
            default_branch: string;
            archived: boolean;
            has_pages?: boolean;
            permissions?: { push?: boolean; maintain?: boolean; admin?: boolean };
        };
        const repo = await this.#call<Answer>(`/repos/${owner}/${name}`);
        return {
            owner: repo.owner.login,
            name: repo.name,
            branch: repo.default_branch,
            canPublish: Boolean(repo.permissions?.push),
            canManage: Boolean(repo.permissions?.admin || repo.permissions?.maintain),
            isOnline: Boolean(repo.has_pages),
            archived: repo.archived,
        };
    }

    /** the newest commit on the published branch */
    async head({ owner, name, branch }: Pick<Repo, 'owner' | 'name' | 'branch'>): Promise<string> {
        return (await this.#call<{ object: { sha: string } }>(`/repos/${owner}/${name}/git/ref/heads/${encodePath(branch)}`)).object.sha;
    }

    async snapshot({ owner, name, branch }: Repo): Promise<Snapshot> {
        const at = `/repos/${owner}/${name}/git`;
        const commit = await this.head({ owner, name, branch });
        type Tree = { sha: string; truncated: boolean; tree: { path: string; type: string; sha: string; mode: string }[] };
        const tree = await this.#call<Tree>(`${at}/trees/${commit}?recursive=1`);
        if (tree.truncated) throw new GitHubError('This repo has too many files to edit here.', 0);
        // links to other files are left out, as the build does
        const files = tree.tree.filter(({ type, mode }) => type === 'blob' && mode !== '120000');
        return { commit, tree: tree.sha, files: files.map(({ path, sha }) => ({ path, sha })) };
    }

    /** the text of many files in few requests */
    async texts({ owner, name }: Repo, shas: string[]): Promise<Map<string, string>> {
        const texts = new Map<string, string>();
        const parts: string[][] = [];
        for (let i = 0; i < shas.length; i += 80) parts.push(shas.slice(i, i + 80));

        await Promise.all(
            parts.map(async (part) => {
                const fields = part.map((sha, i) => `f${i}: object(oid: "${sha}") { ...file }`).join('\n');
                const query = `query ($owner: String!, $name: String!) {
                    repository(owner: $owner, name: $name) { ${fields} }
                }
                fragment file on Blob { text isTruncated }`;
                type Blob = { text: string | null; isTruncated: boolean } | null;
                type Answer = { data?: { repository?: Record<string, Blob> }; errors?: { message: string }[] };
                const answer = await this.#call<Answer>('/graphql', 'POST', { query, variables: { owner, name } });
                const found = answer.data?.repository;
                if (!found) throw new GitHubError(`GitHub said: ${answer.errors?.[0]?.message ?? 'nothing'}`, 0);
                await Promise.all(
                    part.map(async (sha, i) => {
                        const blob = found[`f${i}`];
                        if (blob && blob.text !== null && !blob.isTruncated) return texts.set(sha, blob.text);
                        const bytes = await this.bytes({ owner, name }, sha);
                        texts.set(sha, new TextDecoder().decode(bytes));
                    })
                );
            })
        );
        return texts;
    }

    async bytes({ owner, name }: Pick<Repo, 'owner' | 'name'>, sha: string): Promise<Uint8Array<ArrayBuffer>> {
        const blob = await this.#call<{ content: string }>(`/repos/${owner}/${name}/git/blobs/${sha}`);
        return Uint8Array.from(atob(blob.content.replace(/\s/g, '')), (char) => char.charCodeAt(0));
    }

    /** put changes straight on the published branch */
    async publish(repo: Repo, at: Snapshot, changes: FileChange[], message: string): Promise<Saved> {
        const commit = await this.#commit(repo, at, changes, message);
        await this.#call(`/repos/${repo.owner}/${repo.name}/git/refs/heads/${encodePath(repo.branch)}`, 'PATCH', {
            sha: commit,
            force: false,
        });
        return { kind: 'published', url: `https://github.com/${repo.owner}/${repo.name}/commit/${commit}`, commit };
    }

    /** open a pull request, from a copy of the repo when it isn't theirs to change */
    async suggest(
        repo: Repo,
        at: Snapshot,
        changes: FileChange[],
        message: string,
        details: string
    ): Promise<Saved> {
        const from = repo.canPublish ? repo : await this.#fork(repo);
        const branch = `cdcm-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`;
        const send = async () => {
            const commit = await this.#commit(from, at, changes, message);
            await this.#call(`/repos/${from.owner}/${from.name}/git/refs`, 'POST', {
                ref: `refs/heads/${branch}`,
                sha: commit,
            });
        };
        try {
            await send();
        } catch (error) {
            // an old copy may not know about the newest changes yet
            if (from === repo || !(error instanceof GitHubError) || ![404, 409, 422].includes(error.status))
                throw error;
            await this.#call(`/repos/${from.owner}/${from.name}/merge-upstream`, 'POST', { branch: repo.branch });
            await send();
        }

        const pull = await this.#call<{ html_url: string }>(`/repos/${repo.owner}/${repo.name}/pulls`, 'POST', {
            title: message,
            body: details,
            head: from === repo ? branch : `${from.owner}:${branch}`,
            base: repo.branch,
            maintainer_can_modify: from !== repo,
        });
        return { kind: 'suggested', url: pull.html_url };
    }

    /** what GitHub does because of a commit */
    async runs({ owner, name }: Repo, commit: string): Promise<Run[]> {
        const answer = await this.#call<{ workflow_runs: Run[] }>(`/repos/${owner}/${name}/actions/runs?head_sha=${commit}`);
        return answer.workflow_runs;
    }

    /** turn on the website, built by the repo's own workflow. The same as Settings, Pages, GitHub Actions */
    async turnOn({ owner, name }: Repo): Promise<void> {
        const at = `/repos/${owner}/${name}/pages`;
        try {
            await this.#call(at, 'POST', { build_type: 'workflow' });
        } catch (error) {
            // it was on already
            if (!(error instanceof GitHubError) || error.status !== 409) throw error;
            await this.#call(at, 'PUT', { build_type: 'workflow' });
        }
    }

    /** where the website is */
    async website({ owner, name }: Repo): Promise<Website> {
        type Answer = { cname: string | null; html_url: string; https_enforced?: boolean; https_certificate?: { state: string } };
        const pages = await this.#call<Answer>(`/repos/${owner}/${name}/pages`);
        const isCertified = ['issued', 'uploaded', 'approved'].includes(pages.https_certificate?.state ?? '');
        return { url: pages.html_url, ...(pages.cname && { domain: pages.cname }), isSecure: Boolean(pages.https_enforced), isCertified };
    }

    /** null goes back to the address on github.io */
    async useDomain({ owner, name }: Repo, domain: string | null): Promise<void> {
        await this.#call(`/repos/${owner}/${name}/pages`, 'PUT', { cname: domain });
    }

    async secure({ owner, name }: Repo): Promise<void> {
        await this.#call(`/repos/${owner}/${name}/pages`, 'PUT', { https_enforced: true });
    }

    /** whether the domain leads to GitHub. undefined while GitHub is still looking */
    async domainCheck({ owner, name }: Repo): Promise<boolean | undefined> {
        const answer = await this.#call<{ domain?: { is_valid: boolean; is_served_by_pages?: boolean } } | undefined>(`/repos/${owner}/${name}/pages/health`);
        return answer?.domain && answer.domain.is_valid && answer.domain.is_served_by_pages !== false;
    }

    async workflows({ owner, name }: Repo): Promise<Workflow[]> {
        return (await this.#call<{ workflows: Workflow[] }>(`/repos/${owner}/${name}/actions/workflows`)).workflows;
    }

    /** the same as Actions, Run workflow */
    async start({ owner, name, branch }: Repo, workflow: number): Promise<number | undefined> {
        const at = `/repos/${owner}/${name}/actions/workflows/${workflow}/dispatches`;
        const answer = await this.#call<{ workflow_run_id?: number } | undefined>(at, 'POST', { ref: branch, return_run_details: true });
        return answer?.workflow_run_id;
    }

    /** how far a commit is on its way to GitHub Pages, once it's built */
    async upload({ owner, name }: Repo, commit: string): Promise<{ state: string; site: string } | undefined> {
        const at = `/repos/${owner}/${name}/deployments`;
        const [upload] = await this.#call<{ id: number }[]>(`${at}?sha=${commit}&environment=github-pages`);
        if (!upload) return;
        const [last] = await this.#call<{ state: string; environment_url: string }[]>(`${at}/${upload.id}/statuses?per_page=1`);
        return { state: last?.state ?? 'waiting', site: last?.environment_url ?? '' };
    }

    /** text and pictures together, in one commit */
    async #commit(repo: Repo, at: Snapshot, changes: FileChange[], message: string): Promise<string> {
        const git = `/repos/${repo.owner}/${repo.name}/git`;
        const tree = await Promise.all(
            changes.map(async ({ path, text, base64, remove }) => {
                const file = { path, mode: '100644', type: 'blob' };
                if (remove) return { ...file, sha: null };
                if (text !== undefined) return { ...file, content: text };
                const blob = await this.#call<{ sha: string }>(`${git}/blobs`, 'POST', {
                    content: base64,
                    encoding: 'base64',
                });
                return { ...file, sha: blob.sha };
            })
        );
        const { sha } = await this.#call<{ sha: string }>(`${git}/trees`, 'POST', { base_tree: at.tree, tree });
        const commit = await this.#call<{ sha: string }>(`${git}/commits`, 'POST', {
            message,
            tree: sha,
            parents: [at.commit],
        });
        return commit.sha;
    }

    /** somebody's own copy of the repo. GitHub gives back the one they have, if they have one */
    async #fork(repo: Repo): Promise<Repo> {
        type Fork = { name: string; owner: { login: string } };
        const fork = await this.#call<Fork>(`/repos/${repo.owner}/${repo.name}/forks`, 'POST', {
            default_branch_only: true,
        });
        const copy = { ...repo, owner: fork.owner.login, name: fork.name };
        // a new copy takes a moment
        for (let tries = 0; ; tries++) {
            try {
                await this.#call(`/repos/${copy.owner}/${copy.name}/git/ref/heads/${encodePath(repo.branch)}`);
                return copy;
            } catch (error) {
                if (tries === 20 || !(error instanceof GitHubError) || ![404, 409].includes(error.status)) throw error;
                await wait(this.#pause);
            }
        }
    }
}
