import { HallState, Seat, allStudents, getState, todayStr, update } from './store.ts';
import { generateQrMatrix } from './qr.ts';
import { buildXlsxBlob, buildImportPlan, applyImportPlan, parseCsvGrid } from './excel.ts';

export const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

export function download(name: string, content: string | Blob, type = 'text/plain') {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

const csvCell = (v: unknown) => {
  const t = String(v ?? '');
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

export function seatsCsv(s: HallState): string {
  const head = 'Seat,Zone,Slot,Name,Phone,Shift,Fee,FeeStatus,Joined,Expiry';
  const rows = allStudents(s).map((r) => [
    r.seatCode, r.zone === 'AC' ? 'AC' : 'Non-AC', r.slot, r.student.name,
    r.student.phone || '', r.student.shift || 'full', r.student.feeAmount,
    r.student.feeStatus, r.student.joinedDate, r.student.expiryDate,
  ].map(csvCell).join(','));
  const empty = s.seats.filter((x) => !x.student).map((x) =>
    [x.code, x.zone === 'AC' ? 'AC' : 'Non-AC', 1, '', '', '', '', 'EMPTY', '', ''].map(csvCell).join(','));
  return [head, ...rows, ...empty].join('\n');
}

/** Parse CSV rows and assign via the same import plan as Excel upload. */
export function importSeatsCsv(text: string): { assigned: number; skipped: number } {
  const plan = buildImportPlan(parseCsvGrid(text), getState());
  const r = applyImportPlan(plan);
  return { assigned: r.assign + r.update + r.replace, skipped: plan.counts.skipped };
}

export function exportSeatsXlsx(s: HallState) {
  const rows = seatsCsv(s).split('\n').map((l) => l.split(','));
  download(`radha-seating-${todayStr()}.xlsx`,
    buildXlsxBlob([{ name: 'Seats', rows, widths: [10, 10, 7, 24, 15, 10, 9, 12, 13, 13] }]));
}

/* ---- QR (UPI / seat) as inline SVG string ---- */
export function qrSvg(text: string, size = 160): string {
  try {
    const m = generateQrMatrix(text);
    const n = m.length, cell = size / n;
    let rects = '';
    m.forEach((row, y) => row.forEach((on, x) => {
      if (on) rects += `<rect x="${(x * cell).toFixed(1)}" y="${(y * cell).toFixed(1)}" width="${cell.toFixed(1)}" height="${cell.toFixed(1)}"/>`;
    }));
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="100%" height="100%" fill="#fff"/><g fill="#0f172a">${rects}</g></svg>`;
  } catch { return ''; }
}

export function upiLink(s: HallState, amount: number, note: string): string {
  if (!s.settings.upiId) return '';
  return `upi://pay?pa=${encodeURIComponent(s.settings.upiId)}&pn=${encodeURIComponent(s.settings.upiPayeeName)}&am=${amount}&cu=INR&tn=${encodeURIComponent(note)}`;
}

export function feeReminderText(s: HallState, seat: Seat): string {
  const st = seat.student; if (!st) return '';
  const link = upiLink(s, st.feeAmount, `Radha Study Hall ${seat.code}`);
  return `Hello ${st.name}, your ${s.settings.hallName} seat ${seat.code} fee of ${inr(st.feeAmount)} is due (valid until ${st.expiryDate}). Please clear it at the desk${link ? ` or pay via UPI: ${link}` : ''}. Thank you!`;
}

export const waLink = (phone: string | undefined, text: string) =>
  `https://wa.me/${phone ? '91' + phone.replace(/\D/g, '').slice(-10) : ''}?text=${encodeURIComponent(text)}`;

/* ---- cloud sync via existing netlify cloud function ---- */
export async function cloudPush(): Promise<string> {
  const res = await fetch('/.netlify/functions/cloud/app-state', {
    method: 'PUT', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ v3Store: getState(), v3SavedAt: new Date().toISOString() }),
  });
  if (!res.ok) throw new Error(`Cloud push failed (${res.status})`);
  return 'Saved to cloud ✓';
}
export async function cloudPull(): Promise<string> {
  const res = await fetch('/.netlify/functions/cloud/app-state', { credentials: 'include' });
  if (!res.ok) throw new Error(`Cloud pull failed (${res.status})`);
  const data = await res.json();
  const remote = data?.appState?.v3Store || data?.v3Store;
  if (!remote || !Array.isArray(remote.seats)) throw new Error('No saved data found in the cloud');
  update((d) => { Object.assign(d, remote); });
  return 'Data loaded from cloud ✓';
}

/* ---- push notifications ---- */
export async function enablePush(): Promise<string> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window))
    throw new Error('Push notifications are not supported in this browser');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notification permission was not granted');
  const keyRes = await fetch('/.netlify/functions/push/vapid-public-key', { credentials: 'include' });
  if (!keyRes.ok) throw new Error('Push server is not ready yet');
  const { publicKey } = await keyRes.json();
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
  });
  const res = await fetch('/.netlify/functions/push/subscribe', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: sub.toJSON(), deviceLabel: navigator.userAgent.slice(0, 60) }),
  });
  if (!res.ok) throw new Error('Push subscription failed');
  return 'Push notifications are on ✓';
}

/* ---- notifications (Radha Study Hall) ---- */
export async function requestNotifications(): Promise<string> {
  if (!('Notification' in window)) throw new Error('Notifications are not supported in this browser');
  if ('serviceWorker' in navigator) {
    try { await navigator.serviceWorker.register('/sw.js'); } catch { /* already */ }
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notification permission was not granted — please allow it in browser settings');
  await showNotification('Radha Study Hall', 'Notifications are on ✓ You will get the daily 9 PM report reminder.');
  // also try push subscription for closed-app alerts (best effort)
  try { await enablePush(); } catch { /* local notifications still work */ }
  return 'Notifications are on ✓';
}
export async function showNotification(title: string, body: string) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(title, { body, icon: '/icon-192.png', badge: '/icon-192.png', tag: 'radha-' + title });
  } catch {
    try { new Notification(title, { body, icon: '/icon-192.png' }); } catch { /* noop */ }
  }
}
