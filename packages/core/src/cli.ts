import { parseSite } from './index.js';
import { fromDirectory } from './node.js';

const USAGE = `Usage:
  cdcm check [folder]   list everything wrong with the content
  cdcm parse [folder]   print the content as JSON`;

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

export async function run([command, folder = '.']: string[]): Promise<number> {
    if (command !== 'check' && command !== 'parse') {
        console.error(USAGE);
        return 2;
    }

    const site = await parseSite(await fromDirectory(folder));

    if (command === 'parse') {
        console.log(JSON.stringify(site, null, 2));
        return 0;
    }

    for (const { level, path, field, message } of site.problems)
        console.log(`${level}  ${path}: ${field ? `\`${field}\` ` : ''}${message}`);

    const errors = site.problems.filter(({ level }) => level === 'error').length;
    console.log(
        `${plural(site.items.length, 'item')} in ${plural(site.types.length, 'content type')}, ` +
            `${plural(site.data.length, 'data file')}: ${plural(errors, 'error')}, ` +
            plural(site.problems.length - errors, 'warning')
    );
    if (site.types.length === 0)
        console.log('No layout in _layouts has a `content` setting, so there was nothing to check.');

    return errors ? 1 : 0;
}
