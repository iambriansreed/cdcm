import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Build, buildSite } from './build.js';

const TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json',
    '.txt': 'text/plain; charset=utf-8',
    '.xml': 'application/xml',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.avif': 'image/avif',
    '.ico': 'image/x-icon',
    '.pdf': 'application/pdf',
};

const RELOAD = `<script>new EventSource('/__cdcm').onmessage = () => location.reload()</script>`;

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** serve the site from memory, rebuilding when a file changes */
export async function dev(
    root: string,
    port: number,
    theme: string | undefined,
    report: (build: Build) => void
) {
    let build = await buildSite(root, '', theme);
    report(build);
    const browsers = new Set<http.ServerResponse>();

    const server = http.createServer((request, response) => {
        const { pathname } = new URL(request.url ?? '/', 'http://localhost');

        if (pathname === '/__cdcm') {
            response.writeHead(200, { 'content-type': 'text/event-stream' });
            response.write('\n');
            browsers.add(response);
            request.on('close', () => browsers.delete(response));
            return;
        }

        const html = (status: number, text: string) => {
            response.writeHead(status, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' });
            response.end(text + RELOAD);
        };

        const errors = build.problems.filter(({ level }) => level === 'error');
        if (errors.length) {
            const list = errors.map(({ path, field, message }) =>
                `<li><b>${escape(path)}</b>: ${field ? `<code>${escape(field)}</code> ` : ''}${escape(message)}</li>`
            );
            return html(500, `<meta charset="utf-8"><h1>Fix these to see the site</h1><ul>${list.join('')}</ul>`);
        }

        let name: string;
        try {
            name = decodeURIComponent(pathname).slice(1);
        } catch {
            return html(400, 'Bad address');
        }
        const file = [name, path.posix.join(name, 'index.html')].find((name) => build.outputs.has(name));
        const output = build.outputs.get(file ?? '404.html');
        const status = file ? 200 : 404;
        if (!output) return html(404, '<h1>Not found</h1>');
        if ('text' in output) return html(status, output.text);

        const stream = fs.createReadStream(output.copy);
        stream.on('error', () => response.writeHead(404).end());
        stream.on('open', () => {
            const type = TYPES[path.extname(output.copy).toLowerCase()] ?? 'application/octet-stream';
            response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
            stream.pipe(response);
        });
    });

    let timer: NodeJS.Timeout | undefined;
    const onChange = (_: string, name: string | null) => {
        if (name && /^(\.git|node_modules|_site)([\\/]|$)/.test(name)) return;
        clearTimeout(timer);
        timer = setTimeout(async () => {
            try {
                build = await buildSite(root, '', theme);
            } catch (error) {
                // a file can vanish half way through a save: the next change tries again
                return console.error((error as Error).message);
            }
            report(build);
            for (const browser of browsers) browser.write('data: reload\n\n');
        }, 100);
    };
    const watchers = [root, ...(theme ? [theme] : [])].map((folder) =>
        fs.watch(folder, { recursive: true }, onChange)
    );

    // only this computer can reach it
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject).listen(port, 'localhost', resolve);
    });
    server.on('close', () => watchers.forEach((watcher) => watcher.close()));
    return server;
}
