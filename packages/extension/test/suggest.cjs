// Suggests a change to a website of somebody else on the real GitHub: a copy
// of the repo, a commit with text and a picture, and a pull request. Then it
// closes the pull request and removes the copy.
//
// The pull request stays in the other repo's list, so this doesn't run every
// night. TEST_ACCOUNT_TOKEN is the same as in real.cjs. DRY_RUN=1 uses the
// stand-in for GitHub instead.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const DRY = Boolean(process.env.DRY_RUN);
const TOKEN = DRY ? 't' : process.env.TEST_ACCOUNT_TOKEN;
// the only repo it may send something to
const [OWNER, NAME] = DRY ? ['owner', 'site'] : ['iambriansreed', 'cdcm-demo'];
const SUMMARY = `An automatic test of suggesting a change, ${new Date().toISOString().slice(0, 16)}. It closes by itself.`;
const extension = path.join(__dirname, '../dist');

let github; // the stand-in
async function api(address, method = 'GET', body) {
    if (DRY) {
        const { status, json } = github.answer(method, `https://api.github.com${address}`, body);
        return { status, json };
    }
    const answer = await fetch(`https://api.github.com${address}`, {
        method,
        body: body && JSON.stringify(body),
        headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'cdcm-nightly' },
    });
    return { status: answer.status, json: await answer.json().catch(() => undefined) };
}

async function step(words, action) {
    try {
        const answer = await action();
        console.log(`✓ ${words}`);
        return answer;
    } catch (error) {
        console.log(`✗ ${words}`);
        throw error;
    }
}

(async () => {
    assert.ok(TOKEN, 'TEST_ACCOUNT_TOKEN is missing');
    if (DRY) {
        const { FakeGitHub, readFolder } = await import('./fake-github.js');
        github = new FakeGitHub({ ...readFolder(path.join(__dirname, '../../../template')), ...readFolder(path.join(__dirname, '../../../themes/loom')) }, { user: 'guest', canPublish: false });
    }
    const { login } = (await api('/user')).json;
    assert.ok(login, "GitHub doesn't accept the token");
    assert.notEqual(login.toLowerCase(), OWNER, 'Use an account that is only for tests');
    // a copy that was there already isn't this test's to remove
    assert.equal((await api(`/repos/${login}/${NAME}`)).status, 404, `${login}/${NAME} exists already`);

    const context = await chromium.launchPersistentContext('', {
        channel: 'chromium',
        args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
        viewport: { width: 1280, height: 860 },
    });
    let page;
    let isSent = false;
    try {
        if (DRY)
            await context.route('https://api.github.com/**', (route) => {
                const request = route.request();
                const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
                if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
                return route.fulfill({ ...github.answer(request.method(), request.url(), request.postDataJSON()), headers });
            });
        const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
        await worker.evaluate((token) => chrome.storage.local.set({ signIn: { token } }), TOKEN);
        page = await context.newPage();
        const editor = `${worker.url().split('/').slice(0, 3).join('/')}/editor.html`;
        await page.goto(`${editor}?repo=${OWNER}/${NAME}&path=talks/start-with-the-thread.md`);

        await step('A guest opens a page', () => page.locator('#field-summary').fill(SUMMARY));
        await step('They choose a picture', async () => {
            await page.getByRole('navigation').getByRole('button', { name: 'People' }).click();
            await page.getByRole('button', { name: 'Brian Reed' }).click();
            const picture = path.join(os.tmpdir(), 'suggested.png');
            const bytes = await page.evaluate(async () => {
                const canvas = new OffscreenCanvas(600, 600);
                const c = canvas.getContext('2d');
                c.fillStyle = 'tomato';
                c.fillRect(0, 0, 600, 600);
                return [...new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())];
            });
            fs.writeFileSync(picture, Buffer.from(bytes));
            await page.locator('.field.image input[type=file]').setInputFiles(picture);
            await page.locator('.picture img').waitFor();
        });
        await step('They can only suggest, not publish', async () => {
            await page.getByRole('button', { name: 'Save 2 changes' }).click();
            await page.getByRole('button', { name: 'Send suggestion' }).waitFor();
            assert.equal(await page.getByRole('button', { name: 'Publish now' }).count(), 0);
        });
        await step('It sends the suggestion', async () => {
            isSent = true;
            await page.getByRole('button', { name: 'Send suggestion' }).click();
            const sent = page.getByRole('heading', { name: 'Sent' });
            await sent.or(page.getByRole('alert')).first().waitFor({ timeout: 2 * 60_000 });
            assert.equal(await sent.count(), 1, await page.locator('body').innerText());
        });
        await step('The pull request has the text and the picture, and nothing else', async () => {
            if (DRY) {
                const files = github.files(`${login}/${NAME}`, github.pulls[0].head.split(':')[1]);
                assert.ok(files['talks/start-with-the-thread.md'].includes('An automatic test'));
                return;
            }
            const [pull] = await suggestions(login);
            console.log(`  ${pull.html_url}`);
            const files = (await api(`/repos/${OWNER}/${NAME}/pulls/${pull.number}/files`)).json;
            console.log(files.map(({ status, filename }) => `  ${status} ${filename}`).join('\n'));
            const talk = files.find(({ filename }) => filename === 'talks/start-with-the-thread.md');
            assert.ok(talk?.patch.includes('An automatic test'));
            assert.equal(talk.additions, 1, 'only the summary changed');
            assert.ok(files.some(({ filename, status }) => /^people\/brian-reed\/.*\.(png|jpe?g|webp)$/.test(filename) && status !== 'removed'));
            assert.ok(files.every(({ filename }) => filename === talk.filename || filename.startsWith('people/brian-reed/')));
        });
    } catch (error) {
        await page?.screenshot({ path: 'nightly.png' }).catch(() => {});
        throw error;
    } finally {
        await context.close();
        if (isSent && !DRY) await cleanUp(login);
    }
})().catch((error) => {
    console.error(error);
    process.exit(1);
});

/** the open pull requests that this account sent */
async function suggestions(login) {
    const { json } = await api(`/repos/${OWNER}/${NAME}/pulls?state=open&per_page=100`);
    return json.filter(({ user }) => user.login === login);
}

async function cleanUp(login) {
    // even when one part fails, the other still happens
    const results = await Promise.allSettled([
        step('Closes the pull request', async () => {
            for (const { number } of await suggestions(login))
                assert.equal((await api(`/repos/${OWNER}/${NAME}/pulls/${number}`, 'PATCH', { state: 'closed' })).status, 200);
        }),
    ]);
    results.push(
        ...(await Promise.allSettled([
            step(`Removes ${login}/${NAME}`, async () => {
                const { status, json } = await api(`/repos/${login}/${NAME}`);
                if (status === 404) return;
                assert.equal(json.parent?.full_name, `${OWNER}/${NAME}`, "It isn't the copy");
                assert.equal((await api(`/repos/${login}/${NAME}`, 'DELETE')).status, 204);
            }),
        ]))
    );
    for (const result of results) if (result.status === 'rejected') throw result.reason;
}
