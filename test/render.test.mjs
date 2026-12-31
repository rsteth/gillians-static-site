import test from 'node:test';
import assert from 'node:assert/strict';
import { renderPage, redirects, renderRedirect, variants, plain } from '../src/render.mjs';

const gallery = { id: 'g', type: 'gallery', path: '/2022/23', title: '2022', navLabel: '2022 <x>', items: [{ id: 'i1', src: 'media/g/a.jpg', w: 1200, h: 800, title: 'A "quoted" <b>', caption: '<p>2022</p><p>oil on canvas</p>' }] };
const page = { id: 'p', type: 'page', path: '/about', title: 'About', navLabel: 'About', rows: [{ cols: [{ span: 12, blocks: [
  { type: 'text', html: '<p><a href="/2022/23">work</a> <a href="https://x.y">x</a></p>' }, { type: 'embed', src: 'javascript:alert(1)' }, { type: 'mystery' },
] }] }] };
const ctx = base => ({ site: { title: 'NAME', url: 'https://site.example', home: 'g', nav: [{ label: 'WORK', path: '/painting', pages: ['g', 'deleted'] }], navSecondary: [{ page: 'p' }], redirects: { '/old': 'p' } },
  pages: new Map([['g', gallery], ['p', page]]), config: {}, base, image: (s, w) => `${base}/${s}-${w}`, asset: f => `${base}/assets/${f}` });

test('text from the editor is escaped', () => {
  const h = renderPage(ctx(''), gallery);
  assert.ok(h.includes('A &quot;quoted&quot; &lt;b&gt;') && !h.includes('<b>') && h.includes('2022 &lt;x&gt;'));
  assert.ok(h.includes('alt="A &quot;quoted&quot; &lt;b&gt;, 2022 oil on canvas"'));
});
test('links work when the site lives under a sub-path', () => {
  const h = renderPage(ctx('/repo'), page);
  assert.ok(h.includes('href="/repo/2022/23"') && h.includes('href="https://x.y"') && h.includes('href="/repo/about"') && h.includes('href="/repo/"'));
  assert.ok(h.includes('<link rel="canonical" href="https://site.example/about">'));
});
test('unknown blocks, unsafe embeds and missing pages are left out', () => {
  const h = renderPage(ctx(''), page);
  assert.ok(!h.includes('javascript:') && !h.includes('mystery') && !h.includes('undefined') && !h.includes('deleted'));
});
test('old addresses forward', () => {
  assert.deepEqual(redirects(ctx('/r')), [['/painting', '/r/'], ['/old', '/r/about']]);
  assert.ok(!renderRedirect(ctx(''), '/a"</script>').includes('"</script>'));
});
test('image sizes never upscale', () => {
  assert.deepEqual(variants(400), [400]); assert.deepEqual(variants(1500), [500, 1000, 1500]); assert.deepEqual(variants(2500), [500, 1000, 1500, 2500]);
  assert.equal(plain('<p>a &amp; b</p><p>c<br>d</p>'), 'a & b c d');
});
