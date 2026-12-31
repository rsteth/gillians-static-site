// Small shared pieces: rich text, drag-to-sort, fields, dialogs.
import { html, useState, useEffect, useRef, useLayoutEffect } from './vendor/preact.js';
import Sortable from './vendor/sortable.js';
import { config, S } from './store.js';
export { html, useState, useEffect, useRef, useLayoutEffect };

export const Img = ({ src, orig, alt = '', ...p }) => html`<img src=${src} alt=${alt} draggable=${false} onError=${e => {
  // Published but the new sizes aren't live yet: use the original from the repository.
  const raw = `https://raw.githubusercontent.com/${config.repo}/${config.branch}/${orig}`;
  if (orig && !S.uploads[orig] && e.target.src !== raw) e.target.src = raw;
}} ...${p}/>`;

export const Field = ({ label, hint, children }) => html`<label class="field"><span>${label}</span>${children}${hint && html`<small>${hint}</small>`}</label>`;
export const Group = ({ label, children }) => html`<div class="field"><span>${label}</span>${children}</div>`; // for buttons: a <label> would press the first one
export const Text = ({ value, onInput, ...p }) => html`<input type="text" value=${value ?? ''} onInput=${e => onInput(e.target.value)} ...${p}/>`;
export const Choice = ({ value, options, onPick, label }) => html`<div class="choice" role="group" aria-label=${label}>${options.map(([v, t]) => html`<button type="button" class=${v === value ? 'on' : ''} aria-pressed=${v === value} onClick=${() => onPick(v)}>${t}</button>`)}</div>`;
export const Check = ({ value, onPick, children }) => html`<label class="check"><input type="checkbox" checked=${!!value} onChange=${e => onPick(e.target.checked)}/><span>${children}</span></label>`;

export function pickFiles(multiple = true) {
  return new Promise(ok => { const i = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple }); i.onchange = () => ok([...i.files]); i.oncancel = () => ok([]); i.click(); });
}

export function Dialog({ title, children, onClose, wide }) {
  const ref = useRef();
  useEffect(() => { const d = ref.current; d.showModal(); return () => d.close(); }, []);
  return html`<dialog ref=${ref} class=${`dialog ${wide ? 'wide' : ''}`} aria-label=${title} onCancel=${e => { e.preventDefault(); onClose(); }} onMouseDown=${e => e.target === ref.current && onClose()}>
    <div class="dialog-in"><header><h2>${title}</h2><button type="button" class="quiet" onClick=${onClose}>Close</button></header>${children}</div></dialog>`;
}

// ---------- drag to sort ----------
// SortableJS moves the DOM; we put it back and let the data drive the change instead.
export function Sort({ list, group, handle, onMove, class: cls, children, draggable = '.item', ...p }) {
  const ref = useRef(), cb = useRef();
  cb.current = onMove;
  useEffect(() => {
    const s = Sortable.create(ref.current, { group, handle, draggable, animation: 160, delay: 180, delayOnTouchOnly: true, touchStartThreshold: 6, ghostClass: 'ghost', chosenClass: 'lifted', scrollSensitivity: 90, filter: 'input,textarea,select,[contenteditable]', preventOnFilter: false,
      onStart: () => document.body.classList.add('dragging'),
      onEnd: e => {
        document.body.classList.remove('dragging');
        const { item, from, to, oldIndex, oldDraggableIndex: a, newDraggableIndex: b } = e;
        item.remove(); from.insertBefore(item, from.children[oldIndex] || null);
        if (from !== to || a !== b) cb.current(from.dataset.list, a, to.dataset.list, b);
      } });
    return () => s.destroy();
  }, []);
  return html`<div ref=${ref} data-list=${list} class=${cls} ...${p}>${children}</div>`;
}

// ---------- rich text ----------
const OK = new Set(['P', 'BR', 'H1', 'H2', 'H3', 'H4', 'STRONG', 'EM', 'U', 'A', 'UL', 'OL', 'LI', 'BLOCKQUOTE']);
const SWAP = { B: 'strong', I: 'em', DIV: 'p' };
export function clean(root) {
  const walk = n => {
    if (n.nodeType === 3) return n.data.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    if (n.nodeType !== 1 || /^(SCRIPT|STYLE|META|TITLE)$/.test(n.tagName)) return '';
    const inner = [...n.childNodes].map(walk).join(''), st = n.style || {}, name = OK.has(n.tagName) ? n.tagName.toLowerCase() : SWAP[n.tagName];
    if (n.tagName === 'BR') return '<br>';
    if (!name) { // spans from pasted text: keep only real emphasis
      let s = inner;
      if (/^(bold|[6-9]00)$/.test(st.fontWeight)) s = `<strong>${s}</strong>`;
      if (st.fontStyle === 'italic') s = `<em>${s}</em>`;
      if (/underline/.test(st.textDecoration || st.textDecorationLine)) s = `<u>${s}</u>`;
      return s;
    }
    let at = '';
    if (name === 'a') {
      const h = n.getAttribute('href') || '';
      if (!/^(https?:|mailto:|tel:|\/(?!\/))/i.test(h)) return inner;
      at = ` href="${h.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"${/^https?:/i.test(h) ? ' target="_blank"' : ''}`;
    } else if (/^(p|h\d)$/.test(name) && /^(center|right)$/.test(st.textAlign)) at = ` style="text-align:${st.textAlign}"`;
    return `<${name}${at}>${inner}</${name}>`;
  };
  return [...root.childNodes].map(walk).join('').replace(/<(p|h\d)([^>]*)><br><\/\1>/g, '<$1$2></$1>').replace(/^(\s*<p><\/p>)+$/, '');
}
const shown = h => (h || '<p></p>').replace(/<(p|h\d)([^>]*)><\/\1>/g, '<$1$2><br></$1>');

export function RichText({ value, onChange, full, label, class: cls }) {
  const ref = useRef(), last = useRef(), [on, setOn] = useState(false), [, tick] = useState(0), [link, setLink] = useState(null);
  useLayoutEffect(() => { if (value !== last.current) { ref.current.innerHTML = shown(value); last.current = value; } }, [value]);
  const emit = () => { const h = clean(ref.current); if (h !== last.current) { last.current = h; onChange(h); } };
  const run = (c, v) => { ref.current.focus(); document.execCommand('defaultParagraphSeparator', false, 'p'); document.execCommand('styleWithCSS', false, false); document.execCommand(c, false, v); emit(); tick(x => x + 1); };
  const q = c => { try { return on && document.queryCommandState(c); } catch { return false; } };
  const block = on ? (document.queryCommandValue('formatBlock') || 'p').toLowerCase() : 'p';
  const B = (t, title, act, active) => html`<button type="button" title=${title} aria-label=${title} aria-pressed=${!!active} class=${active ? 'on' : ''} onMouseDown=${e => e.preventDefault()} onClick=${act}>${t}</button>`;
  const startLink = () => { const s = getSelection(); if (!s.rangeCount) return; const a = s.anchorNode?.parentElement?.closest('a'); setLink({ range: s.getRangeAt(0).cloneRange(), url: a?.getAttribute('href') || '', a, none: s.isCollapsed && !a }); };
  const saveLink = url => {
    const { range, a } = link; setLink(null); ref.current.focus();
    const s = getSelection(); s.removeAllRanges(); if (a) range.selectNodeContents(a); s.addRange(range);
    url = url.trim();
    if (!url) return run('unlink');
    if (/^[^\s@/]+@[^\s@]+\.\w+$/.test(url)) url = `mailto:${url}`; else if (!/^(https?:|mailto:|tel:|\/)/i.test(url)) url = `https://${url}`;
    run('createLink', url);
  };
  return html`<div class=${`rich ${cls || ''} ${on || link ? 'on' : ''}`}>
    <div class="tools" role="toolbar" aria-label="Text formatting">
      ${full && html`<select aria-label="Text style" value=${/^h[1-4]$/.test(block) ? block : 'p'} onChange=${e => run('formatBlock', e.target.value)}><option value="p">Text</option><option value="h1">Large heading</option><option value="h2">Heading</option><option value="h3">Small heading</option></select>`}
      ${B(html`<b>B</b>`, 'Bold', () => run('bold'), q('bold'))}${B(html`<i>I</i>`, 'Italic', () => run('italic'), q('italic'))}
      ${B('Link', 'Add or edit a link', startLink)}
      ${full && html`${B('Left', 'Align left', () => run('justifyLeft'), !q('justifyCenter') && !q('justifyRight'))}${B('Centre', 'Centre', () => run('justifyCenter'), q('justifyCenter'))}`}
    </div>
    ${link && (link.none ? html`<p class="linkbox">Select the words to link first. <button type="button" onClick=${() => setLink(null)}>OK</button></p>`
      : html`<form class="linkbox" onSubmit=${e => { e.preventDefault(); saveLink(e.target.elements.u.value); }}><input name="u" type="text" placeholder="Web or email address" value=${link.url} ref=${e => e && !e.dataset.f && (e.dataset.f = 1, e.focus())}/><button>${link.url ? 'Save' : 'Add link'}</button>${link.a && html`<button type="button" onClick=${() => saveLink('')}>Remove</button>`}<button type="button" onClick=${() => setLink(null)}>Cancel</button></form>`)}
    <div ref=${ref} class="edit" contenteditable="true" role="textbox" aria-multiline="true" aria-label=${label} spellcheck=${true}
      onFocus=${() => { setOn(true); document.execCommand('defaultParagraphSeparator', false, 'p'); }} onBlur=${() => { emit(); setOn(false); }} onInput=${emit} onKeyUp=${() => tick(x => x + 1)} onMouseUp=${() => tick(x => x + 1)}
      onClick=${e => e.target.closest('a') && e.preventDefault()}
      onPaste=${e => {
        e.preventDefault();
        const h = e.clipboardData.getData('text/html'), d = h && new DOMParser().parseFromString(h, 'text/html');
        if (d) document.execCommand('insertHTML', false, clean(d.body)); else document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
        emit();
      }}></div></div>`;
}
