// The bubble at the extension's icon. On a CDCM website it opens the editor.
// Anywhere else it stays on the page and says why there's nothing to edit.
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { isSignedIn } from './auth.ts';
import { isTemplate, isWebsite, placeOf } from './place.ts';
import { NEW, openEditor } from './tabs.ts';

type Answer = 'looking' | 'elsewhere' | 'other repo' | 'no answer';

async function look(): Promise<Answer | undefined> {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    // Chrome gives the address of GitHub's pages only
    const place = tab?.url ? placeOf(new URL(tab.url)) : undefined;
    if (!place) return 'elsewhere';
    const found = await isWebsite(place);
    if (found === undefined) return 'no answer';
    if (!found) return 'other repo';
    // connecting starts in the tooltip on the page. A page from before the extension was added has none
    const isAsked = !(await isSignedIn()) && (await chrome.tabs.sendMessage(tab!.id!, 'open').then(() => true, () => false));
    if (!isAsked) await openEditor(isTemplate(place) ? NEW : place);
    window.close();
}

const WORDS = {
    elsewhere: ["Nothing to edit here", "The editor works on GitHub, in the repo of a website made with CDCM."],
    'other repo': ["This repo isn't supported", "The editor only works on websites made with CDCM, and this repo doesn't hold one."],
    'no answer': ["GitHub didn't answer", "Wait a moment, then press the icon again."],
};

function Popup() {
    const [answer, setAnswer] = useState<Answer>('looking');
    useEffect(() => void look().then((answer) => answer && setAnswer(answer), () => setAnswer('no answer')), []);
    if (answer === 'looking') return <main class="tooltip"><p class="only" role="status">Looking for a website</p></main>;
    const [title, text] = WORDS[answer];
    return (
        <main class="tooltip">
            <h1>{title}</h1>
            <p>{text}</p>
            {answer !== 'no answer' && (
                <>
                    <button type="button" class="primary" onClick={() => void openEditor(NEW).then(() => window.close())}>Make a new website</button>
                    <p class="only after">
                        <a href="https://github.com/iambriansreed/cdcm-demo" target="_blank" rel="noopener">Try the editor on the demo</a>
                    </p>
                </>
            )}
        </main>
    );
}

render(<Popup />, document.getElementById('app')!);
