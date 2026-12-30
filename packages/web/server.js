// Serves the editor, and passes its sign-in on to GitHub, because GitHub
// doesn't let websites read those two answers. It keeps and logs nothing.
// Everything else goes from the browser straight to GitHub.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const FOLDER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const SIGN_IN = ['/login/device/code', '/login/oauth/access_token'];
/** the CDCM app on GitHub, so nobody uses this for another one */
const CLIENT_ID = 'Ov23linpY8Sk5vLJgkos';

const HEADERS = {
    // the same as the extension's. The preview shows somebody's website, so styles and pictures come from anywhere, and scripts from nowhere else
    'content-security-policy':
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https:; font-src 'self' https: data: blob:; media-src https: blob:; img-src 'self' https: data: blob:; connect-src 'self' https://api.github.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cache-control': 'no-cache',
};

async function read(request) {
    let text = '';
    for await (const part of request) if ((text += part).length > 4000) throw new Error('too long');
    return JSON.parse(text);
}

export function createServer({ gitHub = 'https://github.com' } = {}) {
    // only what the build made, so an address can't lead anywhere else
    const files = new Map(fs.readdirSync(FOLDER).map((name) => [`/${name}`, fs.readFileSync(path.join(FOLDER, name))]));
    files.set('/', files.get('/editor.html'));

    return http.createServer(async (request, response) => {
        const answer = (status, type, body) => response.writeHead(status, { ...HEADERS, 'content-type': type }).end(body);
        const { pathname } = new URL(request.url, 'http://localhost');

        if (SIGN_IN.includes(pathname)) {
            const refuse = (status, error) => answer(status, 'application/json', JSON.stringify({ error }));
            if (request.method !== 'POST') return refuse(405, 'method');
            // from this website's own pages only
            const { origin, host } = request.headers;
            if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) return refuse(403, 'origin');
            let body;
            try {
                body = await read(request);
            } catch {
                return refuse(400, 'body');
            }
            if (body?.client_id !== CLIENT_ID) return refuse(400, 'client_id');
            try {
                const found = await fetch(gitHub + pathname, {
                    method: 'POST',
                    headers: { accept: 'application/json', 'content-type': 'application/json' },
                    body: JSON.stringify(body),
                    signal: AbortSignal.timeout(15_000),
                });
                return answer(found.status, 'application/json', await found.text());
            } catch {
                return refuse(502, 'github');
            }
        }

        const file = files.get(pathname);
        if (!file || !['GET', 'HEAD'].includes(request.method)) return answer(404, TYPES['.txt'], 'Not found');
        return answer(200, TYPES[path.extname(pathname) || '.html'], request.method === 'HEAD' ? undefined : file);
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
    const port = Number(process.env.PORT ?? 4100);
    // on this computer nobody else can reach it. A host says where to listen
    createServer().listen(port, process.env.HOST ?? 'localhost', () => console.log(`The editor: http://localhost:${port}  (stop with Ctrl+C)`));
}
