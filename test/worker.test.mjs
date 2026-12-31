import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../worker/src/app.js';
import { verifyGoogle } from '../worker/src/google.js';
import { seal } from '../worker/src/session.js';
import { githubStore, Conflict } from '../worker/src/github.js';

const CID = 'client-1', ORIGIN = 'https://site.example', NOW = Date.now();
const env = { GOOGLE_CLIENT_ID: CID, ALLOWED_EMAILS: 'artist@example.com, Helper@Example.com', ALLOWED_ORIGINS: ORIGIN, SESSION_SECRET: 'x'.repeat(40) };
const b64 = x => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
const rsa = () => crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const google = await rsa(), stranger = await rsa();
const jwk = { ...await crypto.subtle.exportKey('jwk', google.publicKey), kid: 'k1' };
const fetcher = async () => new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'cache-control': 'max-age=60' } });
const idToken = async (claims = {}, { key = google, head = {} } = {}) => {
  const s = `${b64({ alg: 'RS256', kid: 'k1', ...head })}.${b64({ iss: 'https://accounts.google.com', aud: CID, exp: NOW / 1000 + 600, email: 'Artist@example.com', email_verified: true, given_name: 'A', ...claims })}`;
  return `${s}.${Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key.privateKey, Buffer.from(s))).toString('base64url')}`;
};
const verify = (t, c, o) => verifyGoogle(t, c, { ...o, fetcher });
const saved = [], mails = [];
const store = () => ({ load: async at => ({ at, version: 'v1' }), history: async () => [], status: async () => 'live', blob: async () => 'b'.repeat(40),
  publish: async p => { if (p.version !== 'v1') throw new Conflict(); saved.push(p); return { commit: 'c', version: 'v2' }; } });
const app = createApp({ store, verify, sendMail: async (_, m) => { mails.push(m); } });
const call = (method, path, { body, token, origin = ORIGIN, headers = {} } = {}) => app(new Request(`https://api.example${path}`, { method, headers: { ...(origin && { origin }), ...(token && { authorization: `Bearer ${token}` }), ...headers }, ...(body && { body: typeof body === 'string' ? body : JSON.stringify(body) }) }), env);
const signIn = async () => (await (await call('POST', '/session', { body: { credential: await idToken() } })).json()).token;

test('an allow-listed Google account can sign in and load content', async () => {
  const token = await signIn();
  const r = await call('GET', '/content', { token });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), ORIGIN);
});

test('bad Google tokens are refused', async () => {
  const cases = {
    'signed by someone else': await idToken({}, { key: stranger }),
    'for another app': await idToken({ aud: 'other' }),
    'expired': await idToken({ exp: NOW / 1000 - 1 }),
    'wrong issuer': await idToken({ iss: 'https://evil.example' }),
    'unverified email': await idToken({ email_verified: false }),
    'alg none': `${b64({ alg: 'none', kid: 'k1' })}.${b64({ email: 'artist@example.com' })}.x`,
    'unknown key': await idToken({}, { head: { kid: 'zzz' } }),
    'tampered claims': await idToken({ email: 'other@example.com' }).then(async t => { const [h, , s] = t.split('.'); return `${h}.${b64({ iss: 'https://accounts.google.com', aud: CID, exp: NOW / 1000 + 600, email: 'artist@example.com', email_verified: true })}.${s}`; }),
    'garbage': 'hello', 'missing': undefined,
  };
  for (const [name, credential] of Object.entries(cases)) assert.equal((await call('POST', '/session', { body: { credential } })).status, 401, name);
});

test('a valid Google account that is not on the list gets no access', async () => {
  const r = await call('POST', '/session', { body: { credential: await idToken({ email: 'someone@gmail.com' }) } });
  assert.equal(r.status, 403);
  assert.equal((await r.json()).token, undefined);
});

test('every private route needs a session; forged, expired and revoked ones fail', async () => {
  const day = 864e5, mk = (o, s = env.SESSION_SECRET) => seal({ email: 'artist@example.com', exp: NOW + day, ...o }, s);
  const bad = [undefined, 'a.b', await mk({}, 'y'.repeat(40)), await mk({ exp: NOW - 1 }), await mk({ email: 'removed@example.com' })];
  for (const [m, p] of [['GET', '/content'], ['GET', '/history'], ['GET', `/status?commit=${'a'.repeat(40)}`], ['POST', '/blob'], ['POST', '/publish']])
    for (const token of bad) assert.equal((await call(m, p, { token, ...(m === 'POST' && { body: {} }) })).status, 401, `${m} ${p}`);
  assert.equal(saved.length, 0);
});

test('publishing can only touch content and media', async () => {
  const token = await signIn(), page = { path: 'content/pages/a.json', text: '{"id":"a"}' };
  const send = files => call('POST', '/publish', { token, body: { version: 'v1', files } });
  for (const f of [
    { path: '.github/workflows/deploy.yml', text: '{}' }, { path: 'content/pages/../../x.json', text: '{}' }, { path: 'content/pages/a.js', text: '{}' },
    { path: 'src/build.mjs', text: '{}' }, { path: 'media/a/x.svg', sha: 'a'.repeat(40) }, { path: 'media/a/x.jpg', text: 'x' }, { path: 'media/a/x.jpg', delete: true },
    { path: 'content/site.json', delete: true }, { path: 'content/pages/a.json', text: '{"id":"b"}' }, { path: 'content/pages/a.json', text: 'nope' }, {}, null,
  ]) assert.equal((await send([page, f])).status, 400, JSON.stringify(f));
  assert.equal(saved.length, 0);
  assert.equal((await send([page, { path: 'media/a/x-1.jpg', sha: 'a'.repeat(40) }, { path: 'content/pages/b.json', delete: true }])).status, 200);
  assert.equal(saved.length, 1);
});

test('publishing over someone else’s change is refused', async () => {
  const r = await call('POST', '/publish', { token: await signIn(), body: { version: 'old', files: [{ path: 'content/site.json', text: '{}' }] } });
  assert.equal(r.status, 409);
});

test('other websites cannot call the editor', async () => {
  const token = await signIn();
  for (const origin of ['https://evil.example', 'https://site.example.evil.com', null]) {
    const r = await call('GET', '/content', { token, origin });
    assert.equal(r.status, 403); assert.equal(r.headers.get('access-control-allow-origin'), null);
  }
  assert.equal((await call('OPTIONS', '/publish', { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call('OPTIONS', '/publish')).status, 204);
});

test('oversized uploads are refused before being read', async () => {
  const token = await signIn();
  assert.equal((await call('POST', '/blob', { token, body: '{}', headers: { 'content-length': '99999999' } })).status, 413);
});

test('contact form: sends once, ignores bots, rejects header injection', async () => {
  const ok = { fname: 'Jo', lname: 'Lee\r\nBcc: x@y.z', email: 'jo@example.com', subject: 'Hi\nBcc: a@b.c', message: 'Hello' };
  assert.equal((await call('POST', '/contact', { body: ok })).status, 200);
  assert.equal(mails.length, 1);
  assert.ok(!/[\r\n]/.test(mails[0].name + mails[0].subject));
  assert.equal((await call('POST', '/contact', { body: { ...ok, website: 'spam' } })).status, 200);
  assert.equal((await call('POST', '/contact', { body: { ...ok, email: 'nope' } })).status, 400);
  assert.equal((await call('POST', '/contact', { body: { ...ok, message: '' } })).status, 400);
  assert.equal(mails.length, 1);
});

test('GitHub store: one commit per publish, retries a race, detects a conflict', async () => {
  const log = []; let race = true, content = 'c1';
  const gh = async (url, init = {}) => {
    const p = url.replace('https://api.github.com/repos/o/r', ''), m = init.method || 'GET'; log.push(`${m} ${p}`);
    const R = (d, s = 200) => new Response(JSON.stringify(d), { status: s });
    if (p === '/git/ref/heads/main') return R({ object: { sha: 'h1' } });
    if (p === '/git/commits/h1') return R({ tree: { sha: 't1' } });
    if (p === '/git/trees/t1') return R({ tree: [{ path: 'content', sha: content }, { path: 'src', sha: 's' }] });
    if (p === '/git/trees' ) { assert.equal(JSON.parse(init.body).base_tree, 't1'); return R({ sha: 't2' }); }
    if (p === '/git/commits') return R({ sha: 'h2' });
    if (p === '/git/refs/heads/main') { assert.equal(JSON.parse(init.body).force, false); if (race) { race = false; return R({}, 422); } return R({}); }
    if (p === '/git/trees/t2') return R({ tree: [{ path: 'content', sha: 'c2' }] });
    throw new Error(p);
  };
  const s = githubStore({ GITHUB_REPO: 'o/r', GITHUB_TOKEN: 't' }, gh), req = { version: 'c1', files: [{ path: 'content/site.json', text: '{}' }], message: 'm', author: {} };
  assert.deepEqual(await s.publish(req), { commit: 'h2', version: 'c2' });
  assert.equal(log.filter(l => l.startsWith('PATCH')).length, 2);
  content = 'changed';
  await assert.rejects(s.publish(req), Conflict);
});
