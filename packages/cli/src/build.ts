import fs from 'node:fs/promises';
import path from 'node:path';
import type { Item } from '@iambriansreed/cdcm-core';
import { fromDirectory, withTheme } from '@iambriansreed/cdcm-core/node';
import { renderSite, type Build } from './site.js';
import { isFolderItem } from './urls.js';

export type { Build } from './site.js';

/** build a site that's on disk */
export async function buildSite(root: string, base = '', theme?: string): Promise<Build> {
    const source = await (theme ? withTheme(root, theme) : fromDirectory(root));
    const build = await renderSite(source, { base, editUrl: (item) => editUrl(root, item) });
    for (const [name, output] of build.outputs)
        if ('copy' in output) build.outputs.set(name, { copy: source.locate(output.copy) });
    return build;
}

/** where somebody can suggest a change to an item. Only known when GitHub runs the build */
function editUrl(root: string, item: Item): string | undefined {
    const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_REF_NAME, GITHUB_WORKSPACE } = process.env;
    if (!GITHUB_REPOSITORY || !GITHUB_REF_NAME) return;
    // the website can be in a folder of the repo
    const folder = GITHUB_WORKSPACE ? path.relative(GITHUB_WORKSPACE, path.resolve(root)) : '';
    const inside = !folder.startsWith('..') && !path.isAbsolute(folder);
    const parts = [...(inside ? folder.split(path.sep) : []), ...item.path.split('/')];
    const file = parts.filter(Boolean).map(encodeURIComponent).join('/');
    // a folder has several files to choose from
    const action = isFolderItem(item) ? 'tree' : 'edit';
    return `${GITHUB_SERVER_URL ?? 'https://github.com'}/${GITHUB_REPOSITORY}/${action}/${GITHUB_REF_NAME}/${file}`;
}

/** write a build to disk */
export async function writeSite(outputs: Build['outputs'], out: string) {
    for (const [name, output] of outputs) {
        const target = path.join(out, name);
        if (!target.startsWith(path.resolve(out) + path.sep)) throw new Error(`Bad path: ${name}`);
        await fs.mkdir(path.dirname(target), { recursive: true });
        if ('text' in output) await fs.writeFile(target, output.text);
        else await fs.copyFile(output.copy, target);
    }
}
