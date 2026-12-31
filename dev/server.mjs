// npm run dev — the site at http://localhost:4000 and a working editor at /admin/, with no accounts needed.
// It runs the real editor server code, but reads and writes this folder instead of GitHub and skips Google.
// Listens on this computer only. CONTENT_DIR=… points it at another copy of the project.
import http from 'node:http';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createApp } from '../worker/src/app.js';
import { Conflict } from '../worker/src/github.js';
import { serveStatic } from './static.mjs';
import { build, setRoot } from '../src/build.mjs';

const ROOT = path.resolve(process.env.CONTENT_DIR || path.join(import.meta.dirname, '..')), PORT = +(process.env.PORT || 4000), ORIGIN = `http://localhost:${PORT}`;
setRoot(ROOT);
const blobs = new Map(), past = new Map(), sha = s => createHash('sha1').update(s).digest('hex');
let state = 'live';

async function read() {
  const site = await readFile(path.join(ROOT, 'content/site.json'), 'utf8'), pages = {}, all = [site];
  for (const f of (await readdir(path.join(ROOT, 'content/pages'))).filter(f => f.endsWith('.json')).sort()) { const t = await readFile(path.join(ROOT, 'content/pages', f), 'utf8'), p = JSON.parse(t); pages[p.id] = p; all.push(f, t); }
  return { version: sha(all.join('\0')), commit: sha(all.join('\0')), site: JSON.parse(site), pages };
}
const store = () => ({
  load: async at => past.get(at)?.content || read(),
  history: async () => [...past.values()].reverse().map(({ content, message, date }) => ({ commit: content.commit, message, date })),
  status: async () => state,
  blob: async body => { const b = Buffer.from(JSON.parse(await new Response(body).text()).content, 'base64'), id = sha(b); blobs.set(id, b); return id; },
  publish: async ({ version, files, message }) => {
    const before = await read();
    if (before.version !== version) throw new Conflict();
    if (!past.size) past.set(before.commit, { content: before, message: 'Before this session', date: new Date().toISOString() });
    for (const f of files) {
      const to = path.join(ROOT, f.path);
      if (f.delete) { await rm(to, { force: true }); continue; }
      await mkdir(path.dirname(to), { recursive: true });
      await writeFile(to, f.sha ? blobs.get(f.sha) : f.text);
    }
    const content = await read();
    past.set(content.commit, { content, message, date: new Date().toISOString() });
    state = 'building';
    run().then(() => { state = 'live'; }, e => { console.error(e); state = 'failed'; });
    return { commit: content.commit, version: content.version };
  },
});
const run = () => build({ dev: { apiUrl: `${ORIGIN}/api` } });
const env = { ALLOWED_EMAILS: 'you@localhost', ALLOWED_ORIGINS: ORIGIN, SESSION_SECRET: 'local-development-only-'.repeat(2) };
const app = createApp({ store, verify: async () => ({ email: 'you@localhost', name: '' }), sendMail: async (_, m) => console.log('contact form message:', m) });

await run();
http.createServer(async (q, s) => {
  try {
    const url = new URL(q.url, ORIGIN);
    if (url.pathname.startsWith('/api/')) {
      const chunks = []; for await (const c of q) chunks.push(c);
      const r = await app(new Request(ORIGIN + url.pathname.slice(4) + url.search, { method: q.method, headers: { origin: q.headers.origin || (q.headers['sec-fetch-site'] === 'same-origin' ? ORIGIN : ''), ...(q.headers.authorization && { authorization: q.headers.authorization }), 'content-length': String(q.headers['content-length'] || 0) }, ...(chunks.length && { body: Buffer.concat(chunks) }) }), env);
      s.writeHead(r.status, Object.fromEntries(r.headers)); return s.end(Buffer.from(await r.arrayBuffer()));
    }
    const r = await serveStatic(path.join(ROOT, 'dist'), url.pathname);
    s.writeHead(r.status, r.location ? { location: r.location } : { 'content-type': r.type, 'cache-control': 'no-cache' }); s.end(r.body);
  } catch (e) { console.error(e); s.writeHead(500); s.end('error'); }
}).listen(PORT, '127.0.0.1', () => console.log(`\n  site    ${ORIGIN}/\n  editor  ${ORIGIN}/admin/\n`));
