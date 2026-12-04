import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

/** A running static server: the page address of its base path, and how to stop it. */
export interface StaticServer {
  readonly url: string;
  close(): Promise<void>;
}

/**
 * Serves the files of `dir` under the base path `base` (`/` or a sub path
 * like `/erdmaker/`) on a free port, every answer with
 * `Cache-Control: max-age=600` as GitHub Pages sends (appendix G.2): unlike
 * `vite preview` (`no-cache`), the browser's HTTP cache then keeps what it got.
 */
export async function serveDir(dir: string, base = '/'): Promise<StaticServer> {
  const root = normalize(dir + sep);
  const server = createServer((request, response) => {
    void (async () => {
      response.setHeader('cache-control', 'max-age=600');
      let path: string;
      try {
        path = decodeURIComponent((request.url ?? '/').split('?')[0] ?? '/');
      } catch {
        response.statusCode = 400;
        response.end();
        return;
      }
      if (!path.startsWith(base)) {
        response.statusCode = 404;
        response.end();
        return;
      }
      let relative = path.slice(base.length);
      if (relative === '' || relative.endsWith('/')) relative += 'index.html';
      const file = normalize(join(root, relative));
      if (!file.startsWith(root)) {
        response.statusCode = 403;
        response.end();
        return;
      }
      try {
        const body = await readFile(file);
        response.setHeader(
          'content-type',
          TYPES[extname(file)] ?? 'application/octet-stream',
        );
        response.end(body);
      } catch {
        response.statusCode = 404;
        response.end();
      }
    })();
  });
  await new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve()),
  );
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('The static server has no port');
  }
  return {
    url: `http://localhost:${address.port}${base}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
