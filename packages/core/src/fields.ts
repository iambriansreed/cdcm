import { isRecord } from './header.js';
import { Field, FIELD_TYPES, Fields, FieldType } from './types.js';

type Report = (message: string, field?: string) => void;

const isFieldType = (value: unknown): value is FieldType =>
    FIELD_TYPES.includes(value as FieldType);

/** the options each setting accepts, so a typo in a layout is reported rather than ignored */
const SETTINGS: Record<string, (value: unknown) => boolean> = {
    type: isFieldType,
    label: (value) => typeof value === 'string',
    help: (value) => typeof value === 'string',
    required: (value) => typeof value === 'boolean',
    multiple: (value) => typeof value === 'boolean',
    ordered: (value) => typeof value === 'boolean',
    max: (value) => typeof value === 'number' && value > 0,
    options: (value) => Array.isArray(value) && value.length > 0,
    to: (value) => typeof value === 'string',
    file: (value) => typeof value === 'string' && value !== '' && !/[\\/]/.test(value),
    fields: isRecord,
};

/** read one field: either `photo: image` or `photo: { type: image, required: true }` */
export function readField(name: string, raw: unknown, report: Report): Field | undefined {
    const settings = typeof raw === 'string' ? { type: raw } : raw;

    if (!isRecord(settings)) {
        report('needs an editor, such as `text`', name);
        return;
    }
    if (!isFieldType(settings.type)) {
        report(
            `has an unknown editor \`${settings.type ?? ''}\`. Use one of: ${FIELD_TYPES.join(', ')}`,
            name
        );
        return;
    }

    const field: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(settings)) {
        if (!Object.hasOwn(SETTINGS, key)) report(`has an unknown setting \`${key}\``, name);
        else if (!SETTINGS[key]!(value)) report(`has an invalid value for \`${key}\``, name);
        else field[key] = value;
    }

    if (Array.isArray(field.options)) field.options = field.options.map(String);
    if (settings.fields !== undefined) field.fields = readFields(settings.fields, report, name);

    if (field.type === 'select' && !field.options) report('needs `options`', name);
    if (field.type === 'reference' && !field.to) report('needs `to`, a content folder', name);
    if (field.type === 'group' && !field.fields) report('needs `fields`', name);

    return field as Field;
}

export function readFields(raw: unknown, report: Report, parent = ''): Fields {
    if (!isRecord(raw)) {
        report('must be a list of `name: editor` lines', parent || 'edit');
        return {};
    }

    const fields: Fields = {};
    for (const [key, value] of Object.entries(raw)) {
        const field = readField(parent ? `${parent}.${key}` : key, value, report);
        if (field) fields[key] = field;
    }
    return fields;
}

/**
 * Apply an item's own `edit` setting. `edit: code` changes only the body's
 * editor; a list of fields replaces the settings of the fields it names.
 */
export function overrideFields(fields: Fields, raw: unknown, report: Report): Fields {
    if (raw === undefined) return fields;
    if (typeof raw !== 'string') return { ...fields, ...readFields(raw, report) };

    const body = readField('body', raw, report);
    return body ? { ...fields, body: { ...fields.body, ...body } } : fields;
}
