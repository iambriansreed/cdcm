import { parse, YAMLParseError } from 'yaml';

/** only counts at the very start of a file: further down, `---` is a horizontal rule */
const HEADER = /^\uFEFF?\s*---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;

export const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** YAML with dates left as the text the author typed, so they mean the same in JSON */
export function parseYaml(text: string): unknown {
    try {
        return parse(text, { schema: 'core' });
    } catch (error) {
        if (error instanceof YAMLParseError) {
            throw new Error(error.message.split('\n')[0]!.replace(/:$/, ''));
        }
        throw error;
    }
}

/** split a file into its header settings and the content below them */
export function parseHeader(text: string): { header: Record<string, unknown>; body: string } {
    const match = text.match(HEADER);
    if (!match) return { header: {}, body: text.replace(/^\uFEFF/, '') };

    const header = parseYaml(match[1] ?? '') ?? {};
    if (!isRecord(header)) throw new Error('The header must be a list of `name: value` lines');

    return { header, body: text.slice(match[0].length).trim() };
}

export const parseJson = (text: string): unknown => JSON.parse(text.replace(/^\uFEFF/, ''));
