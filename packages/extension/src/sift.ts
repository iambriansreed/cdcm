// Finding things in a list, and words in things.
import type { Field, Item, Site } from '@iambriansreed/cdcm-core';
import { labelOf, nameOf } from './model.ts';
import { isBlank, type Values } from './write.ts';

const asList = (value: unknown) => [value].flat().filter((entry) => !isBlank(entry));

export type Filter = { key: string; group: string; label: string; count: number; fits: (item: Item) => boolean };

/** the ways to show part of a list. Only those that make a difference */
export function filtersOf(site: Site, type: string, states: Map<string, string>): Filter[] {
    const items = site.items.filter((item) => item.type === type);
    const { fields } = site.types.find(({ name }) => name === type)!;
    const all: Omit<Filter, 'count'>[] = [{ key: 'changed', group: '', label: 'Not saved yet', fits: (item) => states.has(item.path) }];
    for (const [name, field] of Object.entries(fields)) {
        const group = labelOf(name, field);
        if (field.type === 'reference' || field.type === 'select') {
            const values = [...new Set(items.flatMap((item) => asList(item.values[name])))].map(String);
            const label = (value: string) => {
                const other = field.type === 'reference' && site.items.find((item) => item.type === field.to && (item.id === value || item.values.slug === value));
                return other ? nameOf(other) : value;
            };
            const choices = values.map((value) => ({ key: `${name}=${value}`, group, label: label(value), fits: (item: Item) => asList(item.values[name]).map(String).includes(value) }));
            all.push(...choices.sort((a, b) => a.label.localeCompare(b.label)));
        }
        if (field.type === 'boolean') {
            all.push({ key: `${name}=yes`, group, label: 'Yes', fits: (item) => item.values[name] === true });
            all.push({ key: `${name}=no`, group, label: 'No', fits: (item) => item.values[name] !== true });
        } else if (name !== 'slug') all.push({ key: `${name}=`, group: 'Missing', label: group, fits: (item) => Boolean(item.fields[name]) && isBlank(item.values[name]) });
    }
    return all
        .map((filter) => ({ ...filter, count: items.filter(filter.fits).length }))
        .filter(({ key, count }) => count > 0 && (count < items.length || key === 'changed'));
}

const WORDS = ['text', 'textarea', 'wysiwyg'];

/** an item's values with some words replaced, in the boxes that hold text. An address or a choice isn't text */
export function replaceIn(item: Item, find: string, replacement: string): { values: Values; count: number } {
    let count = 0;
    const inside = (value: unknown, field: Field | undefined): unknown => {
        if (!field) return value;
        if (Array.isArray(value)) return value.map((entry) => inside(entry, field));
        if (typeof value === 'string' && WORDS.includes(field.type)) {
            const parts = value.split(find);
            count += parts.length - 1;
            return parts.join(replacement);
        }
        return field.fields && value && typeof value === 'object' ? group(value as Values, field.fields) : value;
    };
    const group = (values: Values, fields: Record<string, Field>) =>
        Object.fromEntries(Object.entries(values).map(([name, value]) => [name, name === 'slug' ? value : inside(value, fields[name])]));
    const values = find ? group(item.values as Values, item.fields) : (item.values as Values);
    return { values, count };
}

export const groupsOf = (filters: Filter[]) => [...new Set(filters.map(({ group }) => group))].map((group) => ({ group, filters: filters.filter((filter) => filter.group === group) }));
