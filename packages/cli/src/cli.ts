import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parseSite, Problem, Site } from '@iambriansreed/cdcm-core';
import { fromDirectory } from '@iambriansreed/cdcm-core/node';
import { buildSite, writeSite } from './build.js';
import { dev } from './dev.js';

const USAGE = `Usage:
  cdcm dev [folder]     preview the site, updating as files change
  cdcm check [folder]   list everything wrong with the site
  cdcm build [folder]   build the site into _site
  cdcm parse [folder]   print the content as JSON

Options:
  --theme <folder>      use the design in this folder instead of the site's own
  --out <folder>        build: where to put the site
  --base <path>         build: the path the site is published under, such as /my-website
  --port <number>       dev: the port to use (4000)`;

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** GitHub shows these next to the file in a pull request */
function annotation({ level, path, field, message }: Problem) {
    const data = (text: string) =>
        text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
    const property = (text: string) => data(text).replace(/:/g, '%3A').replace(/,/g, '%2C');
    return `::${level} file=${property(path)}::${data(`${path}: ${field ? `${field} ` : ''}${message}`)}`;
}

/** list the problems, and return how many are errors */
function report(site: Site, problems: Problem[]): number {
    const inAction = process.env.GITHUB_ACTIONS === 'true';
    for (const problem of problems) {
        const { level, path, field, message } = problem;
        if (inAction) console.log(annotation(problem));
        else console.log(`${level}  ${path}: ${field ? `\`${field}\` ` : ''}${message}`);
    }

    const errors = problems.filter(({ level }) => level === 'error').length;
    console.log(
        `${plural(site.items.length, 'item')} in ${plural(site.types.length, 'content folder')}, ` +
            `${plural(site.data.length, 'data file')}: ${plural(errors, 'error')}, ` +
            plural(problems.length - errors, 'warning')
    );
    return errors;
}

/** `my-website/` and `/my-website` both mean /my-website, and `/` means none */
const cleanBase = (base: string) => base.replace(/^\/*|\/*$/g, '').replace(/^(?=.)/, '/');

async function build(root: string, out: string, base: string, theme?: string) {
    const relative = path.relative(out, root);
    if (!relative || !relative.startsWith('..')) {
        console.error('--out must be a folder of its own, not one that holds the site');
        return 2;
    }

    const { site, problems, outputs } = await buildSite(root, base, theme);
    if (report(site, problems)) return 1;

    // only clear what this command made: anything else might be somebody's work
    if (out === path.join(root, '_site')) await fs.rm(out, { recursive: true, force: true });
    else if ((await fs.readdir(out).catch(() => [])).length) {
        console.error(`${out} is not empty`);
        return 2;
    }

    await writeSite(outputs, out);
    console.log(`Built ${plural(outputs.size, 'file')} in ${out}`);
    return 0;
}

export async function run(args: string[]): Promise<number> {
    let parsed;
    try {
        parsed = parseArgs({
            args,
            allowPositionals: true,
            options: {
                theme: { type: 'string' },
                out: { type: 'string' },
                base: { type: 'string', default: '' },
                port: { type: 'string', default: '4000' },
            },
        });
    } catch (error) {
        console.error(`${(error as Error).message}\n\n${USAGE}`);
        return 2;
    }

    const { positionals, values } = parsed;
    const command = positionals[0];
    const root = path.resolve(positionals[1] ?? '.');
    const theme = values.theme ? path.resolve(values.theme) : undefined;

    switch (command) {
        case 'parse':
            console.log(JSON.stringify(await parseSite(await fromDirectory(root)), null, 2));
            return 0;

        case 'check': {
            // building finds broken layouts too
            const { site, problems } = await buildSite(root, '', theme);
            return report(site, problems) ? 1 : 0;
        }

        case 'build':
            return build(root, path.resolve(values.out ?? path.join(root, '_site')), cleanBase(values.base), theme);

        case 'dev': {
            const server = await dev(root, Number(values.port), theme, ({ site, problems }) =>
                report(site, problems)
            );
            console.log(`Preview: http://localhost:${values.port}  (stop with Ctrl+C)`);
            return new Promise((resolve) => server.on('close', () => resolve(0)));
        }

        default:
            console.error(USAGE);
            return 2;
    }
}
