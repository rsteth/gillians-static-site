(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, narrow = matchMedia('(max-width: 800px)');

  // ---- sidebar folders: one open at a time, sliding ----
  const slide = (el, open, ms) => {
    const from = el.offsetHeight, to = open ? el.firstElementChild.offsetHeight : 0;
    el.style.height = to + 'px';
    const done = () => { el.style.height = ''; el.parentNode.classList.toggle('open', open); fitMeta(); };
    if (still) return done();
    el.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: ms, easing: 'cubic-bezier(.23,1,.32,1)' }).onfinish = done;
  };
  $$('.nav .folder > button').forEach(b => b.addEventListener('click', () => {
    const li = b.parentNode, open = !li.classList.contains('open');
    $$('.nav .folder.open').forEach(o => { if (o !== li || !open) { slide($('.sub', o), false, 250); $('button', o).setAttribute('aria-expanded', false); } });
    if (open) { slide($('.sub', li), true, 250); b.setAttribute('aria-expanded', true); }
  }));

  // ---- mobile menu ----
  const menu = $('.menu'), mnav = $('.mobile-nav');
  menu.addEventListener('click', () => {
    const open = menu.getAttribute('aria-expanded') !== 'true';
    menu.setAttribute('aria-expanded', open);
    mnav.classList.toggle('open', open);
    mnav.style.height = open ? mnav.firstElementChild.offsetHeight + 'px' : '0px';
  });

  // ---- gallery pages ----
  const g = $('[data-gallery]');
  let fitMeta = () => {};
  if (g && $('.slide', g)) {
    const slides = $$('.slide', g), thumbs = $$('.thumb', g), wall = $('.thumbnails', g), GUTTER = 10, MIN = 370;
    let at = 0;

    // Masonry: each image goes to whichever column is currently shortest.
    const lay = () => {
      const w = wall.clientWidth;
      if (!w) return;
      const n = Math.max(1, Math.floor(w / MIN)), cw = (w - GUTTER * (n - 1)) / n, y = Array(n).fill(0);
      wall.classList.add('laid');
      thumbs.forEach(t => {
        const c = y.indexOf(Math.min(...y)), [a, b] = t.style.getPropertyValue('--r').split('/'), h = Math.floor(cw * b / a);
        Object.assign(t.style, { left: c * (cw + GUTTER) + 'px', top: y[c] + 'px', width: cw + 'px', height: h + 'px' });
        y[c] += h + GUTTER;
      });
      wall.style.height = Math.max(...y) - GUTTER + 'px';
    };

    const meta = document.createElement('aside');
    meta.className = 'meta';
    meta.innerHTML = '<div class="caps"></div><div class="ctl"><button type="button">prev</button> / <button type="button">next</button></div><button type="button" class="back">show thumbnails</button>';
    slides.forEach(s => { const d = document.createElement('div'), i = document.createElement('div'); i.innerHTML = $('figcaption', s).innerHTML; d.append(i); $('.caps', meta).append(d); });
    g.append(meta);
    if (slides.length < 2) $('.ctl', meta).remove();
    const zones = ['prev', 'all', 'next'].map(z => { const b = document.createElement('button'); b.type = 'button'; b.className = 'zone ' + z; b.tabIndex = -1; b.setAttribute('aria-hidden', true); $('.stage', g).append(b); return b; });

    // Captions sit under the menu; when the window is too short they move to a card bottom-right.
    fitMeta = () => {
      if (narrow.matches) return;
      const tall = Math.max(...$$('.caps > div > div', meta).map(e => e.offsetHeight)), sub = Math.max(0, ...$$('.nav .sub').map(e => e.offsetHeight));
      document.body.classList.toggle('tight', innerHeight <= $('.side').offsetHeight + sub + 100 + tall + 30);
    };
    const warm = i => { const im = $('img', slides[i]), p = new Image(); p.sizes = im.sizes; p.srcset = im.srcset; };
    const show = i => {
      const n = slides.length, old = at;
      at = (i + n) % n;
      slides.forEach((s, k) => { s.classList.toggle('on', k === at); s.classList.toggle('was', k === old && old !== at); });
      $$('.caps > div', meta).forEach((d, k) => d.classList.toggle('on', k === at));
      setTimeout(() => slides.forEach(s => s.classList.remove('was')), 600);
      warm((at + 1) % n); warm((at - 1 + n) % n);
    };
    const open = (i, push) => {
      const was = g.classList.contains('thumbs');
      g.classList.remove('thumbs');
      show(i);
      if (was) scrollTo(0, 0);
      if (push) history[was ? 'pushState' : 'replaceState'](null, '', '#' + slides[at].id);
      fitMeta();
    };
    const all = push => { g.classList.add('thumbs'); if (push) history.pushState(null, '', location.pathname + location.search); lay(); };
    const step = d => open(at + d, true);

    thumbs.forEach((t, i) => t.addEventListener('click', e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); open(i, true); }));
    const [prev, next] = $$('.ctl button', meta);
    prev?.addEventListener('click', () => step(-1)); next?.addEventListener('click', () => step(1));
    $('.back', meta).addEventListener('click', () => all(true));
    zones[0].addEventListener('click', () => step(-1)); zones[1].addEventListener('click', () => all(true)); zones[2].addEventListener('click', () => step(1));
    addEventListener('keydown', e => {
      if (g.classList.contains('thumbs') || narrow.matches || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'Escape') all(true);
    });
    const route = () => {
      const i = slides.findIndex(s => s.id === decodeURIComponent(location.hash.slice(1)));
      if (i < 0) all(false); else if (!narrow.matches) open(i, false);
    };
    addEventListener('popstate', route);
    addEventListener('resize', () => { lay(); fitMeta(); });
    g.classList.add('ready');
    route();
  }

  // ---- lightbox for image grids ----
  const boxes = $$('.grid').filter(b => $('[data-lightbox]', b));
  if (boxes.length) {
    const d = document.createElement('dialog');
    d.className = 'lightbox';
    d.innerHTML = '<button type="button" class="x" aria-label="Close"></button><button type="button" class="p" aria-label="Previous"></button><button type="button" class="n" aria-label="Next"></button><img alt="">';
    document.body.append(d);
    const im = $('img', d);
    let set = [], i = 0;
    const go = k => { i = (k + set.length) % set.length; const s = $('img', set[i]); im.src = set[i].href; im.alt = s.alt; if (!still) im.animate([{ opacity: 0 }, { opacity: 1 }], 300); };
    boxes.forEach(b => { const links = $$('[data-lightbox]', b); links.forEach((a, k) => a.addEventListener('click', e => { e.preventDefault(); set = links; d.classList.toggle('one', set.length < 2); d.showModal(); document.documentElement.style.overflow = 'hidden'; go(k); })); });
    $('.x', d).addEventListener('click', () => d.close());
    $('.p', d).addEventListener('click', () => go(i - 1)); $('.n', d).addEventListener('click', () => go(i + 1));
    d.addEventListener('click', e => { if (e.target === d) d.close(); });
    d.addEventListener('close', () => { document.documentElement.style.overflow = ''; im.removeAttribute('src'); });
    d.addEventListener('keydown', e => { if (e.key === 'ArrowRight') go(i + 1); if (e.key === 'ArrowLeft') go(i - 1); });
    let sx = 0;
    d.addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
    d.addEventListener('touchend', e => { const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 50) go(i + (dx < 0 ? 1 : -1)); });
  }

  // ---- contact form ----
  $$('form.contact').forEach(f => f.addEventListener('submit', async e => {
    e.preventDefault();
    const msg = $('.msg', f), btn = $('button', f), say = t => { msg.textContent = t; msg.hidden = false; };
    btn.disabled = true;
    try {
      if (!f.dataset.api) throw 0;
      const r = await fetch(f.dataset.api + '/contact', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(f))) });
      if (!r.ok) throw 0;
      f.replaceChildren(Object.assign(document.createElement('p'), { textContent: f.dataset.thanks }));
    } catch { say('Unable to submit form. Please try again later.'); btn.disabled = false; }
  }));
})();
