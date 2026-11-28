// A static server for `dist/` only, for the smoke test. It serves under a sub-path, as GitHub Pages does, binds to
// 127.0.0.1 and reads nothing outside `dist/`. Run: node e2e/serve.mjs [port]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BASE = '/wards/';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const root = resolve(fileURLToPath(new URL('../dist', import.meta.url)));

export function createStaticServer() {
  return createServer(async (request, response) => {
    const send = (status, body, type = 'text/plain; charset=utf-8') => {
      response.writeHead(status, { 'content-type': type });
      response.end(body);
    };
    try {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      if (request.method !== 'GET' && request.method !== 'HEAD') return send(405, 'method not allowed');
      if (!url.pathname.startsWith(BASE)) return send(404, 'not found');
      const relative = decodeURIComponent(url.pathname.slice(BASE.length)) || 'index.html';
      const file = normalize(join(root, relative.endsWith('/') ? `${relative}index.html` : relative));
      if (file !== root && !file.startsWith(root + sep)) return send(403, 'forbidden');
      const body = await readFile(file);
      return send(200, request.method === 'HEAD' ? '' : body, TYPES[extname(file)] ?? 'application/octet-stream');
    } catch {
      return send(404, 'not found');
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2] ?? process.env.PORT ?? 4173);
  createStaticServer().listen(port, '127.0.0.1', () => console.log(`serving dist/ at http://127.0.0.1:${port}${BASE}`));
}
