import {
  getOrCreateVapidKeys,
  isServerAuthConfigured,
  jsonRes,
  readCloudDoc,
  sendPushToSubscribers,
  verifySessionFromRequestAsync,
  writeCloudDoc
} from './lib/shared.mjs';

export default async (req) => {
  const method = req.method.toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { allow: 'GET, POST, OPTIONS' } });
  }

  let user = await verifySessionFromRequestAsync(req);
  if (!user) {
    // Browser-Vault mode: no server auth configured yet (env or stored
    // setup), allow same-origin requests. Closes once setup exists.
    const serverAuth = await isServerAuthConfigured();
    const origin = req.headers.get('origin') || req.headers.get('referer') || '';
    let same = false; try { same = new URL(origin).host === new URL(req.url).host; } catch {}
    if (!serverAuth && same) user = 'vault-admin';
  }
  if (!user) {
    return jsonRes(401, { error: 'Authentication required for push notifications.' });
  }

  const url = new URL(req.url);
  const path = url.pathname;

  try {
    if (method === 'GET' && path.endsWith('/vapid-public-key')) {
      const [keys, subs] = await Promise.all([
        getOrCreateVapidKeys(),
        readCloudDoc('push/subscriptions_v1', [])
      ]);
      return jsonRes(200, {
        publicKey: keys.publicKey,
        subscriberCount: Array.isArray(subs) ? subs.length : 0
      });
    }

    if (method === 'POST' && path.endsWith('/subscribe')) {
      const body = await req.json();
      const subscription = body?.subscription;
      if (!subscription?.endpoint) {
        return jsonRes(400, { error: 'Valid browser PushSubscription required.' });
      }
      const existing = (await readCloudDoc('push/subscriptions_v1', [])) || [];
      const filtered = existing.filter((s) => (s.subscription?.endpoint || s.endpoint) !== subscription.endpoint);
      filtered.push({
        subscription,
        deviceLabel: String(body.deviceLabel || 'Device').slice(0, 80),
        updatedAt: new Date().toISOString()
      });
      await writeCloudDoc('push/subscriptions_v1', filtered.slice(-15));
      return jsonRes(200, { subscribed: true, subscriberCount: filtered.slice(-15).length });
    }

    if (method === 'POST' && path.endsWith('/unsubscribe')) {
      const body = await req.json().catch(() => ({}));
      const endpoint = body?.endpoint;
      const existing = (await readCloudDoc('push/subscriptions_v1', [])) || [];
      const next = endpoint
        ? existing.filter((s) => (s.subscription?.endpoint || s.endpoint) !== endpoint)
        : existing;
      await writeCloudDoc('push/subscriptions_v1', next);
      return jsonRes(200, { subscribed: false, subscriberCount: next.length });
    }

    if (method === 'POST' && (path.endsWith('/test') || path.endsWith('/remind'))) {
      const body = await req.json().catch(() => ({}));
      const delayMs = Math.min(Math.max(Number(body?.delaySeconds || 0), 0), 8) * 1000;
      if (delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs));
      }

      const syncDoc = await readCloudDoc('sync_state_v1', null);
      const seats = syncDoc?.state?.seats;
      let statusLine = 'Notifications are working. You will get study hall reminders here.';
      if (Array.isArray(seats) && seats.length) {
        const occupied = seats.filter((x) => x.student);
        const pending = occupied.filter((x) => x.student?.feeStatus === 'PENDING').length;
        statusLine = `${occupied.length} of ${seats.length} seats taken, ${seats.length - occupied.length} empty, ${pending} fees pending.`;
      }

      const result = await sendPushToSubscribers({
        title: body?.title || 'Radha Study Hall',
        body: body?.body || statusLine,
        url: '/',
        tag: body?.tag || 'radha-push-test'
      });

      return jsonRes(200, { ok: true, ...result });
    }

    return jsonRes(404, { error: 'Push endpoint not found.' });
  } catch (err) {
    return jsonRes(500, { error: err?.message || 'Push notification error.' });
  }
};
