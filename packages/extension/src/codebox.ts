// The code editor. It's big, so it's only loaded for the few who open it.
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { liquid } from '@codemirror/lang-liquid';
import { bracketMatching, HighlightStyle, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { drawSelection, EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import { tags } from '@lezer/highlight';

export type CodeBox = { insert: (text: string) => void; destroy: () => void };

const colors = HighlightStyle.define([
    { tag: [tags.tagName, tags.keyword, tags.controlKeyword, tags.operatorKeyword], color: 'var(--code-tag)' },
    { tag: [tags.attributeName, tags.propertyName], color: 'var(--code-name)' },
    { tag: [tags.string, tags.attributeValue, tags.number, tags.color, tags.unit], color: 'var(--code-value)' },
    { tag: [tags.comment, tags.angleBracket], color: 'var(--muted)' },
    { tag: [tags.brace, tags.processingInstruction, tags.variableName, tags.function(tags.variableName)], color: 'var(--ins)', fontWeight: '600' },
]);

export function codeBox(parent: HTMLElement, text: string, { isCss, label, onChange }: { isCss: boolean; label: string; onChange: (text: string) => void }): CodeBox {
    const view = new EditorView({
        parent,
        state: EditorState.create({
            doc: text,
            extensions: [
                lineNumbers(), history(), drawSelection(), indentOnInput(), bracketMatching(), highlightActiveLine(),
                indentUnit.of(text.match(/\n([ \t]+)\S/)?.[1] ?? '    '),
                keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
                isCss ? css() : liquid({ base: html() }),
                syntaxHighlighting(colors),
                EditorView.lineWrapping,
                EditorView.contentAttributes.of({ 'aria-label': label }),
                EditorView.updateListener.of((update) => {
                    if (update.docChanged) onChange(update.state.sliceDoc());
                }),
            ],
        }),
    });
    return {
        insert(text) {
            view.dispatch(view.state.replaceSelection(text), { scrollIntoView: true });
            view.focus();
        },
        destroy: () => view.destroy(),
    };
}
