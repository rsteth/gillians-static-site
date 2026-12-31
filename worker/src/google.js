// Verifies a Google Sign-In ID token: signature against Google's published keys, then every claim that matters.
const KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
let cache = { until: 0, keys: [] };

const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const part = s => JSON.parse(new TextDecoder().decode(bytes(s)));

async function googleKeys(kid, now, fetcher) {
  const fresh = cache.until > now && cache.keys.some(k => k.kid === kid);
  if (!fresh) {
    const r = await fetcher(KEYS_URL);
    if (!r.ok) throw new Error('could not reach Google');
    const age = +(/max-age=(\d+)/.exec(r.headers.get('cache-control') || '')?.[1] || 3600);
    cache = { until: now + age * 1000, keys: (await r.json()).keys };
  }
  return cache.keys.find(k => k.kid === kid);
}

export async function verifyGoogle(token, clientId, { now = Date.now(), fetcher = fetch } = {}) {
  if (!clientId) throw new Error('GOOGLE_CLIENT_ID is not set');
  const [h, p, s, extra] = String(token).split('.');
  if (!h || !p || !s || extra !== undefined) throw new Error('malformed token');
  const head = part(h), claims = part(p);
  if (head.alg !== 'RS256') throw new Error('unexpected algorithm');
  const jwk = await googleKeys(head.kid, now, fetcher);
  if (!jwk) throw new Error('unknown signing key');
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, bytes(s), new TextEncoder().encode(`${h}.${p}`))) throw new Error('bad signature');
  if (claims.aud !== clientId) throw new Error('token was issued for another app');
  if (claims.iss !== 'https://accounts.google.com' && claims.iss !== 'accounts.google.com') throw new Error('wrong issuer');
  if (!(claims.exp * 1000 > now)) throw new Error('token has expired');
  if (claims.email_verified !== true || !claims.email) throw new Error('email is not verified');
  return { email: String(claims.email).toLowerCase(), name: claims.given_name || claims.name || '' };
}
