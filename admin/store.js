// Everything the editor knows, and every way it can change. No DOM in here.
import { plain, variants } from './render.mjs';

export const config = await fetch('config.json').then(r => r.json());
const api = config.apiUrl.replace(/\/$/, '');

export const S = { phase: 'boot', user: null, base: null, draft: null, version: null, view: { name: 'overview' }, uploads: {}, saving: null, live: null, notice: null, undo: [], redo: [], busy: 0 };
const subs = new Set();
export const subscribe = f => (subs.add(f), () => subs.delete(f));
export const set = p => { Object.assign(S, p); subs.forEach(f => f()); };
const clone = o => structuredClone(o);
const text = o => JSON.stringify(o, null, 2) + '\n';

// ---------- small on-device storage, so an unpublished draft survives a closed tab ----------
const db = new Promise((ok, no) => { const r = indexedDB.open('studio', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const kv = async (mode, fn) => { const s = (await db).transaction('kv', mode).objectStore('kv'), r = fn(s); return new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
let timer;
const persist = () => { clearTimeout(timer); timer = setTimeout(persistNow, 400); };
const persistNow = async () => {
  clearTimeout(timer);
  try {
    if (dirty()) await kv('readwrite', s => s.put({ draft: S.draft, base: S.base, version: S.version, uploads: Object.fromEntries(Object.entries(S.uploads).filter(([, u]) => u.blob && !u.done).map(([k, u]) => [k, { blob: u.blob, w: u.w, h: u.h }])) }, 'draft'));
    else await kv('readwrite', s => s.delete('draft'));
  } catch (e) { console.warn('draft not kept', e); }
};
addEventListener('beforeunload', e => { if (S.phase === 'ready' && (S.saving || dirty())) { persistNow(); if (S.saving) e.preventDefault(); } });

// ---------- talking to the server ----------
async function call(path, { method = 'GET', body } = {}) {
  let r;
  try { r = await fetch(api + path, { method, headers: { ...(S.user && { authorization: `Bearer ${S.user.token}` }), ...(body && { 'content-type': 'application/json' }) }, body }); }
  catch { throw new Error('Can’t reach the server. Check your connection and try again.'); }
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && S.user) { signOut('Your session ended. Sign in again to carry on; your draft is still here.'); throw new Error('Signed out.'); }
  if (!r.ok) throw Object.assign(new Error(d.error || 'Something went wrong. Please try again.'), { status: r.status });
  return d;
}
export const history = () => call('/history');

export async function signIn(credential) {
  set({ notice: null, phase: 'loading' });
  try {
    const u = await call('/session', { method: 'POST', body: JSON.stringify({ credential }) });
    localStorage.setItem('studio-user', JSON.stringify(u));
    set({ user: u });
    await load();
  } catch (e) { set({ phase: 'signin', notice: { bad: true, text: e.message } }); }
}
export function signOut(why) { localStorage.removeItem('studio-user'); globalThis.google?.accounts.id.disableAutoSelect(); set({ user: null, phase: 'signin', notice: why ? { text: why } : null }); }

export async function start() {
  if (!api && !config.dev) return set({ phase: 'unconfigured' });
  try { const u = JSON.parse(localStorage.getItem('studio-user')); if (u?.exp > Date.now()) S.user = u; } catch {}
  if (!S.user) return set({ phase: 'signin' });
  set({ phase: 'loading' });
  try { await load(); } catch (e) { if (S.user) set({ phase: 'error', notice: { bad: true, text: e.message } }); }
}
async function load() {
  const d = await call('/content'), base = { site: d.site, pages: d.pages };
  let kept = null;
  try { kept = await kv('readonly', s => s.get('draft')); } catch {}
  const next = { phase: 'ready', base, draft: clone(base), version: d.version, undo: [], redo: [] };
  if (kept && text(kept.draft) !== text(base)) {
    for (const [k, u] of Object.entries(kept.uploads)) S.uploads[k] = { ...u, url: URL.createObjectURL(u.blob) };
    next.draft = kept.draft;
    next.notice = kept.version === d.version ? { text: 'Picked up where you left off. These changes aren’t published yet.' }
      : { bad: true, text: 'The site was changed somewhere else after you started this draft. Publishing will replace those changes with yours.', action: ['Discard my draft', discard] };
  }
  set(next);
  route();
}

// ---------- editing ----------
let lastKey, lastAt = 0;
export function edit(fn, key) {
  const next = clone(S.draft);
  fn(next);
  const merge = key && key === lastKey && Date.now() - lastAt < 1500; // typing is undone in one go
  lastKey = key; lastAt = Date.now();
  set({ undo: merge ? S.undo : [...S.undo.slice(-99), S.draft], redo: [], draft: next, live: S.live === 'live' ? null : S.live });
  persist();
}
export const editPage = (id, fn, key) => edit(d => { fn(d.pages[id], d); }, key && `${id}:${key}`);
export function undo() { if (S.undo.length) { lastKey = null; set({ redo: [S.draft, ...S.redo], draft: S.undo.at(-1), undo: S.undo.slice(0, -1) }); after(); } }
export function redo() { if (S.redo.length) { lastKey = null; set({ undo: [...S.undo, S.draft], draft: S.redo[0], redo: S.redo.slice(1) }); after(); } }
export function discard() { lastKey = null; set({ undo: [...S.undo, S.draft], redo: [], draft: clone(S.base), notice: { text: 'Back to the published version.', action: ['Undo', undo] } }); after(); }
const after = () => { persist(); if (S.view.id && !S.draft.pages[S.view.id]) go({ name: 'overview' }); };

// ---------- what has changed ----------
export function changes() {
  if (!S.base || !S.draft) return [];
  const out = [], a = S.base, b = S.draft, name = p => p.navLabel || p.title;
  for (const p of Object.values(b.pages)) {
    const o = a.pages[p.id];
    if (!o) out.push({ id: p.id, name: name(p), what: 'new page' });
    else if (text(o) !== text(p)) out.push({ id: p.id, name: name(p), what: diff(o, p) });
  }
  for (const p of Object.values(a.pages)) if (!b.pages[p.id]) out.push({ gone: p.id, name: name(p), what: 'page removed' });
  if (text(a.site) !== text(b.site)) out.push({ site: true, name: 'Menu and site settings', what: 'changed' });
  return out;
}
export const dirty = () => S.base && S.draft && S.base !== S.draft && text(S.base) !== text(S.draft);
export const images = p => p.items ?? (p.rows || []).flatMap(r => blocksIn(r.cols)).flatMap(b => b.type === 'image' && b.src ? [b] : b.type === 'gallery' ? b.items : []);
export const blocksIn = cols => cols.flatMap(c => c.blocks.flatMap(b => b.type === 'columns' ? blocksIn(b.cols) : [b]));
function diff(o, p) {
  const n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`, A = images(o).map(i => i.src), B = images(p).map(i => i.src), out = [];
  const add = B.filter(s => !A.includes(s)).length, cut = A.filter(s => !B.includes(s)).length;
  if (add) out.push(`${n(add, 'image')} added`);
  if (cut) out.push(`${n(cut, 'image')} removed`);
  const keep = l => l.filter(s => A.includes(s) && B.includes(s)).join();
  if (keep(A) !== keep(B)) out.push('order changed');
  const words = x => JSON.stringify([x.title, x.navLabel, (x.items || []).map(i => [i.src, i.title, i.caption]).sort(), x.rows && blocksIn(x.rows.flatMap(r => r.cols)).filter(b => b.type === 'text').map(b => b.html)]);
  if (words(o) !== words(p) && !(add || cut) || !out.length) out.push('details edited');
  return out.join(', ');
}

// ---------- publishing ----------
export async function publish(note) {
  if (S.saving) return;
  const { base, draft } = S, files = [], used = new Set(Object.values(draft.pages).flatMap(images).map(i => i.src));
  const pending = Object.entries(S.uploads).filter(([k, u]) => used.has(k) && !u.done), list = changes();
  const total = pending.length + 1;
  let done = 0;
  set({ saving: { done, total }, notice: null });
  try {
    const q = [...pending];
    await Promise.all(Array.from({ length: 3 }, async () => {
      while (q.length) {
        const [path, u] = q.shift();
        u.sha ??= (await call('/blob', { method: 'POST', body: JSON.stringify({ encoding: 'base64', content: await base64(u.blob) }) })).sha;
        files.push({ path, sha: u.sha });
        set({ saving: { done: ++done, total } });
      }
    }));
    for (const p of Object.values(draft.pages)) if (!base.pages[p.id] || text(base.pages[p.id]) !== text(p)) files.push({ path: `content/pages/${p.id}.json`, text: text(p) });
    for (const id of Object.keys(base.pages)) if (!draft.pages[id]) files.push({ path: `content/pages/${id}.json`, delete: true });
    if (text(base.site) !== text(draft.site)) files.push({ path: 'content/site.json', text: text(draft.site) });
    const message = (note?.trim() || `Update ${list.map(c => c.name).slice(0, 3).join(', ')}${list.length > 3 ? ` and ${list.length - 3} more` : ''}`);
    const r = await call('/publish', { method: 'POST', body: JSON.stringify({ version: S.version, files, message }) });
    pending.forEach(([, u]) => { u.done = true; });
    set({ base: draft, version: r.version, saving: null, live: 'building' });
    persist();
    watch(r.commit);
    return true;
  } catch (e) {
    set({ saving: null, notice: { bad: true, text: e.message, ...(e.status === 409 && { action: ['Load the latest version', () => load().catch(x => set({ notice: { bad: true, text: x.message } }))] }) } });
    return false;
  }
}
async function watch(commit) {
  for (let i = 0; i < 90; i++) {
    await new Promise(r => setTimeout(r, config.dev ? 600 : i < 6 ? 5000 : 10000));
    let state;
    try { state = (await call(`/status?commit=${commit}`)).state; } catch { continue; }
    if (state === 'live' || state === 'failed') return set({ live: state });
  }
  set({ live: 'slow' });
}
const base64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
export async function restore(commit, label) {
  const d = await call(`/content?at=${commit}`);
  lastKey = null;
  set({ undo: [...S.undo, S.draft], redo: [], draft: { site: d.site, pages: d.pages }, view: { name: 'overview' }, notice: { text: `Showing the version from ${label}. Publish to make it live, or undo.`, action: ['Undo', undo] } });
  persist();
}

// ---------- images ----------
export const slug = s => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
// Shrinks to web size on this computer before uploading. Redrawing also strips location and camera data.
export async function addImage(file, folder) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error(/hei[cf]/i.test(file.type + file.name) ? `${file.name} is a HEIC photo, which this browser can’t open. Use Safari, or export it as JPEG first.` : `${file.name} isn’t an image this browser can open.`); }
  const k = Math.min(1, 2500 / bmp.width, 4000 / bmp.height), w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
  x.imageSmoothingQuality = 'high';
  if (k < 0.5) { const half = await createImageBitmap(bmp, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' }); x.drawImage(half, 0, 0); half.close(); } else x.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
  const src = `media/${folder}/${slug(file.name.replace(/\.[^.]+$/, '')) || 'image'}-${crypto.randomUUID().slice(0, 6)}.jpg`;
  S.uploads[src] = { blob, w, h, url: URL.createObjectURL(blob) };
  return { src, w, h };
}
export async function addImages(files, folder) {
  const out = [], bad = [];
  set({ busy: S.busy + files.length });
  for (const f of files) { try { out.push(await addImage(f, folder)); } catch (e) { bad.push(e.message); } set({ busy: S.busy - 1 }); }
  if (bad.length) set({ notice: { bad: true, text: bad.join(' ') } });
  return out;
}
export const imageUrl = (src, w) => S.uploads[src]?.url ?? `${config.base}/${src.replace(/\.[^.]+$/, `-${w}.webp`).split('/').map(encodeURIComponent).join('/')}`;
export const thumb = (it, want = 500) => imageUrl(it.src, variants(it.w).find(x => x >= want) ?? variants(it.w).at(-1));

// ---------- where we are ----------
export const go = view => { set({ view }); const h = view.name === 'page' ? `#/page/${view.id}` : view.name === 'overview' ? '#/' : `#/${view.name}`; if (location.hash !== h) window.history.pushState(null, '', h); scrollTo(0, 0); };
export function route() {
  const [, name, id] = location.hash.split('/');
  set({ view: name === 'page' && S.draft?.pages[id] ? { name, id } : ['settings', 'history'].includes(name) ? { name } : { name: 'overview' } });
}
addEventListener('popstate', () => S.phase === 'ready' && route());

// ---------- pages and menu ----------
export const sections = site => [...site.nav.map((n, i) => ({ key: `n${i}`, ...n })), ...site.navSecondary.map((n, i) => ({ key: `s${i}`, ...n, second: true }))];
export const inMenu = (site, id) => [...site.nav, ...site.navSecondary].some(n => n.page === id || n.pages?.includes(id));
export const unlist = (site, id) => { for (const k of ['nav', 'navSecondary']) site[k] = site[k].filter(n => n.page !== id).map(n => n.pages ? { ...n, pages: n.pages.filter(x => x !== id) } : n); };
export function newPage(type, title, section) {
  let id = slug(title) || 'page', n = 1;
  const taken = x => S.draft.pages[x] || Object.values(S.draft.pages).some(p => p.path === `/${x}`) || ['admin', 'assets', 'media', 'index', '404'].includes(x);
  while (taken(id)) id = `${slug(title) || 'page'}-${++n}`;
  edit(d => {
    d.pages[id] = { id, type, path: `/${id}`, title, navLabel: title, ...(type === 'gallery' ? { items: [] } : { rows: [{ cols: [{ span: 12, blocks: [{ type: 'text', html: `<h1>${plain(title).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</h1>` }] }] }] }) };
    const s = d.site.nav[section];
    if (s?.pages) s.pages.unshift(id);
  });
  go({ name: 'page', id });
}
export const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);
