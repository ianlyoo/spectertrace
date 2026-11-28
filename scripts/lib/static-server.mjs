// A small static file server for local checks. It serves folders under path prefixes, as GitHub Pages does,
// binds only when the caller listens, reads nothing outside the mounted folders, and answers GET and HEAD only.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

/**
 * @param {{ prefix: string, dir: string }[]} mounts  each prefix starts and ends with "/"
 * @param {{ notFound?: string }} [options]  a file whose content is sent with status 404 for a missing path
 */
export function createStaticServer(mounts, options = {}) {
  const roots = mounts.map((m) => ({ prefix: m.prefix, dir: resolve(m.dir) }));
  // The longest prefix wins, so a mount under another mount takes its own files.
  roots.sort((a, b) => b.prefix.length - a.prefix.length);

  return createServer(async (request, response) => {
    const send = (status, body, type = 'text/plain; charset=utf-8') => {
      response.writeHead(status, { 'content-type': type });
      response.end(request.method === 'HEAD' ? '' : body);
    };
    const missing = async () => {
      if (options.notFound) {
        try {
          return send(404, await readFile(options.notFound), TYPES['.html']);
        } catch {
          /* fall through to the plain answer */
        }
      }
      return send(404, 'not found');
    };
    try {
      if (request.method !== 'GET' && request.method !== 'HEAD') return send(405, 'method not allowed');
      const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
      const mount = roots.find((m) => pathname.startsWith(m.prefix));
      if (!mount) return await missing();
      const relative = decodeURIComponent(pathname.slice(mount.prefix.length)) || 'index.html';
      const file = normalize(join(mount.dir, relative.endsWith('/') ? `${relative}index.html` : relative));
      if (file !== mount.dir && !file.startsWith(mount.dir + sep)) return send(403, 'forbidden');
      let body;
      try {
        body = await readFile(file);
      } catch {
        return await missing();
      }
      return send(200, body, TYPES[extname(file)] ?? 'application/octet-stream');
    } catch {
      return send(400, 'bad request');
    }
  });
}

/** Listens on a free port of 127.0.0.1 and returns the server and its origin. */
export function listen(server) {
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => done({ server, origin: `http://127.0.0.1:${server.address().port}` }));
  });
}
