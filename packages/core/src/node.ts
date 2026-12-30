import fs from 'node:fs/promises';
import path from 'node:path';
import { Source } from './types.js';

const SKIP = new Set(['.git', 'node_modules']);

export type DiskSource = Source & {
    /** where a file is on disk */
    locate: (path: string) => string;
};

/** the files of a repo checked out on disk */
export async function fromDirectory(root: string): Promise<DiskSource> {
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
    const locate = (file: string) => path.join(root, file);
    return { paths, locate, read: (file) => fs.readFile(locate(file), 'utf-8') };
}

/** a site with its design kept in another folder. The theme's files win */
export async function withTheme(root: string, theme: string): Promise<DiskSource> {
    const [site, design] = await Promise.all([fromDirectory(root), fromDirectory(theme)]);
    const isTheme = (file: string) => /^(_layouts|_includes|assets)\//.test(file);
    const themed = new Set(design.paths.filter(isTheme));
    const locate = (file: string) => (themed.has(file) ? design : site).locate(file);
    return {
        // a site's own layouts would be a mix of two designs, but its images are still needed
        paths: [
            ...site.paths.filter((file) => !/^_(layouts|includes)\//.test(file) && !themed.has(file)),
            ...themed,
        ],
        locate,
        read: (file) => fs.readFile(locate(file), 'utf-8'),
    };
}
