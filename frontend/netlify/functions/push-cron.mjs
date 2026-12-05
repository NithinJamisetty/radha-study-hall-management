import {
  HOURLY_IST_MESSAGES,
  readCloudDoc,
  sendPushToSubscribers
} from './lib/shared.mjs';

// Fires at :30 past every UTC hour => exact :00 IST (UTC+05:30)
export const config = {
  schedule: '30 * * * *'
};

export default async () => {
  const nowUtc = new Date();
  const istMs = nowUtc.getTime() + 5.5 * 60 * 60 * 1000;
  const istDate = new Date(istMs);
  const istHour = istDate.getUTCHours();
  const todayIso = istDate.toISOString().slice(0, 10);

  const scheduled = HOURLY_IST_MESSAGES[istHour];
  if (!scheduled) {
    return new Response('No scheduled push for this IST hour.', { status: 200 });
  }

  let body = scheduled.body;
  const seats = await readCloudDoc('seats_v1', null);

  if (Array.isArray(seats)) {
    const occupied = seats.filter((s) => s.status === 'OCCUPIED');
    if (istHour === 9) {
      const expiringSoon = occupied.filter((s) => {
        const valid = s.occupant?.validUntil;
        if (!valid) return s.occupant?.feeStatus === 'PENDING';
        const diffDays = Math.ceil((new Date(valid).getTime() - new Date(todayIso).getTime()) / 86400000);
        return diffDays <= 3 || s.occupant?.feeStatus === 'PENDING';
      });
      if (expiringSoon.length > 0) {
        body = `${expiringSoon.length} students have overdue or expiring fees (<= 3 days). Open Radha Study Hall to send WhatsApp reminders.`;
      }
    } else if (istHour === 20) {
      const pending = occupied.filter((s) => s.occupant?.feeStatus === 'PENDING').length;
      body = `Occupancy ${occupied.length}/100 (${100 - occupied.length} empty) • ${pending} fee pending. Open app to send your 8:00 PM WhatsApp report!`;
    }
  }

  const res = await sendPushToSubscribers({
    title: scheduled.title,
    body,
    tag: `radha-ist-${todayIso}-${istHour}`,
    url: '/'
  });

  return new Response(JSON.stringify({ ok: true, istHour, ...res }), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
};
