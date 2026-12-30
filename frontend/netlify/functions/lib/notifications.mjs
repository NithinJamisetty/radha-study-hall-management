/**
 * Server-side mirror of src/notifications.ts for the push cron.
 * Reads the synced HallState (sync_state_v1 -> state) and the
 * notification preferences saved in settings, so closed-app Web Push
 * sends the same English messages with live counts as the in-app layer.
 * All times Asia/Kolkata; quiet hours 22:00–07:00 (daily report exempt).
 */

export const NOTIF_DEFS = [
  { id: 'goodMorning', defaultTime: '07:30', tab: 'home' },
  { id: 'morningAttendance', defaultTime: '09:00', tab: 'attendance' },
  { id: 'feeOverdue', defaultTime: '10:00', tab: 'fees', event: true },
  { id: 'expiringSoon', defaultTime: '10:30', tab: 'students', event: true },
  { id: 'waterMorning', defaultTime: '11:00', tab: 'home' },
  { id: 'waitlistWaiting', defaultTime: '12:30', tab: 'ops', event: true },
  { id: 'afternoonCheck', defaultTime: '13:00', tab: 'attendance' },
  { id: 'eveningShift', defaultTime: '16:00', tab: 'fees' },
  { id: 'repairStale', defaultTime: '17:30', tab: 'repairs', event: true },
  { id: 'waterEvening', defaultTime: '18:00', tab: 'home' },
  { id: 'hallFull', defaultTime: '19:00', tab: 'seating', event: true },
  { id: 'dayWrapUp', defaultTime: '20:30', tab: 'reports' },
  { id: 'dailyReport', defaultTime: '21:00', tab: 'reports' }
];

export function istNow(now = new Date()) {
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return {
    date: `${ist.getUTCFullYear()}-${p(ist.getUTCMonth() + 1)}-${p(ist.getUTCDate())}`,
    minutes: ist.getUTCHours() * 60 + ist.getUTCMinutes(),
    hhmm: `${p(ist.getUTCHours())}:${p(ist.getUTCMinutes())}`
  };
}

const timeToMinutes = (hhmm) => {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
};

export function inQuietHours(minutes, id) {
  if (id === 'dailyReport') return false;
  return minutes >= 22 * 60 || minutes < 7 * 60;
}

export function normalizePrefs(raw) {
  const slots = {};
  for (const d of NOTIF_DEFS) slots[d.id] = { enabled: true, time: d.defaultTime };
  const prefs = { enabled: true, slots };
  if (raw && typeof raw === 'object') {
    if (typeof raw.enabled === 'boolean') prefs.enabled = raw.enabled;
    for (const d of NOTIF_DEFS) {
      const s = raw.slots?.[d.id];
      if (s && typeof s === 'object') {
        if (typeof s.enabled === 'boolean') prefs.slots[d.id].enabled = s.enabled;
        if (/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time || '')) prefs.slots[d.id].time = s.time;
      }
    }
  }
  return prefs;
}

/** Derived counts from a synced HallState (same rules as deriveStats). */
export function statsFromState(s, date) {
  const seats = Array.isArray(s?.seats) ? s.seats : [];
  const rows = [];
  for (const seat of seats) {
    if (seat.student) rows.push({ seatCode: seat.code, student: seat.student });
    if (seat.student2) rows.push({ seatCode: seat.code, student: seat.student2 });
  }
  const soonLimit = new Date(date + 'T00:00:00Z');
  soonLimit.setUTCDate(soonLimit.getUTCDate() + 3);
  const soonStr = soonLimit.toISOString().slice(0, 10);
  const pending = rows.filter((r) => r.student.feeStatus === 'PENDING');
  const todayFees = (Array.isArray(s?.fees) ? s.fees : []).filter((f) => f.date === date);
  return {
    totalSeats: seats.length,
    occupied: seats.filter((x) => x.student).length,
    empty: seats.length - seats.filter((x) => x.student).length,
    totalStudents: rows.length,
    pendingFeeCount: pending.length,
    pendingFeeAmount: pending.reduce((sum, r) => sum + (r.student.feeAmount || 0), 0),
    overdue: rows.filter((r) => r.student.expiryDate && r.student.expiryDate < date)
      .map((r) => ({ seatCode: r.seatCode, name: r.student.name })),
    expiringSoon: rows
      .filter((r) => r.student.expiryDate >= date && r.student.expiryDate <= soonStr)
      .map((r) => ({ seatCode: r.seatCode, name: r.student.name })),
    todayFees: {
      total: todayFees.reduce((sum, f) => sum + (f.amount || 0), 0),
      count: todayFees.length
    },
    todayAttendance: (Array.isArray(s?.attendance) ? s.attendance : [])
      .find((a) => a.date === date) || { date, morning: 0, afternoon: 0, evening: 0 },
    waitlistCount: Array.isArray(s?.waitlist) ? s.waitlist.length : 0
  };
}

const inr = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Same English messages as the client; null when an event doesn't hold. */
export function buildNotification(id, s, date) {
  const st = statsFromState(s, date);
  const att = st.todayAttendance;
  const presentToday = Math.max(att.morning || 0, att.afternoon || 0, att.evening || 0);
  const hall = s?.settings?.hallName || 'Radha Study Hall';
  const def = NOTIF_DEFS.find((d) => d.id === id);
  const mk = (title, body) => ({ id, title, body, url: `/?tab=${def.tab}`, tag: `radha-${date}-${id}` });

  switch (id) {
    case 'goodMorning':
      return mk('Good morning from ' + hall,
        `Good morning! ${plural(st.totalStudents, 'student', 'students')} expected today` +
        (st.pendingFeeCount ? `, ${plural(st.pendingFeeCount, 'fee', 'fees')} due` : ', no fees due') +
        (st.expiringSoon.length ? `, ${plural(st.expiringSoon.length, 'membership', 'memberships')} expiring soon.` : '.') +
        ` ${st.empty} of ${st.totalSeats} seats are empty. Have a great day!`);
    case 'morningAttendance':
      return mk('Morning attendance',
        att.morning > 0
          ? `${plural(att.morning, 'student is', 'students are')} marked present this morning. Tap to update attendance.`
          : 'Time to mark morning attendance. How many students have come in?');
    case 'feeOverdue':
      if (!st.overdue.length) return null;
      return mk('Overdue fees need attention',
        `${plural(st.overdue.length, 'student has', 'students have')} overdue fees: ` +
        `${st.overdue.slice(0, 3).map((e) => e.name).join(', ')}${st.overdue.length > 3 ? ' and more' : ''}. Tap to send reminders.`);
    case 'expiringSoon':
      if (!st.expiringSoon.length) return null;
      return mk('Memberships expiring soon',
        `${plural(st.expiringSoon.length, 'membership expires', 'memberships expire')} within 3 days: ` +
        `${st.expiringSoon.slice(0, 3).map((e) => `${e.name} (${e.seatCode})`).join(', ')}${st.expiringSoon.length > 3 ? ' and more' : ''}.`);
    case 'waterMorning':
      return mk('Water break',
        'Time for a water break. Please remind all students to drink water and rest their eyes for a minute.');
    case 'waitlistWaiting':
      if (!st.waitlistCount) return null;
      return mk('Students are waiting for seats',
        `${plural(st.waitlistCount, 'student is', 'students are')} on the waitlist and ${plural(st.empty, 'seat is', 'seats are')} empty. Tap to check who can be seated.`);
    case 'afternoonCheck':
      return mk('Afternoon shift check',
        presentToday > 0
          ? `Afternoon shift is starting. ${plural(presentToday, 'student has', 'students have')} come in so far today. Tap to mark afternoon attendance.`
          : 'Afternoon shift is starting. Has everyone come in? Tap to mark afternoon attendance.');
    case 'eveningShift':
      return mk('Evening shift reminder',
        'Evening shift is coming up — check free seats for walk-in students.' +
        (st.pendingFeeCount
          ? ` Also, ${plural(st.pendingFeeCount, 'fee is', 'fees are')} still pending (${inr(st.pendingFeeAmount)}).`
          : ' All fees are clear. Well done!'));
    case 'repairStale': {
      const cutoff = Date.now() - 2 * 24 * 60 * 60 * 1000;
      const stale = (Array.isArray(s?.repairs) ? s.repairs : [])
        .filter((r) => r.status === 'OPEN' && new Date(r.createdAt).getTime() < cutoff);
      if (!stale.length) return null;
      return mk('Repairs waiting too long',
        `${plural(stale.length, 'repair has', 'repairs have')} been open for more than 2 days: ` +
        `${stale.slice(0, 3).map((r) => r.title).join(', ')}. Tap to follow up.`);
    }
    case 'waterEvening':
      return mk('Water and stretch break',
        'Evening break time. Ask everyone to drink water, stretch, and take a short walk before the next session.');
    case 'hallFull':
      if (!st.totalSeats || st.empty > Math.max(2, Math.round(st.totalSeats * 0.05))) return null;
      return mk(st.empty === 0 ? 'Full house!' : 'Almost full',
        st.empty === 0
          ? `Every seat is taken — ${st.occupied} of ${st.totalSeats}. ${st.waitlistCount ? `${plural(st.waitlistCount, 'student is', 'students are')} on the waitlist.` : 'Great going!'}`
          : `Only ${plural(st.empty, 'seat is', 'seats are')} left (${st.occupied} of ${st.totalSeats} taken). New enquiries may need the waitlist.`);
    case 'dayWrapUp':
      return mk('Day wrap-up preview',
        `Collected ${inr(st.todayFees.total)} today (${plural(st.todayFees.count, 'payment', 'payments')}). ` +
        `Attendance — morning ${att.morning || 0}, afternoon ${att.afternoon || 0}, evening ${att.evening || 0}. ` +
        `${plural(st.pendingFeeCount, 'fee is', 'fees are')} still pending.`);
    case 'dailyReport':
      return mk('Daily report is ready',
        `Today's ${hall} report is ready. Tap to open it and send on WhatsApp in one tap.`);
    default:
      return null;
  }
}

export const CATCH_UP_MINUTES = 90;

/** Due slots for the cron tick (same rules as the client scheduler). */
export function dueNotifications(s, now = new Date(), sentKeys = new Set()) {
  const prefs = normalizePrefs(s?.settings?.notifications);
  if (!prefs.enabled) return [];
  const ist = istNow(now);
  const due = [];
  for (const def of NOTIF_DEFS) {
    const slot = prefs.slots[def.id];
    if (!slot?.enabled) continue;
    if (def.id === 'dailyReport' && s?.settings?.reportEnabled === false) continue;
    const time = def.id === 'dailyReport'
      ? (s?.settings?.reportTime || slot.time) : slot.time;
    const slotMin = timeToMinutes(time);
    if (ist.minutes < slotMin || ist.minutes - slotMin > CATCH_UP_MINUTES) continue;
    if (inQuietHours(ist.minutes, def.id) || inQuietHours(slotMin, def.id)) continue;
    if (sentKeys.has(`${ist.date}:${def.id}`)) continue;
    const msg = buildNotification(def.id, s, ist.date);
    if (msg) due.push(msg);
  }
  return due;
}
