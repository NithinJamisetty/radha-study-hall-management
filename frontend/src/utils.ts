import { HallState, Seat, allStudents, getState, todayStr, update } from './store.ts';
import { generateQrMatrix } from './qr.ts';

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

/** Parse CSV rows (Seat,Name,Phone,Fee,FeeStatus...) and assign. Returns count assigned. */
export function importSeatsCsv(text: string): { assigned: number; skipped: number } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  let assigned = 0, skipped = 0;
  const parse = (line: string) => {
    const out: string[] = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q && c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = !q;
      else if (c === ',' && !q) { out.push(cur); cur = ''; }
      else cur += c;
    }
    out.push(cur); return out.map((x) => x.trim());
  };
  const header = parse(lines[0] || '').map((h) => h.toLowerCase());
  const idx = (names: string[]) => header.findIndex((h) => names.some((n) => h.includes(n)));
  const iSeat = Math.max(0, idx(['seat'])), iName = idx(['name', 'student']),
    iPhone = idx(['phone', 'mobile']), iFee = idx(['fee', 'amount']),
    iStatus = idx(['status', 'paid']);
  update((d) => {
    for (const line of lines.slice(1)) {
      const c = parse(line);
      const code = (c[iSeat] || '').toUpperCase().replace(/\s+/g, '');
      const seat = d.seats.find((x) => x.code === code);
      const name = iName >= 0 ? c[iName] : '';
      if (!seat || !name) { skipped++; continue; }
      const rec = {
        name, phone: iPhone >= 0 ? c[iPhone] || undefined : undefined,
        feeAmount: iFee >= 0 ? Number(String(c[iFee]).replace(/[^\d.]/g, '')) || 0 : 0,
        feeStatus: (iStatus >= 0 && /paid/i.test(c[iStatus]) ? 'PAID' : 'PENDING') as 'PAID' | 'PENDING',
        joinedDate: todayStr(),
        expiryDate: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10),
      };
      if (!seat.student) seat.student = rec;
      else if (!seat.student2) seat.student2 = rec;
      else { skipped++; continue; }
      assigned++;
    }
  });
  return { assigned, skipped };
}

/* ---- minimal .xlsx writer (stored zip, same approach as v1) ---- */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; }
  return t;
})();
function crc32(b: Uint8Array) { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function zipBlob(files: { name: string; content: string }[]): Blob {
  const enc = new TextEncoder(); const parts: Uint8Array[] = []; const cd: Uint8Array[] = []; let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = enc.encode(f.content), crc = crc32(data);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true);
    head.setUint32(14, crc, true); head.setUint32(18, data.length, true); head.setUint32(22, data.length, true);
    head.setUint16(26, name.length, true);
    parts.push(new Uint8Array(head.buffer), name, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true);
    cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true);
    cen.setUint16(28, name.length, true); cen.setUint32(42, off, true);
    cd.push(new Uint8Array(cen.buffer), name);
    off += 30 + name.length + data.length;
  }
  const cdSize = cd.reduce((a, x) => a + x.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...cd, new Uint8Array(end.buffer)] as BlobPart[],
    { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
const xmlEsc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export function exportSeatsXlsx(s: HallState) {
  const rows = seatsCsv(s).split('\n').map((l) => l.split(','));
  const sheet = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${
    rows.map((r, i) => `<row r="${i + 1}">${r.map((c, j) =>
      `<c r="${String.fromCharCode(65 + j)}${i + 1}" t="inlineStr"><is><t>${xmlEsc(c.replace(/^"|"$/g, ''))}</t></is></c>`).join('')}</row>`).join('')
  }</sheetData></worksheet>`;
  const blob = zipBlob([
    { name: '[Content_Types].xml', content: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>' },
    { name: '_rels/.rels', content: '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', content: '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Seats" sheetId="1" r:id="rId1"/></sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', content: '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
    { name: 'xl/worksheets/sheet1.xml', content: sheet },
  ]);
  download(`radha-seating-${todayStr()}.xlsx`, blob);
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
  return 'Cloud ki save ayindi ✓';
}
export async function cloudPull(): Promise<string> {
  const res = await fetch('/.netlify/functions/cloud/app-state', { credentials: 'include' });
  if (!res.ok) throw new Error(`Cloud pull failed (${res.status})`);
  const data = await res.json();
  const remote = data?.appState?.v3Store || data?.v3Store;
  if (!remote || !Array.isArray(remote.seats)) throw new Error('Cloud lo v3 data ledu');
  update((d) => { Object.assign(d, remote); });
  return 'Cloud nunchi data techukunna ✓';
}

/* ---- push notifications ---- */
export async function enablePush(): Promise<string> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window))
    throw new Error('Ee browser lo push notifications levu');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notification permission ivvaledu');
  const keyRes = await fetch('/.netlify/functions/push/vapid-public-key', { credentials: 'include' });
  if (!keyRes.ok) throw new Error('Push server ready ga ledu');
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
  if (!res.ok) throw new Error('Push subscribe fail ayindi');
  return 'Push notifications on ayyayi ✓';
}

/* ---- notifications (Radha Study Hall) ---- */
export async function requestNotifications(): Promise<string> {
  if (!('Notification' in window)) throw new Error('Ee browser lo notifications levu');
  if ('serviceWorker' in navigator) {
    try { await navigator.serviceWorker.register('/sw.js'); } catch { /* already */ }
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notification permission ivvaledu — browser settings lo allow chey');
  await showNotification('Radha Study Hall', 'Notifications on ayyayi ✓ Roju 9 PM report reminder vastundi.');
  // also try push subscription for closed-app alerts (best effort)
  try { await enablePush(); } catch { /* local notifications still work */ }
  return 'Notifications on ayyayi ✓';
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
