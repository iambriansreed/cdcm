// Joins the three builds into one website, with a bar for switching between them.
//   node _demo/finish.mjs <folder with the builds> [base path]
import fs from 'node:fs';
import path from 'node:path';

const [out, base = ''] = process.argv.slice(2);
const themes = ['loom', 'poster', 'drawing'];

const style = `<style>
.cdcm-bar{position:fixed;inset:auto 0 0;z-index:9999;display:flex;flex-wrap:wrap;gap:0 16px;align-items:center;justify-content:center;padding:4px 16px;background:#fff;color:#14181f;border-top:2px solid #14181f;font:600 15px/1.4 system-ui,sans-serif;letter-spacing:0}
.cdcm-bar a{display:inline-block;padding:8px 4px;color:#14181f;text-decoration:none;border-bottom:3px solid transparent}
.cdcm-bar a:hover{border-color:#8b929c}
.cdcm-bar a[aria-current]{border-color:#0b7a33}
.cdcm-bar a:focus-visible{outline:3px solid #0b7a33;outline-offset:-3px}
.cdcm-bar span{font-weight:400}
body{padding-bottom:52px!important}
@media(max-width:560px){.cdcm-bar span{display:none}}
@media print{.cdcm-bar{display:none}}
</style>`;

const title = (theme) => theme[0].toUpperCase() + theme.slice(1);

function bar(theme, page) {
    const links = themes.map(
        (other) =>
            `<a href="${base}/${other}/${page}"${other === theme ? ' aria-current="true"' : ''}>${title(other)}</a>`
    );
    return `<nav class="cdcm-bar" aria-label="Designs"><span>Same content, three designs</span>${links.join('')}<a href="https://cdcm.iambrian.com/">About CDCM</a></nav>`;
}

for (const theme of themes) {
    const root = path.join(out, theme);
    for (const file of fs.readdirSync(root, { recursive: true })) {
        if (!file.endsWith('.html')) continue;
        const page = file === '404.html' ? '' : file.split(path.sep).join('/').replace(/index\.html$/, '');
        const full = path.join(root, file);
        const html = fs.readFileSync(full, 'utf-8');
        fs.writeFileSync(
            full,
            html.replace('</head>', `${style}</head>`).replace('</body>', `${bar(theme, page)}</body>`)
        );
    }
}

fs.copyFileSync(path.join(out, themes[0], '404.html'), path.join(out, '404.html'));
fs.writeFileSync(
    path.join(out, 'index.html'),
    `<!doctype html><html lang="en"><meta charset="utf-8"><title>CDCM demo</title><meta http-equiv="refresh" content="0; url=${base}/${themes[0]}/"><a href="${base}/${themes[0]}/">See the demo</a></html>\n`
);
