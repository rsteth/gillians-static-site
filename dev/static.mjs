// Serves dist/ the way GitHub Pages does: /2025 -> 2025.html, /admin/ -> admin/index.html, else 404.html.
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', webp: 'image/webp', woff2: 'font/woff2', svg: 'image/svg+xml', xml: 'application/xml', txt: 'text/plain; charset=utf-8', jpg: 'image/jpeg', png: 'image/png' };
export async function serveStatic(root, pathname) {
  let p;
  try { p = path.normalize(decodeURIComponent(pathname)); } catch { p = '/'; }
  const file = path.join(root, p), isFile = f => stat(f).then(s => s.isFile(), () => false);
  if (!file.startsWith(root)) return { status: 404, type: 'text/plain', body: 'Not found' };
  if (!p.endsWith('/') && await stat(file).then(s => s.isDirectory(), () => false) && await isFile(path.join(file, 'index.html')) && !await isFile(file + '.html')) return { status: 301, location: pathname + '/' };
  for (const f of p.endsWith('/') ? [path.join(file, 'index.html')] : [file, file + '.html'])
    if (await isFile(f)) return { status: 200, type: TYPES[f.split('.').pop()] || 'application/octet-stream', body: await readFile(f) };
  return { status: 404, type: TYPES.html, body: await readFile(path.join(root, '404.html')).catch(() => 'Not found') };
}
