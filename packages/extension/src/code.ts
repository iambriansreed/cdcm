// On the page where GitHub asks for the sign-in code: a bubble with the code,
// next to the boxes it goes in. Only shows while the editor waits for it.

const FIELDS = 'input.js-user-code-field, input[name^="user-code"], input[name="user_code"]';

export async function showCode() {
    const answer: { user: string } | undefined = await chrome.runtime.sendMessage('code').catch(() => undefined);
    const fields = [...document.querySelectorAll<HTMLInputElement>(FIELDS)].filter((field) => field.offsetWidth);
    if (!answer?.user || !fields.length) return;

    const bubble = document.createElement('div');
    const root = bubble.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>
        :host { position: absolute; z-index: 99; color-scheme: light dark; }
        div { position: relative; width: 236px; box-sizing: border-box; padding: 16px 18px 18px; border-radius: 10px;
            background: light-dark(#fff, #161b21); color: light-dark(#14181f, #e9edf1);
            border: 1px solid light-dark(#7d8692, #6d7783); box-shadow: 0 8px 28px rgb(0 0 0 / .3);
            font: 14px/1.45 -apple-system, 'Segoe UI', system-ui, sans-serif; }
        div::before { content: ''; position: absolute; width: 12px; height: 12px; background: inherit; rotate: 45deg;
            border: solid light-dark(#7d8692, #6d7783); }
        .beside::before { left: -7px; top: calc(50% - 6px); border-width: 0 0 1px 1px; }
        .below::before { top: -7px; left: calc(50% - 6px); border-width: 1px 0 0 1px; }
        p { margin: 0; }
        .code { font: 700 25px/1.2 ui-monospace, 'SF Mono', Menlo, Consolas, monospace; letter-spacing: .04em; margin: 6px 0 12px; user-select: all; }
        button { font: 600 15px/1 inherit; font-family: inherit; width: 100%; color: light-dark(#fff, #0f1317); background: light-dark(#0b6b2d, #7ee29a);
            border: 0; border-radius: 6px; padding: 12px; cursor: pointer; }
        button:hover { background: light-dark(#095724, #9aebb0); }
        button:focus-visible { outline: 3px solid light-dark(#0b6b2d, #7ee29a); outline-offset: 2px; }
        .next { margin-top: 10px; }
        .next:empty { display: none; }
    </style><div><p>Your code from CDCM</p><p class="code"></p><button type="button">Copy code</button><p class="next" role="status"></p></div>`;
    const card = root.querySelector('div')!;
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

    const place = () => {
        const first = fields[0]!.getBoundingClientRect();
        const last = fields.at(-1)!.getBoundingClientRect();
        const { offsetWidth: width, offsetHeight: height } = card;
        const form = (fields[0]!.form ?? fields[0]!).getBoundingClientRect();
        const right = Math.max(last.right + 48, form.right + 16);
        const beside = right + width + 8 < innerWidth;
        card.className = beside ? 'beside' : 'below';
        // never over GitHub's own words about the code
        const under = form.bottom + 36;
        const left = beside ? right : Math.max(8, (first.left + last.right - width) / 2);
        const top = beside ? first.top + first.height / 2 - height / 2 : under;
        Object.assign(bubble.style, { left: `${left + scrollX}px`, top: `${top + scrollY}px` });
    };
    document.documentElement.append(bubble);
    place();
    new ResizeObserver(place).observe(card);
    window.addEventListener('resize', place);
}
