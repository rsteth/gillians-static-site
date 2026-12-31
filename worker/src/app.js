// The site's only server code. It does three things:
//   1. lets allow-listed Google accounts sign in,
//   2. lets them save content/ and media/ (and nothing else) to the repository,
//   3. emails contact-form messages.
import { verifyGoogle } from './google.js';
import { seal, open } from './session.js';
import { Conflict } from './github.js';

const DAY = 864e5, MAX_IMAGE = 12e6, MAX_PUBLISH = 4e6;
const PATHS = [/^content\/site\.json$/, /^content\/pages\/[a-z0-9][a-z0-9-]*\.json$/, /^media\/[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*\.(jpg|webp|png)$/];
const list = s => String(s || '').split(/[\s,]+/).filter(Boolean);
const emails = env => list(env.ALLOWED_EMAILS).map(e => e.toLowerCase());

class Fail extends Error { constructor(status, message) { super(message); this.status = status; } }
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const body = async (req, max) => {
  if (+(req.headers.get('content-length') || 0) > max) throw new Fail(413, 'Too large.');
  const t = await req.text();
  if (t.length > max) throw new Fail(413, 'Too large.');
  try { return JSON.parse(t); } catch { throw new Fail(400, 'Bad request.'); }
};

export function checkFiles(files) {
  if (!Array.isArray(files) || !files.length || files.length > 500) throw new Fail(400, 'Nothing to publish.');
  for (const f of files) {
    if (typeof f?.path !== 'string' || !PATHS.some(p => p.test(f.path))) throw new Fail(400, `Not allowed to change ${f?.path}.`);
    const isMedia = f.path.startsWith('media/');
    if (f.delete === true) { if (!f.path.startsWith('content/pages/')) throw new Fail(400, `Not allowed to delete ${f.path}.`); continue; }
    if (isMedia) { if (!/^[0-9a-f]{40}$/.test(f.sha || '')) throw new Fail(400, `Missing image data for ${f.path}.`); continue; }
    let d; try { d = JSON.parse(f.text); } catch { throw new Fail(400, `${f.path} is not valid.`); }
    if (f.path !== 'content/site.json' && d.id !== f.path.slice(14, -5)) throw new Fail(400, `${f.path} does not match its page.`);
  }
}

export function createApp({ store, verify = verifyGoogle, sendMail = resend, now = () => Date.now() }) {
  const user = async (req, env) => {
    const s = await open((req.headers.get('authorization') || '').replace(/^Bearer /, ''), env.SESSION_SECRET, now());
    if (!s || !emails(env).includes(s.email)) throw new Fail(401, 'Please sign in again.');
    return s;
  };
  const routes = {
    'POST /session': async (req, env) => {
      const { credential } = await body(req, 1e4);
      let who;
      try { who = await verify(credential, env.GOOGLE_CLIENT_ID, { now: now() }); }
      catch (e) { console.warn('sign-in rejected:', e.message); throw new Fail(401, 'Google sign-in didn’t work. Please try again.'); }
      if (!emails(env).includes(who.email)) throw new Fail(403, `${who.email} doesn’t have access to this site.`);
      const exp = now() + 14 * DAY;
      return json({ token: await seal({ ...who, exp }, env.SESSION_SECRET), ...who, exp });
    },
    'GET /content': async (req, env, url) => { await user(req, env); return json(await store(env).load(url.searchParams.get('at'))); },
    'GET /history': async (req, env) => { await user(req, env); return json(await store(env).history()); },
    'GET /status': async (req, env, url) => {
      await user(req, env);
      const c = url.searchParams.get('commit');
      if (!/^[0-9a-f]{40}$/.test(c || '')) throw new Fail(400, 'Bad request.');
      return json({ state: await store(env).status(c) });
    },
    'POST /blob': async (req, env) => {
      await user(req, env);
      const size = +(req.headers.get('content-length') || NaN);
      if (!(size <= MAX_IMAGE)) throw new Fail(413, 'That image is too large.');
      return json({ sha: await store(env).blob(req.body) });
    },
    'POST /publish': async (req, env) => {
      await user(req, env);
      const p = await body(req, MAX_PUBLISH);
      checkFiles(p.files);
      const message = String(p.message || 'Update site').replace(/[\u0000-\u0009\u000b-\u001f]/g, '').slice(0, 500);
      const author = { name: env.COMMIT_NAME || 'Site editor', email: env.COMMIT_EMAIL || 'website@gilliannhaigh.com', date: new Date(now()).toISOString() };
      try { return json(await store(env).publish({ version: p.version, files: p.files, message, author })); }
      catch (e) { if (e instanceof Conflict) throw new Fail(409, 'The site was changed somewhere else since you opened it.'); throw e; }
    },
    'POST /contact': async (req, env) => {
      const m = await body(req, 3e4);
      if (m.website) return json({ ok: true }); // a hidden field only bots fill in
      const f = k => String(m[k] ?? '').trim();
      const email = f('email'), message = f('message');
      if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email) || email.length > 254 || !message || message.length > 2e4) throw new Fail(400, 'Please check your email address and message.');
      if (env.CONTACT_LIMIT) {
        const { success } = await env.CONTACT_LIMIT.limit({ key: req.headers.get('cf-connecting-ip') || 'unknown' });
        if (!success) throw new Fail(429, 'Please wait a minute and try again.');
      }
      const line = s => s.replace(/[\r\n]+/g, ' ').slice(0, 200);
      const name = line(`${f('fname')} ${f('lname')}`.trim()) || email;
      await sendMail(env, { name, email, subject: line(f('subject')) || 'Website message', message });
      return json({ ok: true });
    },
  };

  return async (req, env) => {
    const url = new URL(req.url), origin = req.headers.get('origin'), ok = list(env.ALLOWED_ORIGINS).includes(origin);
    const cors = ok ? { 'access-control-allow-origin': origin, vary: 'Origin' } : { vary: 'Origin' };
    if (req.method === 'OPTIONS') return new Response(null, { status: ok ? 204 : 403, headers: { ...cors, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '86400' } });
    let res;
    try {
      const route = Object.hasOwn(routes, `${req.method} ${url.pathname}`) && routes[`${req.method} ${url.pathname}`];
      if (!route) throw new Fail(404, 'Not found.');
      if (!ok) throw new Fail(403, 'This address isn’t allowed to use the editor.');
      res = await route(req, env, url);
    } catch (e) {
      if (!(e instanceof Fail)) console.error(e);
      res = json({ error: e instanceof Fail ? e.message : 'Something went wrong on the server. Nothing was changed.' }, e instanceof Fail ? e.status : 502);
    }
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    return res;
  };
}

async function resend(env, m) {
  if (!env.RESEND_API_KEY || !env.CONTACT_TO) throw new Error('contact email is not set up (RESEND_API_KEY, CONTACT_TO)');
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.CONTACT_FROM || 'Website <onboarding@resend.dev>', to: list(env.CONTACT_TO), reply_to: m.email, subject: m.subject, text: `From: ${m.name} <${m.email}>\n\n${m.message}` }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}`);
}
