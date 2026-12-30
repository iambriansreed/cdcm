// Puts the extension in dist/, ready for Chrome's "Load unpacked"
import fs from 'node:fs';
import { build } from 'esbuild';

const { version } = JSON.parse(fs.readFileSync('package.json', 'utf-8'));
fs.rmSync('dist', { recursive: true, force: true });
fs.cpSync('public', 'dist', { recursive: true });

const manifest = JSON.parse(fs.readFileSync('public/manifest.json', 'utf-8'));
fs.writeFileSync('dist/manifest.json', JSON.stringify({ ...manifest, version }, null, 4) + '\n');

const options = {
    outdir: 'dist',
    bundle: true,
    minify: true,
    target: 'chrome123',
    legalComments: 'eof',
    logLevel: 'warning',
};
await build({ ...options, format: 'iife', entryPoints: { content: 'src/content.ts', background: 'src/background.ts', popup: 'src/popup.tsx' } });
// the code editor is a part of its own, for when somebody opens it
await build({ ...options, format: 'esm', splitting: true, chunkNames: 'part-[hash]', entryPoints: { editor: 'src/main.tsx' } });
