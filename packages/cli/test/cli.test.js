import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const BIN = path.join(import.meta.dirname, '../../../action/bin.js');
const ACTION = path.join(import.meta.dirname, '../../../action/main.js');
const TEMPLATE = path.join(import.meta.dirname, '../../../template');
const dirs = [];
after(() => dirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

const required = {
    '_layouts/index.html': '<title>{{ page.title }}</title><main>{{ content }}</main>',
    '_data/site.json': '{"title":"Test"}',
};

function project(files) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdcm-'));
    dirs.push(dir);
    for (const [name, body] of Object.entries({ ...required, ...files })) {
        fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
        fs.writeFileSync(path.join(dir, name), body);
    }
    return dir;
}

function run(file, args, env = {}) {
    const { status, stdout, stderr } = spawnSync(process.execPath, [file, ...args], {
        env: { ...process.env, GITHUB_ACTIONS: '', ...env },
        encoding: 'utf-8',
    });
    return { status, output: stdout + stderr };
}

/** build a site and return a reader for its files */
function build(files, ...args) {
    const dir = project(files);
    const { status, output } = run(BIN, ['build', dir, ...args]);
    const file = (name) => path.join(dir, '_site', name);
    return {
        dir,
        status,
        output,
        read: (name) => fs.readFileSync(file(name), 'utf-8'),
        exists: (name) => fs.existsSync(file(name)),
    };
}

test('pages are at the top of the site, other folders are not', () => {
    const site = build({
        'pages/index.md': '---\ntitle: Home\n---\nHi',
        'pages/about.md': 'About',
        'posts/one.md': 'One',
        'posts/index.html': '{% for post in site.posts %}[{{ post.url }}]{% endfor %}',
    });
    assert.equal(site.status, 0, site.output);
    assert.equal(site.read('index.html'), '<title>Home</title><main><p>Hi</p>\n</main>');
    assert.match(site.read('about/index.html'), /About/);
    assert.match(site.read('posts/one/index.html'), /One/);
    assert.match(site.read('posts/index.html'), /<main>\[\/posts\/one\/\]<\/main>/);
});

test('text is escaped, markdown is not, and content never runs as a layout', () => {
    const site = build({
        'pages/index.md': '---\ntitle: "<script>alert(1)</script>"\n---\n**bold** {{ site.title }}',
    });
    const html = site.read('index.html');
    assert.match(html, /<title>&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/title>/);
    assert.match(html, /<strong>bold<\/strong> \{\{ site.title \}\}/);
});

test('layouts can use references, pictures and settings', () => {
    const site = build({
        'pages/index.md': 'x',
        'people/layout.html':
            '---\nedit:\n  name: text\n  photo: { type: image, file: photo }\n  friend: { type: reference, to: people }\n---\n{{ page.name }}|{{ page.photo }}|{{ page.friend.name }}|{{ page.friend.url }}|{{ site.title }}|{{ site.data.menu[0].label }}',
        'people/a/details.json': '{"name":"A & A","friend":"b"}',
        'people/a/photo.png': 'png',
        'people/b.json': '{"name":"B","friend":"a"}',
        '_data/menu.json': '[{"label":"Home"}]',
    });
    assert.equal(site.status, 0, site.output);
    assert.match(
        site.read('people/a/index.html'),
        /<main>A &amp; A\|\/people\/a\/photo.png\|B\|\/people\/b\/\|Test\|Home<\/main>/
    );
    assert.equal(site.read('people/a/photo.png'), 'png');
});

test('links between files become links between pages, under the base path', () => {
    const site = build(
        {
            'pages/index.md':
                '[a](about.md#top) [b](../people/b/bio.md) ![c](pic.png) ![d](../assets/d.png) [e](https://example.com/x) [f](/about/) [g](//example.com)',
            'pages/about.md': 'x',
            'pages/pic.png': '',
            'assets/d.png': '',
            'people/layout.html': '---\nedit:\n  bio: { type: wysiwyg, file: bio.md }\n---\n',
            'people/b/bio.md': 'x',
        },
        '--base',
        'repo/'
    );
    assert.equal(site.status, 0, site.output);
    const urls = [...site.read('index.html').matchAll(/(?:href|src)="([^"]*)"/g)].map((m) => m[1]);
    assert.deepEqual(urls, [
        '/repo/about/#top',
        '/repo/people/b/',
        '/repo/pages/pic.png',
        '/repo/assets/d.png',
        'https://example.com/x',
        '/repo/about/',
        '//example.com',
    ]);
    assert.ok(site.exists('pages/pic.png'));
});

test('pictures in a style attribute get the base path too', () => {
    const site = build(
        {
            'pages/index.md': 'x',
            '_layouts/index.html': `<i class="a" style="--art: url(/a.svg); mask: url('/b.svg') url(//c/d.svg)"></i>`,
        },
        '--base=/repo'
    );
    assert.equal(
        site.read('index.html'),
        `<i class="a" style="--art: url(/repo/a.svg); mask: url('/repo/b.svg') url(//c/d.svg)"></i>`
    );
});

test('private files are not published', () => {
    const site = build({
        'pages/index.md': 'x',
        'pages/_draft.md': 'x',
        'pages/README.md': 'x',
        '_docs/secret.png': '',
        '.env': 'x',
        'package.json': '{}',
        'favicon.ico': 'icon',
    });
    const files = fs.readdirSync(path.join(site.dir, '_site'), { recursive: true });
    assert.deepEqual(files.sort(), ['favicon.ico', 'index.html']);
});

test('dates are the same in every time zone, and sort newest first', () => {
    const dir = project({
        'pages/index.md': 'x',
        'posts/index.html': "{% for p in site.posts %}{{ p.date | date: '%b %-d' }};{% endfor %}",
        'posts/layout.html': '---\nedit:\n  date: date\n---\n',
        'posts/a.md': '---\ndate: 2026-01-01\n---\n',
        'posts/b.md': '---\ndate: 2026-12-31\n---\n',
    });
    for (const TZ of ['America/New_York', 'Asia/Tokyo']) {
        assert.equal(run(BIN, ['build', dir], { TZ }).status, 0);
        assert.match(fs.readFileSync(path.join(dir, '_site/posts/index.html'), 'utf-8'), /Dec 31;Jan 1;/);
    }
});

test('times stay as written, and layouts can use includes', () => {
    const dir = project({
        'pages/index.md': 'x',
        '_includes/time.html': "{{ include.at | date: '%A %-I:%M %p' }}",
        '_layouts/pages.html': '{% include time.html at=site.data.times[0].start %}',
        '_data/times.json': '[{"start":"2027-06-03T09:30"}]',
    });
    for (const TZ of ['America/New_York', 'Asia/Tokyo', 'UTC']) {
        const { status, output } = run(BIN, ['build', dir], { TZ });
        assert.equal(status, 0, output);
        assert.match(fs.readFileSync(path.join(dir, '_site/index.html'), 'utf-8'), /Thursday 9:30 AM/, TZ);
    }
});

test('pages know where to suggest a change when GitHub builds them', () => {
    const dir = project({
        'pages/index.md': 'x',
        'people/b/body.md': 'x',
        '_layouts/index.html': '[{{ page.edit_url }}]',
    });
    const read = (name) => fs.readFileSync(path.join(dir, '_site', name), 'utf-8');
    const github = { GITHUB_SERVER_URL: '', GITHUB_REPOSITORY: 'o/r', GITHUB_REF_NAME: 'main', GITHUB_WORKSPACE: dir };

    run(BIN, ['build', dir], { ...github, GITHUB_SERVER_URL: 'https://github.com' });
    assert.equal(read('index.html'), '[https://github.com/o/r/edit/main/pages/index.md]');
    assert.equal(read('people/b/index.html'), '[https://github.com/o/r/tree/main/people/b]');

    // a website in a folder of the repo
    const inRepo = { ...github, GITHUB_SERVER_URL: 'https://github.com', GITHUB_WORKSPACE: path.dirname(dir) };
    run(BIN, ['build', dir], inRepo);
    assert.equal(read('index.html'), `[https://github.com/o/r/edit/main/${path.basename(dir)}/pages/index.md]`);

    run(BIN, ['build', dir], { GITHUB_REPOSITORY: '', GITHUB_REF_NAME: '' });
    assert.equal(read('index.html'), '[]');
});

test('mistakes stop the build and keep the last good one', () => {
    const site = build({ 'pages/index.md': 'x' });
    fs.writeFileSync(path.join(site.dir, '_data/site.json'), '{}');
    const { status, output } = run(BIN, ['build', site.dir]);
    assert.equal(status, 1);
    assert.match(output, /site.title` is required/);
    assert.ok(site.exists('index.html'));
});

test('a broken layout and two pages at one address are reported', () => {
    const broken = build({ 'pages/a.md': 'x', 'pages/b.md': 'x', '_layouts/index.html': '{% if %}' });
    assert.equal(broken.status, 1);
    assert.equal(broken.output.match(/_layouts\/index.html: can't be used/g).length, 1);

    const clash = build({ 'pages/posts.md': 'x', 'posts/a.md': 'x', 'posts/index.html': 'x' });
    assert.equal(clash.status, 1);
    assert.match(clash.output, /has the same address, \/posts\/index.html, as/);
});

test('--out never clears a folder it did not make', () => {
    const dir = project({ 'pages/index.md': 'x' });
    assert.equal(run(BIN, ['build', dir, '--out', dir]).status, 2);
    assert.equal(run(BIN, ['build', dir, '--out', path.dirname(dir)]).status, 2);
    assert.equal(run(BIN, ['build', dir, '--out', path.join(dir, 'pages')]).status, 2);
    assert.ok(fs.existsSync(path.join(dir, 'pages/index.md')));
});

test('the action builds, and points at mistakes in the pull request', () => {
    const dir = project({ 'pages/index.md': '[a](/about/)' });
    const env = { GITHUB_ACTIONS: 'true', INPUT_FOLDER: dir, 'INPUT_BASE-PATH': 'repo' };
    assert.equal(run(ACTION, [], env).status, 0);
    assert.match(fs.readFileSync(path.join(dir, '_site/index.html'), 'utf-8'), /href="\/repo\/about\/"/);

    fs.writeFileSync(path.join(dir, '_data/site.json'), '{}');
    const { status, output } = run(ACTION, [], env);
    assert.equal(status, 1);
    assert.match(output, /^::error file=_data\/site.json::/m);
});

test('a theme replaces the design and keeps the content', () => {
    const theme = project({
        '_layouts/index.html': '{% include frame.html %}{{ content }}',
        '_includes/frame.html': 'themed',
        'assets/style.css': 'new',
        'pages/index.md': 'from the theme',
    });
    const site = build(
        {
            'pages/index.md': 'mine',
            '_layouts/pages.html': 'old design',
            'assets/style.css': 'old',
            'assets/mine.svg': 'kept',
        },
        '--theme',
        theme
    );
    assert.equal(site.status, 0, site.output);
    assert.equal(site.read('index.html'), 'themed<p>mine</p>\n');
    assert.equal(site.read('assets/style.css'), 'new');
    assert.equal(site.read('assets/mine.svg'), 'kept');
});

test('the marketing site has no mistakes', () => {
    const { output } = run(BIN, ['check', path.join(TEMPLATE, '../site')]);
    assert.match(output, /0 errors, 0 warnings/);
});

test('every theme works with the conference, and lets people edit the same things', () => {
    const themes = path.join(TEMPLATE, '../themes');
    const header = (theme, name) =>
        fs.readFileSync(path.join(themes, theme, '_layouts', name), 'utf-8').match(/^---\n(.*?)\n---/s)[1];
    const [first, ...others] = fs
        .readdirSync(themes, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map(({ name }) => name);

    for (const theme of [first, ...others]) {
        const { status, output } = run(BIN, ['check', TEMPLATE, '--theme', path.join(themes, theme)]);
        assert.equal(status, 0, output);
        assert.match(output, /0 errors, 0 warnings/, theme);
        for (const name of fs.readdirSync(path.join(themes, first, '_layouts')))
            assert.equal(header(theme, name), header(first, name), `${theme}/_layouts/${name}`);
    }
});

test('the preview updates when a file changes', { timeout: 20000 }, async (t) => {
    const dir = project({ 'pages/index.md': 'before' });
    const port = await new Promise((resolve) => {
        const server = net.createServer().listen(0, () => {
            const { port } = server.address();
            server.close(() => resolve(port));
        });
    });
    const child = spawn(process.execPath, [BIN, 'dev', dir, '--port', String(port)]);
    t.after(() => child.kill('SIGKILL'));
    await new Promise((resolve) => child.stdout.on('data', (d) => /Preview/.test(d) && resolve()));

    const get = async (url) => (await fetch(`http://localhost:${port}${url}`)).text();
    assert.match(await get('/'), /before/);
    assert.equal((await fetch(`http://localhost:${port}/%2e%2e/%2e%2e/etc/passwd`)).status, 404);

    fs.writeFileSync(path.join(dir, 'pages/index.md'), 'after');
    while (!/after/.test(await get('/'))) await new Promise((r) => setTimeout(r, 50));
});
