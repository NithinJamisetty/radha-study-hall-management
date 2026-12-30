import {
  readCloudDoc,
  sendPushToSubscribers,
  writeCloudDoc
} from './lib/shared.mjs';
import { dueNotifications, istNow } from './lib/notifications.mjs';

/**
 * Scheduled Web Push for Radha Study Hall notifications.
 * Runs every 30 minutes UTC => IST :00 and :30, matching every slot
 * time. Reads the synced cloud state (live counts + the notification
 * preferences saved in Settings) and pushes due English notifications
 * to subscribed devices, even when the app is closed.
 * Dedupe: push/notif_sent_v1 holds "yyyy-mm-dd:slotId" keys for today.
 *
 * VAPID keys are auto-generated and stored server-side on first use
 * (system/vapid_keys_v1), so no env setup is required. Optional env
 * overrides: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.
 */
export const config = {
  schedule: '0,30 * * * *'
};

export default async () => {
  const now = new Date();
  const ist = istNow(now);

  const syncDoc = await readCloudDoc('sync_state_v1', null);
  const state = syncDoc?.state;
  if (!state || !Array.isArray(state.seats)) {
    return new Response('No synced study hall state yet.', { status: 200 });
  }

  const sentRaw = await readCloudDoc('push/notif_sent_v1', []);
  const sentKeys = new Set(
    (Array.isArray(sentRaw) ? sentRaw : []).filter(
      (k) => typeof k === 'string' && k.startsWith(ist.date)
    )
  );

  const due = dueNotifications(state, now, sentKeys);
  if (!due.length) {
    return new Response(`No notifications due at ${ist.hhmm} IST.`, { status: 200 });
  }

  const results = [];
  for (const msg of due) {
    const res = await sendPushToSubscribers({
      title: msg.title,
      body: msg.body,
      url: msg.url,
      tag: msg.tag
    });
    results.push({ id: msg.id, ...res });
    // Mark sent even with 0 subscribers so a late subscriber does not
    // get a burst of stale reminders; the in-app layer covers open apps.
    sentKeys.add(`${ist.date}:${msg.id}`);
  }
  await writeCloudDoc('push/notif_sent_v1', [...sentKeys].slice(-60));

  return new Response(
    JSON.stringify({ ok: true, istTime: ist.hhmm, sent: results }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  );
};
