/**
 * Radha Study Hall v3 — single source of truth.
 * Every page and the deepuu bot read/write ONLY this store.
 * No seed/demo numbers: a fresh install starts empty and every
 * count shown anywhere is derived from these records.
 */

export type Shift = 'morning' | 'afternoon' | 'evening';
export type FeeStatus = 'PAID' | 'PENDING';
export type Gender = 'MALE' | 'FEMALE';

/** Accept M/F, Male/Female, boy/girl and Telugu transliteration (abbayi/ammayi). */
export function normalizeGender(raw: unknown): Gender | undefined {
  const t = String(raw ?? '').trim().toLowerCase();
  if (!t) return undefined;
  if (/^(f|female|girl|woman|ammayi|ammai|ammayilu|ammailu)$/.test(t) || /female|ammayi|ammai/.test(t))
    return 'FEMALE';
  if (/^(m|male|boy|man|abbayi|abbai|abbayilu|abbailu)$/.test(t) || /\bmale\b|abbayi|abbai/.test(t))
    return 'MALE';
  return undefined;
}

export interface Student {
  name: string;
  gender?: Gender;
  phone?: string;
  feeAmount: number;
  feeStatus: FeeStatus;
  joinedDate: string; // yyyy-mm-dd
  expiryDate: string; // yyyy-mm-dd
  shift?: Shift | 'full';
  notes?: string;
  /** last date (yyyy-mm-dd) admin sent/opened a fee reminder */
  lastRemindedAt?: string;
}

export interface Seat {
  code: string; // AC-01.., NA-01.. (counts come from settings capacity)
  zone: 'AC' | 'NON_AC';
  student: Student | null;
  student2?: Student | null; // dual / shared-shift occupant
  updatedAt?: string; // sync: last local change to this seat
}

export interface WaitlistEntry {
  id: string; name: string; phone?: string;
  preferredZone: 'AC' | 'NON_AC' | 'ANY';
  preferredShift: Shift | 'full';
  examTarget?: string; notes?: string; createdAt: string; updatedAt?: string;
}

export interface Expense {
  id: string; date: string; category: string;
  description: string; amount: number; paidVia: 'UPI' | 'Cash' | 'Bank'; updatedAt?: string;
}

export interface NotificationSlotPref { enabled: boolean; time: string; }
export interface NotificationPrefs {
  enabled: boolean;
  slots: Record<string, NotificationSlotPref>;
}

export interface HallSettings {
  hallName: string; upiId: string; upiPayeeName: string;
  defaultFeeAC: number; defaultFeeNonAC: number; reportTime: string; reportEnabled: boolean;
  /** English study-hall notifications (schedule in src/notifications.ts) */
  notifications?: NotificationPrefs;
  /** hall capacity (chairs per zone); seats array always matches these */
  acSeats: number; nonAcSeats: number;
}

export const DEFAULT_AC_SEATS = 55;
export const DEFAULT_NON_AC_SEATS = 45;
export const MAX_SEATS_PER_ZONE = 300;
export const seatCode = (zone: 'AC' | 'NON_AC', n: number) =>
  `${zone === 'AC' ? 'AC' : 'NA'}-${String(n).padStart(2, '0')}`;
export const seatNumber = (code: string): number =>
  Number(String(code).replace(/^(AC|NA)-?/i, '')) || 0;

export interface SavedReport { id: string; date: string; body: string; sentAt?: string; updatedAt?: string; }

export interface Activity { id: string; at: string; text: string; }

export interface FeeCollection {
  id: string;
  date: string;
  studentName: string;
  seatCode?: string;
  amount: number;
  /** membership valid-until after this payment (for receipts) */
  expiryDate?: string;
  updatedAt?: string;
}

export interface AttendanceDay {
  date: string;
  morning: number;
  afternoon: number;
  evening: number;
  updatedAt?: string;
}

export interface Repair {
  id: string;
  title: string;
  detail: string;
  location: string;
  status: 'OPEN' | 'RESOLVED';
  createdAt: string;
  resolvedAt?: string;
  updatedAt?: string;
}

export interface Notice {
  id: string;
  date: string;
  shift?: Shift;
  topic: string;
  body: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'bot';
  text: string;
  at: string;
  /** attachment shown with the message (small thumb only, never full image) */
  attachment?: { name: string; kind: 'image' | 'data'; thumb?: string; summary?: string };
}


/** Parse a chat timestamp in any shape old versions wrote: epoch seconds,
 *  epoch milliseconds, numeric string, ISO/date string, or Date. Null if
 *  unusable (missing/garbage), so callers can substitute a fallback. */
export function parseChatTimestampMs(raw: unknown): number | null {
  let ms: number | null = null;
  if (raw instanceof Date) ms = raw.getTime();
  else if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0)
    ms = raw < 1e10 ? raw * 1000 : raw; // seconds vs milliseconds
  else if (typeof raw === 'string') {
    const t = raw.trim();
    if (/^\d+(\.\d+)?$/.test(t)) return parseChatTimestampMs(Number(t));
    const dmy = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[ ,T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?/i);
    if (dmy) {
      let hour = Number(dmy[4] || 0);
      if (/pm/i.test(dmy[7] || '') && hour < 12) hour += 12;
      if (/am/i.test(dmy[7] || '') && hour === 12) hour = 0;
      ms = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]), hour, Number(dmy[5] || 0), Number(dmy[6] || 0)).getTime();
    } else if (t) ms = Date.parse(t);
  }
  if (ms === null || !Number.isFinite(ms)) return null;
  const year = new Date(ms).getFullYear();
  return year >= 2000 && year <= 2100 ? ms : null;
}

/** Normalise any old timestamp to a valid ISO string — never Invalid Date. */
export function normalizeChatTimestamp(raw: unknown, fallbackMs = Date.now()): string {
  const ms = parseChatTimestampMs(raw) ?? parseChatTimestampMs(fallbackMs) ?? Date.now();
  return new Date(ms).toISOString();
}

/** Chat clock label that can never render "Invalid Date". */
export function formatChatTime(raw: unknown): string {
  return new Date(normalizeChatTimestamp(raw)).toLocaleTimeString('en-GB', {
    hour: 'numeric', minute: '2-digit',
  });
}

/** Strip markdown bold/backticks so old bot replies render as plain text. */
export function stripChatMarkdown(text: string): string {
  return String(text ?? '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/^\s*\*\s+/gm, '• ');
}

const NAME_STOPWORDS = /^(enti|emiti|deepuu|deepu|nithinu+|nithin|kaadhu|kadu|kaadu|peru|name)$/i;

/** Learn the user's name from one message they wrote (introduction or
 *  correction, English or Telugu transliteration). Null if none stated. */
export function extractUserName(text: string): string | null {
  const patterns = [
    /\bna peru\s+([A-Za-z]{3,20})\b/gi,
    /\b([A-Za-z]{3,20})\s*,\s*(?:nithinu+|nithin)\s*(?:kaadhu|kadu|kaadu)\b/gi,
    /(?:my name is|call me)\s+([A-Za-z]{3,20})\b/gi,
    /\b([A-Za-z]{3,20})\s+ani\s+piluvu\b/gi,
    /\bperu\s+([A-Za-z]{3,20})\b/gi,
  ];
  const hits: { name: string; at: number }[] = [];
  for (const re of patterns)
    for (const m of String(text ?? '').matchAll(re))
      if (!NAME_STOPWORDS.test(m[1])) hits.push({ name: m[1], at: m.index ?? 0 });
  if (!hits.length) return null;
  hits.sort((a, b) => a.at - b.at);
  const raw = hits[hits.length - 1].name;
  return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
}

/** Latest name the user taught in chat history (their messages only). */
export function learnUserNameFromChat(chat: ChatMessage[]): string | null {
  let found: string | null = null;
  for (const m of chat) {
    if (m.role !== 'user') continue;
    const hit = extractUserName(m.text);
    if (hit) found = hit;
  }
  return found;
}

/**
 * Normalise chat from any old shape: timestamps repaired (seconds/ms/ISO/
 * missing — missing ones are interpolated between neighbours so order is
 * preserved), roles/text sanitised, sorted oldest→newest with a stable
 * tie-break on original position, capped at the latest 120.
 */
export function normalizeChatMessages(raw: unknown, fallbackMs = Date.now()): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const rows = raw.map((m: any, i: number) => ({
    i,
    id: String(m?.id || 'old-' + i),
    role: (m?.role === 'user' || m?.sender === 'user' ? 'user' : 'bot') as 'user' | 'bot',
    text: String(m?.text ?? m?.message ?? ''),
    ms: parseChatTimestampMs(m?.at ?? m?.timestamp ?? m?.time ?? m?.createdAt ?? m?.date),
    attachment: m?.attachment && typeof m.attachment === 'object' ? m.attachment : undefined,
  })).filter((m) => m.text.trim());
  rows.forEach((row, idx) => {
    if (row.ms !== null) return;
    let prev: { ms: number; idx: number } | null = null;
    let next: { ms: number; idx: number } | null = null;
    rows.forEach((r, j) => {
      if (r.ms === null) return;
      if (j < idx) prev = { ms: r.ms, idx: j };
      else if (j > idx && !next) next = { ms: r.ms, idx: j };
    });
    const valid = rows.filter((r) => r.ms !== null).map((r) => r.ms!);
    const p = prev as { ms: number; idx: number } | null;
    const n = next as { ms: number; idx: number } | null;
    row.ms = p && n ? p.ms + (idx - p.idx) * 1000
      : p ? Math.max(...valid) + (idx - p.idx) * 1000
      : n ? Math.min(...valid) - (n.idx - idx) * 1000
      : fallbackMs - (rows.length - idx) * 1000;
  });
  const seen = new Set<string>();
  // Dedupe identical bot messages (duplicate greetings from migration /
  // multi-device sync / stale-cache double runs) within 10 minutes.
  const sorted = rows.sort((a, b) => (a.ms! - b.ms!) || (a.i - b.i));
  const deduped: typeof sorted = [];
  for (const row of sorted) {
    const norm = row.text.trim().replace(/\s+/g, ' ').toLowerCase();
    const dup = row.role === 'bot' && deduped.some((d) =>
      d.role === 'bot' &&
      d.text.trim().replace(/\s+/g, ' ').toLowerCase() === norm &&
      Math.abs(row.ms! - d.ms!) <= 10 * 60 * 1000);
    if (!dup) deduped.push(row);
  }
  return deduped
    .slice(-120)
    .map((row) => {
      let id = row.id;
      if (seen.has(id)) id = `${id}-${row.i}`;
      seen.add(id);
      return {
        id, role: row.role, text: row.text,
        at: new Date(row.ms!).toISOString(),
        ...(row.attachment ? { attachment: row.attachment } : {}),
      };
    });
}

/** Calendar date (YYYY-MM-DD) in Asia/Kolkata for a timestamp. Chat
 *  restarts fresh every IST day, whatever timezone the device is in. */
export function istDateStr(input: Date | number | string = new Date()): string {
  const d = input instanceof Date ? input : new Date(input);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Keep only today's (IST) chat messages. Future-dated messages (clock
 *  skew on another device) are kept; anything older is dropped so every
 *  new day starts with a fresh chat. Memories, notices and reports are
 *  separate collections and are never touched by this. */
export function pruneChatToToday(chat: ChatMessage[], now = new Date()): ChatMessage[] {
  const today = istDateStr(now);
  return chat.filter((m) => istDateStr(m.at) >= today);
}

export interface Memory {
  id: string;
  title: string;
  content: string;
  learnedAt: string;
  updatedAt?: string;
}

export interface Tombstone { collection: string; id: string; at: string; }

export interface HallState {
  version: 3;
  seats: Seat[];
  fees: FeeCollection[];
  attendance: AttendanceDay[];
  repairs: Repair[];
  notices: Notice[];
  chat: ChatMessage[];
  memories: Memory[];
  userName: string | null;
  migratedFromV1: boolean;
  waitlist: WaitlistEntry[];
  expenses: Expense[];
  settings: HallSettings;
  reports: SavedReport[];
  activity: Activity[];
  /** sync bookkeeping (multi-device) */
  tombstones?: Tombstone[];
  settingsUpdatedAt?: string;
  capacityUpdatedAt?: string;
  userNameUpdatedAt?: string;
}

export const STORE_KEY = 'radha_v3_store';
export const V2_STORE_KEY = 'radha_v2_store';

export function todayStr(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return todayStr(d);
}

export function emptySeats(ac = DEFAULT_AC_SEATS, nonAc = DEFAULT_NON_AC_SEATS): Seat[] {
  const seats: Seat[] = [];
  for (let i = 1; i <= ac; i++)
    seats.push({ code: seatCode('AC', i), zone: 'AC', student: null });
  for (let i = 1; i <= nonAc; i++)
    seats.push({ code: seatCode('NON_AC', i), zone: 'NON_AC', student: null });
  return seats;
}

export function emptyState(): HallState {
  return {
    version: 3,
    seats: emptySeats(),
    fees: [],
    attendance: [],
    repairs: [],
    notices: [],
    chat: [],
    memories: [],
    userName: null,
    migratedFromV1: false,
    waitlist: [],
    expenses: [],
    settings: { hallName: 'Radha Study Hall', upiId: '', upiPayeeName: 'Radha Study Hall', defaultFeeAC: 1500, defaultFeeNonAC: 1000, reportTime: '21:00', reportEnabled: true, acSeats: DEFAULT_AC_SEATS, nonAcSeats: DEFAULT_NON_AC_SEATS },
    reports: [],
    activity: [],
    tombstones: [],
  };
}

/* ---------------- migration from the old app ----------------
 * Old keys (inspected in the v1 code):
 *  - radha_netlify_seats_v1        SeatRecord[] with occupant
 *  - radha_study_hall_stats_v2     dashboard stats incl. recentMaintenance
 *  - radha_jarvis_memories_v2      learned memories
 *  - radha_jarvis_chat_history_v1  { messages: [{sender,text}] }
 * Only real records are imported. Old aggregate counters (the source
 * of the wrong 78/185 numbers) are deliberately NOT imported.
 */
function migrateFromV1(state: HallState): HallState {
  try {
    const rawSeats = localStorage.getItem('radha_netlify_seats_v1');
    if (rawSeats) {
      const old = JSON.parse(rawSeats);
      if (Array.isArray(old)) {
        for (const rec of old) {
          const seat = state.seats.find((s) => s.code === rec?.seatCode);
          const occ = rec?.occupant;
          if (seat && occ && typeof occ.name === 'string' && occ.name.trim()) {
            const toStudent = (o: any): Student => ({
              name: String(o.name).trim(),
              gender: normalizeGender(o.gender),
              phone: o.phone || undefined,
              feeAmount: Number(o.monthlyFee) || 0,
              feeStatus: o.feeStatus === 'PAID' ? 'PAID' : 'PENDING',
              joinedDate: (o.admissionDate || todayStr()).slice(0, 10),
              expiryDate: (o.validUntil || addDays(todayStr(), 30)).slice(0, 10),
            });
            seat.student = toStudent(occ);
            const occ2 = rec?.secondaryOccupant;
            if (occ2 && typeof occ2.name === 'string' && occ2.name.trim()) seat.student2 = toStudent(occ2);
          }
        }
      }
    }
    const rawStats = localStorage.getItem('radha_study_hall_stats_v2');
    if (rawStats) {
      const stats = JSON.parse(rawStats);
      const tickets = Array.isArray(stats?.recentMaintenance) ? stats.recentMaintenance : [];
      for (const t of tickets) {
        const title = t?.itemName || t?.item || '';
        const detail = t?.issueDescription || t?.issue || '';
        if (!title && !detail) continue;
        state.repairs.push({
          id: String(t.id || 'rep-' + Math.random().toString(36).slice(2, 8)),
          title: title || 'Repair',
          detail,
          location: t.location || 'Study Hall',
          status: t.status === 'RESOLVED' ? 'RESOLVED' : 'OPEN',
          createdAt: t.reportedDate || new Date().toISOString(),
        });
      }
    }
    const rawMem = localStorage.getItem('radha_jarvis_memories_v2');
    if (rawMem) {
      const mems = JSON.parse(rawMem);
      if (Array.isArray(mems)) {
        for (const m of mems) {
          if (m?.title && m?.content && m.title !== 'User Name') {
            state.memories.push({
              id: String(m.id || 'mem-' + Math.random().toString(36).slice(2, 8)),
              title: String(m.title),
              content: String(m.content),
              learnedAt: m.learnedAt || new Date().toISOString(),
            });
          }
          if (m?.title === 'User Name') {
            const hit = String(m.content).match(/name is ([A-Za-z ]+?)\./);
            if (hit) state.userName = hit[1].trim();
          }
        }
      }
    }
    const rawChat = localStorage.getItem('radha_jarvis_chat_history_v1');
    if (rawChat) {
      const parsed = JSON.parse(rawChat);
      const msgs = Array.isArray(parsed?.messages) ? parsed.messages : [];
      state.chat = normalizeChatMessages(msgs);
    }
    const wl = JSON.parse(localStorage.getItem('radha_study_hall_waitlist_v1') || '[]');
    if (Array.isArray(wl)) for (const w of wl) if (w?.name) state.waitlist.push({
      id: String(w.id || uid('wl')), name: String(w.name), phone: w.phone || undefined,
      preferredZone: w.preferredZone === 'AC' || w.preferredZone === 'NON_AC' ? w.preferredZone : 'ANY',
      preferredShift: ['morning','afternoon','evening'].includes(String(w.preferredShift).toLowerCase()) ? String(w.preferredShift).toLowerCase() as Shift : 'full',
      examTarget: w.examTarget || undefined, notes: w.notes || undefined,
      createdAt: w.createdAt || todayStr(),
    });
    const ex = JSON.parse(localStorage.getItem('radha_study_hall_expenses_v1') || '[]');
    if (Array.isArray(ex)) for (const e of ex) if (Number(e?.amount) > 0) state.expenses.push({
      id: String(e.id || uid('exp')), date: (e.date || todayStr()).slice(0,10),
      category: String(e.category || 'Other'), description: String(e.description || ''),
      amount: Number(e.amount), paidVia: ['UPI','Cash','Bank'].includes(e.paidVia) ? e.paidVia : 'Cash',
    });
    const cfg = JSON.parse(localStorage.getItem('radha_study_hall_settings_v1') || 'null');
    if (cfg) { state.settings.upiId = String(cfg.upiId || ''); state.settings.upiPayeeName = String(cfg.upiPayeeName || 'Radha Study Hall'); }
    const reps = JSON.parse(localStorage.getItem('radha_study_hall_reports_v1') || '[]');
    if (Array.isArray(reps)) for (const r of reps) if (r?.body || r?.report) state.reports.push({
      id: String(r.id || uid('rep')), date: (r.date || todayStr()).slice(0,10),
      body: String(r.body || r.report), sentAt: r.sentAt || undefined,
    });
  } catch {
    /* migration is best-effort; never block startup */
  }
  state.migratedFromV1 = true;
  return state;
}

/* ---------------- store core ---------------- */

let state: HallState | null = null;
const listeners = new Set<() => void>();

const clampCapacity = (n: unknown, fallback: number): number => {
  const v = Math.floor(Number(n));
  return Number.isFinite(v) && v >= 0 && v <= MAX_SEATS_PER_ZONE ? v : fallback;
};

/**
 * Migration-safe normalisation: loose gender values are cleaned, capacity
 * is inferred for older states that predate it, and the seats array is
 * reconciled to capacity (missing codes added empty; empty seats beyond
 * capacity dropped; an occupied seat beyond capacity expands capacity
 * instead of ever losing a student).
 */
export function normalizeState(s: HallState): HallState {
  const rawAc = (s.settings as any)?.acSeats;
  const rawNonAc = (s.settings as any)?.nonAcSeats;
  s.settings = { ...emptyState().settings, ...(s.settings || {}) };
  const existing = Array.isArray(s.seats) ? s.seats : [];
  const maxInZone = (zone: 'AC' | 'NON_AC') =>
    existing.filter((x) => x.zone === zone).reduce((m, x) => Math.max(m, seatNumber(x.code)), 0);
  let ac = clampCapacity(rawAc, maxInZone('AC') || DEFAULT_AC_SEATS);
  let nonAc = clampCapacity(rawNonAc, maxInZone('NON_AC') || DEFAULT_NON_AC_SEATS);
  for (const seat of existing) {
    if (seat.student || seat.student2) {
      if (seat.zone === 'AC') ac = Math.max(ac, seatNumber(seat.code));
      else nonAc = Math.max(nonAc, seatNumber(seat.code));
    }
  }
  s.settings.acSeats = ac;
  s.settings.nonAcSeats = nonAc;
  // Notification prefs: keep only well-formed slots; defaults are
  // merged in by normalizeNotificationPrefs() when read.
  const rawNotif = (s.settings as any).notifications;
  if (rawNotif && typeof rawNotif === 'object') {
    const slots: Record<string, NotificationSlotPref> = {};
    for (const [k, v] of Object.entries(rawNotif.slots || {})) {
      const slot = v as any;
      if (slot && typeof slot === 'object') {
        slots[k] = {
          enabled: slot.enabled !== false,
          time: /^([01]\d|2[0-3]):[0-5]\d$/.test(slot.time || '') ? slot.time : '09:00',
        };
      }
    }
    s.settings.notifications = { enabled: rawNotif.enabled !== false, slots };
  } else {
    delete s.settings.notifications;
  }
  s.chat = normalizeChatMessages(s.chat);
  // Name taught in migrated chat (e.g. "deepthi, nithinuu kaadhu") is
  // remembered — unless it was deliberately cleared later (stamped).
  // Learned BEFORE the daily prune so an old chat can still teach it.
  if (!s.userName && !s.userNameUpdatedAt) {
    const learned = learnUserNameFromChat(s.chat);
    if (learned) s.userName = learned;
  }
  // Daily fresh start: yesterday's (IST) chat never carries over, on
  // load or via sync merge (merge ends in normalizeState too).
  s.chat = pruneChatToToday(s.chat);
  const byCode = new Map(existing.map((x) => [x.code, x]));
  s.seats = emptySeats(ac, nonAc).map((fresh) => {
    const old = byCode.get(fresh.code);
    if (!old) return fresh;
    for (const st of [old.student, old.student2]) {
      if (st) {
        const g = normalizeGender((st as any).gender);
        if (g) st.gender = g; else delete st.gender;
      }
    }
    return { ...fresh, student: old.student ?? null, student2: old.student2 ?? null, updatedAt: old.updatedAt };
  });
  return s;
}
export const normalizeStateGenders = normalizeState;

export function getState(): HallState {
  if (state) return state;
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as HallState;
      if (parsed && parsed.version === 3 && Array.isArray(parsed.seats) && parsed.seats.length > 0) {
        state = normalizeStateGenders({ ...emptyState(), ...parsed });
        persist(); // daily chat prune (and any repair) sticks in storage
        return state;
      }
    }
    const rawV2 = localStorage.getItem(V2_STORE_KEY);
    if (rawV2) {
      const v2 = JSON.parse(rawV2);
      if (v2 && Array.isArray(v2.seats) && v2.seats.length > 0) {
        state = normalizeStateGenders({ ...emptyState(), ...v2, version: 3 as const, waitlist: [], expenses: [], reports: [], activity: [] });
        persist();
        return state as HallState;
      }
    }
  } catch { /* fall through to fresh */ }
  state = normalizeState(migrateFromV1(emptyState()));
  persist();
  return state;
}

function persist() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch { /* quota */ }
}

const ID_COLLECTIONS = ['fees', 'repairs', 'notices', 'memories', 'waitlist', 'expenses', 'reports'] as const;

/**
 * Sync bookkeeping: stamp whatever a local mutation changed with updatedAt,
 * and record tombstones for removed records, so multi-device merge can tell
 * newest-wins per record and never resurrect deletions.
 */
function stampChanges(prev: HallState, next: HallState, now: string) {
  const strip = (o: any) => { const c = { ...o }; delete c.updatedAt; return JSON.stringify(c); };
  const prevSeats = new Map(prev.seats.map((s) => [s.code, s]));
  for (const seat of next.seats) {
    const before = prevSeats.get(seat.code);
    if (!before || strip(before) !== strip(seat)) seat.updatedAt = now;
  }
  for (const key of ID_COLLECTIONS) {
    const before = new Map((prev[key] as any[]).map((r) => [r.id, r]));
    const afterIds = new Set<string>();
    for (const rec of next[key] as any[]) {
      afterIds.add(rec.id);
      const old = before.get(rec.id);
      if (!old || strip(old) !== strip(rec)) rec.updatedAt = now;
    }
    for (const old of prev[key] as any[]) {
      if (!afterIds.has(old.id)) {
        next.tombstones = next.tombstones || [];
        if (!next.tombstones.some((t) => t.collection === key && t.id === old.id))
          next.tombstones.push({ collection: key, id: old.id, at: now });
      }
    }
  }
  const prevAtt = new Map(prev.attendance.map((a) => [a.date, a]));
  for (const day of next.attendance) {
    const before = prevAtt.get(day.date);
    if (!before || strip(before) !== strip(day)) day.updatedAt = now;
  }
  if (JSON.stringify(prev.settings) !== JSON.stringify(next.settings)) next.settingsUpdatedAt = now;
  if (prev.settings.acSeats !== next.settings.acSeats || prev.settings.nonAcSeats !== next.settings.nonAcSeats)
    next.capacityUpdatedAt = now;
  if (prev.userName !== next.userName) next.userNameUpdatedAt = now;
  if (next.tombstones && next.tombstones.length > 500)
    next.tombstones = next.tombstones.slice(-500);
}

/** Apply a mutation, persist, notify. Returns the new state. */
export function update(mutator: (draft: HallState) => void): HallState {
  const current = getState();
  const draft: HallState = JSON.parse(JSON.stringify(current));
  mutator(draft);
  stampChanges(current, draft, new Date().toISOString());
  state = draft;
  persist();
  listeners.forEach((fn) => fn());
  return state;
}

/** Replace state wholesale (sync apply): no stamping, persist + notify. */
export function replaceState(next: HallState): HallState {
  state = normalizeStateGenders({ ...emptyState(), ...next });
  persist();
  listeners.forEach((fn) => fn());
  return state;
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Test helper: wipe in-memory + persisted state. */
export function __resetStore() {
  state = null;
  try { localStorage.removeItem(STORE_KEY); localStorage.removeItem(V2_STORE_KEY); } catch { /* noop */ }
}

export function logActivity(draft: HallState, text: string) {
  draft.activity.unshift({ id: uid('act'), at: new Date().toISOString(), text });
  draft.activity = draft.activity.slice(0, 100);
}

/* ---------------- hall capacity + reset ---------------- */

export interface CapacityPlan {
  acSeats: number; nonAcSeats: number;
  added: string[];          // seat codes that will be created
  removed: string[];        // empty seat codes that will be removed
  blocked: { code: string; names: string[] }[]; // occupied seats in the way
  ok: boolean;
}

/** Preview a capacity change. Reducing only removes empty seats from the end. */
export function planCapacityChange(s: HallState, acSeats: number, nonAcSeats: number): CapacityPlan {
  const ac = clampCapacity(acSeats, s.settings.acSeats);
  const nonAc = clampCapacity(nonAcSeats, s.settings.nonAcSeats);
  const added: string[] = [], removed: string[] = [], blocked: CapacityPlan['blocked'] = [];
  for (const [zone, target] of [['AC', ac], ['NON_AC', nonAc]] as const) {
    const current = s.seats.filter((x) => x.zone === zone);
    const currentMax = current.reduce((m, x) => Math.max(m, seatNumber(x.code)), 0);
    for (let n = currentMax + 1; n <= target; n++) added.push(seatCode(zone, n));
    for (const seat of current) {
      if (seatNumber(seat.code) > target) {
        const names = [seat.student, seat.student2].filter(Boolean).map((x) => x!.name);
        if (names.length) blocked.push({ code: seat.code, names });
        else removed.push(seat.code);
      }
    }
  }
  return { acSeats: ac, nonAcSeats: nonAc, added, removed, blocked, ok: blocked.length === 0 && ac + nonAc > 0 };
}

/**
 * Apply a capacity change (blocked changes change nothing).
 * Removed seats get tombstones so other devices do not resurrect them;
 * added seats are stamped by update() so they win over old tombstones.
 */
export function changeCapacity(acSeats: number, nonAcSeats: number): CapacityPlan {
  const plan = planCapacityChange(getState(), acSeats, nonAcSeats);
  if (!plan.ok) return plan;
  if (!plan.added.length && !plan.removed.length) return plan;
  update((d) => {
    const removedSet = new Set(plan.removed);
    d.seats = d.seats.filter((x) => !removedSet.has(x.code));
    d.tombstones = d.tombstones || [];
    const now = new Date().toISOString();
    for (const code of plan.removed) {
      d.tombstones = d.tombstones.filter((x) => !(x.collection === 'seats' && x.id === code));
      d.tombstones.push({ collection: 'seats', id: code, at: now });
    }
    for (const code of plan.added) {
      const zone = code.startsWith('AC') ? 'AC' as const : 'NON_AC' as const;
      if (!d.seats.some((x) => x.code === code)) d.seats.push({ code, zone, student: null });
    }
    d.seats.sort((a, b) => a.zone === b.zone ? seatNumber(a.code) - seatNumber(b.code) : a.zone === 'AC' ? -1 : 1);
    d.settings.acSeats = plan.acSeats;
    d.settings.nonAcSeats = plan.nonAcSeats;
    logActivity(d, `Hall capacity changed: AC ${plan.acSeats}, Non-AC ${plan.nonAcSeats}` +
      `${plan.added.length ? ` (+${plan.added.length} seats)` : ''}${plan.removed.length ? ` (-${plan.removed.length} seats)` : ''}`);
  });
  return plan;
}

/**
 * Reset seating only: vacate every seat, keep fees history, reports,
 * settings, capacity and everything else. Vacated seats are stamped by
 * update(), so the reset wins on every synced device.
 * Returns how many students were removed.
 */
export function resetSeating(): number {
  const removed = allStudents(getState()).length;
  update((d) => {
    for (const seat of d.seats) { seat.student = null; seat.student2 = null; }
    logActivity(d, `Seating reset: ${removed} student${removed === 1 ? '' : 's'} removed, all seats vacated`);
  });
  return removed;
}

/**
 * Full data reset: seating, fees, attendance, repairs, notices, chat,
 * memories, waitlist, expenses, reports, activity and learned name.
 * Settings (hall name, capacity, fees defaults, report time) are kept.
 * Deletions are tombstoned (id collections by update(); attendance, chat
 * and activity explicitly) so synced devices cannot resurrect old data.
 */
export function resetAllData(): number {
  const removed = allStudents(getState()).length;
  update((d) => {
    const now = new Date().toISOString();
    d.tombstones = d.tombstones || [];
    const bury = (collection: string, id: string) => {
      if (!d.tombstones!.some((x) => x.collection === collection && x.id === id))
        d.tombstones!.push({ collection, id, at: now });
    };
    for (const day of d.attendance) bury('attendance', day.date);
    for (const m of d.chat) bury('chat', m.id);
    for (const a of d.activity) bury('activity', a.id);
    for (const seat of d.seats) { seat.student = null; seat.student2 = null; }
    d.fees = []; d.attendance = []; d.repairs = []; d.notices = [];
    d.chat = []; d.memories = []; d.waitlist = []; d.expenses = [];
    d.reports = []; d.activity = []; d.userName = null;
    logActivity(d, 'Full data reset: all records cleared (settings kept)');
  });
  return removed;
}

/**
 * Clear the chat only: every message is tombstoned so synced devices
 * clear too and cannot resurrect it. Memories, the learned user name,
 * notices, reports and all hall data are kept. Returns messages removed.
 */
export function clearChat(): number {
  const removed = getState().chat.length;
  if (!removed) return 0;
  update((d) => {
    const now = new Date().toISOString();
    d.tombstones = d.tombstones || [];
    for (const m of d.chat) {
      if (!d.tombstones.some((x) => x.collection === 'chat' && x.id === m.id))
        d.tombstones.push({ collection: 'chat', id: m.id, at: now });
    }
    d.chat = [];
  });
  return removed;
}

/** Daily rollover while the app stays open past IST midnight: drop
 *  messages that are no longer today's (tombstoned, like clearChat).
 *  Returns messages removed; 0 when still the same day. */
export function pruneChatForNewDay(now = new Date()): number {
  const kept = pruneChatToToday(getState().chat, now);
  const removed = getState().chat.length - kept.length;
  if (!removed) return 0;
  const keptIds = new Set(kept.map((m) => m.id));
  update((d) => {
    const at = new Date().toISOString();
    d.tombstones = d.tombstones || [];
    for (const m of d.chat) {
      if (!keptIds.has(m.id) &&
          !d.tombstones.some((x) => x.collection === 'chat' && x.id === m.id))
        d.tombstones.push({ collection: 'chat', id: m.id, at });
    }
    d.chat = d.chat.filter((m) => keptIds.has(m.id));
  });
  return removed;
}

export interface StudentRow { seatCode: string; zone: 'AC' | 'NON_AC'; slot: 1 | 2; student: Student; }
export function allStudents(s: HallState): StudentRow[] {
  const rows: StudentRow[] = [];
  for (const seat of s.seats) {
    if (seat.student) rows.push({ seatCode: seat.code, zone: seat.zone, slot: 1, student: seat.student });
    if (seat.student2) rows.push({ seatCode: seat.code, zone: seat.zone, slot: 2, student: seat.student2 });
  }
  return rows;
}

/* ---------------- derived stats (the only numbers shown) ---------------- */

export interface DerivedStats {
  totalSeats: number;
  occupied: number;
  empty: number;
  acOccupied: number;
  acTotal: number;
  naOccupied: number;
  naTotal: number;
  pendingFeeCount: number;
  pendingFeeAmount: number;
  expiringSoon: { seatCode: string; name: string; expiryDate: string }[];
  todayAdmissions: number;
  todayFees: { total: number; count: number };
  todayAttendance: AttendanceDay;
  openRepairs: number;
  totalStudents: number;
  maleCount: number;
  femaleCount: number;
  genderUnknownCount: number;
  dualSeats: number;
  waitlistCount: number;
  monthFees: number;
  monthExpenses: number;
  monthNet: number;
  overdue: { seatCode: string; name: string; expiryDate: string }[];
}

export function deriveStats(s: HallState, date = todayStr()): DerivedStats {
  const occupiedSeats = s.seats.filter((x) => x.student);
  const rows = allStudents(s);
  const pendingRows = rows.filter((r) => r.student.feeStatus === 'PENDING');
  const soonLimit = addDays(date, 3);
  const todayFeeRows = s.fees.filter((f) => f.date === date);
  return {
    totalSeats: s.seats.length,
    occupied: occupiedSeats.length,
    empty: s.seats.length - occupiedSeats.length,
    acOccupied: s.seats.filter((x) => x.zone === 'AC' && x.student).length,
    acTotal: s.seats.filter((x) => x.zone === 'AC').length,
    naOccupied: s.seats.filter((x) => x.zone === 'NON_AC' && x.student).length,
    naTotal: s.seats.filter((x) => x.zone === 'NON_AC').length,
    pendingFeeCount: pendingRows.length,
    pendingFeeAmount: pendingRows.reduce((sum, x) => sum + (x.student.feeAmount || 0), 0),
    expiringSoon: rows
      .filter((x) => x.student.expiryDate >= date && x.student.expiryDate <= soonLimit)
      .map((x) => ({ seatCode: x.seatCode, name: x.student.name, expiryDate: x.student.expiryDate })),
    overdue: rows
      .filter((x) => x.student.expiryDate < date)
      .map((x) => ({ seatCode: x.seatCode, name: x.student.name, expiryDate: x.student.expiryDate })),
    todayAdmissions: rows.filter((x) => x.student.joinedDate === date).length,
    todayFees: {
      total: todayFeeRows.reduce((sum, f) => sum + f.amount, 0),
      count: todayFeeRows.length,
    },
    todayAttendance:
      s.attendance.find((a) => a.date === date) ??
      { date, morning: 0, afternoon: 0, evening: 0 },
    openRepairs: s.repairs.filter((r) => r.status === 'OPEN').length,
    totalStudents: rows.length,
    maleCount: rows.filter((r) => normalizeGender(r.student.gender) === 'MALE').length,
    femaleCount: rows.filter((r) => normalizeGender(r.student.gender) === 'FEMALE').length,
    genderUnknownCount: rows.filter((r) => !normalizeGender(r.student.gender)).length,
    dualSeats: s.seats.filter((x) => x.student && x.student2).length,
    waitlistCount: s.waitlist.length,
    monthFees: s.fees.filter((f) => f.date.startsWith(date.slice(0, 7))).reduce((a, f) => a + f.amount, 0),
    monthExpenses: s.expenses.filter((e) => e.date.startsWith(date.slice(0, 7))).reduce((a, e) => a + e.amount, 0),
    monthNet: s.fees.filter((f) => f.date.startsWith(date.slice(0, 7))).reduce((a, f) => a + f.amount, 0)
      - s.expenses.filter((e) => e.date.startsWith(date.slice(0, 7))).reduce((a, e) => a + e.amount, 0),
  };
}

export function findSeat(s: HallState, code: string): Seat | undefined {
  const norm = code.toUpperCase().replace(/\s+/g, '');
  return s.seats.find((x) => x.code === norm || x.code.replace('-', '') === norm);
}

export function findStudentSeat(s: HallState, name: string): Seat | undefined {
  const q = name.trim().toLowerCase();
  if (!q) return undefined;
  return (
    s.seats.find((x) => [x.student, x.student2].some((st) => st && st.name.toLowerCase() === q)) ||
    s.seats.find((x) => [x.student, x.student2].some((st) => st && st.name.toLowerCase().includes(q)))
  );
}

export const uid = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export function buildTodayReport(s: HallState, date = todayStr()): string {
  const st = deriveStats(s, date);
  const nice = new Date(date + 'T00:00:00').toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
  });
  const open = s.repairs.filter((r) => r.status === 'OPEN');
  const lines = [
    `📋 RADHA STUDY HALL – DAILY REPORT`,
    `📅 ${nice}`,
    ``,
    `👥 Active students: ${st.occupied}/${st.totalSeats} (AC ${st.acOccupied}/${st.acTotal}, Non-AC ${st.naOccupied}/${st.naTotal})`,
    `🧑‍🎓 Total students: ${st.totalStudents}, Waitlist: ${st.waitlistCount}`,
    `👫 Male: ${st.maleCount}, Female: ${st.femaleCount}${st.genderUnknownCount ? ` (gender not set: ${st.genderUnknownCount})` : ''}`,
    `📆 This month — Collected: ₹${st.monthFees.toLocaleString('en-IN')}, Expenses: ₹${st.monthExpenses.toLocaleString('en-IN')}, Net: ₹${st.monthNet.toLocaleString('en-IN')}`,
    `🆕 New admissions today: ${st.todayAdmissions}`,
    `💰 Fee collected today: ₹${st.todayFees.total.toLocaleString('en-IN')} (${st.todayFees.count} payments)`,
    `⏳ Fees pending: ${st.pendingFeeCount} students (₹${st.pendingFeeAmount.toLocaleString('en-IN')})`,
    `🕐 Attendance — Morning: ${st.todayAttendance.morning}, Afternoon: ${st.todayAttendance.afternoon}, Evening: ${st.todayAttendance.evening}`,
    `🛠️ Open repairs: ${st.openRepairs}`,
  ];
  for (const r of open.slice(0, 5)) lines.push(`   • ${r.title} (${r.location}) — ${r.detail}`);
  if (st.expiringSoon.length) {
    lines.push(`⚠️ Expiring in 3 days: ${st.expiringSoon.map((e) => `${e.name} (${e.seatCode}, ${e.expiryDate})`).join(', ')}`);
  }
  lines.push(``, `— Radha Study Hall`);
  return lines.join('\n');
}
