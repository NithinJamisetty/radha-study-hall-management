import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';
import * as webpushMod from 'web-push';

const webpush = webpushMod.default || webpushMod;

const COOKIE_NAME = 'RADHA_ADMIN_SESSION';

function getSigningSecret(passHash, totpSecret) {
  if (process.env.RADHA_SESSION_SECRET) {
    return process.env.RADHA_SESSION_SECRET;
  }
  return crypto
    .createHash('sha256')
    .update(`radha-netlify-session:${passHash}:${totpSecret}`)
    .digest('base64url');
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

export function verifySessionFromRequest(req) {
  const passHash = (process.env.RADHA_ADMIN_PASS_HASH || '').trim();
  const totpSecret = (process.env.RADHA_ADMIN_TOTP_SECRET || '').trim();
  if (!passHash || !totpSecret) return null;

  const signingSecret = getSigningSecret(passHash, totpSecret);
  const cookieHeader = req.headers.get('cookie') || '';
  const token = parseCookie(cookieHeader, COOKIE_NAME);
  return verifyToken(token, signingSecret);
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
