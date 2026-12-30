// On the page where GitHub asks for the sign-in code: a bubble with the code,
// next to the boxes it goes in. Only shows while the editor waits for it.

import { showBubble } from './bubble.ts';

const FIELDS = 'input.js-user-code-field, input[name^="user-code"], input[name="user_code"]';

export async function showCode() {
    const answer: { user: string } | undefined = await chrome.runtime.sendMessage('code').catch(() => undefined);
    const fields = [...document.querySelectorAll<HTMLInputElement>(FIELDS)].filter((field) => field.offsetWidth);
    if (!answer?.user || !fields.length) return;

    const root = showBubble(
        '<p>Your code from CDCM</p><p class="code"></p><button type="button">Copy code</button><p class="next" role="status"></p>',
        fields as [HTMLInputElement, ...HTMLInputElement[]]
    );
    root.querySelector('.code')!.textContent = answer.user;

    root.querySelector('button')!.addEventListener('click', async () => {
        const next = root.querySelector('.next')!;
        const paste = navigator.platform.startsWith('Mac') ? '⌘V' : 'Ctrl+V';
        try {
            await navigator.clipboard.writeText(answer.user);
            root.querySelector('button')!.textContent = 'Copied';
            next.textContent = `Now press ${paste} to paste it.`;
        } catch {
            next.textContent = "Chrome didn't let it copy. Type the code in the boxes.";
        }
        // pasting in the first box fills all of them
        fields[0]!.focus();
    });
}
