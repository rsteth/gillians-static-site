// One-way import: gilliannhaigh.com (Squarespace 7.0) -> content/ + media/.
//
//   npm run import              re-import everything (overwrites content/ — see README)
//   npm run import -- --dry     report only, write nothing
//
// Squarespace serves structured data for any page at ?format=json, so galleries come from
// there directly and page layouts are parsed out of `mainContent`.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as cheerio from 'cheerio';
import sharp from 'sharp';

const ORIGIN = 'https://gilliannhaigh.com';
const ROOT = path.resolve(import.meta.dirname, '..');
const DRY = process.argv.includes('--dry');

// Friendly file names; the public URLs stay exactly as they are on the live site.
const IDS = {
  '/new-gallery-2': '2026-thesis-exhibition',
  '/2025': 'work-2025', '/2023/24': 'work-2023-24', '/2022/23': 'work-2022',
  '/new-gallery-1': 'work-2021', '/2020-21': 'work-2020',
  '/2023-monica-reyes-gallery': '2023-monica-reyes-gallery', '/new-page-3': '2022-banff-centre',
  '/2022-inout': '2022-in-out', '/2021-headline-gallery-1': '2021-headline-gallery',
  '/enough-choice-makes-a-steady-midnight': '2021-port-moody',
  '/2021-irsss-art-sale-fundraiser': '2021-irsss-fundraiser',
  '/temporary-collective-2019-1': 'temporary-collective', '/new-page-1': 'writing',
  '/contact': 'contact', '/portfolio': 'portfolio',
};

const get = async (url, as = 'text') => {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: { accept: as === 'buffer' ? 'image/jpeg,image/png' : '*/*' } });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return as === 'buffer' ? Buffer.from(await r.arrayBuffer()) : r[as]();
    } catch (e) { if (i >= 3) throw e; await new Promise(r => setTimeout(r, 800 * 2 ** i)); }
  }
};

// ---------- images ----------
const assets = new Map(); // source url -> {file, w, h}
const taken = new Set();
function asset(url, dir) {
  const src = url.split('?')[0];
  if (assets.has(src)) return assets.get(src);
  let name = decodeURIComponent(src.split('/').pop().replace(/\+/g, ' ')).replace(/\.[a-z]+$/i, '')
    .normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70) || 'image';
  let base = `media/${dir}/${name}`, n = 1;
  while (taken.has(base)) base = `media/${dir}/${name}-${++n}`;
  taken.add(base);
  const a = { src, base };
  assets.set(src, a);
  return a;
}
async function download(a) {
  const buf = await get(`${a.src}?format=2500w`, 'buffer');
  const m = await sharp(buf).metadata();
  a.w = m.width; a.h = m.height;
  // Files are kept byte-for-byte as served, except: PNGs of photographs, and anything over 2 MB,
  // which are re-encoded at a visually lossless setting so the repository stays a sane size.
  let out = buf, ext = m.format === 'jpeg' ? 'jpg' : m.format;
  if (m.format === 'png') {
    const opaque = !m.hasAlpha || (await sharp(buf).stats()).isOpaque;
    [out, ext] = opaque ? [await sharp(buf).jpeg({ quality: 92, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer(), 'jpg']
      : [await sharp(buf).webp({ quality: 94, alphaQuality: 100, smartSubsample: true }).toBuffer(), 'webp'];
    if (out.length > buf.length) [out, ext] = [buf, 'png'];
  } else if (buf.length > 2e6) {
    const re = await sharp(buf).jpeg({ quality: 92, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer();
    if (re.length < buf.length * 0.85) out = re;
  }
  a.file = `${a.base}.${ext}`;
  if (DRY) return;
  await mkdir(path.dirname(path.join(ROOT, a.file)), { recursive: true });
  await writeFile(path.join(ROOT, a.file), out);
}

// ---------- text ----------
const KEEP = { p: 1, br: 1, h1: 1, h2: 1, h3: 1, h4: 1, strong: 1, em: 1, u: 1, a: 1, ul: 1, ol: 1, li: 1, blockquote: 1 };
function cleanHtml(html) {
  const $ = cheerio.load(`<main>${html}</main>`, null, false);
  $('script,style').remove();
  $('main *').each((_, el) => {
    const e = $(el), style = e.attr('style') || '';
    if (el.name === 'span' && /underline/.test(style)) el.name = 'u';
    if (el.name === 'b') el.name = 'strong';
    if (el.name === 'i') el.name = 'em';
    if (!KEEP[el.name]) { e.replaceWith(e.contents()); return; }
    const align = /text-align:\s*(center|right)/.exec(style)?.[1], href = e.attr('href');
    el.attribs = {};
    if (align) e.attr('style', `text-align:${align}`);
    if (el.name === 'a' && href) {
      e.attr('href', href.replace(ORIGIN, ''));
      if (/^https?:/.test(href) && !href.startsWith(ORIGIN)) e.attr('target', '_blank');
    }
  });
  return $('main').html().replace(/&nbsp;/g, '\u00a0').trim();
}

// ---------- blocks ----------
const num = v => Math.round(parseFloat(v) * 1000) / 1000;
function parseBlock($, el, dir) {
  const b = $(el), cls = b.attr('class');
  const out = parseInner($, b, cls, dir);
  if (out && /\bfloat-(left|right)\b/.test(cls)) {
    out.float = /float-(left|right)/.exec(cls)[1];
    out.span = +(/span-(\d+)/.exec(cls)?.[1] || 6);
  }
  return out;
}
function parseInner($, b, cls, dir) {
  if (cls.includes('sqs-block-html')) return { type: 'text', html: cleanHtml(b.find('[data-sqsp-text-block-content]').html() || '') };
  if (cls.includes('sqs-block-horizontalrule')) return { type: 'rule' };
  if (cls.includes('sqs-block-spacer')) {
    const ar = b.attr('data-aspect-ratio');
    return ar ? { type: 'spacer', ratio: num(ar) } : { type: 'spacer', size: +(/vsize-(\d+)/.exec(cls)?.[1] || 1) };
  }
  if (cls.includes('sqs-block-button')) {
    const a = b.find('a'), c = b.find('.sqs-block-button-container').attr('class');
    return { type: 'button', label: a.text().trim(), href: a.attr('href'),
      size: b.find('[data-button-size]').attr('data-button-size') || 'medium',
      align: /container--(left|center|right)/.exec(c)?.[1] || 'left',
      ...(a.attr('target') === '_blank' && { newTab: true }) };
  }
  if (cls.includes('sqs-block-embed')) {
    const raw = b.find('[data-html]').attr('data-html') || b.find('.sqs-embed-container').html();
    const f = cheerio.load(raw)('iframe').first();
    return { type: 'embed', src: f.attr('src'), w: +f.attr('width') || 853, h: +f.attr('height') || 480 };
  }
  if (cls.includes('sqs-block-form')) {
    const f = JSON.parse(b.find('script.sqs-form-block-context').text());
    return { type: 'form', submit: f.formSubmitButtonText, thanks: cheerio.load(f.formSubmissionMessage.html).text(),
      fields: f.formFields.map(x => ({ type: x.type, label: x.title, required: !!x.required })) };
  }
  if (cls.includes('sqs-block-gallery')) {
    const o = JSON.parse(b.attr('data-block-json'));
    return { type: 'gallery', columns: o['thumbnails-per-row'], fit: b.find('.content-fill').length ? 'fill' : 'fit',
      lightbox: !!o.lightbox, items: b.find('.slide').toArray().map(s => imgOf($, $(s).find('img.thumb-image'), dir)) };
  }
  if (cls.includes('sqs-block-image')) {
    const i = b.find('img[data-src]').first();
    if (!i.length) return null;
    const img = { type: 'image', ...imgOf($, i, dir) };
    const pad = parseFloat(/padding-bottom:\s*([\d.]+)%/.exec(b.find('.sqs-image-shape-container-element').attr('style') || '')?.[1]);
    const [w, h] = (i.attr('data-image-dimensions') || '1x1').split('x').map(Number);
    if (pad && Math.abs(pad - (h / w) * 100) > 0.4) img.ratio = num(pad);       // cropped on the page
    const link = b.find('a.sqs-block-image-link').attr('href');
    if (link) img.link = link;
    const cap = cleanHtml(b.find('.image-caption').html() || '');
    if (cap) img.caption = cap;
    return img;
  }
  console.warn('  ! unhandled block', cls);
  return null;
}
function imgOf($, i, dir) {
  const [x, y] = (i.attr('data-image-focal-point') || '0.5,0.5').split(',').map(num);
  const alt = i.attr('alt') || '';
  return { $a: asset(i.attr('data-src'), dir), ...(alt && !/\.(jpe?g|png|webp)$/i.test(alt) && { alt }),
    ...((x !== 0.5 || y !== 0.5) && { focus: [x, y] }) };
}
function parseRows($, scope, dir) {
  return $(scope).children('.sqs-row').toArray().map(r => ({
    cols: $(r).children('.col').toArray().map(c => ({
      span: +(/span-(\d+)/.exec($(c).attr('class'))?.[1] || 12),
      blocks: $(c).children().toArray().flatMap(k => {
        const cl = $(k).attr('class') || '';
        if (cl.includes('sqs-row')) return [{ type: 'columns', cols: parseRows($, $('<div>').append($(k).clone()), dir)[0].cols }];
        return cl.includes('sqs-block') ? [parseBlock($, k, dir)].filter(Boolean) : [];
      }),
    })).filter(c => c.blocks.length),
  })).filter(r => r.cols.length);
}

// ---------- pages ----------
async function page(url) {
  const id = IDS[url];
  const d = await get(`${ORIGIN}${url}?format=json`, 'json'), c = d.collection;
  const base = { id, path: url, title: c.title, navLabel: c.navigationTitle || c.title };
  if (c.typeName === 'gallery') {
    return { ...base, type: 'gallery', items: d.items.map(i => ({
      id: i.urlId, $a: asset(i.assetUrl, id), title: (i.title || '').trim(), caption: cleanHtml(i.body || ''),
      ...((i.mediaFocalPoint && (i.mediaFocalPoint.x !== .5 || i.mediaFocalPoint.y !== .5)) && { focus: [num(i.mediaFocalPoint.x), num(i.mediaFocalPoint.y)] }),
    })) };
  }
  const $ = cheerio.load(d.mainContent);
  return { ...base, type: 'page', rows: parseRows($, $('.sqs-layout').first(), id) };
}

const pool = async (items, n, fn) => { const q = [...items]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); })); };
const resolve = o => {
  if (Array.isArray(o)) return o.map(resolve);
  if (!o || typeof o !== 'object') return o;
  const { $a, ...rest } = o, r = {};
  for (const [k, v] of Object.entries(rest)) { if (k === 'type' || k === 'id') r[k] = v; }
  if ($a) Object.assign(r, { src: $a.file, w: $a.w, h: $a.h });
  for (const [k, v] of Object.entries(rest)) r[k] = resolve(v);
  return r;
};

const home = cheerio.load(await get(ORIGIN + '/'));
const toId = h => IDS[h === '/' ? '/new-gallery-2' : h];
const navOf = sel => home(`${sel} > ul > li`).toArray().map(li => {
  const e = home(li), kids = e.find('.subnav a').toArray().map(a => toId(home(a).attr('href')));
  return kids.length ? { label: e.children('a').text().trim(), pages: kids } : { page: toId(e.children('a').attr('href')) };
});
const nav = navOf('#mainNavigation'), navSecondary = navOf('#secondaryNavigation');
['/painting', '/exhibitions', '/other-projects'].forEach((p, i) => { if (nav[i]) nav[i].path = p; }); // folder URLs on the live site

const pages = [];
await pool(Object.keys(IDS), 5, async u => { pages.push(await page(u)); });
await pool(assets.values(), 8, download);

if (!DRY) {
  await mkdir(path.join(ROOT, 'content/pages'), { recursive: true });
  for (const p of pages) await writeFile(path.join(ROOT, `content/pages/${p.id}.json`), JSON.stringify(resolve(p), null, 2) + '\n');
  await writeFile(path.join(ROOT, 'content/site.json'), JSON.stringify({
    title: home('.site-title a').text().trim(), url: ORIGIN, home: toId('/'), nav, navSecondary,
  }, null, 2) + '\n');
}
console.log(`${pages.length} pages, ${assets.size} images`);
for (const p of pages.sort((a, b) => a.id < b.id ? -1 : 1)) console.log(' ', p.id, p.type, p.items ? `${p.items.length} items` : `${p.rows.length} rows`);
