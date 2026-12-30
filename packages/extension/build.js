// Puts the extension in dist/, ready for Chrome's "Load unpacked"
import fs from 'node:fs';
import { build } from 'esbuild';

const { version } = JSON.parse(fs.readFileSync('package.json', 'utf-8'));
fs.rmSync('dist', { recursive: true, force: true });
fs.cpSync('public', 'dist', { recursive: true });

const manifest = JSON.parse(fs.readFileSync('public/manifest.json', 'utf-8'));
fs.writeFileSync('dist/manifest.json', JSON.stringify({ ...manifest, version }, null, 4) + '\n');

await build({
    entryPoints: { editor: 'src/main.tsx', content: 'src/content.ts', background: 'src/background.ts', popup: 'src/popup.tsx' },
    outdir: 'dist',
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'chrome123',
    legalComments: 'eof',
    logLevel: 'warning',
});
