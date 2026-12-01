import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import { createDevApiMiddleware, type WebApiBridgeOptions } from './devBridge';

const STATIC_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function isInsideRoot(target: string, root: string): boolean {
  const a = path.resolve(target);
  const b = path.resolve(root);
  if (process.platform === 'win32') {
    const al = a.toLowerCase();
    const bl = b.toLowerCase();
    return al === bl || al.startsWith(bl.endsWith(path.sep) ? bl : bl + path.sep);
  }
  return a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep);
}

async function serveStaticFile(
  res: ServerResponse,
  filePath: string,
  cacheControl: string
): Promise<void> {
  const stat = await fsp.stat(filePath);
  const ext = path.extname(filePath).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', STATIC_MIME[ext] ?? 'application/octet-stream');
  res.setHeader('Content-Length', String(stat.size));
  res.setHeader('Cache-Control', cacheControl);
  fs.createReadStream(filePath).pipe(res);
}

export interface StartWebServerOptions {
  projectRoot: string;
  port?: number;
  host?: string;
}

export function createWebAppServer(
  projectRoot: string,
  options: Omit<WebApiBridgeOptions, 'isProductionServer'> = {}
): http.Server {
  // Load .env without overriding Plesk / OS environment variables
  dotenv.config({ path: path.join(projectRoot, '.env'), override: false });

  const distDir = path.resolve(projectRoot, 'dist');
  const indexHtmlPath = path.join(distDir, 'index.html');
  const apiMiddleware = createDevApiMiddleware(projectRoot, {
    ...options,
    isProductionServer: true,
  });

  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    const reqUrl = req.url ?? '/';

    // 1. Handle /api/* routes
    if (reqUrl.startsWith('/api/')) {
      void apiMiddleware(req, res, () => {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: 'Unknown API endpoint' }));
      });
      return;
    }

    // 2. Serve built SPA static assets from dist/
    void (async () => {
      try {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.statusCode = 405;
          res.end('Method Not Allowed');
          return;
        }

        const parsed = new URL(reqUrl, 'http://localhost');
        let relPath = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
        if (!relPath) relPath = 'index.html';

        const candidate = path.resolve(distDir, relPath);
        if (!isInsideRoot(candidate, distDir)) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }

        try {
          const st = await fsp.stat(candidate);
          if (st.isFile()) {
            const isHashedAsset = relPath.startsWith('assets/');
            await serveStaticFile(
              res,
              candidate,
              isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache'
            );
            return;
          }
        } catch {
          // Fall through to SPA index.html
        }

        if (fs.existsSync(indexHtmlPath)) {
          await serveStaticFile(res, indexHtmlPath, 'no-cache');
          return;
        }

        res.statusCode = 503;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('FORM Studio frontend is not built yet. Run "npm run build:web".');
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end(`Server error: ${(err as Error).message}`);
      }
    })();
  });

  // Allow long uploads & FFmpeg / Gemini requests
  server.requestTimeout = 300_000;
  server.headersTimeout = 60_000;

  return server;
}

export function startWebServer(options: StartWebServerOptions): http.Server {
  const server = createWebAppServer(options.projectRoot);
  const port = options.port ?? (Number(process.env.PORT) || 3000);
  const host = options.host ?? process.env.HOST;

  const onListening = () => {
    const addr = server.address();
    const label = typeof addr === 'string' ? addr : `http://${host || 'localhost'}:${port}`;
    // eslint-disable-next-line no-console
    console.log(`[FORM Studio] Production web server listening on ${label}`);
  };

  if (host) {
    server.listen(port, host, onListening);
  } else {
    // Omitting host works cleanly with Plesk Phusion Passenger & standard Node hosting
    server.listen(port, onListening);
  }

  return server;
}
