// Server-side admin auth: ONE fixed setup for every browser/device.
//
// Config resolution (shared.mjs loadAdminAuthConfig):
//   1. Env vars RADHA_ADMIN_PASS_HASH + RADHA_ADMIN_TOTP_SECRET, if set.
//   2. The one-time setup stored in the cloud doc 'system/admin_auth_v1'
//      (Netlify Blobs, or Upstash when configured), written by POST /setup.
// Once either exists, /setup is permanently refused (403) and every new
// browser just signs in with the same password + Google Authenticator code.
//
// Endpoints (redirected from /api/auth/*):
//   GET  /status  -> { authenticated, setupRequired, serverConfigured, username, totpEnabled }
//   POST /setup   -> only while unconfigured; verifies the TOTP code against
//                    the supplied secret before saving, then sets the cookie
//   POST /login   -> password (PBKDF2) + TOTP, sets signed session cookie
//   POST /logout  -> clears the cookie
//
// Netlify Functions v2 handler (default-export Request -> Response, like
// cloud.mjs): Blobs auto-connects in v2, unlike the Lambda-compat handler
// where getStore() threw without a manual blobs connect and /status 500'd
// once the RADHA_* env vars were removed.
import crypto from 'node:crypto';
import {
  ADMIN_AUTH_DOC_KEY,
  SESSION_COOKIE_NAME,
  getSessionCookieToken,
  getSessionSigningSecret,
  loadAdminAuthConfig,
  readCloudDoc,
  signSessionToken,
  verifySessionToken,
  writeCloudDoc
} from './lib/shared.mjs';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const ALREADY_SETUP_ERROR =
  'Setup is already completed. Sign in with your existing password and Google Authenticator code.';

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
  if (salt.length < 8 || salt.length > 64 || expected.length < 16 || expected.length > 64) {
    return false;
  }
  const candidate = crypto.pbkdf2Sync(String(rawPassword), salt, 210000, expected.length, 'sha256');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function isValidB64OfLength(value, minBytes, maxBytes) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
  const len = Buffer.from(value, 'base64').length;
  return len >= minBytes && len <= maxBytes;
}

// Same check the ai/cloud/push Browser-Vault allowance uses: the request must
// come from a page on this very site (stops drive-by setup from other sites).
function isSameOrigin(req) {
  const origin = req.headers.get('origin') || req.headers.get('referer') || '';
  if (!origin) return false;
  try {
    return new URL(origin).host === new URL(req.url).host;
  } catch {
    return false;
  }
}

// Empty body -> {}; malformed JSON throws (callers return the 400 shape).
async function readJsonBody(req) {
  const text = await req.text();
  return text ? JSON.parse(text) : {};
}

function jsonResponse(status, payload, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store, no-cache, must-revalidate',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      ...extraHeaders
    }
  });
}

function sessionCookie(config, env, maxAgeSec) {
  const expSec = Math.floor(Date.now() / 1000) + maxAgeSec;
  const token = signSessionToken(config.username, expSec, getSessionSigningSecret(config, env));
  // Path=/ so /.netlify/functions/ai sees it; SameSite=Lax is sent on
  // same-site fetch POSTs; Expires alongside Max-Age because some
  // in-app WKWebView versions mishandle Max-Age-only cookies and drop
  // the session, which then breaks the AI function with a 401.
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(
    token
  )}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}; Expires=${new Date(expSec * 1000).toUTCString()}`;
}

const REMEMBER_MAX_AGE_SEC = 30 * 24 * 60 * 60;
const SESSION_MAX_AGE_SEC = 12 * 60 * 60;

// Injectable for tests: stub readDoc/writeDoc/env/sleep, no Netlify needed.
// Returns a v2 handler: async (req, context) => Response.
export function createAuthHandler({
  readDoc = readCloudDoc,
  writeDoc = writeCloudDoc,
  env = process.env,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  failureDelayMs = 600
} = {}) {
  return async (req, _context) => {
    const path = new URL(req.url).pathname;
    const method = req.method.toUpperCase();

    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { allow: 'GET, POST, OPTIONS' } });
    }

    let config;
    try {
      config = await loadAdminAuthConfig({ readDoc, env });
    } catch {
      return jsonResponse(500, {
        error: 'Sign-in service is temporarily unavailable. Please try again.'
      });
    }
    const configured = Boolean(config);

    if (method === 'GET' && path.endsWith('/status')) {
      if (!configured) {
        return jsonResponse(200, {
          authenticated: false,
          setupRequired: true,
          serverConfigured: false,
          serverEnvConfigured: false,
          username: 'admin',
          totpEnabled: true
        });
      }
      const cookieHeader = req.headers.get('cookie') || '';
      const authedUser = verifySessionToken(
        getSessionCookieToken(cookieHeader),
        getSessionSigningSecret(config, env)
      );
      return jsonResponse(200, {
        authenticated: Boolean(authedUser),
        setupRequired: false,
        serverConfigured: true,
        serverEnvConfigured: config.source === 'env',
        lockFinalized: true,
        username: config.username,
        totpEnabled: true
      });
    }

    if (method === 'POST' && path.endsWith('/setup')) {
      if (!isSameOrigin(req)) {
        return jsonResponse(403, {
          error: 'Setup must be done from the Radha Study Hall website itself.'
        });
      }
      if (configured) {
        return jsonResponse(403, { error: ALREADY_SETUP_ERROR });
      }

      let body = {};
      try {
        body = await readJsonBody(req);
      } catch {
        return jsonResponse(400, { error: 'Invalid JSON payload.' });
      }

      const username = body.username === undefined ? 'admin' : String(body.username);
      const passwordSaltB64 = String(body.passwordSaltB64 || '');
      const passwordHashB64 = String(body.passwordHashB64 || '');
      const totpSecret = String(body.totpSecret || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z2-7]/g, '');
      const totpCode = String(body.totpCode || '');

      if (!/^[A-Za-z0-9_-]{1,32}$/.test(username)) {
        return jsonResponse(400, { error: 'Invalid username.' });
      }
      if (!isValidB64OfLength(passwordSaltB64, 8, 64) || !isValidB64OfLength(passwordHashB64, 16, 64)) {
        return jsonResponse(400, { error: 'Invalid password data. Please try setup again.' });
      }
      if (totpSecret.length < 16 || totpSecret.length > 64 || decodeBase32(totpSecret).length < 10) {
        return jsonResponse(400, { error: 'Invalid Authenticator key. Please try setup again.' });
      }
      // Prove the user actually linked this secret in Google Authenticator
      // before it becomes the one fixed setup.
      if (!verifyTotp(totpSecret, totpCode)) {
        await sleep(failureDelayMs);
        return jsonResponse(400, {
          error: 'Invalid 6-digit Google Authenticator code. Check the code and try again.'
        });
      }

      // Re-check right before writing, narrowing the double-setup race.
      let latest;
      try {
        latest = await loadAdminAuthConfig({ readDoc, env });
      } catch {
        return jsonResponse(500, {
          error: 'Sign-in service is temporarily unavailable. Please try again.'
        });
      }
      if (latest) {
        return jsonResponse(403, { error: ALREADY_SETUP_ERROR });
      }

      const doc = {
        username,
        passHash: `${passwordSaltB64}:${passwordHashB64}`,
        totpSecret,
        setupCompleted: true,
        sessionSecret: crypto.randomBytes(32).toString('base64url'),
        createdAt: new Date().toISOString()
      };
      try {
        await writeDoc(ADMIN_AUTH_DOC_KEY, doc);
      } catch {
        return jsonResponse(500, {
          error: 'Could not save the setup. Please try again.'
        });
      }

      const savedConfig = { ...doc, source: 'blob' };
      const maxAgeSec = body.rememberMe === false ? SESSION_MAX_AGE_SEC : REMEMBER_MAX_AGE_SEC;
      return jsonResponse(
        200,
        {
          authenticated: true,
          setupRequired: false,
          serverConfigured: true,
          username,
          totpEnabled: true
        },
        { 'set-cookie': sessionCookie(savedConfig, env, maxAgeSec) }
      );
    }

    if (method === 'POST' && path.endsWith('/login')) {
      if (!configured) {
        return jsonResponse(409, {
          error: 'First-time setup is required before sign-in.',
          setupRequired: true,
          serverConfigured: false
        });
      }
      let body = {};
      try {
        body = await readJsonBody(req);
      } catch {
        return jsonResponse(400, { error: 'Invalid JSON payload.' });
      }

      const password = String(body.password || '');
      const totpCode = String(body.totpCode || '');
      const rememberMe = Boolean(body.rememberMe);

      const passwordOk = verifyPassword(password, config.passHash);
      const totpOk = verifyTotp(config.totpSecret, totpCode);
      if (!passwordOk || !totpOk) {
        await sleep(failureDelayMs);
        return jsonResponse(401, {
          error: 'Invalid password or Google Authenticator code.'
        });
      }

      const maxAgeSec = rememberMe ? REMEMBER_MAX_AGE_SEC : SESSION_MAX_AGE_SEC;
      return jsonResponse(
        200,
        { authenticated: true, username: config.username },
        { 'set-cookie': sessionCookie(config, env, maxAgeSec) }
      );
    }

    if (method === 'POST' && path.endsWith('/logout')) {
      const clearCookie = `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
      return jsonResponse(200, { authenticated: false }, { 'set-cookie': clearCookie });
    }

    // Legacy endpoints from the env-only era.
    if (path.endsWith('/setup-info') || path.endsWith('/complete-setup')) {
      if (configured) return jsonResponse(403, { error: ALREADY_SETUP_ERROR });
      return jsonResponse(404, { error: 'Auth endpoint not found.' });
    }

    return jsonResponse(404, { error: 'Auth endpoint not found.' });
  };
}

export default createAuthHandler();
