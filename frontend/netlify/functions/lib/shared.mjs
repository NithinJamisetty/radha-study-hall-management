import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';
import * as webpushMod from 'web-push';

const webpush = webpushMod.default || webpushMod;

export const SESSION_COOKIE_NAME = 'RADHA_ADMIN_SESSION';
const COOKIE_NAME = SESSION_COOKIE_NAME;

// One fixed admin setup for every browser: the config (password hash + TOTP
// secret + session signing secret) lives server-side in this cloud doc,
// written once by POST /api/auth/setup. Env vars, when set, take precedence.
export const ADMIN_AUTH_DOC_KEY = 'system/admin_auth_v1';

export function getEnvAdminAuthConfig(env = process.env) {
  const passHash = (env.RADHA_ADMIN_PASS_HASH || '').trim();
  const totpSecret = (env.RADHA_ADMIN_TOTP_SECRET || '').trim();
  if (!passHash || !totpSecret) return null;
  return {
    username: 'admin',
    passHash,
    totpSecret,
    sessionSecret: (env.RADHA_SESSION_SECRET || '').trim() || null,
    source: 'env'
  };
}

export function normalizeStoredAdminAuth(doc) {
  if (!doc || typeof doc !== 'object' || doc.setupCompleted !== true) return null;
  const passHash = typeof doc.passHash === 'string' ? doc.passHash.trim() : '';
  const totpSecret =
    typeof doc.totpSecret === 'string'
      ? doc.totpSecret.trim().toUpperCase().replace(/[^A-Z2-7]/g, '')
      : '';
  const [saltB64, hashB64] = passHash.split(':', 2);
  if (!saltB64 || !hashB64 || totpSecret.length < 16) return null;
  const saltBytes = Buffer.from(saltB64, 'base64').length;
  const hashBytes = Buffer.from(hashB64, 'base64').length;
  if (saltBytes < 8 || saltBytes > 64 || hashBytes < 16 || hashBytes > 64) return null;
  const username =
    typeof doc.username === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(doc.username)
      ? doc.username
      : 'admin';
  return {
    username,
    passHash,
    totpSecret,
    sessionSecret:
      typeof doc.sessionSecret === 'string' && doc.sessionSecret ? doc.sessionSecret : null,
    source: 'blob'
  };
}

// Env config wins; otherwise the one-time setup stored in the cloud doc.
// Throws if the doc store itself is unreachable (callers decide fail-open/closed).
export async function loadAdminAuthConfig({ readDoc = readCloudDoc, env = process.env } = {}) {
  const envConfig = getEnvAdminAuthConfig(env);
  if (envConfig) return envConfig;
  const doc = await readDoc(ADMIN_AUTH_DOC_KEY, null);
  return normalizeStoredAdminAuth(doc);
}

export function getSessionSigningSecret(config, env = process.env) {
  const envSecret = (env.RADHA_SESSION_SECRET || '').trim();
  if (envSecret) return envSecret;
  if (config?.sessionSecret) return config.sessionSecret;
  return crypto
    .createHash('sha256')
    .update(`radha-netlify-session:${config.passHash}:${config.totpSecret}`)
    .digest('base64url');
}

function parseCookie(cookieHeader, name) {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return null;
}

export function getSessionCookieToken(cookieHeader) {
  return parseCookie(cookieHeader, COOKIE_NAME);
}

export function signSessionToken(username, expSec, signingSecret) {
  const payload = `${username}.${expSec}`;
  const sig = crypto.createHmac('sha256', signingSecret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token, signingSecret) {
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

// Sync, env-config only (original behaviour; kept for existing callers).
export function verifySessionFromRequest(req) {
  const config = getEnvAdminAuthConfig();
  if (!config) return null;
  const token = getSessionCookieToken(req.headers.get('cookie') || '');
  return verifySessionToken(token, getSessionSigningSecret(config));
}

// Async: also accepts sessions issued under the stored (blob) admin config.
export async function verifySessionFromRequestAsync(req, deps = {}) {
  let config;
  try {
    config = await loadAdminAuthConfig(deps);
  } catch {
    return null; // cannot verify -> not authenticated
  }
  if (!config) return null;
  const token = getSessionCookieToken(req.headers.get('cookie') || '');
  return verifySessionToken(token, getSessionSigningSecret(config, deps.env || process.env));
}

// True once setup exists anywhere (env or stored doc). The same-origin
// Browser-Vault allowance in ai/cloud/push applies ONLY while this is false.
// Fails closed (true) if the doc store is unreachable, so an outage can never
// silently open cloud/AI/push to unauthenticated same-origin requests.
export async function isServerAuthConfigured(deps = {}) {
  try {
    return Boolean(await loadAdminAuthConfig(deps));
  } catch {
    return true;
  }
}

export function jsonRes(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store, no-cache, must-revalidate',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY'
    }
  });
}

function isUpstashConfigured() {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

export function getStorageBackendName() {
  return isUpstashConfigured() ? 'upstash-redis' : 'netlify-blobs';
}

export async function readCloudDoc(key, fallback = null) {
  if (isUpstashConfigured()) {
    const base = process.env.UPSTASH_REDIS_REST_URL.replace(/\/$/, '');
    const res = await fetch(`${base}/get/${encodeURIComponent(`radha:${key}`)}`, {
      headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` }
    });
    if (!res.ok) return fallback;
    const data = await res.json();
    if (!data.result) return fallback;
    try {
      return JSON.parse(data.result);
    } catch {
      return fallback;
    }
  }

  const store = getStore({ name: 'radha-study-hall-db', consistency: 'strong' });
  const raw = await store.get(key, { type: 'json' });
  return raw ?? fallback;
}

export async function writeCloudDoc(key, value) {
  if (isUpstashConfigured()) {
    const base = process.env.UPSTASH_REDIS_REST_URL.replace(/\/$/, '');
    const res = await fetch(`${base}/set/${encodeURIComponent(`radha:${key}`)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(JSON.stringify(value))
    });
    if (!res.ok) throw new Error('Failed saving document to Upstash Redis');
    return;
  }

  const store = getStore({ name: 'radha-study-hall-db', consistency: 'strong' });
  await store.setJSON(key, value);
}

export async function getOrCreateVapidKeys() {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return {
      publicKey: process.env.VAPID_PUBLIC_KEY.trim(),
      privateKey: process.env.VAPID_PRIVATE_KEY.trim()
    };
  }
  const existing = await readCloudDoc('system/vapid_keys_v1', null);
  if (existing && existing.publicKey && existing.privateKey) {
    return existing;
  }
  const generated = webpush.generateVAPIDKeys();
  await writeCloudDoc('system/vapid_keys_v1', generated);
  return generated;
}

export async function sendPushToSubscribers(payload) {
  const subs = await readCloudDoc('push/subscriptions_v1', []);
  if (!Array.isArray(subs) || subs.length === 0) {
    return { sent: 0, failed: 0, total: 0 };
  }

  const keys = await getOrCreateVapidKeys();
  webpush.setVapidDetails('mailto:admin@radhastudyhall.app', keys.publicKey, keys.privateKey);

  const validSubs = [];
  let sent = 0;
  let failed = 0;

  for (const item of subs) {
    const subscription = item.subscription || item;
    try {
      await webpush.sendNotification(subscription, JSON.stringify(payload), {
        TTL: 3600,
        urgency: 'high'
      });
      sent++;
      validSubs.push(item);
    } catch (err) {
      const code = err?.statusCode;
      if (code === 404 || code === 410) {
        // expired subscription, prune silently
      } else {
        failed++;
        validSubs.push(item);
      }
    }
  }

  if (validSubs.length !== subs.length) {
    await writeCloudDoc('push/subscriptions_v1', validSubs);
  }
  return { sent, failed, total: validSubs.length };
}

export const HOURLY_IST_MESSAGES = {
  6: {
    title: '☀️ Radha Study Hall: Morning Shift Begins (06:00)',
    body: 'Study hall doors open. Check AC (55) & Non-AC (45) zones and drinking water.'
  },
  9: {
    title: '📝 Admissions & Fee Check (09:00)',
    body: 'Morning peak enquiry & fee renewal check ready in Radha Study Hall.'
  },
  12: {
    title: '🔄 Afternoon Shift Begins (12:00)',
    body: 'Afternoon shift commences. Review available seats & cabin turnout.'
  },
  15: {
    title: '⚡ Power & AC Efficiency Check (15:00)',
    body: 'Verify AC temperature (24°C) and inverter battery backup.'
  },
  17: {
    title: '🌆 Peak Evening Shift (17:00)',
    body: 'Evening shift active. Check free chairs for walk-in students.'
  },
  20: {
    title: '📊 8:00 PM Daily Report Ready! (20:00)',
    body: 'Today’s Radha Study Hall summary is ready. Open app to dispatch to WhatsApp before 8:15 PM.'
  },
  22: {
    title: '🔐 Closing Security Check (22:00)',
    body: 'Inspect exit doors, turn off empty row lights, and complete daily checklist.'
  }
};
