// The GitHub Action. See action.yml for its inputs.
import path from 'node:path';
import { run } from './cdcm.js';

const input = (name) => process.env[`INPUT_${name.toUpperCase()}`]?.trim() ?? '';

const folder = path.resolve(input('folder') || '.');

process.exitCode = await run([
    'build',
    folder,
    `--out=${path.resolve(input('output') || path.join(folder, '_site'))}`,
    `--base=${input('base-path')}`,
    ...(input('theme') ? [`--theme=${path.resolve(folder, input('theme'))}`] : []),
]);
