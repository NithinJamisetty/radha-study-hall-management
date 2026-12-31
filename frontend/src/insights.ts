/**
 * Fee reminders, receipts and smart deepuu suggestions.
 * Pure functions over HallState — every number/name comes from real
 * records, nothing is invented. Admin-only: these are only reachable
 * inside the unlocked app; WhatsApp links open for the admin to send,
 * nothing is ever sent automatically and no public link exposes data.
 */
import {
  FeeCollection, HallState, StudentRow, addDays, allStudents, deriveStats, todayStr,
} from './store.ts';

export const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

export function niceDate(date: string): string {
  const d = new Date(date + 'T00:00:00');
  return Number.isNaN(d.getTime()) ? date
    : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Days from `date` until expiry (negative = already expired). */
export function daysUntil(expiry: string, date = todayStr()): number {
  return Math.round(
    (new Date(expiry + 'T00:00:00').getTime() - new Date(date + 'T00:00:00').getTime()) / 86400000);
}

export interface PendingFeeRow extends StudentRow {
  overdue: boolean;
  daysLeft: number;
}

/** Pending/overdue fee students, most urgent first (expired, then soonest expiry). */
export function pendingFeeRows(s: HallState, date = todayStr()): PendingFeeRow[] {
  return allStudents(s)
    .filter((r) => r.student.feeStatus === 'PENDING' || r.student.expiryDate < date)
    .map((r) => ({
      ...r,
      overdue: r.student.expiryDate < date,
      daysLeft: daysUntil(r.student.expiryDate, date),
    }))
    .sort((a, b) => a.daysLeft - b.daysLeft || a.seatCode.localeCompare(b.seatCode));
}

export function upiPayLink(s: HallState, amount: number, note: string): string {
  if (!s.settings.upiId) return '';
  return `upi://pay?pa=${encodeURIComponent(s.settings.upiId)}&pn=${encodeURIComponent(s.settings.upiPayeeName || s.settings.hallName)}&am=${amount}&cu=INR&tn=${encodeURIComponent(note)}`;
}

/** Polite English WhatsApp reminder for one student (admin taps send). */
export function feeReminderMessage(s: HallState, row: StudentRow, date = todayStr()): string {
  const st = row.student;
  const left = daysUntil(st.expiryDate, date);
  const when = left < 0
    ? `was due on ${niceDate(st.expiryDate)}`
    : left === 0
      ? `is due today (${niceDate(st.expiryDate)})`
      : `is due by ${niceDate(st.expiryDate)}`;
  const link = upiPayLink(s, st.feeAmount, `${s.settings.hallName} ${row.seatCode}`);
  const lines = [
    `Hello ${st.name},`,
    '',
    `This is a gentle reminder from ${s.settings.hallName}. Your seat ${row.seatCode} fee of ${inr(st.feeAmount)} ${when}.`,
    '',
    link
      ? `You can pay via UPI (${s.settings.upiId}): ${link}`
      : 'Please clear it at the front desk.',
    'Kindly ignore this message if you have already paid.',
    '',
    `Thank you!`,
    `— ${s.settings.hallName}`,
  ];
  return lines.join('\n');
}

/** wa.me link; with no phone it opens WhatsApp's contact picker (admin chooses). */
export function waMeLink(phone: string | undefined, text: string): string {
  const digits = (phone || '').replace(/\D/g, '').slice(-10);
  return `https://wa.me/${digits.length === 10 ? '91' + digits : ''}?text=${encodeURIComponent(text)}`;
}

/* ---------------- receipts ---------------- */

export interface Receipt {
  receiptNo: string;
  hallName: string;
  studentName: string;
  seatCode?: string;
  amount: number;
  date: string;
  /** membership valid-until after this payment, when known */
  expiryDate?: string;
  phone?: string;
}

export function receiptNoFor(fee: FeeCollection): string {
  let h = 0;
  for (const c of fee.id) h = ((h * 31) + c.charCodeAt(0)) >>> 0;
  return `RSH-${fee.date.replace(/-/g, '')}-${String(h % 10000).padStart(4, '0')}`;
}

export function receiptForFee(s: HallState, fee: FeeCollection): Receipt {
  const row = allStudents(s).find((r) =>
    (fee.seatCode ? r.seatCode === fee.seatCode : true) &&
    r.student.name.toLowerCase() === fee.studentName.toLowerCase());
  return {
    receiptNo: receiptNoFor(fee),
    hallName: s.settings.hallName,
    studentName: fee.studentName,
    seatCode: fee.seatCode || row?.seatCode,
    amount: fee.amount,
    date: fee.date,
    expiryDate: fee.expiryDate || row?.student.expiryDate,
    phone: row?.student.phone,
  };
}

export function receiptText(r: Receipt): string {
  const lines = [
    `🧾 ${r.hallName.toUpperCase()} — FEE RECEIPT`,
    `Receipt No: ${r.receiptNo}`,
    `Date: ${niceDate(r.date)}`,
    '',
    `Received from: ${r.studentName}`,
    ...(r.seatCode ? [`Seat: ${r.seatCode}`] : []),
    `Amount paid: ${inr(r.amount)}`,
    ...(r.expiryDate ? [`Membership valid until: ${niceDate(r.expiryDate)}`] : []),
    '',
    'Thank you for your payment. Happy studying! 📚',
    `— ${r.hallName}`,
  ];
  return lines.join('\n');
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Standalone printable receipt page (download / print from admin device). */
export function receiptHtml(r: Receipt): string {
  const row = (k: string, v: string) =>
    `<tr><td style="padding:8px 0;color:#64748b">${esc(k)}</td><td style="padding:8px 0;text-align:right;font-weight:700;color:#0b3d2e">${esc(v)}</td></tr>`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(r.hallName)} receipt ${esc(r.receiptNo)}</title></head>
<body style="margin:0;background:#f1f5f4;font-family:Georgia,'Times New Roman',serif">
<div style="max-width:420px;margin:24px auto;background:#fff;border-radius:20px;overflow:hidden;box-shadow:0 12px 40px rgba(6,35,26,.18)">
<div style="background:linear-gradient(140deg,#14a37c,#0b3d2e);color:#fff;padding:26px 28px;text-align:center">
<div style="font-size:26px;font-weight:800">${esc(r.hallName)}</div>
<div style="opacity:.85;font-size:13px;letter-spacing:.18em;text-transform:uppercase;margin-top:4px">Fee Receipt</div></div>
<div style="padding:22px 28px">
<table style="width:100%;border-collapse:collapse;font-size:15px">
${row('Receipt No', r.receiptNo)}
${row('Date', niceDate(r.date))}
${row('Received from', r.studentName)}
${r.seatCode ? row('Seat', r.seatCode) : ''}
${r.expiryDate ? row('Valid until', niceDate(r.expiryDate)) : ''}
</table>
<div style="border-top:2px dashed #cbd5e1;margin:14px 0"></div>
<div style="display:flex;justify-content:space-between;align-items:center">
<span style="color:#64748b">Amount paid</span>
<span style="font-size:28px;font-weight:800;color:#0b3d2e">${esc(inr(r.amount))}</span></div>
<p style="text-align:center;color:#475569;margin:22px 0 4px">Thank you for your payment. Happy studying! 📚</p>
<p style="text-align:center;color:#94a3b8;font-size:12px;margin:0">— ${esc(r.hallName)}</p>
</div></div>
<script>if(new URLSearchParams(location.search).get('print')==='1')setTimeout(()=>window.print(),300)</script>
</body></html>`;
}

/* ---------------- smart suggestions ---------------- */

export type SuggestionTab =
  | 'fees' | 'seating' | 'students' | 'attendance' | 'repairs' | 'ops' | 'reports';

export interface Suggestion {
  id: string;
  icon: string;
  title: string;
  body: string;
  actionLabel: string;
  tab: SuggestionTab;
  /** optional admin-initiated WhatsApp link (opens for admin to send) */
  waHref?: string;
  waLabel?: string;
}

/**
 * deepuu's smart suggestions for the Overview, computed only from real
 * data. Ordered by urgency. Empty array = everything is in good shape.
 */
export function smartSuggestions(s: HallState, date = todayStr()): Suggestion[] {
  const st = deriveStats(s, date);
  const out: Suggestion[] = [];
  const pending = pendingFeeRows(s, date);
  const overdue = pending.filter((r) => r.overdue);

  if (overdue.length) {
    const amt = overdue.reduce((a, r) => a + r.student.feeAmount, 0);
    out.push({
      id: 'overdue-fees', icon: '⏰',
      title: `${overdue.length} fee${overdue.length === 1 ? '' : 's'} overdue (${inr(amt)})`,
      body: `${overdue.slice(0, 3).map((r) => `${r.student.name} (${r.seatCode})`).join(', ')}${overdue.length > 3 ? ` and ${overdue.length - 3} more` : ''} — membership already expired. A polite WhatsApp reminder usually clears it.`,
      actionLabel: 'Send reminders', tab: 'fees',
    });
  } else if (st.pendingFeeCount > 0) {
    out.push({
      id: 'pending-fees', icon: '💰',
      title: `${st.pendingFeeCount} fee${st.pendingFeeCount === 1 ? '' : 's'} pending (${inr(st.pendingFeeAmount)})`,
      body: 'Send a friendly WhatsApp reminder before the due date so seats stay reserved.',
      actionLabel: 'Send reminders', tab: 'fees',
    });
  }

  const expiring = allStudents(s)
    .filter((r) => { const d = daysUntil(r.student.expiryDate, date); return d >= 0 && d <= 3; })
    .sort((a, b) => daysUntil(a.student.expiryDate, date) - daysUntil(b.student.expiryDate, date));
  if (expiring.length && !overdue.length) {
    out.push({
      id: 'expiring-soon', icon: '📅',
      title: `${expiring.length} membership${expiring.length === 1 ? '' : 's'} expiring in 3 days`,
      body: `${expiring.slice(0, 3).map((r) => `${r.student.name} (${r.seatCode}, ${niceDate(r.student.expiryDate)})`).join(', ')}${expiring.length > 3 ? ` and ${expiring.length - 3} more` : ''}. Remind them to renew.`,
      actionLabel: 'View students', tab: 'students',
    });
  }

  if (st.empty > 0 && s.waitlist.length > 0) {
    const first = s.waitlist[0];
    const msg = `Hello ${first.name}, good news from ${s.settings.hallName}! A seat is now available${first.preferredZone !== 'ANY' ? ` in the ${first.preferredZone === 'AC' ? 'AC' : 'Non-AC'} hall` : ''}. Please visit the hall or reply to this message to book your seat. Thank you!`;
    out.push({
      id: 'waitlist-seat', icon: '🪑',
      title: `${st.empty} seat${st.empty === 1 ? '' : 's'} empty, ${s.waitlist.length} on the waitlist`,
      body: `${first.name} is first on the waitlist. Message them before the seat goes to someone else.`,
      actionLabel: 'Open waitlist', tab: 'ops',
      waHref: waMeLink(first.phone, msg), waLabel: `WhatsApp ${first.name.split(' ')[0]}`,
    });
  } else if (st.empty === 0 && st.totalSeats > 0) {
    out.push({
      id: 'full-house', icon: '🎉',
      title: 'Full house!',
      body: `All ${st.totalSeats} seats are occupied. New enquiries can join the waitlist${s.waitlist.length ? ` (${s.waitlist.length} already waiting)` : ''}.`,
      actionLabel: 'Open waitlist', tab: 'ops',
    });
  }

  const longRepairs = s.repairs.filter((r) =>
    r.status === 'OPEN' && daysUntil(r.createdAt.slice(0, 10), date) <= -3);
  if (longRepairs.length) {
    out.push({
      id: 'old-repairs', icon: '🛠️',
      title: `${longRepairs.length} repair${longRepairs.length === 1 ? '' : 's'} open for 3+ days`,
      body: `${longRepairs.slice(0, 3).map((r) => `${r.title} (${r.location})`).join(', ')} — students notice these.`,
      actionLabel: 'View repairs', tab: 'repairs',
    });
  }

  const att = st.todayAttendance;
  const attTotal = att.morning + att.afternoon + att.evening;
  const hour = new Date().getHours();
  if (st.totalStudents >= 5 && hour >= 13 && attTotal > 0 && attTotal < st.totalStudents * 0.4) {
    out.push({
      id: 'low-attendance', icon: '👀',
      title: 'Attendance looks low today',
      body: `Only ${attTotal} present so far out of ${st.totalStudents} students. Mark the latest shift, or check if something is keeping students away.`,
      actionLabel: 'Mark attendance', tab: 'attendance',
    });
  } else if (st.totalStudents >= 5 && hour >= 10 && attTotal === 0) {
    out.push({
      id: 'no-attendance', icon: '📝',
      title: 'Attendance not marked yet today',
      body: 'One quick count per shift keeps the 9 PM report accurate.',
      actionLabel: 'Mark attendance', tab: 'attendance',
    });
  }

  if (st.todayFees.count > 0) {
    out.push({
      id: 'receipts-today', icon: '🧾',
      title: `${inr(st.todayFees.total)} collected today`,
      body: `${st.todayFees.count} payment${st.todayFees.count === 1 ? '' : 's'} recorded. Send each student their receipt on WhatsApp — it builds trust.`,
      actionLabel: 'Open receipts', tab: 'fees',
    });
  }

  return out.slice(0, 5);
}
