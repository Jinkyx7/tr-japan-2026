import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { siteConfig, supabaseModule } from './site-config.mjs';

const root = resolve(process.argv[2] || '.');
const development = !process.argv[2];
const port = Number(process.env.PORT || 5174);
const generated = development ? new Map([
  ['/site-config.js', siteConfig({ localPreview: true })],
  ['/vendor/supabase.js', await supabaseModule()],
]) : new Map();
const appFiles = new Set([
  '/index.html', '/app.js', '/data.js', '/itinerary.js', '/editor.js', '/styles.css', '/pwa.js',
  '/site-config.js', '/vendor/supabase.js', '/manifest.webmanifest', '/sw.js',
  '/apple-touch-icon.png', '/apple-touch-icon-precomposed.png', '/apple-touch-icon-180x180.png',
  '/apple-touch-icon-180x180-precomposed.png',
]);
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
createServer(async (request, response) => {
  try {
    const requestPath = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const pathname = requestPath === '/' ? '/index.html' : requestPath;
    const type = types[extname(pathname)];
    if (!appFiles.has(pathname) && (!pathname.startsWith('/assets/') || !type || pathname.split('/').some(part => part.startsWith('.')))) {
      response.writeHead(404).end('Not found');
      return;
    }
    if (generated.has(pathname)) {
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
      response.end(generated.get(pathname));
      return;
    }
    const file = resolve(root, `.${pathname}`);
    if (!file.startsWith(root + sep)) { response.writeHead(403).end('Forbidden'); return; }
    if (!(await stat(file)).isFile()) { response.writeHead(404).end('Not found'); return; }
    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    response.end(await readFile(file));
  } catch {
    response.writeHead(404).end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`Local: http://localhost:${port}`));
