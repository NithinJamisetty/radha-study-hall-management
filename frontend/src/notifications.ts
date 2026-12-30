/**
 * Radha Study Hall notifications — rich, English, phone-app style.
 *
 * Two delivery layers share this schedule/message logic:
 *  1. In-app: App checks every minute while open/background-alive and
 *     shows via the service worker (dedupe per day+slot in localStorage).
 *  2. Web Push: netlify/functions/push-cron.mjs runs every 30 minutes,
 *     reads the synced cloud state + these preferences, and pushes to
 *     subscribed devices even when the app is closed.
 *
 * All times are Asia/Kolkata. Quiet hours 10 PM–7 AM (the 9 PM daily
 * report is the only evening exception, and it is before quiet hours).
 */
import {
  HallState, NotificationPrefs, deriveStats, todayStr,
} from './store.ts';

export type NotifId =
  | 'goodMorning' | 'morningAttendance' | 'waterMorning' | 'afternoonCheck'
  | 'eveningShift' | 'waterEvening' | 'dayWrapUp' | 'dailyReport'
  | 'feeOverdue' | 'expiringSoon' | 'repairStale' | 'waitlistWaiting' | 'hallFull';

export interface NotifDef {
  id: NotifId;
  label: string;
  sub: string;
  defaultTime: string; // HH:MM IST
  tab: string;         // page opened on click
  event?: boolean;     // only fires when its condition holds
}

export const NOTIF_DEFS: NotifDef[] = [
  { id: 'goodMorning', label: 'Good morning briefing', sub: 'Students expected, fees due and expiring soon.', defaultTime: '07:30', tab: 'home' },
  { id: 'morningAttendance', label: 'Morning attendance', sub: 'Reminder to mark morning attendance.', defaultTime: '09:00', tab: 'attendance' },
  { id: 'feeOverdue', label: 'Overdue fees', sub: 'Only when students have overdue fees.', defaultTime: '10:00', tab: 'fees', event: true },
  { id: 'expiringSoon', label: 'Memberships expiring', sub: 'Only when memberships expire within 3 days.', defaultTime: '10:30', tab: 'students', event: true },
  { id: 'waterMorning', label: 'Water break (morning)', sub: 'Remind students to drink water.', defaultTime: '11:00', tab: 'home' },
  { id: 'waitlistWaiting', label: 'Waitlist waiting', sub: 'Only when students are on the waitlist.', defaultTime: '12:30', tab: 'ops', event: true },
  { id: 'afternoonCheck', label: 'Afternoon shift check', sub: 'How many are present so far today.', defaultTime: '13:00', tab: 'attendance' },
  { id: 'eveningShift', label: 'Evening shift + pending fees', sub: 'Evening shift reminder with a pending-fee nudge.', defaultTime: '16:00', tab: 'fees' },
  { id: 'repairStale', label: 'Old open repairs', sub: 'Only when a repair is open for more than 2 days.', defaultTime: '17:30', tab: 'repairs', event: true },
  { id: 'waterEvening', label: 'Water & stretch break (evening)', sub: 'Water and a short stretch for everyone.', defaultTime: '18:00', tab: 'home' },
  { id: 'hallFull', label: 'Full house / few seats left', sub: 'Only when the hall is full or nearly full.', defaultTime: '19:00', tab: 'seating', event: true },
  { id: 'dayWrapUp', label: 'Day wrap-up preview', sub: "Today's collections and attendance so far.", defaultTime: '20:30', tab: 'reports' },
  { id: 'dailyReport', label: 'Daily report ready', sub: 'One-tap WhatsApp sending from Reports.', defaultTime: '21:00', tab: 'reports' },
];

export const notifDef = (id: NotifId): NotifDef => NOTIF_DEFS.find((d) => d.id === id)!;

export function defaultNotificationPrefs(): NotificationPrefs {
  const slots: NotificationPrefs['slots'] = {};
  for (const d of NOTIF_DEFS) slots[d.id] = { enabled: true, time: d.defaultTime };
  return { enabled: true, slots };
}

/** Merge stored prefs over defaults (migration-safe, drops junk). */
export function normalizeNotificationPrefs(raw: any): NotificationPrefs {
  const prefs = defaultNotificationPrefs();
  if (raw && typeof raw === 'object') {
    if (typeof raw.enabled === 'boolean') prefs.enabled = raw.enabled;
    for (const d of NOTIF_DEFS) {
      const s = raw.slots?.[d.id];
      if (s && typeof s === 'object') {
        if (typeof s.enabled === 'boolean') prefs.slots[d.id].enabled = s.enabled;
        if (typeof s.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.time))
          prefs.slots[d.id].time = s.time;
      }
    }
  }
  return prefs;
}

/* ---------------- IST time helpers ---------------- */

export interface IstNow { date: string; minutes: number; hhmm: string; }

/** Asia/Kolkata wall-clock parts for an instant (UTC+05:30, no DST). */
export function istNow(now: Date = new Date()): IstNow {
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  const date = `${ist.getUTCFullYear()}-${p(ist.getUTCMonth() + 1)}-${p(ist.getUTCDate())}`;
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return { date, minutes, hhmm: `${p(ist.getUTCHours())}:${p(ist.getUTCMinutes())}` };
}

export const timeToMinutes = (hhmm: string): number => {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
};

/** Quiet hours 22:00–07:00. The daily report (21:00) is exempt. */
export function inQuietHours(minutes: number, id?: NotifId): boolean {
  if (id === 'dailyReport') return false;
  return minutes >= 22 * 60 || minutes < 7 * 60;
}

/* ---------------- message builders (live counts, English) ---------------- */

export interface NotifMessage { id: NotifId; title: string; body: string; url: string; tag: string; }

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Build the message for a slot from live state. Returns null for
 * event-based slots whose condition does not hold today.
 */
export function buildNotification(id: NotifId, s: HallState, date = todayStr()): NotifMessage | null {
  const st = deriveStats(s, date);
  const att = st.todayAttendance;
  const presentToday = Math.max(att.morning, att.afternoon, att.evening);
  const hall = s.settings.hallName || 'Radha Study Hall';
  const mk = (title: string, body: string): NotifMessage => ({
    id, title, body,
    url: `/?tab=${notifDef(id).tab}`,
    tag: `radha-${date}-${id}`,
  });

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
        `${plural(st.overdue.length, 'student has', 'students have')} overdue fees` +
        (st.overdue.length ? `: ${st.overdue.slice(0, 3).map((e) => e.name).join(', ')}${st.overdue.length > 3 ? ' and more' : ''}.` : '.') +
        ' Tap to send reminders.');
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
      const stale = s.repairs.filter((r) => r.status === 'OPEN'
        && new Date(r.createdAt).getTime() < cutoff);
      if (!stale.length) return null;
      return mk('Repairs waiting too long',
        `${plural(stale.length, 'repair has', 'repairs have')} been open for more than 2 days: ` +
        `${stale.slice(0, 3).map((r) => r.title).join(', ')}. Tap to follow up.`);
    }
    case 'waterEvening':
      return mk('Water and stretch break',
        'Evening break time. Ask everyone to drink water, stretch, and take a short walk before the next session.');
    case 'hallFull':
      if (st.totalSeats === 0 || st.empty > Math.max(2, Math.round(st.totalSeats * 0.05))) return null;
      return mk(st.empty === 0 ? 'Full house!' : 'Almost full',
        st.empty === 0
          ? `Every seat is taken — ${st.occupied} of ${st.totalSeats}. ${st.waitlistCount ? `${plural(st.waitlistCount, 'student is', 'students are')} on the waitlist.` : 'Great going!'}`
          : `Only ${plural(st.empty, 'seat is', 'seats are')} left (${st.occupied} of ${st.totalSeats} taken). New enquiries may need the waitlist.`);
    case 'dayWrapUp':
      return mk('Day wrap-up preview',
        `Collected ${inr(st.todayFees.total)} today (${plural(st.todayFees.count, 'payment', 'payments')}). ` +
        `Attendance — morning ${att.morning}, afternoon ${att.afternoon}, evening ${att.evening}. ` +
        `${plural(st.pendingFeeCount, 'fee is', 'fees are')} still pending.`);
    case 'dailyReport':
      return mk('Daily report is ready',
        `Today's ${hall} report is ready. Tap to open it and send on WhatsApp in one tap.`);
    default:
      return null;
  }
}

/* ---------------- due logic ---------------- */

export const dedupeKey = (date: string, id: NotifId) => `${date}:${id}`;

/** How late a slot may still fire after its time (app opened late / cron). */
export const CATCH_UP_MINUTES = 90;

/**
 * Notifications due right now: master + slot enabled, slot time reached
 * within the catch-up window, not in quiet hours, not already sent
 * today, and (for event slots) the condition holds.
 * The daily report slot follows settings.reportTime/reportEnabled.
 */
export function dueNotifications(
  s: HallState,
  now: Date = new Date(),
  sentKeys: ReadonlySet<string> = new Set(),
): NotifMessage[] {
  const prefs = normalizeNotificationPrefs(s.settings.notifications);
  if (!prefs.enabled) return [];
  const ist = istNow(now);
  const due: NotifMessage[] = [];
  for (const def of NOTIF_DEFS) {
    const slot = prefs.slots[def.id];
    if (!slot?.enabled) continue;
    if (def.id === 'dailyReport' && !s.settings.reportEnabled) continue;
    const time = def.id === 'dailyReport'
      ? (s.settings.reportTime || slot.time) : slot.time;
    const slotMin = timeToMinutes(time);
    if (ist.minutes < slotMin || ist.minutes - slotMin > CATCH_UP_MINUTES) continue;
    if (inQuietHours(ist.minutes, def.id) || inQuietHours(slotMin, def.id)) continue;
    if (sentKeys.has(dedupeKey(ist.date, def.id))) continue;
    const msg = buildNotification(def.id, s, ist.date);
    if (msg) due.push(msg);
  }
  return due;
}

/* ---------------- in-app scheduler (layer 1) ---------------- */

const SENT_KEY = 'radha_notif_sent_v1';

export function loadSentKeys(storage: Pick<Storage, 'getItem'> | null =
  typeof localStorage !== 'undefined' ? localStorage : null): Set<string> {
  try {
    const raw = storage?.getItem(SENT_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    const today = istNow().date;
    return new Set((Array.isArray(arr) ? arr : []).filter(
      (k: string) => typeof k === 'string' && k.startsWith(today)));
  } catch { return new Set(); }
}

export function saveSentKeys(keys: ReadonlySet<string>,
  storage: Pick<Storage, 'setItem'> | null =
    typeof localStorage !== 'undefined' ? localStorage : null) {
  try { storage?.setItem(SENT_KEY, JSON.stringify([...keys].slice(-60))); } catch { /* noop */ }
}

async function showViaServiceWorker(msg: NotifMessage): Promise<boolean> {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(msg.title, {
      body: msg.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: msg.tag,
      data: { url: msg.url },
    } as NotificationOptions);
    return true;
  } catch {
    try {
      new Notification(msg.title, { body: msg.body, icon: '/icon-192.png', tag: msg.tag });
      return true;
    } catch { return false; }
  }
}

/**
 * Check every minute (and on return to the tab) while the app is alive.
 * Returns a stop function. Push (layer 2) covers the closed-app case;
 * the shared tag + per-day dedupe keep the two layers from doubling up
 * on the same device in the common case.
 */
export function startNotificationScheduler(getHallState: () => HallState): () => void {
  if (typeof window === 'undefined') return () => {};
  let stopped = false;
  const check = async () => {
    if (stopped) return;
    try {
      const sent = loadSentKeys();
      for (const msg of dueNotifications(getHallState(), new Date(), sent)) {
        if (await showViaServiceWorker(msg)) {
          sent.add(dedupeKey(istNow().date, msg.id));
          saveSentKeys(sent);
        }
      }
    } catch { /* never break the app for a notification */ }
  };
  void check();
  const id = window.setInterval(check, 60_000);
  const onVisible = () => { if (document.visibilityState === 'visible') void check(); };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    stopped = true;
    window.clearInterval(id);
    document.removeEventListener('visibilitychange', onVisible);
  };
}
