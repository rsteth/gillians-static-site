// Builds the static site into dist/.   BASE_PATH=/repo-name npm run build   for a project page.
import { readFile, writeFile, mkdir, rm, readdir, cp, stat, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';
import { renderPage, redirects, renderRedirect, variants, esc } from './render.mjs';

const CODE = path.resolve(import.meta.dirname, '..');
let ROOT = CODE, OUT = path.join(ROOT, 'dist');                       // content/, media/ and dist/ live here
const CACHE = path.join(CODE, '.cache/images');
export const setRoot = dir => { ROOT = dir; OUT = path.join(dir, 'dist'); };
const json = async (f, dir = ROOT) => JSON.parse(await readFile(path.join(dir, f), 'utf8'));
const put = async (f, data) => { const p = path.join(OUT, f); await mkdir(path.dirname(p), { recursive: true }); await writeFile(p, data); };

export async function loadContent() {
  const site = await json('content/site.json'), pages = new Map();
  for (const f of (await readdir(path.join(ROOT, 'content/pages'))).filter(f => f.endsWith('.json')).sort()) {
    const p = await json(`content/pages/${f}`);
    if (p.id !== f.slice(0, -5)) throw new Error(`${f}: id "${p.id}" does not match the file name`);
    if (!/^(\/[a-z0-9][a-z0-9._-]*)+$/i.test(p.path)) throw new Error(`${f}: bad path "${p.path}"`);
    pages.set(p.id, p);
  }
  const seen = new Map();
  for (const p of pages.values()) { if (/^\/(admin|assets|media)(\/|$)/.test(p.path)) throw new Error(`${p.id}: the address ${p.path} is reserved`); if (seen.has(p.path)) throw new Error(`${p.id} and ${seen.get(p.path)} share the address ${p.path}`); seen.set(p.path, p.id); }
  if (!pages.has(site.home)) throw new Error(`home page "${site.home}" does not exist`);
  return { site, pages };
}

const mediaFile = (src, w) => src.replace(/\.[^.]+$/, `-${w}.webp`);

export async function build({ base = '', images = true, dev, log = console.log } = {}) {
  base = base.replace(/\/$/, '');
  const { site, pages } = await loadContent(), config = { ...await json('site.config.json', CODE), ...dev };
  for (const f of await readdir(OUT).catch(() => [])) if (!(dev && f === 'media')) await rm(path.join(OUT, f), { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  const stamp = {};
  for (const f of ['site.css', 'site.js']) {
    const data = await readFile(path.join(CODE, 'src/assets', f));
    stamp[f] = createHash('sha1').update(data).digest('hex').slice(0, 8);
    await put(`assets/${f}`, data);
  }
  await cp(path.join(CODE, 'src/assets/fonts'), path.join(OUT, 'assets/fonts'), { recursive: true });

  const used = new Map(); // src -> natural width
  const ctx = { site, pages, config, base,
    image: (src, w) => `${base}/${mediaFile(src, w).split('/').map(encodeURIComponent).join('/')}`,
    asset: f => `${base}/assets/${f}?v=${stamp[f]}` };
  const collect = o => { if (Array.isArray(o)) o.forEach(collect); else if (o && typeof o === 'object') { if (typeof o.src === 'string' && o.src.startsWith('media/')) used.set(o.src, o.w); Object.values(o).forEach(collect); } };

  // Files are written as /2022/23.html so GitHub Pages serves them at the original /2022/23 address.
  for (const p of pages.values()) {
    collect(p);
    const html = renderPage(ctx, p);
    await put(`${p.path.slice(1)}.html`, html);
    if (p.id === site.home) await put('index.html', html);
  }
  for (const [from, to] of redirects(ctx)) if (![...pages.values()].some(p => p.path === from)) await put(`${from.slice(1)}.html`, renderRedirect(ctx, to));

  const listed = [...pages.values()].filter(p => !p.hidden);
  await put('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${listed.map(p => `<url><loc>${esc(site.url + (p.id === site.home ? '/' : p.path))}</loc></url>`).join('\n')}\n</urlset>\n`);
  await put('robots.txt', `User-agent: *\nDisallow: ${base}/admin/\nSitemap: ${site.url}/sitemap.xml\n`);
  await put('.nojekyll', '');
  // Squarespace gave every artwork its own address (/2022/23/<id>); send those to the same slide.
  const map = Object.fromEntries([...pages.values()].map(p => [p.path, p.id === site.home ? '/' : p.path]));
  await put('404.html', `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Page not found — ${esc(site.title)}</title><meta name="robots" content="noindex"><link rel="stylesheet" href="${ctx.asset('site.css')}"><body class="is-404"><p class="logo"><a href="${base}/">${esc(site.title)}</a></p><p>We couldn’t find that page. <a href="${base}/">Go to the home page</a>.</p><script>(()=>{const m=${JSON.stringify(map).replace(/</g, '\\u003c')},b=${JSON.stringify(base)};let p=location.pathname.slice(b.length).replace(/\\/+$/,'');if(m[p]&&location.pathname.endsWith('/'))return location.replace(b+m[p]);const i=p.lastIndexOf('/'),a=p.slice(0,i);if(m[a])location.replace(b+m[a]+'#'+p.slice(i+1))})()</script></body></html>\n`);

  await cp(path.join(CODE, 'admin'), path.join(OUT, 'admin'), { recursive: true }).catch(e => { if (e.code !== 'ENOENT') throw e; });
  if (await stat(path.join(OUT, 'admin')).catch(() => null)) {
    await copyFile(path.join(CODE, 'src/render.mjs'), path.join(OUT, 'admin/render.mjs'));
    await put('admin/config.json', JSON.stringify({ ...config, base, ...(dev && { dev: true }) }));
  }

  if (images) {
    const t = Date.now(), jobs = [...used].flatMap(([src, w]) => [...new Set([...variants(w), 500])].filter(x => x <= Math.max(w, 500)).map(x => [src, x]));
    let made = 0;
    await mkdir(CACHE, { recursive: true });
    const hashes = new Map();
    for (const src of used.keys()) hashes.set(src, createHash('sha1').update(await readFile(path.join(ROOT, src)).catch(() => { throw new Error(`missing image: ${src}`); })).digest('hex').slice(0, 20));
    sharp.concurrency(1);
    await Promise.all(Array.from({ length: os.availableParallelism() }, async () => {
      while (jobs.length) {
        const [src, w] = jobs.pop(), hit = path.join(CACHE, `${hashes.get(src)}-${w}-v1.webp`), out = path.join(OUT, mediaFile(src, w));
        if (!await stat(hit).catch(() => null)) {
          made++;
          await sharp(path.join(ROOT, src)).rotate().resize({ width: w, withoutEnlargement: true }).webp({ quality: w > 1500 ? 82 : 85, smartSubsample: true, effort: 4 }).toFile(hit);
        }
        await mkdir(path.dirname(out), { recursive: true });
        await copyFile(hit, out);
      }
    }));
    log(`images: ${used.size} originals, ${made} new sizes made in ${((Date.now() - t) / 1000).toFixed(1)}s`);
  }
  log(`built ${pages.size} pages to dist/${base ? ` for ${base}` : ''}`);
  return { pages: pages.size, images: used.size };
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) await build({ base: process.env.BASE_PATH || '' });
