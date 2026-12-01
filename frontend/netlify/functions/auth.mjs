import crypto from 'node:crypto';

const COOKIE_NAME = 'RADHA_ADMIN_SESSION';
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function decodeBase32(input) {
  const clean = String(input || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z2-7]/g, '');
  const out = Buffer.alloc(Math.floor((clean.length * 5) / 8));
  let bits = 0;
  let value = 0;
  let idx = 0;
  for (let i = 0; i < clean.length; i++) {
    const pos = BASE32_ALPHABET.indexOf(clean[i]);
    if (pos < 0) continue;
    value = (value << 5) | pos;
    bits += 5;
    if (bits >= 8) {
      out[idx++] = (value >>> (bits - 8)) & 0xff;
      bits -= 8;
    }
  }
  return out.subarray(0, idx);
}

function verifyTotp(base32Secret, codeInput) {
  const cleanCode = String(codeInput || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) return false;

  const keyBytes = decodeBase32(base32Secret);
  if (keyBytes.length === 0) return false;

  const currentBucket = Math.floor(Date.now() / 1000 / 30);
  for (let offset = -1; offset <= 1; offset++) {
    const buf = Buffer.alloc(8);
    buf.writeUInt32BE(currentBucket + offset, 4);
    const hmac = crypto.createHmac('sha1', keyBytes).update(buf).digest();
    const pos = hmac[hmac.length - 1] & 0x0f;
    const bin =
      ((hmac[pos] & 0x7f) << 24) |
      ((hmac[pos + 1] & 0xff) << 16) |
      ((hmac[pos + 2] & 0xff) << 8) |
      (hmac[pos + 3] & 0xff);
    const expected = String(bin % 1_000_000).padStart(6, '0');
    if (
      expected.length === cleanCode.length &&
      crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(cleanCode))
    ) {
      return true;
    }
  }
  return false;
}

function verifyPassword(rawPassword, storedHash) {
  if (!rawPassword || !storedHash || !storedHash.includes(':')) return false;
  const [saltB64, hashB64] = storedHash.split(':', 2);
  const salt = Buffer.from(saltB64, 'base64');
  const expected = Buffer.from(hashB64, 'base64');
  const candidate = crypto.pbkdf2Sync(String(rawPassword), salt, 210000, expected.length, 'sha256');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function getSigningSecret(passHash, totpSecret) {
  if (process.env.RADHA_SESSION_SECRET) {
    return process.env.RADHA_SESSION_SECRET;
  }
  return crypto
    .createHash('sha256')
    .update(`radha-netlify-session:${passHash}:${totpSecret}`)
    .digest('base64url');
}

function signToken(username, expSec, signingSecret) {
  const payload = `${username}.${expSec}`;
  const sig = crypto.createHmac('sha256', signingSecret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token, signingSecret) {
  if (!token || !signingSecret) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const payload = `${parts[0]}.${parts[1]}`;
  const expectedSig = crypto
    .createHmac('sha256', signingSecret)
    .update(payload)
    .digest('base64url');
  if (
    expectedSig.length !== parts[2].length ||
    !crypto.timingSafeEqual(Buffer.from(expectedSig), Buffer.from(parts[2]))
  ) {
    return null;
  }
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || Math.floor(Date.now() / 1000) > exp) {
    return null;
  }
  return parts[0];
}

function parseCookie(cookieHeader, name) {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

function jsonResponse(statusCode, payload, extraHeaders = {}) {
  return {
    statusCode,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store, no-cache, must-revalidate',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      ...extraHeaders
    },
    body: JSON.stringify(payload)
  };
}

export const handler = async (event) => {
  const passHash = (process.env.RADHA_ADMIN_PASS_HASH || '').trim();
  const totpSecret = (process.env.RADHA_ADMIN_TOTP_SECRET || '').trim();
  const serverEnvConfigured = Boolean(passHash && totpSecret);
  const path = event.path || '';
  const method = (event.httpMethod || 'GET').toUpperCase();

  if (method === 'OPTIONS') {
    return { statusCode: 204, headers: { allow: 'GET, POST, OPTIONS' }, body: '' };
  }

  // If Netlify Env Vars are NOT configured yet, tell frontend cleanly so it renders setup
  if (!serverEnvConfigured) {
    return jsonResponse(200, {
      serverEnvConfigured: false,
      authenticated: false,
      setupRequired: true,
      username: 'admin',
      totpEnabled: true
    });
  }

  const signingSecret = getSigningSecret(passHash, totpSecret);
  const cookieHeader = event.headers?.cookie || event.headers?.Cookie || '';
  const token = parseCookie(cookieHeader, COOKIE_NAME);
  const authedUser = verifyToken(token, signingSecret);

  if (method === 'GET' && path.endsWith('/status')) {
    return jsonResponse(200, {
      serverEnvConfigured: true,
      lockFinalized: true,
      authenticated: Boolean(authedUser),
      setupRequired: false,
      username: 'admin',
      totpEnabled: true
    });
  }

  if (path.endsWith('/setup-info') || path.endsWith('/complete-setup')) {
    return jsonResponse(403, {
      error: 'Single admin Authenticator is finalized. Sign in with your password and 6-digit code.'
    });
  }

  if (method === 'POST' && path.endsWith('/login')) {
    let body = {};
    try {
      body = event.body ? JSON.parse(event.body) : {};
    } catch {
      return jsonResponse(400, { error: 'Invalid JSON payload.' });
    }

    const password = String(body.password || '');
    const totpCode = String(body.totpCode || '');
    const rememberMe = Boolean(body.rememberMe);

    if (!verifyPassword(password, passHash) || !verifyTotp(totpSecret, totpCode)) {
      return jsonResponse(401, { error: 'Invalid password or Google Authenticator code.' });
    }

    const maxAgeSec = rememberMe ? 30 * 24 * 60 * 60 : 12 * 60 * 60;
    const expSec = Math.floor(Date.now() / 1000) + maxAgeSec;
    const sessionToken = signToken('admin', expSec, signingSecret);
    const cookie = `${COOKIE_NAME}=${encodeURIComponent(
      sessionToken
    )}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;

    return jsonResponse(
      200,
      { authenticated: true, username: 'admin' },
      { 'set-cookie': cookie }
    );
  }

  if (method === 'POST' && path.endsWith('/logout')) {
    const clearCookie = `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
    return jsonResponse(200, { authenticated: false }, { 'set-cookie': clearCookie });
  }

  return jsonResponse(404, { error: 'Auth endpoint not found.' });
};
