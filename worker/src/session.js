// Our own short session token: base64url(JSON).base64url(HMAC-SHA256).
const enc = new TextEncoder();
const b64 = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const un64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const key = secret => {
  if (!secret || secret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
};
export async function seal(data, secret) {
  const body = b64(enc.encode(JSON.stringify(data)));
  return `${body}.${b64(new Uint8Array(await crypto.subtle.sign('HMAC', await key(secret), enc.encode(body))))}`;
}
export async function open(token, secret, now = Date.now()) {
  const k = await key(secret);
  try {
    const [body, sig] = String(token).split('.');
    if (!await crypto.subtle.verify('HMAC', k, un64(sig), enc.encode(body))) return null;
    const data = JSON.parse(new TextDecoder().decode(un64(body)));
    return data.exp > now ? data : null;
  } catch { return null; }
}
