// Makes a website with the extension on the real GitHub, changes it, and
// removes it again. Runs every night: see .github/workflows/nightly.yml
//
// TEST_ACCOUNT_TOKEN is a classic token of an account that's only for this,
// with `public_repo` and `read:org`, which is what the extension asks people
// for, and `delete_repo` to clean up. If the account has an organization whose name
// starts with its own, the same happens there too. DRY_RUN=1 uses the stand-in for GitHub instead.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const DRY = Boolean(process.env.DRY_RUN);
const TOKEN = DRY ? 't' : process.env.TEST_ACCOUNT_TOKEN;
const extension = path.join(__dirname, '../dist');
const base = `Nightly ${new Date().toISOString().slice(0, 16).replace(/\D/g, '')}`;
const name = base.toLowerCase().replace(' ', '-');

const api = (address, method = 'GET') =>
    fetch(`https://api.github.com${address}`, { method, headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'cdcm-nightly' } });

async function step(words, action) {
    const start = Date.now();
    try {
        const answer = await action();
        console.log(`✓ ${words} (${Math.round((Date.now() - start) / 1000)} s)`);
        return answer;
    } catch (error) {
        console.log(`✗ ${words}`);
        throw error;
    }
}

(async () => {
    assert.ok(TOKEN, 'TEST_ACCOUNT_TOKEN is missing');
    const user = DRY ? undefined : await api('/user');
    const login = DRY ? 'brian' : (await user.json()).login;
    assert.ok(login, "GitHub doesn't accept the token");
    // it removes a repo at the end, so it stays away from the account with the real ones
    assert.notEqual(login.toLowerCase(), (process.env.GITHUB_REPOSITORY_OWNER ?? 'iambriansreed').toLowerCase(), 'Use an account that is only for tests');
    if (!DRY) {
        // with more than people give the extension, it would pass where they get stuck
        const scopes = (user.headers.get('x-oauth-scopes') ?? '').split(', ').sort();
        console.log(`The account is ${login}. Its token allows ${scopes.join(' and ') || 'nothing'}`);
const more = scopes.filter((scope) => !['delete_repo', 'public_repo', 'read:org'].includes(scope));
        assert.deepEqual(more, [], 'The token allows more than it needs');
        for (const scope of ['delete_repo', 'public_repo']) assert.ok(scopes.includes(scope), `The token needs ${scope}`);
        if (!scopes.includes('read:org')) console.log('::warning::The token has no read:org, so the list of organizations is not tested the way people get it');
    }
    // only ones made for this. The account may be a guest somewhere else
    const organizations = DRY ? ['brian-test'] : (await (await api(`/user/orgs`)).json());
    const mine = (Array.isArray(organizations) ? organizations.map((one) => one.login ?? one) : []).filter((one) => one.toLowerCase().startsWith(`${login.toLowerCase()}-`));
    if (!mine.length) console.log(`::warning::${login} has no organization called ${login}-..., so a website in an organization is not tested`);
    await everything(login, name);
    if (mine.length) await everything(mine[0], `${name}-org`, true);
})().catch((error) => {
    console.error(error);
    process.exit(1);
});

async function everything(owner, name, isOrganization = false) {
    console.log(`\n${owner}/${name}`);
    const repo = `${owner}/${name}`;
    const title = isOrganization ? `${base} org` : base;
    const context = await chromium.launchPersistentContext('', {
        channel: 'chromium',
        args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
        viewport: { width: 1280, height: 860 },
    });
    let page;
    let isMade = false;
    try {
        if (DRY) await pretend(context);
        const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
        await worker.evaluate((token) => chrome.storage.local.set({ signIn: { token } }), TOKEN);
        page = await context.newPage();
        await page.goto(`${worker.url().split('/').slice(0, 3).join('/')}/editor.html?repo=&path=`);

        await step('The form knows who they are', () => page.getByLabel("What's it called?").fill(title));
        if (isOrganization) await step('The organization is in the list', () => page.getByLabel('Who does it belong to?').selectOption(owner));
        await step('It copies the template', async () => {
            isMade = true;
            await page.getByRole('button', { name: 'Make it and put it online' }).click();
            const refused = page.getByRole('heading', { name: 'One step on GitHub' });
            await page.waitForURL(/new=1/, { timeout: 90_000 }).catch(async () => {
                throw new Error((await refused.isVisible()) ? 'GitHub refused the copy' : await page.locator('main').innerText());
            });
        });
        await step('It turns on Pages and publishes', async () => {
            const live = page.getByRole('heading', { name: 'Your website is online' });
            const refused = page.getByRole('heading', { name: 'One step on GitHub' });
            const stuck = page.getByRole('heading', { name: /couldn't be built|took over|isn't turned on|Your change is saved/ });
            await live.or(refused).or(stuck).or(page.getByRole('alert')).first().waitFor({ timeout: 6 * 60_000 });
            assert.equal(await refused.count(), 0, 'GitHub refused to turn on Pages');
            assert.equal(await live.count(), 1, await page.locator('main').innerText());
        });
        const site = await page.getByRole('link', { name: 'See the website' }).getAttribute('href');
        if (!DRY) await step(`${site} shows the name`, () => shows(site, title));

        const change = `Changed ${title}`;
        await step('It publishes a change', async () => {
            await page.getByRole('button', { name: 'Keep editing' }).click();
            await page.getByRole('button', { name: 'Site settings' }).click();
            await page.getByLabel(/^(Title|Name)/).first().fill(change);
            await page.getByRole('button', { name: /^Save 1 change/ }).click();
            await page.getByRole('button', { name: 'Publish now' }).click();
            await page.getByRole('heading', { name: "It's live" }).waitFor({ timeout: 6 * 60_000 });
        });
        if (!DRY) await step('The website shows the change', () => shows(site, change));
        await step('Web address opens', async () => {
            await page.getByRole('button', { name: 'Web address' }).click();
            await page.getByLabel('Your domain').waitFor();
        });
    } catch (error) {
        await page?.screenshot({ path: 'nightly.png' }).catch(() => {});
        throw error;
    } finally {
        await context.close();
        // GitHub may still be copying. Only ever this one
        if (isMade && !DRY)
            await step(`Removes ${repo}`, async () => {
                const { status } = await api(`/repos/${repo}`, 'DELETE');
                assert.ok(status === 204 || status === 404, `GitHub answered ${status}`);
            });
    }
}

/** a new version takes a moment to reach every server */
async function shows(site, text) {
    for (let tries = 0; tries < 24; tries++) {
        const answer = await fetch(`${site}?${Date.now()}`).catch(() => undefined);
        if (answer?.ok && (await answer.text()).includes(text)) return;
        await new Promise((done) => setTimeout(done, 10_000));
    }
    throw new Error(`${site} doesn't show "${text}"`);
}

async function pretend(context) {
    const { FakeGitHub, readFolder } = await import('./fake-github.js');
    const github = new FakeGitHub(readFolder(path.join(__dirname, '../../../template')));
    github.hidden = ['brian-test'];
    github.builds = [{ run: { id: 9, status: 'completed', conclusion: 'success' }, upload: { state: 'success' } }];
    await context.route('https://api.github.com/**', (route) => {
        const request = route.request();
        const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        // every build is a new one
        if (request.url().endsWith('/dispatches')) github.builds[0].run.id++;
        const { status, json } = github.answer(request.method(), request.url(), request.postDataJSON());
        return route.fulfill({ status, json, headers });
    });
}
