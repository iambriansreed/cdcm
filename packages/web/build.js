// The extension's editor for an ordinary website: the same code, with other
// files for the few things only an extension can do
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const extension = path.join(here, '../extension');
const out = path.join(here, 'dist');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
for (const name of ['editor.html', 'editor.css', 'icon-128.png', 'schibsted-grotesk.woff2', 'schibsted-grotesk-LICENSE.txt'])
    fs.copyFileSync(path.join(extension, 'public', name), path.join(out, name));

const forWebsites = {
    name: 'for-websites',
    setup({ onResolve }) {
        onResolve({ filter: /^\.\/(tabs|store)\.ts$/ }, ({ path: name, resolveDir }) =>
            resolveDir === path.join(extension, 'src') ? { path: path.join(extension, 'src/web', name) } : undefined
        );
    },
};
await build({
    outdir: out,
    bundle: true,
    minify: true,
    target: ['chrome123', 'firefox128', 'safari17.4'],
    legalComments: 'eof',
    logLevel: 'warning',
    format: 'esm',
    splitting: true,
    chunkNames: 'part-[hash]',
    entryPoints: { editor: path.join(extension, 'src/main.tsx') },
    plugins: [forWebsites],
});
