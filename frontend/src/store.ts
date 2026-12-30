/**
 * Radha Study Hall v3 — single source of truth.
 * Every page and the deepuu bot read/write ONLY this store.
 * No seed/demo numbers: a fresh install starts empty and every
 * count shown anywhere is derived from these records.
 */

export type Shift = 'morning' | 'afternoon' | 'evening';
export type FeeStatus = 'PAID' | 'PENDING';

export interface Student {
  name: string;
  phone?: string;
  feeAmount: number;
  feeStatus: FeeStatus;
  joinedDate: string; // yyyy-mm-dd
  expiryDate: string; // yyyy-mm-dd
  shift?: Shift | 'full';
  notes?: string;
}

export interface Seat {
  code: string; // AC-01..AC-55, NA-01..NA-45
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

export interface HallSettings {
  hallName: string; upiId: string; upiPayeeName: string;
  defaultFeeAC: number; defaultFeeNonAC: number; reportTime: string; reportEnabled: boolean;
}

export interface SavedReport { id: string; date: string; body: string; sentAt?: string; updatedAt?: string; }

export interface Activity { id: string; at: string; text: string; }

export interface FeeCollection {
  id: string;
  date: string;
  studentName: string;
  seatCode?: string;
  amount: number;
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

export function emptySeats(): Seat[] {
  const seats: Seat[] = [];
  for (let i = 1; i <= 55; i++)
    seats.push({ code: `AC-${String(i).padStart(2, '0')}`, zone: 'AC', student: null });
  for (let i = 1; i <= 45; i++)
    seats.push({ code: `NA-${String(i).padStart(2, '0')}`, zone: 'NON_AC', student: null });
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
    settings: { hallName: 'Radha Study Hall', upiId: '', upiPayeeName: 'Radha Study Hall', defaultFeeAC: 1500, defaultFeeNonAC: 1000, reportTime: '21:00', reportEnabled: true },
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
      state.chat = msgs.slice(-80).map((m: any, i: number) => ({
        id: String(m.id || 'old-' + i),
        role: m.sender === 'user' ? ('user' as const) : ('bot' as const),
        text: String(m.text || ''),
        at: m.timestamp || new Date().toISOString(),
      })).filter((m: ChatMessage) => m.text);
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

export function getState(): HallState {
  if (state) return state;
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as HallState;
      if (parsed && parsed.version === 3 && Array.isArray(parsed.seats) && parsed.seats.length === 100) {
        state = { ...emptyState(), ...parsed };
        return state;
      }
    }
    const rawV2 = localStorage.getItem(V2_STORE_KEY);
    if (rawV2) {
      const v2 = JSON.parse(rawV2);
      if (v2 && Array.isArray(v2.seats) && v2.seats.length === 100) {
        state = { ...emptyState(), ...v2, version: 3 as const, waitlist: [], expenses: [], reports: [], activity: [] };
        persist();
        return state as HallState;
      }
    }
  } catch { /* fall through to fresh */ }
  state = migrateFromV1(emptyState());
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
  state = { ...emptyState(), ...next };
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
