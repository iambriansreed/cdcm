import { isRecord } from './header.js';
import { Field, Fields } from './types.js';

export type Context = {
    report: (message: string, field: string, level?: 'error' | 'warning') => void;
    /** is there an item of this content type with this id or slug? */
    exists: (type: string, id: string) => boolean;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME = /^(\d{4}-\d{2}-\d{2})[T ]([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const COLOR = /^#[0-9a-f]{6}$/i;

/** `2026-02-30` has the right shape but is not a day */
function isDay(text: string) {
    if (!DATE.test(text)) return false;
    const date = new Date(`${text}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

/** a full address, a path on this site, or an anchor. Never `javascript:` */
function isUrl(text: string) {
    if (/\s/.test(text)) return false;
    if (/^(\/|#|\.\.?\/)/.test(text)) return true;
    try {
        return ['http:', 'https:', 'mailto:', 'tel:'].includes(new URL(text).protocol);
    } catch {
        return false;
    }
}

export const isEmpty = (value: unknown) =>
    value === undefined ||
    value === null ||
    (typeof value === 'string' && value.trim() === '') ||
    (Array.isArray(value) && value.length === 0);

function checkText(value: unknown, field: Field, name: string, { report, exists }: Context) {
    if (typeof value !== 'string') return report('must be text', name);

    if (field.max && value.length > field.max)
        report(`is ${value.length} characters long. The limit is ${field.max}`, name);

    if (field.type === 'date' && !isDay(value))
        report(`\`${value}\` is not a date like 2026-12-31`, name);

    if (field.type === 'datetime') {
        const match = value.match(DATETIME);
        if (!match || !isDay(match[1]!))
            report(`\`${value}\` is not a date and time like 2026-12-31T14:15`, name);
    }

    if (field.type === 'email' && !EMAIL.test(value))
        report(`\`${value}\` is not an email address`, name);

    if (field.type === 'color' && !COLOR.test(value))
        report(`\`${value}\` is not a color like #0b7a33`, name);

    if (field.type === 'url' && !isUrl(value))
        report(`\`${value}\` is not a web address. Start it with https://`, name);

    if (field.type === 'select' && field.options && !field.options.includes(value))
        report(`\`${value}\` is not one of: ${field.options.join(', ')}`, name);

    if (field.type === 'reference' && field.to && !exists(field.to, value))
        report(`\`${value}\` does not match anything in \`${field.to}\``, name);
}

export function validateValue(value: unknown, field: Field, name: string, context: Context): void {
    const { report } = context;

    if (isEmpty(value)) {
        if (field.required) report('is required', name);
        return;
    }

    switch (field.type) {
        case 'number':
            if (typeof value !== 'number') report('must be a number, without quotes', name);
            return;

        case 'boolean':
            if (typeof value !== 'boolean') report('must be true or false, without quotes', name);
            return;

        case 'list':
            if (!Array.isArray(value)) return report('must be a list', name);
            value.forEach((entry, index) => {
                const entryName = `${name}[${index}]`;
                if (field.fields) validateGroup(entry, field.fields, entryName, context);
                else checkText(entry, { type: 'text', max: field.max }, entryName, context);
            });
            return;

        case 'group':
            validateGroup(value, field.fields ?? {}, name, context);
            return;

        case 'select':
        case 'reference':
            if (field.multiple) {
                if (!Array.isArray(value)) return report('must be a list', name);
                value.forEach((entry, index) =>
                    checkText(entry, field, `${name}[${index}]`, context)
                );
                return;
            }
            if (Array.isArray(value)) return report('must be a single value, not a list', name);
    }

    checkText(value, field, name, context);
}

function validateGroup(value: unknown, fields: Fields, name: string, context: Context) {
    if (!isRecord(value)) return context.report('must be a group of named values', name);
    validateValues(value, fields, context, `${name}.`);
}

export function validateValues(
    values: Record<string, unknown>,
    fields: Fields,
    context: Context,
    prefix = ''
) {
    for (const [key, field] of Object.entries(fields))
        validateValue(values[key], field, prefix + key, context);

    for (const key of Object.keys(values))
        if (!Object.hasOwn(fields, key))
            context.report('has no field that describes it, so nobody can edit it', prefix + key, 'warning');
}
