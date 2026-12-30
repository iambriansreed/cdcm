// Puts together the files of the two repos that are made from this one.
//   node scripts/export.js template <folder> [theme]   for iambriansreed/cdcm-template
//   node scripts/export.js demo <folder>               for iambriansreed/cdcm-demo
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const [kind, out, theme = 'poster'] = process.argv.slice(2);
if (!['template', 'demo'].includes(kind) || !out) {
    console.error('Usage: node scripts/export.js template <folder> [theme] | demo <folder>');
    process.exit(2);
}

const copy = (from, to = '.') =>
    fs.cpSync(path.join(root, from), path.join(out, to), {
        recursive: true,
        filter: (file) => !/[\\/](_site|\.DS_Store)$/.test(file),
    });

fs.mkdirSync(out, { recursive: true });
copy('template');
if (kind === 'template') {
    copy(path.join('themes', theme));
} else {
    copy('demo');
    for (const name of ['poster', 'drawing', 'loom']) copy(path.join('themes', name), path.join('_themes', name));
}
console.log(`Wrote the ${kind} repo to ${out}`);
