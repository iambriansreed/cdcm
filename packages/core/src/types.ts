export const FIELD_TYPES = [
    'text',
    'textarea',
    'wysiwyg',
    'code',
    'number',
    'boolean',
    'date',
    'datetime',
    'url',
    'email',
    'color',
    'select',
    'list',
    'group',
    'image',
    'reference',
] as const;

export type FieldType = (typeof FIELD_TYPES)[number];

/** how one value is edited and checked */
export type Field = {
    type: FieldType;
    label?: string;
    help?: string;
    required?: boolean;
    /** longest allowed text */
    max?: number;
    /** select: the allowed values */
    options?: string[];
    /** select and reference: allow several values */
    multiple?: boolean;
    /** select, with several values: their order matters, so people can change it */
    ordered?: boolean;
    /** reference: the content type it points to */
    to?: string;
    /** wysiwyg, code and image: the file in the item's folder that holds the value */
    file?: string;
    /** list: what each entry is. group: what it contains */
    fields?: Fields;
};

export type Fields = Record<string, Field>;

export type Problem = {
    level: 'error' | 'warning';
    /** the file to fix, relative to the root of the repo */
    path: string;
    field?: string;
    message: string;
};

export type ContentType = {
    /** the folder that holds the items */
    name: string;
    /** the layout it uses: its own, the shared one named after it, or the main one */
    layout: string;
    fields: Fields;
};

export type Item = {
    type: string;
    /** the folder name, or the file name without its extension */
    id: string;
    /** the folder or file, relative to the root of the repo */
    path: string;
    values: Record<string, unknown>;
    /** the content type's fields with the item's own overrides applied */
    fields: Fields;
    /** the file each value is stored in */
    sources: Record<string, string>;
};

export type DataFile = {
    name: string;
    path: string;
    value: unknown;
    /** undefined when no `.edit.yml` file describes it */
    field?: Field;
};

export type Site = {
    types: ContentType[];
    items: Item[];
    data: DataFile[];
    problems: Problem[];
};

/**
 * Where the files come from: a folder on disk in the build, the GitHub API in
 * the extension. Paths use `/` and are relative to the root of the repo.
 */
export type Source = {
    paths: string[];
    read: (path: string) => Promise<string>;
};
