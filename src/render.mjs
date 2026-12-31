// Turns content JSON into page HTML. Pure functions, no Node APIs: the build uses it to write the
// site and the admin uses it for its live preview, so a preview is exactly what gets published.

export const WIDTHS = [500, 1000, 1500, 2500];

export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const plain = html => String(html ?? '').replace(/<(br|\/p|\/h\d|\/li)\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/[\s\u00a0]+/g, ' ').trim();

// ctx = { site, pages: Map(id -> page), config, base, image(src, width) -> url, asset(name) -> url }

const pageUrl = (ctx, p) => ctx.base + (p.id === ctx.site.home ? '/' : p.path);
const link = (ctx, href) => /^\/(?!\/)/.test(href || '') ? ctx.base + href : href;
const localLinks = (ctx, html) => ctx.base ? String(html ?? '').replace(/(<a\b[^>]*\bhref=")(\/(?!\/)[^"]*)/g, (_, a, h) => a + ctx.base + h) : String(html ?? '');

export const variants = w => { const v = WIDTHS.filter(x => x < w); return [...v, Math.min(w, WIDTHS.at(-1))]; };

function img(ctx, it, { sizes, alt, eager, cls } = {}) {
  const v = variants(it.w), src = v.find(x => x >= 1000) ?? v.at(-1);
  const style = ` style="aspect-ratio:${it.w}/${it.h}${it.focus ? `;object-position:${it.focus[0] * 100}% ${it.focus[1] * 100}%` : ''}"`;
  return `<img${cls ? ` class="${cls}"` : ''} src="${esc(ctx.image(it.src, src))}" srcset="${esc(v.map(x => `${ctx.image(it.src, x)} ${x}w`).join(', '))}" sizes="${sizes}" width="${it.w}" height="${it.h}" alt="${esc(it.alt || alt || '')}"${eager ? '' : ' loading="lazy"'} decoding="async"${style}>`;
}

// ---------- navigation ----------
function nav(ctx, current) {
  const { site, pages } = ctx;
  const item = (id, cls = '') => {
    const p = pages.get(id);
    if (!p) return '';
    const on = id === current.id;
    return `<li${on ? ' class="on"' : ''}><a href="${esc(pageUrl(ctx, p))}"${on ? ' aria-current="page"' : ''}${cls}>${esc(p.navLabel)}</a></li>`;
  };
  const entry = (n, mobile) => {
    if (n.page) return item(n.page);
    if (n.href) return `<li><a href="${esc(n.href)}" target="_blank" rel="noopener">${esc(n.label)}</a></li>`;
    const on = n.pages.includes(current.id), kids = n.pages.map(id => item(id)).join('');
    return mobile
      ? `<li class="group"><span>${esc(n.label)}</span><ul>${kids}</ul></li>`
      : `<li class="folder${on ? ' on open' : ''}"><button type="button" aria-expanded="${on}">${esc(n.label)}</button><div class="sub"><ul>${kids}</ul></div></li>`;
  };
  const list = (items, cls, mobile) => items.length ? `<ul class="${cls}">${items.map(n => entry(n, mobile)).join('')}</ul>` : '';
  return {
    desktop: list(site.nav, 'main') + list(site.navSecondary, 'second'),
    mobile: list(site.nav, 'main', true) + list(site.navSecondary, 'second', true),
  };
}

// ---------- blocks ----------
const COL = { 12: '928px' };
const blocks = {
  text: (b, ctx) => localLinks(ctx, b.html),
  rule: () => '<hr>',
  spacer: b => `<div class="space" style="${b.ratio ? `padding-top:22.4px;padding-bottom:${b.ratio}%` : `height:${34 * (b.size || 1)}px`}"></div>`,
  button: (b, ctx) => `<p class="btn ${esc(b.align || 'left')} ${esc(b.size || 'medium')}"><a href="${esc(link(ctx, b.href))}"${/^https?:/.test(b.href || '') ? ' target="_blank" rel="noopener"' : ''}>${esc(b.label)}</a></p>`,
  embed: b => /^https:\/\//.test(b.src || '') ? `<div class="embed" style="--w:${+b.w || 853}px;--r:${+b.w || 853}/${+b.h || 480}"><iframe src="${esc(b.src)}" title="${esc(b.title || 'Embedded content')}" loading="lazy" allowfullscreen allow="fullscreen; xr-spatial-tracking; autoplay"></iframe></div>` : '',
  image: (b, ctx, page, span) => {
    if (!b.src) return '';
    const crop = b.ratio ? ` class="crop" style="aspect-ratio:100/${b.ratio}"` : '';
    let pic = `<span${crop}>${img(ctx, b, { sizes: `(max-width:800px) calc(100vw - 40px), ${span === 12 ? COL[12] : Math.round(962 * span / 12 - 34) + 'px'}`, alt: page.title, eager: ctx.first, cls: '' })}</span>`;
    ctx.first = false;
    if (b.link) pic = `<a href="${esc(link(ctx, b.link))}">${pic}</a>`;
    return `<figure style="max-width:${b.w}px">${pic}${b.caption ? `<figcaption>${localLinks(ctx, b.caption)}</figcaption>` : ''}</figure>`;
  },
  gallery: (b, ctx, page) => `<div class="grid ${b.fit === 'fit' ? 'fit' : 'fill'}" style="--n:${+b.columns || 3}">${(b.items || []).map(it => {
    const pic = img(ctx, it, { sizes: `(max-width:800px) 50vw, ${Math.round(948 / (b.columns || 3))}px`, alt: page.title });
    return b.lightbox ? `<a href="${esc(ctx.image(it.src, variants(it.w).at(-1)))}" data-lightbox aria-label="View full size">${pic}</a>` : `<span>${pic}</span>`;
  }).join('')}</div>`,
  form: (b, ctx) => {
    let n = 0;
    const req = f => f.required ? ' <i>(required)</i>' : '';
    const field = f => {
      const id = `f${++n}`, r = f.required ? ' required' : '';
      if (f.type === 'name') return `<fieldset><legend>${esc(f.label)}</legend><div class="two"><label>First Name${req(f)}<input name="fname" autocomplete="given-name"${r}></label><label>Last Name${req(f)}<input name="lname" autocomplete="family-name"${r}></label></div></fieldset>`;
      const name = f.type === 'email' ? 'email' : esc(f.label.toLowerCase());
      return `<div class="field"><label for="${id}">${esc(f.label)}${req(f)}</label>${f.type === 'textarea'
        ? `<textarea id="${id}" name="${name}"${r}></textarea>`
        : `<input id="${id}" name="${name}" type="${f.type === 'email' ? 'email' : 'text'}"${f.type === 'email' ? ' autocomplete="email"' : ''}${r}>`}</div>`;
    };
    return `<form class="contact" method="post" data-api="${esc(ctx.config.apiUrl)}" data-thanks="${esc(b.thanks)}">${b.fields.map(field).join('')}<label class="hp" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label><p class="msg" role="status" hidden></p><button>${esc(b.submit)}</button></form>`;
  },
  columns: (b, ctx, page, span) => `<div class="row">${cols(b.cols, ctx, page, span)}</div>`,
};
function block(b, ctx, page, span) {
  const fn = blocks[b.type];
  if (!fn) return '';
  if (b.type === 'columns') return fn(b, ctx, page, span);
  const f = b.float ? ` float-${b.float}" style="--s:${b.span || 6}` : '';
  return `<div class="block b-${b.type}${f}">${fn(b, ctx, page, b.float ? b.span || 6 : span)}</div>`;
}
const cols = (list, ctx, page, outer = 12) => list.map(c => `<div class="col" style="--s:${c.span}">${c.blocks.map(b => block(b, ctx, page, c.span * outer / 12)).join('')}</div>`).join('');

// ---------- page bodies ----------
const captionOf = it => (it.title ? `<strong class="t">${esc(it.title)}</strong>` : '') + (plain(it.caption) ? `<div class="d">${it.caption}</div>` : '');
function galleryBody(ctx, page) {
  const items = page.items;
  const alt = it => [it.title, plain(it.caption)].filter(Boolean).join(', ') || page.title;
  return `<main class="gallery thumbs" data-gallery>
<div class="stage">
<div class="thumbnails">${items.map((it, i) => `<a class="thumb" href="#${esc(it.id)}" style="--r:${it.w}/${it.h}">${img(ctx, it, { sizes: '(max-width:1090px) calc(100vw - 325px), (max-width:1420px) 50vw, 33vw', alt: alt(it), eager: i < 3 })}</a>`).join('')}</div>
<div class="slides">${items.map((it, i) => `<figure class="slide" id="${esc(it.id)}">${img(ctx, it, { sizes: `(max-width:800px) calc(100vw - 40px), min(calc(100vw - 305px), calc((100vh - 140px) * ${(it.w / it.h).toFixed(3)}))`, alt: alt(it) })}<figcaption>${captionOf(it)}</figcaption></figure>`).join('')}</div>
</div>
</main>`;
}
const pageBody = (ctx, page) => `<main class="page"><div class="layout">${page.rows.map(r => `<div class="row">${cols(r.cols, ctx, page)}</div>`).join('')}</div></main>`;

function firstImage(page) {
  if (page.items?.length) return page.items[0];
  const walk = list => { for (const c of list) for (const b of c.blocks) { const f = b.type === 'image' ? b : b.type === 'gallery' ? b.items[0] : b.type === 'columns' ? walk(b.cols) : null; if (f?.src) return f; } };
  for (const r of page.rows || []) { const f = walk(r.cols); if (f) return f; }
}
function describe(ctx, page) {
  if (page.description) return page.description;
  const text = (page.rows || []).flatMap(r => r.cols).flatMap(c => c.blocks).filter(b => b.type === 'text').map(b => plain(b.html)).join(' ');
  return text ? text.slice(0, 157).replace(/\s\S*$/, '') + (text.length > 157 ? '…' : '') : `${page.title}. Work by ${titleCase(ctx.site.title)}.`;
}
const titleCase = s => s.toLowerCase().replace(/(^|[\s.])\p{L}/gu, c => c.toUpperCase());

export function renderPage(ctx, page) {
  ctx = { ...ctx, first: true };
  const { site, config } = ctx, isHome = page.id === site.home, n = nav(ctx, page);
  const title = isHome ? site.title : `${page.title} — ${site.title}`;
  const url = site.url + (isHome ? '/' : page.path), og = firstImage(page), abs = u => /^(https?|blob|data):/.test(u) ? u : new URL(u, site.url).href;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(describe(ctx, page))}">
<link rel="canonical" href="${esc(url)}">
${page.hidden ? '<meta name="robots" content="noindex">\n' : ''}<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(site.title)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:url" content="${esc(url)}">
${og ? `<meta property="og:image" content="${esc(abs(ctx.image(og.src, variants(og.w).find(x => x >= 1000) ?? og.w)))}">\n<meta name="twitter:card" content="summary_large_image">\n` : ''}${/^[a-z0-9]+$/.test(config.adobeFontsKit || '') ? `<link rel="stylesheet" href="https://use.typekit.net/${config.adobeFontsKit}.css">\n` : ''}<link rel="stylesheet" href="${ctx.asset('site.css')}">
<script src="${ctx.asset('site.js')}" defer></script>
</head>
<body class="${page.type === 'gallery' ? 'is-gallery' : 'is-page'}">
<nav class="mobile-nav" id="mobile-nav" aria-label="Site"><div>${n.mobile}</div></nav>
<header class="side">
<button class="menu" type="button" aria-expanded="false" aria-controls="mobile-nav">Menu</button>
<${isHome ? 'h1' : 'p'} class="logo"><a href="${ctx.base}/">${esc(site.title)}</a></${isHome ? 'h1' : 'p'}>
<nav class="nav" aria-label="Site">${n.desktop}</nav>
</header>
${page.type === 'gallery' ? galleryBody(ctx, page) : pageBody(ctx, page)}
</body>
</html>
`;
}

// Folder URLs on the old site (/painting, /exhibitions…) forwarded to the first page inside.
// site.redirects ({ "/old-address": "page-id" }) keeps links working after a page's address changes.
export const redirects = ctx => [
  ...ctx.site.nav.filter(n => n.path && n.pages?.length).map(n => [n.path, n.pages[0]]),
  ...Object.entries(ctx.site.redirects || {}),
].filter(([, id]) => ctx.pages.has(id)).map(([from, id]) => [from, pageUrl(ctx, ctx.pages.get(id))]);
export const renderRedirect = (ctx, to) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(ctx.site.title)}</title><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0;url=${esc(to)}"><script>location.replace(${JSON.stringify(to).replace(/</g, '\\u003c')}+location.hash)</script><a href="${esc(to)}">Continue</a></html>\n`;
