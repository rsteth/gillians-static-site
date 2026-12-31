import { html, useState, useEffect, useRef, Img, Field, Group, Text, Choice, Check, Dialog, Sort, RichText, pickFiles } from './ui.js';
import { render } from './vendor/preact.js';
import * as st from './store.js';
import { S, config, edit, editPage, go, set, thumb } from './store.js';
import { renderPage, plain } from './render.mjs';

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const cover = p => st.images(p)[0];
const label = p => p.navLabel || p.title;

// ============================== sign in ==============================
function Door() {
  const box = useRef(), [art, setArt] = useState(null);
  useEffect(() => {
    // The wall behind the sign-in button is whatever is on her home page today.
    fetch(`${config.base}/`).then(r => r.text()).then(t => { const i = new DOMParser().parseFromString(t, 'text/html').querySelectorAll('.slides img, .page img'); const pick = i[Math.floor(Math.random() * Math.min(i.length, 8))]; if (pick) setArt(pick.getAttribute('srcset').split(', ').at(-1).split(' ')[0]); }).catch(() => {});
    if (S.phase !== 'signin' || !config.googleClientId || config.dev) return;
    const ready = () => {
      google.accounts.id.initialize({ client_id: config.googleClientId, callback: r => st.signIn(r.credential), auto_select: true, itp_support: true });
      if (box.current) google.accounts.id.renderButton(box.current, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'rectangular', width: 260 });
    };
    if (globalThis.google?.accounts) return ready();
    const s = Object.assign(document.createElement('script'), { src: 'https://accounts.google.com/gsi/client', async: true, onload: ready, onerror: () => set({ notice: { bad: true, text: 'Google sign-in didn’t load. Check your connection, or any blocker, and refresh.' } }) });
    document.head.append(s);
  }, [S.phase]);
  return html`<main class="door">${art && html`<img class="door-art" src=${art} alt=""/>`}
    <div class="door-card"><h1>Gillian N. Haigh</h1><p>Studio</p>
      ${S.phase === 'signin' && (config.dev ? html`<button class="solid" onClick=${() => st.signIn('dev')}>Open the local copy</button>` : html`<div ref=${box} class="gbtn"></div>`)}
      ${S.phase === 'unconfigured' && html`<p class="small">The editor isn’t connected yet. Follow “Connect the editor” in the project’s README, then come back here.</p>`}
      ${(S.phase === 'loading' || S.phase === 'boot') && html`<p class="small">Opening the studio…</p>`}
      ${S.phase === 'error' && html`<button class="solid" onClick=${st.start}>Try again</button>`}
      ${S.notice && html`<p class=${`small ${S.notice.bad ? 'bad' : ''}`} role="status">${S.notice.text}</p>`}
    </div></main>`;
}

// ============================== frame ==============================
function Rail({ open, close }) {
  const { site, pages } = S.draft, changed = new Set(st.changes().map(c => c.id));
  const P = id => { const p = pages[id]; return p && html`<li><a href=${`#/page/${id}`} class=${S.view.id === id ? 'on' : ''} aria-current=${S.view.id === id ? 'page' : undefined} onClick=${e => { e.preventDefault(); go({ name: 'page', id }); close(); }}>${label(p)}${changed.has(id) && html`<i title="Not published yet"></i>`}</a></li>`; };
  const L = (name, text) => html`<li><a href=${`#/${name}`} class=${S.view.name === name ? 'on' : ''} onClick=${e => { e.preventDefault(); go({ name }); close(); }}>${text}</a></li>`;
  const loose = Object.keys(pages).filter(id => !st.inMenu(site, id));
  return html`<nav class=${`rail ${open ? 'open' : ''}`} aria-label="Pages">
    <a class="mark" href="#/" onClick=${e => { e.preventDefault(); go({ name: 'overview' }); close(); }}>Gillian N. Haigh</a>
    <div class="rail-list">${site.nav.map(n => n.pages ? html`<section><h2>${n.label}</h2><ul>${n.pages.map(P)}</ul></section>` : html`<ul>${n.page && P(n.page)}</ul>`)}
      <ul>${site.navSecondary.map(n => n.page && P(n.page))}</ul>
      ${loose.length > 0 && html`<section><h2>Not in the menu</h2><ul>${loose.map(P)}</ul></section>`}</div>
    <ul class="rail-foot">${L('history', 'Past versions')}${L('settings', 'Settings')}
      <li><a href=${`${config.base}/`} target="_blank" rel="noopener">See the live site</a></li>
      <li><button onClick=${() => st.signOut()}>Sign out${S.user?.name ? `, ${S.user.name}` : ''}</button></li></ul></nav>`;
}

function Bar({ onMenu, onPreview, onPublish }) {
  const n = st.changes().length, s = S.saving;
  const live = { building: 'Going live, about two minutes', live: 'Live', failed: 'The site didn’t update. The previous version is still up.', slow: 'Published. Still waiting for the site to refresh.' }[S.live];
  return html`<header class="bar">
    <button class="quiet menu-btn" onClick=${onMenu}>Pages</button>
    <div class="bar-undo"><button class="quiet" disabled=${!S.undo.length} onClick=${st.undo} title="Undo (Ctrl/⌘ Z)">Undo</button><button class="quiet" disabled=${!S.redo.length} onClick=${st.redo} title="Redo (Ctrl/⌘ Shift Z)">Redo</button></div>
    <p class=${`state ${S.live === 'failed' ? 'bad' : ''}`} role="status">${S.busy > 0 ? `Preparing ${plural(S.busy, 'image')}…` : s ? `Publishing, ${s.done} of ${s.total}` : !n && live}</p>
    <button class="line" onClick=${onPreview}>Preview</button>
    <button class=${`publish ${n ? 'has' : ''}`} disabled=${!n || !!s || S.busy > 0} onClick=${onPublish}>${s ? 'Publishing…' : n ? `Publish ${plural(n, 'change')}` : 'Published'}</button>
    ${s && html`<div class="meter" style=${`--p:${s.done / s.total}`}></div>`}</header>`;
}

function Notice() {
  const n = S.notice;
  useEffect(() => { if (n && !n.bad) { const t = setTimeout(() => S.notice === n && set({ notice: null }), 9000); return () => clearTimeout(t); } }, [n]);
  return n && html`<div class=${`notice ${n.bad ? 'bad' : ''}`} role=${n.bad ? 'alert' : 'status'}><p>${n.text}</p>${n.action && html`<button onClick=${() => { set({ notice: null }); n.action[1](); }}>${n.action[0]}</button>`}<button onClick=${() => set({ notice: null })}>Dismiss</button></div>`;
}

function PublishDialog({ onClose }) {
  const [note, setNote] = useState(''), list = st.changes();
  return html`<${Dialog} title="Publish" onClose=${onClose}>
    <ul class="changes">${list.map(c => html`<li><b>${c.name}</b><span>${c.what}</span></li>`)}</ul>
    <${Field} label="Note to yourself (optional)" hint="Shown in past versions, so you can find this moment again. The project is public, so keep it something you’d be happy for anyone to read."><${Text} value=${note} onInput=${setNote} placeholder="Added the spring paintings"/><//>
    <footer><button class="quiet" onClick=${() => { onClose(); st.discard(); }}>Throw these changes away</button><button class="publish has" onClick=${() => { onClose(); st.publish(note); }}>Publish</button></footer><//>`;
}

// ============================== preview ==============================
function Preview({ id: first, onClose }) {
  const [id, setId] = useState(first), [phone, setPhone] = useState(false), frame = useRef(), box = useRef(), [k, setK] = useState(1), ready = useRef(false);
  const send = () => {
    const pages = new Map(Object.entries(S.draft.pages)), page = pages.get(id) || pages.get(S.draft.site.home);
    const out = renderPage({ site: S.draft.site, pages, config: { ...config, apiUrl: '' }, base: config.base, image: st.imageUrl, asset: f => `${config.base}/assets/${f}` }, page);
    frame.current.contentWindow.postMessage({ html: out }, location.origin);
  };
  useEffect(() => {
    ready.current = false;
    const f = frame.current, msg = e => {
      if (e.source !== f.contentWindow || e.data !== 'preview-ready') return;
      send();
      // Follow links inside the preview to the draft version of that page.
      setTimeout(() => f.contentWindow?.document.addEventListener('click', ev => {
        const a = ev.target.closest('a[href]'), h = a?.getAttribute('href') || '';
        if (!a || h.startsWith('#') || a.hasAttribute('data-lightbox')) return;
        ev.preventDefault();
        const path = h.startsWith(config.base) ? h.slice(config.base.length) || '/' : h, to = path === '/' ? S.draft.site.home : Object.values(S.draft.pages).find(p => p.path === path)?.id;
        if (to) setId(to); else if (/^https?:/.test(h)) window.open(h, '_blank', 'noopener');
      }, true), 50);
    };
    addEventListener('message', msg);
    f.src = `preview.html?${id}-${phone}`;
    return () => removeEventListener('message', msg);
  }, [id, phone]);
  useEffect(() => {
    const fit = () => { const w = box.current.clientWidth, h = box.current.clientHeight; setK(phone ? Math.min(1, h / 844) : Math.min(1, w / 1440)); };
    fit(); addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, [phone]);
  const W = phone ? 390 : 1440;
  return html`<div class="preview" role="dialog" aria-label="Preview"><header><h2>${label(S.draft.pages[id])}</h2><${Choice} label="Screen" value=${phone} options=${[[false, 'Computer'], [true, 'Phone']]} onPick=${setPhone}/><button class="line" onClick=${onClose} ref=${e => e && !ready.current && (ready.current = true, e.focus())}>Back to editing</button></header>
    <div class=${`preview-box ${phone ? 'phone' : ''}`} ref=${box}><iframe ref=${frame} title="Page preview" style=${`width:${phone ? W : Math.max(W, box.current?.clientWidth || W)}px;height:${100 / k}%;transform:scale(${k})`}></iframe></div></div>`;
}

// ============================== overview: the menu as walls ==============================
function Hung({ p }) {
  const c = cover(p), n = st.images(p).length, home = S.draft.site.home === p.id;
  return html`<a class="item hung" href=${`#/page/${p.id}`} onClick=${e => { e.preventDefault(); go({ name: 'page', id: p.id }); }}>
    <span class="nail">${c ? html`<${Img} src=${thumb(c)} orig=${c.src} loading="lazy" style=${`aspect-ratio:${c.w}/${c.h}`}/>` : html`<span class="blank">No images yet</span>`}</span>
    <span class="tag"><b>${label(p)}</b><small>${home ? 'Home page, ' : ''}${n ? plural(n, 'image') : 'text'}</small></span></a>`;
}
function Overview() {
  const { site, pages } = S.draft, [adding, setAdding] = useState(null);
  const loose = Object.values(pages).filter(p => !st.inMenu(site, p.id)), second = site.navSecondary.filter(n => n.page).map(n => n.page);
  const move = (from, a, to, b) => edit(d => {
    const nav = d.site.nav, lists = k => k === 'second' ? d.site.navSecondary.filter(n => n.page).map(n => n.page) : k === 'loose' ? Object.values(d.pages).filter(p => !st.inMenu(d.site, p.id)).map(p => p.id) : [...nav[+k].pages];
    const id = lists(from)[a];
    st.unlist(d.site, id);
    if (to === 'loose') return;
    if (to === 'second') { const l = lists('second'); l.splice(b, 0, id); d.site.navSecondary = [...l.map(page => ({ page })), ...d.site.navSecondary.filter(n => !n.page)]; }
    else d.site.nav[+to].pages.splice(b, 0, id);
  });
  const Wall = ({ k, title, ids, onRename, children }) => html`<section class="wall"><header>${onRename ? html`<input class="wall-name" aria-label="Menu section name" value=${title} onInput=${e => onRename(e.target.value)}/>` : html`<h2>${title}</h2>`}${children}</header>
    <${Sort} list=${k} group="pages" class="hang" onMove=${move}>${ids.map(id => pages[id] && html`<${Hung} key=${id} p=${pages[id]}/>`)}<//></section>`;
  return html`<div class="overview">
    ${site.nav.map((n, i) => n.pages && Wall({ k: String(i), title: n.label, ids: n.pages, onRename: v => edit(d => { d.site.nav[i].label = v; }, `nav${i}`), children: html`
      ${i > 0 && html`<button class="quiet" onClick=${() => edit(d => { const x = d.site.nav; [x[i - 1], x[i]] = [x[i], x[i - 1]]; })}>Move up</button>`}
      ${!n.pages.length && html`<button class="quiet" onClick=${() => edit(d => { d.site.nav.splice(i, 1); })}>Remove section</button>`}
      <button class="line" onClick=${() => setAdding(i)}>Add a page</button>` }))}
    ${Wall({ k: 'second', title: 'Bottom of the menu', ids: second })}
    ${Wall({ k: 'loose', title: 'Not in the menu', ids: loose.map(p => p.id), children: html`<p>Still reachable by its address. Drag a page here to take it off the menu.</p>` })}
    <button class="quiet" onClick=${() => edit(d => { d.site.nav.push({ label: 'NEW SECTION', pages: [] }); })}>Add a menu section</button>
    ${adding !== null && html`<${NewPage} section=${adding} onClose=${() => setAdding(null)}/>`}</div>`;
}
function NewPage({ section, onClose }) {
  const [title, setTitle] = useState(''), [type, setType] = useState('gallery');
  return html`<${Dialog} title="Add a page" onClose=${onClose}><form onSubmit=${e => { e.preventDefault(); if (title.trim()) { onClose(); st.newPage(type, title.trim(), section); } }}>
    <${Field} label="Name"><${Text} value=${title} onInput=${setTitle} placeholder="2027" autofocus/><//>
    <div class="kinds"><button type="button" aria-pressed=${type === 'gallery'} class=${type === 'gallery' ? 'on' : ''} onClick=${() => setType('gallery')}><b>Gallery</b><span>A wall of images that open as a slideshow, like 2022</span></button>
    <button type="button" aria-pressed=${type === 'page'} class=${type === 'page' ? 'on' : ''} onClick=${() => setType('page')}><b>Page</b><span>Text, images and grids in any arrangement, like Monica Reyes Gallery</span></button></div>
    <footer><button class="publish has" disabled=${!title.trim()}>Add page</button></footer></form><//>`;
}

// ============================== one page ==============================
function PageView({ id }) {
  const p = S.draft.pages[id], [sel, setSel] = useState([]), [setup, setSetup] = useState(false), [over, setOver] = useState(false);
  useEffect(() => { setSel([]); setSetup(false); }, [id]);
  const count = st.images(p).length;
  const drop = async files => {
    const got = await st.addImages(files.filter(f => /^image\//.test(f.type) || /\.hei[cf]$/i.test(f.name)), id);
    if (!got.length) return;
    if (p.type === 'gallery') { const items = got.map(g => ({ id: st.newId(), ...g, title: '', caption: '' })); editPage(id, x => { x.items.push(...items); }); setSel(items.length === 1 ? [items[0].id] : []); }
    else editPage(id, x => { x.rows.push({ cols: [{ span: 12, blocks: got.length === 1 ? [{ type: 'image', ...got[0] }] : [{ type: 'gallery', columns: 3, fit: 'fit', lightbox: true, items: got }] }] }); });
  };
  return html`<div class=${`page-view ${over ? 'over' : ''}`} onDragOver=${e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave=${e => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }} onDrop=${e => { if (e.dataTransfer.files.length) { e.preventDefault(); setOver(false); drop([...e.dataTransfer.files]); } }}>
    <header class="page-head"><div><h1>${label(p)}</h1><p>${S.draft.site.home === id ? 'Home page' : S.draft.site.url.replace(/^https:\/\//, '') + p.path}</p></div>
      <button class="line" onClick=${() => setSetup(!setup)} aria-expanded=${setup}>Page settings</button>
      ${p.type === 'gallery' && html`<button class="solid" onClick=${async () => drop(await pickFiles())}>Add images</button>`}</header>
    ${setup && html`<${PageSettings} p=${p}/>`}
    ${p.type === 'gallery' ? html`<${Sheet} p=${p} sel=${sel} setSel=${setSel} count=${count} add=${async () => drop(await pickFiles())}/>` : html`<${Builder} p=${p}/>`}
    ${over && html`<div class="dropper"><p>Drop to add to ${label(p)}</p></div>`}</div>`;
}
function PageSettings({ p }) {
  const [ask, setAsk] = useState(false), [path, setPath] = useState(p.path), home = S.draft.site.home === p.id;
  useEffect(() => setPath(p.path), [p.path]);
  const wrong = path === p.path ? '' : !/^(\/[a-z0-9][a-z0-9._-]*)+$/i.test(path) ? 'Use letters, numbers and dashes, starting with /' : /^\/(admin|assets|media)(\/|$)/.test(path) || Object.values(S.draft.pages).some(x => x.id !== p.id && x.path === path) ? 'Another page already uses this address' : '';
  return html`<section class="setup">
    <${Field} label="Name in the menu"><${Text} value=${p.navLabel} onInput=${v => editPage(p.id, x => { x.navLabel = v; }, 'nav')}/><//>
    <${Field} label="Title" hint="Shown on the browser tab and in search results"><${Text} value=${p.title} onInput=${v => editPage(p.id, x => { x.title = v; }, 'title')}/><//>
    <${Field} label="Address" hint=${wrong || 'If you change this, the old address will forward here'}><${Text} value=${path} onInput=${setPath} aria-invalid=${!!wrong} onBlur=${() => { if (wrong) return setPath(p.path); if (path !== p.path) editPage(p.id, (x, d) => { const r = { ...d.site.redirects, [x.path]: x.id }; delete r[path]; d.site.redirects = r; x.path = path; }); }}/><//>
    <${Field} label="Description for search engines" hint="Leave empty to use the start of the page"><${Text} value=${p.description} onInput=${v => editPage(p.id, x => { if (v) x.description = v; else delete x.description; }, 'desc')}/><//>
    <div class="setup-foot">${!home && html`<button class="line" onClick=${() => edit(d => { d.site.home = p.id; })}>Make this the home page</button>`}
      <${Check} value=${!p.hidden} onPick=${v => editPage(p.id, x => { if (v) delete x.hidden; else x.hidden = true; })}>Let search engines find this page<//>
      ${!home && (ask ? html`<span class="ask">Delete this page? <button class="danger" onClick=${() => { const n = label(p); edit(d => { st.unlist(d.site, p.id); delete d.pages[p.id]; for (const [k, v] of Object.entries(d.site.redirects || {})) if (v === p.id) delete d.site.redirects[k]; }); go({ name: 'overview' }); set({ notice: { text: `${n} deleted. It stays on the live site until you publish.`, action: ['Undo', st.undo] } }); }}>Delete</button><button class="quiet" onClick=${() => setAsk(false)}>Keep it</button></span>` : html`<button class="quiet" onClick=${() => setAsk(true)}>Delete page</button>`)}</div></section>`;
}

// ------------------------------ gallery contact sheet ------------------------------
function Sheet({ p, sel, setSel, count, add }) {
  const pick = (e, i) => {
    const id = p.items[i].id;
    if (e.shiftKey && sel.length) { const a = p.items.findIndex(x => x.id === sel.at(-1)), [lo, hi] = a < i ? [a, i] : [i, a]; setSel([...new Set([...sel, ...p.items.slice(lo, hi + 1).map(x => x.id)])]); }
    else if (e.metaKey || e.ctrlKey) setSel(sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id]);
    else setSel(sel.length === 1 && sel[0] === id ? [] : [id]);
  };
  const picked = p.items.filter(x => sel.includes(x.id));
  if (!count) return html`<button class="empty" onClick=${add}><b>Hang something here</b><span>Drop images onto this page, or choose them from your computer.</span></button>`;
  return html`<div class="sheet-wrap"><${Sort} list="g" class="sheet" onMove=${(_, a, __, b) => editPage(p.id, x => { x.items.splice(b, 0, ...x.items.splice(a, 1)); })}>
      ${p.items.map((it, i) => html`<button key=${it.id} type="button" class=${`item print ${sel.includes(it.id) ? 'on' : ''}`} style=${`--r:${it.w / it.h}`} aria-pressed=${sel.includes(it.id)} aria-label=${`${it.title || 'Untitled image'}, ${i + 1} of ${p.items.length}`} onClick=${e => pick(e, i)}><${Img} src=${thumb(it)} orig=${it.src} loading="lazy"/><span>${it.title || (plain(it.caption) ? plain(it.caption) : html`<em>No caption</em>`)}</span></button>`)}<//>
    ${!picked.length && html`<${Hint}>Click an image to edit its title and caption. Drag to rearrange. Shift-click to choose several.<//>`}
    ${picked.length === 1 && html`<${Inspector} key=${picked[0].id} p=${p} it=${picked[0]} setSel=${setSel}/>`}
    ${picked.length > 1 && html`<aside class="panel"><header><h2>${picked.length} images</h2><button class="quiet" onClick=${() => setSel([])}>Close</button></header><${Send} p=${p} ids=${sel} done=${() => setSel([])}/><button class="line" onClick=${() => { editPage(p.id, x => { x.items = x.items.filter(i => !sel.includes(i.id)); }); setSel([]); }}>Remove from this page</button></aside>`}</div>`;
}
const Hint = ({ children }) => html`<aside class="panel hint"><p>${children}</p></aside>`;
const Send = ({ p, ids, done }) => {
  const to = Object.values(S.draft.pages).filter(x => x.type === 'gallery' && x.id !== p.id);
  return to.length > 0 && html`<${Field} label="Move to another gallery"><select value="" onChange=${e => { const t = e.target.value; if (!t) return; edit(d => { const a = d.pages[p.id], m = a.items.filter(i => ids.includes(i.id)); a.items = a.items.filter(i => !ids.includes(i.id)); d.pages[t].items.push(...m); }); set({ notice: { text: `Moved to ${label(S.draft.pages[t])}.`, action: ['Undo', st.undo] } }); done(); }}><option value="">Choose…</option>${to.map(x => html`<option value=${x.id}>${label(x)}</option>`)}</select><//>`;
};
function Inspector({ p, it, setSel }) {
  const i = p.items.findIndex(x => x.id === it.id), up = (fn, k) => editPage(p.id, x => fn(x.items.find(y => y.id === it.id)), k && `${it.id}${k}`);
  const shift = d => editPage(p.id, x => { x.items.splice(i + d, 0, ...x.items.splice(i, 1)); });
  return html`<aside class="panel"><header><h2>${it.title || 'Untitled'}</h2><button class="quiet" onClick=${() => setSel([])}>Close</button></header>
    <${Img} class="panel-img" src=${thumb(it, 1000)} orig=${it.src} style=${`aspect-ratio:${it.w}/${it.h}`}/>
    <div class="step"><button class="line" disabled=${!i} onClick=${() => shift(-1)}>Earlier</button><button class="line" disabled=${i === p.items.length - 1} onClick=${() => shift(1)}>Later</button><span>${i + 1} of ${p.items.length}</span></div>
    <${Field} label="Title"><${Text} value=${it.title} onInput=${v => up(x => { x.title = v; }, 'title')}/><//>
    <div class="field"><span>Caption</span><${RichText} label="Caption" value=${it.caption} onChange=${v => up(x => { x.caption = v; }, 'cap')}/><small>Year, medium and size, each on its own line</small></div>
    <${Field} label="Description for people who can’t see it" hint="Leave empty to use the title and caption"><${Text} value=${it.alt} onInput=${v => up(x => { if (v) x.alt = v; else delete x.alt; }, 'alt')}/><//>
    <${Send} p=${p} ids=${[it.id]} done=${() => setSel([])}/>
    <div class="row-btns"><button class="line" onClick=${async () => { const [n] = await st.addImages(await pickFiles(false), p.id); if (n) up(x => { delete x.focus; Object.assign(x, n); }); }}>Replace image</button><button class="line" onClick=${() => { editPage(p.id, x => { x.items = x.items.filter(y => y.id !== it.id); }); setSel([]); set({ notice: { text: 'Image removed.', action: ['Undo', st.undo] } }); }}>Remove</button></div></aside>`;
}

// ------------------------------ page builder ------------------------------
const at = (p, path) => path.split('/').reduce((o, k) => o[k], p);
const LAYOUTS = [[12], [6, 6], [4, 4, 4], [8, 4], [4, 8], [7, 5], [5, 7], [3, 3, 3, 3]];
const NEW = { text: () => ({ type: 'text', html: '<p></p>' }), image: null, gallery: null, button: () => ({ type: 'button', label: 'Learn more', href: '', size: 'medium', align: 'left' }), embed: () => ({ type: 'embed', src: '', w: 853, h: 480 }), rule: () => ({ type: 'rule' }), spacer: () => ({ type: 'spacer', size: 1 }) };
const NAMES = { text: 'Text', image: 'Image', gallery: 'Image grid', button: 'Button', embed: 'Video or embed', rule: 'Line', spacer: 'Space', form: 'Contact form', columns: 'Columns' };
const tidy = x => { x.rows = x.rows.filter(r => r.cols.some(c => c.blocks.length)); };
function Builder({ p }) {
  const [sel, setSel] = useState(null);
  useEffect(() => { const f = e => { if (e.target.isConnected && !e.target.closest('.blk,.panel,.adder,.dialog,.notice')) setSel(null); }; addEventListener('click', f); return () => removeEventListener('click', f); }, []);
  const move = (from, a, to, b) => { editPage(p.id, x => { const src = at(x, from), dst = at(x, to); dst.splice(b, 0, ...src.splice(a, 1)); tidy(x); }); setSel(null); };
  const ctx = { p, sel, setSel, move };
  const chosen = sel && (() => { try { return at(p, sel); } catch { return null; } })();
  return html`<div class="build-wrap"><div class="build">${p.rows.map((r, i) => html`<section class="sec" key=${i}>
      <div class="sec-tools"><select aria-label="Columns" value=${r.cols.map(c => c.span).join('-')} onChange=${e => editPage(p.id, x => { const s = e.target.value.split('-').map(Number), c = x.rows[i].cols; const n = s.map((span, k) => ({ span, blocks: c[k]?.blocks || [] })); c.slice(s.length).forEach(o => n.at(-1).blocks.push(...o.blocks)); x.rows[i].cols = n; })}>${[...LAYOUTS, ...(LAYOUTS.some(l => l.join() === r.cols.map(c => c.span).join()) ? [] : [r.cols.map(c => c.span)])].map(l => html`<option value=${l.join('-')}>${l.length === 1 ? 'Full width' : l.every(n => n === l[0]) ? `${l.length} columns` : l.map(n => `${Math.round(n / 12 * 100)}%`).join(' and ')}</option>`)}</select>
        <button class="quiet" disabled=${!i} onClick=${() => editPage(p.id, x => { x.rows.splice(i - 1, 0, ...x.rows.splice(i, 1)); })}>Up</button><button class="quiet" disabled=${i === p.rows.length - 1} onClick=${() => editPage(p.id, x => { x.rows.splice(i + 1, 0, ...x.rows.splice(i, 1)); })}>Down</button></div>
      <${Cols} cols=${r.cols} path=${`rows/${i}/cols`} ctx=${ctx}/></section>`)}
    <div class="add-sec"><span>Add a section</span>${LAYOUTS.slice(0, 5).map(l => html`<button aria-label=${l.length === 1 ? 'Full width' : l.map(n => `${Math.round(n / 12 * 100)}%`).join(' and ')} onClick=${() => editPage(p.id, x => { x.rows.push({ cols: l.map(span => ({ span, blocks: [] })) }); })}>${l.map(n => html`<i style=${`flex:${n}`}></i>`)}</button>`)}</div></div>
    ${chosen ? html`<${BlockPanel} key=${sel} p=${p} b=${chosen} path=${sel} setSel=${setSel}/>` : html`<${Hint}>Click anything on the page to change it. Drag it by the dots to move it.<//>`}</div>`;
}
const Cols = ({ cols, path, ctx }) => html`<div class="cols">${cols.map((c, k) => html`<div class="colm" style=${`flex:${c.span}`} key=${k}><${Sort} list=${`${path}/${k}/blocks`} group="blocks" handle=".grip" class="blks" onMove=${ctx.move}>${c.blocks.map((b, n) => html`<${Block} key=${`${n}${b.type}${b.src || ''}`} b=${b} path=${`${path}/${k}/blocks/${n}`} ctx=${ctx}/>`)}<//><${Adder} path=${`${path}/${k}/blocks`} ctx=${ctx} empty=${!c.blocks.length}/></div>`)}</div>`;
function Adder({ path, ctx, empty }) {
  const [open, setOpen] = useState(false), ref = useRef();
  useEffect(() => { if (!open) return; const f = e => { if (!ref.current.contains(e.target)) setOpen(false); }; addEventListener('mousedown', f); return () => removeEventListener('mousedown', f); }, [open]);
  const add = async k => {
    setOpen(false);
    let b = NEW[k]?.();
    if (!b) { const got = await st.addImages(await pickFiles(k === 'gallery'), ctx.p.id); if (!got.length) return; b = k === 'image' ? { type: 'image', ...got[0] } : { type: 'gallery', columns: 3, fit: 'fit', lightbox: true, items: got }; }
    const n = at(S.draft.pages[ctx.p.id], path).length;
    editPage(ctx.p.id, x => { at(x, path).push(b); });
    ctx.setSel(`${path}/${n}`);
  };
  return html`<div class=${`adder ${empty ? 'show' : ''} ${open ? 'open' : ''}`} ref=${ref}><button class="plus" aria-expanded=${open} onClick=${() => setOpen(!open)}>Add ${empty ? 'something here' : 'below'}</button>${open && html`<div class="adds">${Object.keys(NEW).map(k => html`<button onClick=${() => add(k)}>${NAMES[k]}</button>`)}</div>`}</div>`;
}
function Block({ b, path, ctx }) {
  const { p, sel, setSel } = ctx, on = sel === path, up = (fn, k) => editPage(p.id, x => fn(at(x, path)), k && path + k);
  const body = {
    text: () => html`<${RichText} full label="Text" class="copy" value=${b.html} onChange=${v => up(x => { x.html = v; }, 'html')}/>`,
    image: () => html`<${Img} src=${thumb(b, 1000)} orig=${b.src} loading="lazy" style=${b.ratio ? `aspect-ratio:100/${b.ratio};object-fit:cover;object-position:${(b.focus || [.5, .5]).map(v => v * 100 + '%').join(' ')}` : `aspect-ratio:${b.w}/${b.h}`}/>${plain(b.caption) && html`<div class="copy cap" dangerouslySetInnerHTML=${{ __html: b.caption }}></div>`}`,
    gallery: () => html`<div class=${`mini ${b.fit}`} style=${`--n:${b.columns}`}>${b.items.map(i => html`<span><${Img} src=${thumb(i)} orig=${i.src} loading="lazy"/></span>`)}</div>`,
    button: () => html`<div style=${`text-align:${b.align}`}><span class="fake-btn">${b.label || 'Button'}</span></div>`,
    embed: () => html`<div class="fake-embed" style=${`aspect-ratio:${b.w}/${b.h}`}>${b.src ? b.src.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60) : 'Paste a video or embed link in the panel'}</div>`,
    rule: () => html`<hr/>`, spacer: () => html`<div class="fake-space" style=${`height:${(b.size || 1) * 34}px`}></div>`,
    form: () => html`<div class="fake-form">${b.fields.map(f => html`<span><small>${f.label}</small></span>`)}<span class="fake-btn">${b.submit}</span></div>`,
    columns: () => html`<${Cols} cols=${b.cols} path=${`${path}/cols`} ctx=${ctx}/>`,
  }[b.type];
  return html`<div class=${`item blk ${on ? 'on' : ''} t-${b.type} ${b.float ? `fl-${b.float}` : ''}`} style=${b.float ? `width:${b.span / 12 * 100}%` : ''} onClick=${e => { e.stopPropagation(); if (!on && b.type !== 'columns') setSel(path); }}>
    <button class="grip" aria-label=${`${NAMES[b.type]}. Drag to move`} title="Drag to move" onClick=${() => setSel(path)}></button>${body?.()}</div>`;
}
function BlockPanel({ p, b, path, setSel }) {
  const up = (fn, k) => editPage(p.id, x => fn(at(x, path)), k && path + k), cut = path.lastIndexOf('/'), list = path.slice(0, cut), n = +path.slice(cut + 1), len = at(p, list).length;
  const shift = d => { editPage(p.id, x => { const l = at(x, list); l.splice(n + d, 0, ...l.splice(n, 1)); }); setSel(`${list}/${n + d}`); };
  const crop = b.ratio ? [[66.667, '3:2'], [75, '4:3'], [100, 'Square'], [125, '4:5']].find(([r]) => Math.abs(r - b.ratio) < .5)?.[0] ?? 'as is' : 0;
  return html`<aside class="panel"><header><h2>${NAMES[b.type]}</h2><button class="quiet" onClick=${() => setSel(null)}>Close</button></header>
    ${b.type === 'text' && html`<p class="small">Type straight onto the page. Select words to make them bold, italic or a link.</p><${Group} label="Position"><${Choice} label="Position" value=${b.float || ''} options=${[['', 'Full'], ['left', 'Left half'], ['right', 'Right half']]} onPick=${v => up(x => { if (v) { x.float = v; x.span = 6; } else { delete x.float; delete x.span; } })}/><//>`}
    ${b.type === 'image' && html`<${Group} label="Crop"><${Choice} label="Crop" value=${crop} options=${[[0, 'None'], [66.667, '3:2'], [75, '4:3'], [100, 'Square'], [125, '4:5'], ...(crop === 'as is' ? [['as is', 'Current']] : [])]} onPick=${v => up(x => { if (v === 0) delete x.ratio; else if (v !== 'as is') x.ratio = v; })}/><//>
      ${b.ratio && html`<${Focus} b=${b} up=${up}/>`}
      <div class="field"><span>Caption</span><${RichText} label="Caption" value=${b.caption} onChange=${v => up(x => { if (v) x.caption = v; else delete x.caption; }, 'cap')}/></div>
      <${Field} label="Description for people who can’t see it"><${Text} value=${b.alt} onInput=${v => up(x => { if (v) x.alt = v; else delete x.alt; }, 'alt')}/><//>
      <${Field} label="Opens this link when clicked"><${Text} value=${b.link} placeholder="Nothing" onInput=${v => up(x => { if (v) x.link = v; else delete x.link; }, 'link')}/><//>
      <button class="line" onClick=${async () => { const [i] = await st.addImages(await pickFiles(false), p.id); if (i) up(x => { delete x.focus; Object.assign(x, i); }); }}>Replace image</button>`}
    ${b.type === 'gallery' && html`<${Group} label="Images across"><${Choice} label="Images across" value=${b.columns} options=${[2, 3, 4, 5].map(k => [k, k])} onPick=${v => up(x => { x.columns = v; })}/><//>
      <${Group} label="Shape"><${Choice} label="Shape" value=${b.fit} options=${[['fit', 'Whole image'], ['fill', 'Cropped square']]} onPick=${v => up(x => { x.fit = v; })}/><//>
      <${Check} value=${b.lightbox} onPick=${v => up(x => { x.lightbox = v; })}>Open full size when clicked<//>
      <div class="field"><span>Images, drag to reorder</span><${Sort} list="mini" class="chips" onMove=${(_, a, __, z) => up(x => { x.items.splice(z, 0, ...x.items.splice(a, 1)); })}>${b.items.map((i, k) => html`<span class="item chip" key=${i.src + k}><${Img} src=${thumb(i)} orig=${i.src}/><button aria-label="Remove image" onClick=${() => up(x => { x.items.splice(k, 1); })}></button></span>`)}<//></div>
      <button class="line" onClick=${async () => { const got = await st.addImages(await pickFiles(), p.id); if (got.length) up(x => { x.items.push(...got); }); }}>Add images</button>`}
    ${b.type === 'button' && html`<${Field} label="Words"><${Text} value=${b.label} onInput=${v => up(x => { x.label = v; }, 'label')}/><//><${Field} label="Link"><${Text} value=${b.href} placeholder="https://" onInput=${v => up(x => { x.href = v; }, 'href')}/><//><${Group} label="Position"><${Choice} label="Position" value=${b.align} options=${[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]} onPick=${v => up(x => { x.align = v; })}/><//>`}
    ${b.type === 'embed' && html`<${Field} label="Link or embed code" hint="YouTube, Vimeo, Matterport, or any embed code"><${Text} value=${b.src} placeholder="https://" onInput=${v => up(x => Object.assign(x, embedOf(v, x)), 'src')}/><//>`}
    ${b.type === 'spacer' && html`<${Group} label="Height"><${Choice} label="Height" value=${b.size || 0} options=${[[1, 'Small'], [2, 'Medium'], [4, 'Large']]} onPick=${v => up(x => { x.size = v; delete x.ratio; })}/><//>`}
    ${b.type === 'form' && html`<${Field} label="Button"><${Text} value=${b.submit} onInput=${v => up(x => { x.submit = v; }, 'sub')}/><//><${Field} label="Message after sending"><${Text} value=${b.thanks} onInput=${v => up(x => { x.thanks = v; }, 'thx')}/><//>`}
    <div class="row-btns"><button class="line" disabled=${!n} onClick=${() => shift(-1)}>Move up</button><button class="line" disabled=${n === len - 1} onClick=${() => shift(1)}>Move down</button><button class="line" onClick=${() => { editPage(p.id, x => { at(x, list).splice(n, 1); tidy(x); }); setSel(null); set({ notice: { text: `${NAMES[b.type]} removed.`, action: ['Undo', st.undo] } }); }}>Remove</button></div></aside>`;
}
const Focus = ({ b, up }) => html`<div class="field"><span>Centre the crop on</span><button type="button" class="focus" aria-label="Click the most important part of the image" onClick=${e => { const r = e.currentTarget.getBoundingClientRect(), v = [(e.clientX - r.x) / r.width, (e.clientY - r.y) / r.height].map(n => Math.round(Math.min(1, Math.max(0, n)) * 100) / 100); up(x => { x.focus = v; }); }}><${Img} src=${thumb(b)} orig=${b.src}/><i style=${`left:${(b.focus?.[0] ?? .5) * 100}%;top:${(b.focus?.[1] ?? .5) * 100}%`}></i></button><small>Click the part that should always show</small></div>`;
function embedOf(v, x) {
  v = v.trim();
  if (/<iframe/i.test(v)) { const f = new DOMParser().parseFromString(v, 'text/html').querySelector('iframe'); return { src: f?.getAttribute('src') || '', w: +f?.getAttribute('width') || x.w, h: +f?.getAttribute('height') || x.h }; }
  const y = /(?:youtube\.com\/(?:watch\?.*?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/.exec(v), m = /vimeo\.com\/(?:video\/)?(\d+)/.exec(v);
  return { src: y ? `https://www.youtube-nocookie.com/embed/${y[1]}` : m ? `https://player.vimeo.com/video/${m[1]}` : v, ...((y || m) && { w: 1280, h: 720 }) };
}

// ============================== past versions, settings ==============================
function History() {
  const [list, setList] = useState(null), [busy, setBusy] = useState(null), [err, setErr] = useState('');
  useEffect(() => { st.history().then(setList, e => setErr(e.message)); }, []);
  const when = d => new Date(d).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  return html`<div class="plainview"><h1>Past versions</h1><p>Every time you publish, the whole site is kept. Bring any version back, look it over, then publish it.</p>
    ${err && html`<p class="bad">${err}</p>`}${!list && !err && html`<p>Loading…</p>`}${list && !list.length && html`<p>Nothing here yet. Your first publish will show up.</p>`}
    <ol class="past">${list?.map((c, i) => html`<li><div><b>${c.message}</b><span>${when(c.date)}</span></div>${i === 0 ? html`<span>Current</span>` : html`<button class="line" disabled=${!!busy} onClick=${async () => { setBusy(c.commit); try { await st.restore(c.commit, when(c.date)); } catch (e) { setErr(e.message); setBusy(null); } }}>${busy === c.commit ? 'Opening…' : 'Bring back'}</button>`}</li>`)}</ol></div>`;
}
function Settings() {
  const { site, pages } = S.draft;
  return html`<div class="plainview"><h1>Settings</h1>
    <${Field} label="Name at the top of the site"><${Text} value=${site.title} onInput=${v => edit(d => { d.site.title = v; }, 'title')}/><//>
    <${Field} label="Home page" hint="What people see first"><select value=${site.home} onChange=${e => edit(d => { d.site.home = e.target.value; })}>${Object.values(pages).map(p => html`<option value=${p.id}>${label(p)}</option>`)}</select><//>
    <p>To rename, reorder or add menu sections, go to <a href="#/" onClick=${e => { e.preventDefault(); go({ name: 'overview' }); }}>all pages</a>.</p>
    <p class="small">Signed in as ${S.user?.email}.</p></div>`;
}

// ============================== app ==============================
function App() {
  const [menu, setMenu] = useState(false), [prev, setPrev] = useState(null), [pub, setPub] = useState(false);
  useEffect(() => { const k = e => { if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || S.phase !== 'ready') return; if (e.target.closest?.('dialog')) return; e.preventDefault(); e.shiftKey ? st.redo() : st.undo(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  if (S.phase !== 'ready') return html`<${Door}/>`;
  const v = S.view;
  return html`<div class="studio"><${Rail} open=${menu} close=${() => setMenu(false)}/>${menu && html`<div class="shade" onClick=${() => setMenu(false)}></div>`}
    <div class="main"><${Bar} onMenu=${() => setMenu(!menu)} onPreview=${() => setPrev(v.id || S.draft.site.home)} onPublish=${() => setPub(true)}/><${Notice}/>
      <main>${v.name === 'page' && S.draft.pages[v.id] ? html`<${PageView} id=${v.id} key=${v.id}/>` : v.name === 'history' ? html`<${History}/>` : v.name === 'settings' ? html`<${Settings}/>` : html`<${Overview}/>`}</main></div>
    ${prev && html`<${Preview} id=${prev} onClose=${() => setPrev(null)}/>`}${pub && html`<${PublishDialog} onClose=${() => setPub(false)}/>`}</div>`;
}
const draw = () => render(html`<${App}/>`, document.getElementById('app'));
st.subscribe(draw); // the store is the only source of truth: any change redraws from the top
draw();
st.start();
