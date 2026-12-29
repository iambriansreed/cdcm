// Checks the content of the 2017 Revolution Conference website, the site CDCM
// started from, using the layouts in this folder. The content itself is
// downloaded, because it belongs to the people who wrote it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { run } from '../../packages/core/dist/cli.js';

const here = import.meta.dirname;
const site = path.join(here, '.tmp');

if (!fs.existsSync(site))
    execFileSync(
        'git',
        ['clone', '--quiet', '--depth', '1', 'https://github.com/RevolutionVA/website2017', site],
        { stdio: 'inherit' }
    );

fs.cpSync(path.join(here, '_layouts'), path.join(site, '_layouts'), { recursive: true });
fs.cpSync(path.join(here, '_data'), path.join(site, '_data'), { recursive: true });
// these two were at the top of the repo in 2017
for (const name of ['schedule.json', 'social-media.json'])
    fs.copyFileSync(path.join(site, name), path.join(site, '_data', name));

process.exitCode = await run([process.argv[2] ?? 'check', site]);
