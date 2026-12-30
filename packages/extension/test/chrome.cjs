// Tries the built extension in a real Chrome, with a stand-in for GitHub, and
// takes the pictures for the website. Not part of `npm test`: it needs Playwright.
//   npm run build && node test/chrome.cjs [folder for pictures]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const HERE = __dirname;
const ROOT = path.join(HERE, '../../..');
const SHOTS = process.argv[2] ?? fs.mkdtempSync(path.join(os.tmpdir(), 'cdcm-shots-'));

async function start({ canPublish, signedIn, scheme = 'light', width = 1280, height = 860 }) {
    const { FakeGitHub, readFolder } = await import('./fake-github.js');
    const github = new FakeGitHub({ ...readFolder(`${ROOT}/template`), ...readFolder(`${ROOT}/themes/loom`) }, { user: 'guest', canPublish });
    const extension = path.join(HERE, '../dist');
    const context = await chromium.launchPersistentContext('', {
        channel: 'chromium',
        args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--force-device-scale-factor=2', `--window-size=${width},${height}`],
        // an emulated size doesn't reach the editor, which is a page inside the page
        viewport: null,
        colorScheme: scheme,
    });
    let codeTyped = false;
    await context.route(/^https:\/\/(api\.)?github\.com\//, async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const json = (body, status = 200) => route.fulfill({ status, json: body, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
        if (request.method() === 'OPTIONS') return json({});
        if (url.pathname === '/login/device/code' && request.postDataJSON().scope === 'public_repo read:org') github.hidden = ['acme-2'];
        if (url.pathname === '/login/device/code') return json({ device_code: 'd', user_code: 'WDJB-MJHT', interval: 0.3, expires_in: 900 });
        if (url.pathname === '/login/oauth/access_token')
            return json(codeTyped ? { access_token: 't', refresh_token: 'r', expires_in: 28800 } : { error: 'authorization_pending' });
        if (url.hostname === 'api.github.com') {
            const { status, json: body } = github.answer(request.method(), request.url(), request.postDataJSON());
            return json(body, status);
        }
        if (request.method() === 'HEAD') return route.fulfill({ status: /^\/(owner\/site|iambriansreed\/cdcm-template)\/blob\/HEAD\/_data\/site.json$/.test(url.pathname) ? 200 : 404 });
        if (url.pathname === '/login/device') return route.fulfill({ contentType: 'text/html', body: CODE_PAGE });
        if (url.pathname.startsWith('/settings/connections/applications/')) return route.fulfill({ contentType: 'text/html', body: ACCESS_PAGE });
        if (url.pathname.endsWith('/settings/pages')) return route.fulfill({ contentType: 'text/html', body: SETTINGS_PAGE });
        if (url.pathname === '/account/organizations/new') return route.fulfill({ contentType: 'text/html', body: ORGANIZATION_PAGE });
        // GitHub's own rules about what a page may show, which the editor has to live with
        const headers = { 'content-security-policy': "default-src 'none'; frame-src viewscreen.githubusercontent.com; style-src 'unsafe-inline'" };
        return route.fulfill({ contentType: 'text/html', headers, body: `<!doctype html><title>GitHub</title><body style="font-family:sans-serif;padding:40px"><h1>${url.pathname}</h1><a href="/owner/site/tree/main/people">people</a>` });
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    if (signedIn) await worker.evaluate(() => chrome.storage.local.set({ signIn: { token: 't' } }));

    context.setDefaultTimeout(8000);
    const page = context.pages()[0];
    const errors = [];
    context.on('weberror', (event) => errors.push(event.error().message));
    if (process.env.LOG) context.on('console', (message) => console.log(message.text()));
    context.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    return { context, page, worker, github, errors, typeCode: () => (codeTyped = true), tooltip: page.frameLocator('iframe[title="CDCM"]') };
}

// like GitHub's page: eight boxes, and a paste in the first one fills them all
const CODE_PAGE = `<!doctype html><title>Device Activation</title><body style="font-family:sans-serif;margin:0">
    <form style="width:420px;margin:200px auto;border:1px solid #999;padding:24px;text-align:center"><h1>Authorize your device</h1><p>Never use a code sent by someone else.</p>
    ${'<input class="js-user-code-field" maxlength="1" style="width:34px;height:50px">'.repeat(8)}<p><button>Continue</button></p></form>
    <script>document.querySelector('input').addEventListener('paste', (event) => {
        event.preventDefault();
        const letters = event.clipboardData.getData('text').replace('-', '');
        document.querySelectorAll('input').forEach((input, i) => (input.value = letters[i]));
    })</script>`;

// the parts of GitHub's own pages that the editor points at
const PAGE = (title, body) => `<!doctype html><title>${title}</title><style>body { font-family: sans-serif; margin: 0 } main { width: 500px; margin: 100px auto } input:not([type=radio], [type=checkbox]) { width: 100%; height: 32px; box-sizing: border-box }</style><main><h1>${title}</h1>${body}</main>`;
const ORGANIZATION_PAGE = PAGE('Set up your organization', `<form onsubmit="return false"><p><label for="organization_display_name">Organization name *</label><input id="organization_profile_name" name="organization[display_name]" required></p>
    <p><label for="b">Contact email *</label><input id="b" name="organization[billing_email]" required></p>
    <p><label><input type="radio" name="terms_of_service_type"> My personal account</label></p><p><label><input type="radio" name="terms_of_service_type"> A business or institution</label></p>
    <p><label><input type="checkbox" name="agreed_to_terms"> I hereby accept the Terms of Service</label></p><button>Next</button></form>`);
const ACCESS_PAGE = PAGE('CDCM', `<h2>Organization access</h2><form action="/orgs/acme/policies/applications/1/set_state" onsubmit="return false">acme <button>Grant</button></form><br>
    <form action="/orgs/Dead-Good-Design/policies/applications/1/set_state" onsubmit="return false">dead-good-design <button hidden>Revoke</button><button>Grant</button></form>`);
const SETTINGS_PAGE = PAGE('GitHub Pages', `<form action="/owner/site/settings/pages/build_type"><b>Source</b><br><button type="button" aria-haspopup="true" popovertarget="menu">Deploy from a branch</button>
    <div id="menu" popover style="width:260px;margin:0;inset:auto;left:420px;top:240px"><button type="button" role="menuitemradio" onclick="document.querySelector('[aria-haspopup]').textContent='GitHub Actions';this.parentElement.hidePopover()">GitHub Actions</button></div></form>
    <form action="/owner/site/settings/pages/cname" onsubmit="return false"><h2>Custom domain</h2><input name="cname" style="width:180px"><button type="submit">Save</button></form>`);

const newTab = async (context, action) => (await Promise.all([context.waitForEvent('page'), action()]))[0];
/** a click that closes the tooltip. Chrome may never say it's done, because the page it was in is gone. What it does is checked instead */
const lastClick = async (locator) => void locator.click().catch(() => {});
/** the button is in a closed box, so it's pressed by its place */
const pressButton = async (page) => {
    const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    await page.mouse.click(size.width - 90, size.height - 45);
};

const shot = async (page, name) => {
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

async function guest() {
    const { context, page, github, errors, typeCode, tooltip } = await start({ canPublish: false });
    await page.goto('https://github.com/owner/other');
    await page.waitForTimeout(1000);
    assert.equal(await page.locator('html > div').count(), 0, 'no button on other repos');

    // the link on a website leads to GitHub's own editor
    await page.goto('https://github.com/owner/site/edit/main/talks/start-with-the-thread.md', { referer: 'https://demo.cdcm.iambrian.com/' });
    const connect = tooltip.getByRole('button', { name: 'Connect to GitHub' });
    await connect.waitFor();
    await shot(page, 'connect');

    // the code waits on GitHub's page. Copy it there, paste it there, and that tab becomes the editor
    const tab = await newTab(context, () => connect.click());
    // the stand-in for GitHub misses the first page of a tab that an extension opens
    await tab.waitForLoadState();
    await tab.goto('https://github.com/login/device');
    await tab.waitForTimeout(600);
    await shot(tab, 'code');
    const last = await tab.locator('input').last().boundingBox();
    const form = await tab.locator('form').boundingBox();
    await tab.mouse.click(form.x + form.width + 16 + 118, last.y + last.height / 2 + 28);
    await tab.waitForTimeout(200);
    await shot(tab, 'code-copied');
    await tab.keyboard.press('Control+V');
    assert.equal(await tab.locator('input').evaluateAll((inputs) => inputs.map(({ value }) => value).join('')), 'WDJBMJHT');
    await tooltip.getByText('WDJB-MJHT').waitFor();
    await shot(page, 'sign-in');
    typeCode();
    const editor = tab;
    await editor.getByRole('heading', { name: 'Start with the thread' }).waitFor();
    await shot(editor, 'talk');

    // rich text
    const body = editor.getByRole('textbox', { name: 'Body' });
    await body.getByText('Nothing. Looms and yarn are provided.').click();
    await editor.keyboard.press('Control+End');
    await editor.keyboard.type(' Bring a friend.');
    // the whole paragraph, on however many lines it is
    await body.getByText('Nothing. Looms and yarn are provided.').click({ clickCount: 3 });
    await editor.getByRole('button', { name: 'Bold' }).click();
    await shot(editor, 'text');

    await editor.getByLabel('Kind').first().selectOption('Talk');
    await editor.locator('#field-speakers').selectOption({ label: 'Paul Rand' });

    // a picture for somebody
    await editor.getByRole('navigation').getByRole('button', { name: 'People' }).click();
    await shot(editor, 'people');
    await editor.getByRole('button', { name: 'Paul Rand' }).click();
    const picture = path.join(os.tmpdir(), 'big.png');
    fs.writeFileSync(picture, await editor.evaluate(async () => {
        const canvas = new OffscreenCanvas(3000, 1500);
        const c = canvas.getContext('2d');
        c.fillStyle = 'tomato';
        c.fillRect(0, 0, 3000, 1500);
        const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
        return [...bytes];
    }).then((bytes) => Buffer.from(bytes)));
    await editor.locator('.field.image input[type=file]').setInputFiles(picture);
    await editor.locator('.picture img').waitFor();
    await editor.waitForTimeout(400);
    await shot(editor, 'person');

    // one suggestion with all of it
    await editor.getByRole('button', { name: 'Save 2 changes' }).click();
    await shot(editor, 'save');
    assert.equal(await editor.getByRole('button', { name: 'Publish now' }).count(), 0);
    await editor.getByRole('button', { name: 'Send suggestion' }).click();
    await editor.getByRole('heading', { name: 'Sent' }).waitFor();
    await shot(editor, 'sent');

    const files = github.files('guest/site', github.pulls[0].head.slice(6));
    const talk = files['talks/start-with-the-thread.md'];
    assert.match(talk, /^kind: Talk$/m);
    assert.match(talk, /^speakers: \[anni-albers, paul-rand\]$/m);
    assert.match(talk, /\*\*Nothing.*Bring a friend\.\*\*/);
    assert.ok(files['people/paul-rand/photo.png'] && !files['people/paul-rand/photo.svg']);

    assert.equal(await page.locator('iframe').count(), 0, 'the tooltip is gone');
    assert.deepEqual(errors.filter((text) => !/404|frame-src|Manifest/.test(text)), []);
    await context.close();
}

/** somebody who's connected and comes from the website, with one tab for the editor */
async function visits() {
    const { context, page, errors, tooltip } = await start({ canPublish: true, signedIn: true });
    const talk = 'https://github.com/owner/site/blob/main/talks/start-with-the-thread.md';
    await page.goto(talk, { referer: 'https://demo.cdcm.iambrian.com/' });
    const yes = tooltip.getByRole('button', { name: 'Edit this page' });
    await yes.waitFor();
    await shot(page, 'ask');
    await lastClick(tooltip.getByRole('button', { name: 'Close' }));
    await page.locator('iframe').waitFor({ state: 'detached' });
    await page.goto(talk, { referer: 'https://demo.cdcm.iambrian.com/' });
    // nobody can press it before it shows, but Playwright tries
    await page.waitForFunction(() => document.querySelector('iframe[title="CDCM"]')?.parentElement.style.opacity === '1');
    const editor = await newTab(context, () => lastClick(yes));
    await editor.getByRole('heading', { name: 'Start with the thread' }).waitFor();
    await editor.locator('#field-summary').fill('Half a thought');
    await editor.reload();
    await editor.getByRole('heading', { name: 'Start with the thread' }).waitFor();
    assert.equal(await editor.locator('#field-summary').inputValue(), 'Half a thought');

    // another page of the same website: no second editor
    await page.goto('https://github.com/owner/site/tree/main/people/paul-rand');
    await page.waitForTimeout(1000);
    await pressButton(page);
    await editor.getByRole('heading', { name: 'Paul Rand' }).waitFor();
    assert.equal(context.pages().length, 2);
    assert.equal(await page.locator('iframe').count(), 0);
    assert.equal(await editor.evaluate(() => document.visibilityState), 'visible');
    await shot(editor, 'own-tab');
    assert.deepEqual(errors.filter((text) => !/404|frame-src|Manifest/.test(text)), []);
    await context.close();
}

/** the icon in Chrome's toolbar. Playwright can't see its bubble, so the same page runs in a tab behind the others */
async function icon() {
    const { context, page, worker, errors } = await start({ canPublish: true });
    const press = () => worker.evaluate(() => void chrome.tabs.create({ url: 'popup.html', active: false }));
    for (const [where, words, name] of [
        ['data:text/html,page', 'Nothing to edit here', 'icon-elsewhere'],
        ['https://github.com/owner/other', "This repo isn't supported", 'icon-other-repo'],
    ]) {
        await page.goto(where);
        const popup = await newTab(context, press);
        await popup.getByRole('heading', { name: words }).waitFor();
        await popup.setViewportSize({ width: 320, height: 230 });
        await shot(popup, name);
        assert.equal(page.url(), where, 'they stay where they are');
        await popup.close();
    }

    const talk = 'https://github.com/owner/site/blob/main/talks/start-with-the-thread.md';
    const connect = { name: 'Connect to GitHub' };
    await page.goto(talk);
    await page.waitForTimeout(1000);
    await press();
    await page.frameLocator('iframe[title="CDCM"]').getByRole('button', connect).waitFor();

    // a page that was open before the extension was added, so nothing of it runs there
    const editorOpens = () => context.waitForEvent('page', { predicate: (tab) => tab.url().includes('editor.html') });
    let opening = editorOpens();
    await context.addInitScript(() => {
        if (location.pathname === '/popup.html') chrome.tabs.sendMessage = () => Promise.reject(new Error('nobody there'));
    });
    await press();
    const signIn = await opening;
    await signIn.getByRole('button', connect).waitFor();
    await signIn.close();

    await worker.evaluate(() => chrome.storage.local.set({ signIn: { token: 't' } }));
    opening = editorOpens();
    await press();
    await (await opening).getByRole('heading', { name: 'Start with the thread' }).waitFor();
    assert.deepEqual(errors.filter((text) => !/404|frame-src|Manifest/.test(text)), []);
    await context.close();
}

async function owner() {
    const { context, page, github, errors } = await start({ canPublish: true, signedIn: true });
    await page.goto('https://github.com/owner/site');
    await page.waitForTimeout(1200);
    await shot(page, 'button');
    const editor = await newTab(context, () => pressButton(page));
    await editor.getByRole('heading', { name: 'Pages' }).waitFor();

    // the site opens at what they're editing, if that's published
    const site = editor.getByRole('link', { name: 'View site' });
    assert.equal(await site.getAttribute('href'), 'https://owner.github.io/site/');
    assert.equal(await editor.getByRole('link', { name: 'See the repo on GitHub' }).getAttribute('href'), 'https://github.com/owner/site');
    await editor.getByRole('navigation').getByRole('button', { name: 'People' }).click();
    await editor.getByRole('button', { name: /Paul Rand/ }).click();
    assert.equal(await site.getAttribute('href'), 'https://owner.github.io/site/people/paul-rand/');
    await shot(editor, 'header');

    await editor.getByRole('button', { name: 'Schedule' }).first().click();
    await editor.getByRole('button', { name: /Lunch/ }).first().click();
    await editor.locator('[id="field-schedule[4].room"]').fill('Courtyard');
    await shot(editor, 'schedule');

    await editor.getByRole('navigation').getByRole('button', { name: 'Talks' }).click();
    await editor.getByRole('button', { name: 'Add new' }).click();
    await editor.getByLabel('Title').fill('A new talk');
    await editor.getByRole('button', { name: 'Add', exact: true }).click();
    await editor.getByRole('heading', { name: 'A new talk' }).waitFor();
    assert.equal(await site.getAttribute('href'), 'https://owner.github.io/site/');
    await shot(editor, 'new');
    await editor.getByRole('button', { name: 'Save 2 changes' }).click();
    await editor.getByText('Fix these first').waitFor();
    await shot(editor, 'mistakes');
    await editor.getByRole('button', { name: 'A new talk' }).first().click();
    await editor.locator('#field-speakers').selectOption({ label: 'Brian Reed' });
    await editor.locator('#field-kind').selectOption('Talk');
    await editor.locator('#field-summary').fill('Short.');

    // a link to another page, and a list
    const body = editor.getByRole('textbox', { name: 'Body' });
    await body.click();
    await editor.keyboard.type('- one');
    await editor.keyboard.press('Enter');
    await editor.keyboard.type('two ');
    await editor.getByRole('button', { name: 'Link', exact: true }).click();
    await editor.getByLabel('or a page here').selectOption({ label: 'Paul Rand (People)' });
    await editor.getByRole('button', { name: 'Save link' }).click();
    await editor.locator('.prose + *, .richtext input[type=file]').first().setInputFiles({ name: 'Dot.png', mimeType: 'image/png', buffer: fs.readFileSync(path.join(HERE, '../public/icon-48.png')) });
    await body.locator('img[src]').waitFor();

    await editor.getByRole('button', { name: 'Save 2 changes' }).click();
    await editor.getByRole('button', { name: 'Publish now' }).click();
    await editor.getByRole('heading', { name: 'Publishing' }).waitFor();
    const running = { status: 'in_progress' };
    github.builds = [{ run: running }];
    await editor.locator('.now', { hasText: 'Building' }).waitFor();
    await shot(editor, 'publishing');
    // they carry on, and even load the tab again
    await editor.getByRole('button', { name: 'Keep editing' }).click();
    github.builds = [{ run: running, upload: { state: 'in_progress' } }];
    await editor.reload();
    await editor.getByRole('button', { name: 'Publishing' }).waitFor();
    await shot(editor, 'publishing-badge');
    await editor.getByRole('button', { name: 'Publishing' }).click();
    await editor.locator('.now', { hasText: 'Putting it online' }).waitFor();
    github.builds = [{ run: { status: 'completed', conclusion: 'success' }, upload: { state: 'success', environment_url: 'https://demo.cdcm.iambrian.com/' } }];
    await editor.getByRole('heading', { name: "It's live" }).waitFor();
    assert.equal(await editor.getByRole('link', { name: 'See the website' }).getAttribute('href'), 'https://demo.cdcm.iambrian.com/');
    await shot(editor, 'live');
    await editor.getByRole('button', { name: 'Keep editing' }).click();
    assert.equal(await editor.locator('.state').count(), 0);
    const files = github.files();
    assert.match(files['_data/schedule.json'], /"title": "Lunch", "start": "2027-06-03T13:00", "end": "2027-06-03T14:00", "room": "Courtyard"\}/);
    assert.match(files['talks/a-new-talk.md'], /- one\n- two \[Paul Rand\]\(\.\.\/people\/paul-rand\)/);
    assert.match(files['talks/a-new-talk.md'], /!\[\]\(\.\.\/assets\/uploads\/dot\.png\)/);
    assert.ok(files['assets/uploads/dot.png']);
    assert.deepEqual(errors.filter((text) => !/404|frame-src|Manifest/.test(text)), []);
    await context.close();
}

/** a new website, from the template to online, with and without GitHub's cooperation */
async function setup() {
    for (const allowsPages of [true, false]) {
        const { context, page, github, errors } = await start({ canPublish: true, signedIn: true });
        Object.assign(github, { hasPages: false, allowsPages });
        await page.goto('https://github.com/owner/site');
        await page.waitForTimeout(1000);
        const editor = await newTab(context, () => pressButton(page));
        await editor.getByText('owner.github.io/site/').waitFor();
        await shot(editor, 'offline');
        await editor.getByRole('button', { name: 'Put it online' }).click();
        if (!allowsPages) {
            await editor.getByRole('heading', { name: 'One step on GitHub' }).waitFor();
            await shot(editor, 'refused');
            const tab = await onGitHub(context, () => editor.getByRole('button', { name: 'Open the settings' }).click());
            await points(tab, tab.getByRole('button', { name: 'Deploy from a branch' }));
            await shot(tab, 'guide-source');
            await tab.getByRole('button', { name: 'Deploy from a branch' }).click();
            await points(tab, tab.getByRole('menuitemradio', { name: 'GitHub Actions' }));
            await shot(tab, 'guide-actions');
            await tab.getByRole('menuitemradio', { name: 'GitHub Actions' }).click();
            github.hasPages = true;
        }
        await editor.locator('.now', { hasText: 'Building' }).waitFor();
        github.builds = [{ run: { id: 2, status: 'completed', conclusion: 'success' }, upload: { state: 'success' } }];
        await editor.getByRole('heading', { name: 'Your website is online' }).waitFor();
        assert.equal(await editor.getByRole('link', { name: 'See the website' }).getAttribute('href'), 'https://owner.github.io/site/');
        await shot(editor, 'online');
        await editor.getByRole('button', { name: 'Keep editing' }).click();
        await editor.getByRole('heading', { name: 'Pages' }).waitFor();
        assert.equal(await editor.getByRole('button', { name: 'Put it online' }).count(), 0);
        assert.deepEqual(errors.filter((text) => !/40[34]|frame-src|Manifest/.test(text)), []);
        await context.close();
    }
}

/** from the template's page to a website that's online, with and without GitHub's cooperation */
async function make() {
    for (const allowsCopy of [true, false]) {
        const { context, page, github, errors, typeCode } = await start({ canPublish: true, signedIn: true });
        github.allowsCopy = allowsCopy;
        await page.goto('https://github.com/iambriansreed/cdcm-template');
        await page.waitForTimeout(1000);
        await shot(page, 'template');
        const editor = await newTab(context, () => pressButton(page));
        await editor.getByLabel("What's it called?").fill('Dead Good Design');
        await editor.getByText('guest.github.io/dead-good-design/').waitFor();
        await shot(editor, 'new-website');
        assert.deepEqual(await editor.getByLabel('Who does it belong to?').getByRole('option').allInnerTexts(), ['guest (you)', 'acme', 'studio-loom', 'Another organization', 'A new organization']);
        await editor.getByLabel('Who does it belong to?').selectOption({ label: 'Another organization' });
        await shot(editor, 'new-website-org');
        // a sign-in from before the app asked for this
        await editor.getByRole('button', { name: 'Connect again' }).click();
        const again = await newTab(context, () => editor.getByRole('button', { name: 'Connect to GitHub' }).click());
        await editor.getByText('WDJB-MJHT').waitFor();
        typeCode();
        await editor.getByLabel("What's it called?").fill('Dead Good Design');
        await editor.getByLabel('Who does it belong to?').selectOption({ label: 'acme-2' });
        await shot(editor, 'new-website-all');
        await again.close().catch(() => {});
        await editor.getByRole('radio', { name: 'acme-2.github.io An' }).check();
        await editor.getByRole('button', { name: 'Make it and put it online' }).click();
        if (!allowsCopy) {
            await editor.getByRole('heading', { name: 'One step on GitHub' }).waitFor();
            await shot(editor, 'new-refused');
            github.copy({ owner: 'acme-2', name: 'acme-2.github.io' }); // in GitHub's form
        }
        await editor.locator('.now', { hasText: 'Building' }).waitFor();
        await editor.locator('header', { hasText: 'Dead Good Design' }).waitFor();
        github.builds = [{ run: { id: 2, status: 'completed', conclusion: 'success' }, upload: { state: 'success' } }];
        await editor.getByRole('heading', { name: 'Your website is online' }).waitFor();
        assert.equal(await editor.getByRole('link', { name: 'See the website' }).getAttribute('href'), 'https://acme-2.github.io');
        assert.match(github.files('acme-2/acme-2.github.io')['pages/index.md'], /title: "Dead Good Design"/);
        assert.deepEqual(errors.filter((text) => !/40[34]|422|frame-src|Manifest/.test(text)), []);
        await context.close();
    }
}

/** a tab for one of GitHub's pages. Playwright only answers for it from the second visit */
async function onGitHub(context, action) {
    const tab = await newTab(context, action);
    await tab.waitForURL(/github\.com/, { waitUntil: 'commit' }).catch(() => {});
    // the real GitHub may have answered the first one, and asked to sign in
    await tab.goto(new URL(tab.url()).searchParams.get('return_to') ?? tab.url());
    await tab.waitForTimeout(700);
    return tab;
}

/** the extension points at this. Its own things are closed to the page, so look at where the layer is drawn */
async function points(tab, locator, why = '') {
    const at = await locator.boundingBox();
    let ring;
    for (let tries = 0; tries < 12; tries++) {
        const session = await tab.context().newCDPSession(tab);
        const { root } = await session.send('DOM.getDocument', { depth: -1, pierce: true });
        const find = (node) => (node.attributes?.includes('ring') ? node : [...(node.children ?? []), ...(node.shadowRoots ?? [])].reduce((found, child) => found ?? find(child), undefined));
        const node = find(root);
        const model = node && (await session.send('DOM.getBoxModel', { nodeId: node.nodeId }).catch(() => undefined))?.model;
        await session.detach();
        ring = model && { x: model.border[0] + 4, y: model.border[1] + 4 };
        if (ring && Math.abs(ring.x - at.x) < 2 && Math.abs(ring.y - at.y) < 2) return;
        await tab.waitForTimeout(150);
    }
    assert.fail(`it points at ${JSON.stringify(ring)} instead of ${JSON.stringify(at)} ${why}`);
}

/** a domain of their own */
async function domain() {
    for (const allowsPages of [true, false]) {
        const { context, page, github, errors } = await start({ canPublish: true, signedIn: true });
        github.allowsPages = allowsPages;
        await page.goto('https://github.com/owner/site');
        await page.waitForTimeout(1000);
        const editor = await newTab(context, () => pressButton(page));
        await editor.getByRole('button', { name: 'Web address' }).click();
        await editor.getByLabel('Your domain').fill('not a domain');
        await editor.getByText('A domain looks like').waitFor();
        await editor.getByLabel('Your domain').fill('https://dead-good.design/');
        await shot(editor, 'domain');
        await editor.getByRole('button', { name: 'Use dead-good.design' }).click();
        if (!allowsPages) {
            await editor.getByRole('heading', { name: 'One step on GitHub' }).waitFor();
            const tab = await onGitHub(context, () => editor.getByRole('button', { name: 'Open the settings' }).click());
            assert.equal(await tab.locator('[name=cname]').inputValue(), 'dead-good.design');
            await points(tab, tab.getByRole('button', { name: 'Save' }));
            github.domain = 'dead-good.design';
        }
        await editor.getByRole('heading', { name: 'Add these records' }).waitFor();
        assert.equal(await editor.getByRole('row').count(), 6);
        await shot(editor, 'domain-records');
        assert.ok(github.calls.some((call) => call.endsWith('/dispatches')), 'built for the new address');
        Object.assign(github, { leadsHere: true, certificate: 'approved' });
        await editor.getByRole('button', { name: 'Pages' }).first().click();
        await editor.getByRole('button', { name: 'Web address' }).click();
        if (allowsPages) {
            await editor.getByText('All done.').waitFor();
            await shot(editor, 'domain-ready');
            await editor.getByRole('button', { name: 'Stop using this domain' }).click();
            await editor.getByRole('button', { name: 'Stop using it' }).click();
            await editor.getByLabel('Your domain').waitFor();
            assert.equal(github.domain, null);
        }
        assert.deepEqual(errors.filter((text) => !/40[34]|frame-src|Manifest/.test(text)), []);
        await context.close();
    }
}

/** a website in an organization that doesn't exist yet */
async function organization() {
    const { context, page, github, errors } = await start({ canPublish: true, signedIn: true });
    await page.goto('https://github.com/iambriansreed/cdcm-template');
    await page.waitForTimeout(1000);
    const editor = await newTab(context, () => pressButton(page));
    await editor.getByLabel("What's it called?").fill('Acme');
    await editor.getByLabel('Who does it belong to?').selectOption({ label: 'A new organization' });
    await editor.getByLabel('A name for the organization').fill('acme');
    await editor.getByText('Somebody already uses this name').waitFor();
    await editor.getByLabel("What's it called?").fill('Dead Good Design');
    await editor.getByLabel('A name for the organization').fill('dead-good-design');
    await editor.getByText("It's free").waitFor();
    assert.ok(await editor.getByRole('radio', { name: 'dead-good-design.github.io An' }).isChecked());
    await shot(editor, 'new-organization');

    const tab = await onGitHub(context, () => editor.getByRole('button', { name: 'Make it and put it online' }).click());
    assert.equal(await tab.locator('#organization_profile_name').inputValue(), 'dead-good-design');
    await points(tab, tab.getByLabel('Contact email'));
    await shot(tab, 'guide-email');
    await tab.getByLabel('Contact email').fill('brian@example.com');
    await tab.waitForTimeout(400);
    await points(tab, tab.getByLabel('Contact email'), 'still typing');
    await tab.keyboard.press('Tab');
    await points(tab, tab.getByLabel('My personal account'));
    await tab.getByLabel('My personal account').check();
    await points(tab, tab.getByLabel('I hereby accept'));
    await tab.getByLabel('I hereby accept').check();
    await points(tab, tab.getByRole('button', { name: 'Next' }));
    await shot(tab, 'guide-next');
    await shot(editor, 'organization-waiting');

    // GitHub keeps apps out of new organizations
    github.closed.add('dead-good-design');
    github.organizations.push('dead-good-design');
    await editor.getByRole('heading', { name: 'Let CDCM into dead-good-design' }).waitFor();
    await shot(editor, 'organization-grant');
    const access = await onGitHub(context, () => editor.getByRole('button', { name: 'Open the access page' }).click());
    await points(access, access.getByRole('button', { name: 'Grant' }).nth(1));
    await shot(access, 'guide-grant');
    github.closed.clear();
    await editor.evaluate(() => void window.dispatchEvent(new Event('focus')));
    await editor.locator('.now', { hasText: 'Building' }).waitFor();
    github.builds = [{ run: { id: 2, status: 'completed', conclusion: 'success' }, upload: { state: 'success' } }];
    await editor.getByRole('heading', { name: 'Your website is online' }).waitFor();
    assert.equal(await editor.getByRole('link', { name: 'See the website' }).getAttribute('href'), 'https://dead-good-design.github.io');
    assert.deepEqual(errors.filter((text) => !/40[34]|frame-src|Manifest/.test(text)), []);
    await context.close();
}

/** the website next to the form, its design, and the code */
async function design() {
    const { context, page, github, errors } = await start({ canPublish: true, signedIn: true, width: 1440, height: 900 });
    const before = github.files();
    await page.goto('https://github.com/owner/site/tree/main/people/anni-albers');
    await page.waitForTimeout(1000);
    const editor = await newTab(context, () => pressButton(page));
    const nav = editor.getByRole('navigation');
    const look = editor.frameLocator('iframe[title="Preview of the website"]');

    // what they type shows up in it, and what it needs is there
    await look.getByRole('heading', { name: 'Anni Albers' }).waitFor();
    await editor.getByLabel('Name').fill('Anni A.');
    await look.getByRole('heading', { name: 'Anni A.' }).waitFor();
    assert.equal(await look.locator('body').evaluate((body) => document.fonts.check('16px Handjet') && getComputedStyle(body).backgroundColor), 'rgb(13, 42, 38)');
    assert.match(await look.locator('.repeat').getAttribute('style'), /blob:|data:/);
    await shot(editor, 'preview');
    await look.locator('ul.talks a').first().click();
    await look.getByRole('heading', { name: 'Start with the thread' }).waitFor();
    await editor.getByRole('button', { name: 'Edit Start with the thread' }).click();
    await editor.getByRole('heading', { name: 'Start with the thread' }).waitFor();
    await editor.getByRole('button', { name: 'Phone', exact: true }).click();
    await shot(editor, 'preview-phone');
    await editor.getByRole('button', { name: 'Computer' }).click();

    // colors, fonts, and the order of the home page
    await nav.getByRole('button', { name: 'Design' }).click();
    await editor.locator('[id="field-design.background"]').fill('#f6efe0');
    await editor.getByText(/hard to read/).waitFor();
    await editor.locator('[id="field-design.text"]').fill('#201a12');
    await editor.getByText(/hard to read/).waitFor({ state: 'detached' });
    await editor.getByLabel('Headings').selectOption('Serif');
    // timers don't run in a page without scripts, so this one asks again from outside
    const ground = () => look.locator('body').evaluate((body) => getComputedStyle(body).backgroundColor);
    for (let i = 0; i < 40 && (await ground()) !== 'rgb(246, 239, 224)'; i++) await editor.waitForTimeout(50);
    assert.equal(await ground(), 'rgb(246, 239, 224)');
    await shot(editor, 'design');
    await editor.getByRole('button', { name: 'Move Schedule up' }).click();
    await editor.getByRole('checkbox', { name: 'Sponsors' }).uncheck();
    await look.locator('section h2').first().getByText('Schedule').waitFor();
    assert.deepEqual(await look.locator('section h2').allTextContents(), ['Schedule', 'Speakers']);

    // the code, with a mistake that would stop the website
    await editor.getByRole('button', { name: 'One page in People' }).click();
    const code = editor.locator('.cm-content');
    await code.click();
    await editor.keyboard.press('Control+Home');
    await editor.keyboard.insertText('{% if %}');
    await editor.waitForTimeout(700); await shot(editor, 'code-mistake');
    await editor.getByRole('complementary').getByText(/The design of one page in People can't be used/).waitFor();
    await shot(editor, 'code-mistake');
    await editor.getByRole('button', { name: /^Save/ }).click();
    await editor.getByRole('heading', { name: /^Fix this/ }).waitFor();
    await editor.getByRole('alert').getByRole('button', { name: 'The design of one page in People' }).click();
    await code.click();
    await editor.keyboard.press('Control+Home');
    for (let i = 0; i < 8; i++) await editor.keyboard.press('Delete');
    await editor.keyboard.insertText('<p class="hello">Hello ');
    await editor.getByLabel('Insert').selectOption({ label: 'Name' });
    await editor.keyboard.insertText('</p>');
    await look.locator('.hello', { hasText: 'Hello Anni A.' }).waitFor();
    await editor.getByLabel('Show in the preview').selectOption({ label: 'Preview: Ray Eames' });
    await look.locator('.hello', { hasText: 'Hello Ray Eames' }).waitFor();
    await shot(editor, 'code');

    await editor.getByRole('button', { name: /^Save/ }).click();
    await editor.getByRole('button', { name: 'Publish now' }).click();
    await editor.getByRole('heading', { name: 'Publishing' }).waitFor();
    const after = github.files();
    assert.deepEqual(Object.keys(after).filter((name) => before[name] !== after[name]).sort(), ['_data/design.json', '_layouts/people.html', 'pages/index.md', 'people/anni-albers/details.json']);
    // the preview has no scripts, and Playwright's own are kept out of it too
    errors.splice(0, errors.length, ...errors.filter((text) => !text.startsWith("Blocked script execution in 'about:srcdoc'")));
    assert.equal(after['_layouts/people.html'], before['_layouts/people.html'].replace('---\n{% capture', '---\n<p class="hello">Hello {{ page.name }}</p>{% capture'));
    assert.match(after['pages/index.md'], /show: \[Schedule, Speakers\]/);
    assert.deepEqual(errors.filter((text) => !/40[34]|frame-src|Manifest/.test(text)), []);
    await context.close();
}

/** which boxes a form has */
async function forms() {
    const { context, page, github, errors } = await start({ canPublish: true, signedIn: true });
    const before = github.files();
    await page.goto('https://github.com/owner/site/tree/main/people');
    await page.waitForTimeout(1000);
    const editor = await newTab(context, () => pressButton(page));
    const nav = editor.getByRole('navigation');
    await nav.getByRole('button', { name: 'Forms' }).click();
    await shot(editor, 'forms');
    await editor.getByRole('button', { name: /^People/ }).last().click();
    await editor.getByRole('heading', { name: 'The form for People' }).waitFor();
    assert.equal(await editor.getByRole('button', { name: 'Remove Name', exact: true }).isDisabled(), true);
    await editor.getByRole('button', { name: 'Add a box' }).click();
    await editor.getByLabel("What's it called?").fill('T-shirt size');
    await editor.getByRole('button', { name: 'Add', exact: true }).click();
    await editor.getByLabel('What goes in it?').selectOption({ label: 'A choice' });
    await editor.getByText('Fix this').waitFor();
    for (const [i, size] of ['Small', 'Large'].entries()) {
        await editor.getByRole('button', { name: 'Add a line' }).click();
        await editor.getByLabel(`Choice ${i + 1}`, { exact: true }).fill(size);
    }
    await editor.getByText('Fix this').waitFor({ state: 'detached' });
    await editor.getByLabel('Has to be filled in').check();
    await editor.getByText(/don't fit this yet/).waitFor();
    await editor.getByLabel('Has to be filled in').uncheck();
    await editor.getByText(/don't fit this yet/).waitFor({ state: 'detached' });
    await shot(editor, 'form');
    await editor.getByRole('button', { name: 'Move T-shirt size up' }).click();
    await editor.getByRole('button', { name: 'Remove Company' }).click();

    // the form is different right away
    await nav.getByRole('button', { name: /^People/ }).click();
    await editor.getByRole('button', { name: /Anni Albers/ }).click();
    await editor.getByLabel('T-shirt size').selectOption('Small');
    assert.equal(await editor.getByLabel('Company').count(), 0);
    await editor.getByRole('button', { name: 'Save 2 changes' }).click();
    await editor.getByRole('button', { name: 'The form for People' }).waitFor();
    await editor.getByRole('button', { name: 'Publish now' }).click();
    await editor.getByRole('heading', { name: 'Publishing' }).waitFor();
    const after = github.files();
    assert.deepEqual(Object.keys(after).filter((name) => before[name] !== after[name]).sort(), ['_layouts/people.html', 'people/anni-albers/details.json']);
    assert.match(after['_layouts/people.html'], /t_shirt_size: \{ type: select, label: T-shirt size, options: \[Small, Large\] \}/);
    assert.deepEqual(errors.filter((text) => !/40[34]|frame-src|Manifest/.test(text)), []);
    await context.close();
}

/** many things at once */
async function bulk() {
    const { context, page, github, errors } = await start({ canPublish: true, signedIn: true });
    const before = github.files();
    await page.goto('https://github.com/owner/site/tree/main/talks');
    await page.waitForTimeout(1000);
    const editor = await newTab(context, () => pressButton(page));
    await shot(editor, 'list');
    const boxes = editor.locator('.items').getByRole('checkbox');
    await boxes.nth(0).check();
    await boxes.nth(2).click({ modifiers: ['Shift'] });
    await editor.getByText('3 selected').waitFor();
    await editor.getByRole('button', { name: 'Change', exact: true }).click();
    await editor.getByLabel('What should change?').selectOption({ label: 'Speakers' });
    await editor.locator('#field-bulk-speakers').selectOption({ label: 'Brian Reed' });
    await shot(editor, 'bulk-change');
    await editor.getByRole('button', { name: 'Change 3 things' }).click();
    await editor.getByText('Select all', { exact: true }).waitFor();
    assert.equal(await editor.locator('.items .badge', { hasText: 'Changed' }).count(), 3);
    // all of them, and back again
    const all = editor.getByRole('checkbox', { name: /^Select all/ });
    await editor.getByLabel('Show').selectOption('changed');
    await editor.getByRole('checkbox', { name: 'Select all 3' }).check();
    await editor.getByText('3 selected').waitFor();
    await editor.getByRole('button', { name: 'Undo changes' }).click();
    await editor.getByText('No changes yet').waitFor();
    await editor.getByRole('checkbox', { name: 'Select all 9' }).check();
    await editor.getByText('9 selected').waitFor();
    await editor.getByRole('button', { name: 'Replace text' }).click();
    await editor.getByLabel('Find').fill('Start with the');
    await editor.getByLabel('Replace with').fill('Begin with the');
    await editor.getByText('Found once in Start with the thread.').waitFor();
    await shot(editor, 'bulk-replace');
    await editor.getByRole('button', { name: 'Replace in 1 thing' }).click();
    await editor.getByText('Select all', { exact: true }).waitFor();
    await boxes.nth(0).check();
    await editor.getByText('1 selected').waitFor();
    assert.equal(await all.evaluate((box) => box.indeterminate), true);
    await shot(editor, 'bulk-one');
    await editor.getByRole('button', { name: 'Duplicate' }).click();
    await editor.locator('.items').getByText('(copy)').waitFor();
    await all.check();
    await editor.getByRole('button', { name: 'Undo changes' }).click();
    await editor.getByText('No changes yet').waitFor();

    // somebody a talk needs
    await editor.getByRole('navigation').getByRole('button', { name: 'People' }).click();
    await editor.locator('.items').getByRole('checkbox', { name: 'Select Anni Albers' }).check();
    await editor.getByRole('button', { name: 'Remove', exact: true }).click();
    await editor.getByText(/refers? to it/).waitFor();
    await shot(editor, 'bulk-remove');
    await editor.getByRole('button', { name: 'Keep it' }).click();

    // sponsors go
    await editor.getByRole('navigation').getByRole('button', { name: 'Sponsors' }).click();
    await all.check();
    await shot(editor, 'bulk-all');
    await editor.getByRole('button', { name: 'Remove', exact: true }).click();
    await editor.getByRole('button', { name: /^Remove \d/ }).click();
    await editor.getByText('Nothing here yet.').waitFor();
    await editor.getByRole('button', { name: /^Save/ }).click();
    await editor.getByRole('button', { name: 'Undo all' }).click();
    await editor.getByRole('alert').getByRole('button', { name: 'Undo all' }).click();
    await editor.getByText('There are no changes to save.').waitFor();

    // there and back
    await editor.getByRole('navigation').getByRole('button', { name: 'Talks' }).click();
    await editor.getByRole('button', { name: 'Spreadsheet' }).click();
    await shot(editor, 'csv');
    const [file] = await Promise.all([editor.waitForEvent('download'), editor.getByRole('button', { name: 'Download CSV' }).click()]);
    assert.equal(file.suggestedFilename(), 'talks.csv');
    const text = fs.readFileSync(await file.path(), 'utf8');
    const edited = text.replace('Start with the thread', 'Start with a thread') + ',A talk from a sheet,Brian Reed,Talk,Short.\r\n,,,,No name\r\n';
    await editor.locator('input[type=file]').setInputFiles({ name: 'talks.csv', mimeType: 'text/csv', buffer: Buffer.from(edited) });
    await editor.getByRole('heading', { name: /1 new, 1 changed, \d+ the same, 1 skipped/ }).waitFor();
    await shot(editor, 'csv-preview');
    await editor.getByRole('button', { name: 'Use these 2 rows' }).click();
    await editor.getByRole('button', { name: /A talk from a sheet/ }).waitFor();
    await editor.getByRole('button', { name: 'Save 2 changes' }).click();
    await editor.getByRole('button', { name: 'Publish now' }).click();
    await editor.getByRole('heading', { name: 'Publishing' }).waitFor();
    const after = github.files();
    assert.deepEqual(Object.keys(after).filter((name) => before[name] !== after[name]).sort(), ['talks/a-talk-from-a-sheet.md', 'talks/start-with-the-thread.md']);
    assert.deepEqual(errors.filter((text) => !/40[34]|frame-src|Manifest/.test(text)), []);
    await context.close();
}

async function looks() {
    for (const [name, options] of [['dark', { scheme: 'dark' }], ['narrow', { width: 420, height: 800 }]]) {
        const { context, page, tooltip } = await start({ canPublish: false, signedIn: true, ...options });
        await page.goto('https://github.com/owner/site/edit/main/talks/start-with-the-thread.md', { referer: 'https://demo.cdcm.iambrian.com/' });
        await tooltip.getByRole('button', { name: 'Edit this page' }).waitFor();
        await shot(page, `${name}-ask`);
        const editor = await newTab(context, () => lastClick(tooltip.getByRole('button', { name: 'Edit this page' })));
        await editor.getByRole('heading', { name: 'Start with the thread' }).waitFor();
        await shot(editor, name);
        await context.close();
    }
}

(async () => {
    const only = process.env.ONLY;
    for (const run of [guest, visits, icon, owner, setup, make, organization, domain, bulk, forms, design, looks]) if (!only || only === run.name) await run();
    console.log(`Everything works. Pictures are in ${SHOTS}`);
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
