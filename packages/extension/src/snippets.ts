import type { Field, Fields } from '@iambriansreed/cdcm-core';
import { labelOf } from './model.ts';

/** what to write in a layout to show a box */
export function snippetFor(name: string, field: Field, fieldsOf: (type: string) => Fields, from = 'page'): string {
    const path = `${from}.${name}`;
    const entry = field.type === 'reference' ? `<a href="{{ entry.url }}">{{ entry.${fieldsOf(field.to ?? '').title ? 'title' : 'name'} }}</a>` : field.fields ? Object.keys(field.fields).map((name) => `{{ entry.${name} }}`).join(' ') : '{{ entry }}';
    if (field.type === 'list' || field.multiple) return `{% for entry in ${path} %}${entry}{% endfor %}`;
    const shown =
        field.type === 'image' ? `<img src="{{ ${path} }}" alt="" />`
        : field.type === 'url' ? `<a href="{{ ${path} }}">{{ ${path} }}</a>`
        : field.type === 'email' ? `<a href="mailto:{{ ${path} }}">{{ ${path} }}</a>`
        : field.type === 'date' ? `{{ ${path} | date: '%B %-d, %Y' }}`
        : field.type === 'datetime' ? `{{ ${path} | date: '%B %-d, %Y, %-I:%M %p' }}`
        : field.type === 'reference' ? entry.replaceAll('entry.', `${path}.`)
        : field.type === 'group' ? Object.keys(field.fields ?? {}).map((inner) => `{{ ${path}.${inner} }}`).join(' ')
        : field.type === 'boolean' ? labelOf(name, field)
        : `{{ ${path} }}`;
    return field.required ? shown : `{% if ${path} %}${shown}{% endif %}`;
}
