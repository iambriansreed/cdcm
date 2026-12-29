import fs from 'node:fs/promises';
import path from 'node:path';
import { Source } from './types.js';

const SKIP = new Set(['.git', 'node_modules']);

/** the files of a repo checked out on disk */
export async function fromDirectory(root: string): Promise<Source> {
    const paths: string[] = [];

    async function walk(folder: string) {
        for (const entry of await fs.readdir(path.join(root, folder), { withFileTypes: true })) {
            if (SKIP.has(entry.name)) continue;
            const relative = folder ? `${folder}/${entry.name}` : entry.name;
            // links are left out: in a pull request they could point outside the repo
            if (entry.isDirectory()) await walk(relative);
            else if (entry.isFile()) paths.push(relative);
        }
    }

    await walk('');
    return { paths, read: (file) => fs.readFile(path.join(root, file), 'utf-8') };
}
