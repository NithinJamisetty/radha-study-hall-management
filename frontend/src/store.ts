/**
 * Radha Study Hall v2 — single source of truth.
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
}

export interface Seat {
  code: string; // AC-01..AC-55, NA-01..NA-45
  zone: 'AC' | 'NON_AC';
  student: Student | null;
}

export interface FeeCollection {
  id: string;
  date: string;
  studentName: string;
  seatCode?: string;
  amount: number;
}

export interface AttendanceDay {
  date: string;
  morning: number;
  afternoon: number;
  evening: number;
}

export interface Repair {
  id: string;
  title: string;
  detail: string;
  location: string;
  status: 'OPEN' | 'RESOLVED';
  createdAt: string;
  resolvedAt?: string;
}

export interface Notice {
  id: string;
  date: string;
  shift?: Shift;
  topic: string;
  body: string;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'bot';
  text: string;
  at: string;
}

export interface Memory {
  id: string;
  title: string;
  content: string;
  learnedAt: string;
}

export interface HallState {
  version: 2;
  seats: Seat[];
  fees: FeeCollection[];
  attendance: AttendanceDay[];
  repairs: Repair[];
  notices: Notice[];
  chat: ChatMessage[];
  memories: Memory[];
  userName: string | null;
  migratedFromV1: boolean;
}

export const STORE_KEY = 'radha_v2_store';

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
    version: 2,
    seats: emptySeats(),
    fees: [],
    attendance: [],
    repairs: [],
    notices: [],
    chat: [],
    memories: [],
    userName: null,
    migratedFromV1: false,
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
            seat.student = {
              name: occ.name.trim(),
              phone: occ.phone || undefined,
              feeAmount: Number(occ.monthlyFee) || 0,
              feeStatus: occ.feeStatus === 'PAID' ? 'PAID' : 'PENDING',
              joinedDate: (occ.admissionDate || todayStr()).slice(0, 10),
              expiryDate: (occ.validUntil || addDays(todayStr(), 30)).slice(0, 10),
            };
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
      if (parsed && parsed.version === 2 && Array.isArray(parsed.seats) && parsed.seats.length === 100) {
        state = parsed;
        return state;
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

/** Apply a mutation, persist, notify. Returns the new state. */
export function update(mutator: (draft: HallState) => void): HallState {
  const current = getState();
  const draft: HallState = JSON.parse(JSON.stringify(current));
  mutator(draft);
  state = draft;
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
  try { localStorage.removeItem(STORE_KEY); } catch { /* noop */ }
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
}

export function deriveStats(s: HallState, date = todayStr()): DerivedStats {
  const occupiedSeats = s.seats.filter((x) => x.student);
  const pending = occupiedSeats.filter((x) => x.student!.feeStatus === 'PENDING');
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
    pendingFeeCount: pending.length,
    pendingFeeAmount: pending.reduce((sum, x) => sum + (x.student!.feeAmount || 0), 0),
    expiringSoon: occupiedSeats
      .filter((x) => x.student!.expiryDate >= date && x.student!.expiryDate <= soonLimit)
      .map((x) => ({ seatCode: x.code, name: x.student!.name, expiryDate: x.student!.expiryDate })),
    todayAdmissions: occupiedSeats.filter((x) => x.student!.joinedDate === date).length,
    todayFees: {
      total: todayFeeRows.reduce((sum, f) => sum + f.amount, 0),
      count: todayFeeRows.length,
    },
    todayAttendance:
      s.attendance.find((a) => a.date === date) ??
      { date, morning: 0, afternoon: 0, evening: 0 },
    openRepairs: s.repairs.filter((r) => r.status === 'OPEN').length,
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
    s.seats.find((x) => x.student && x.student.name.toLowerCase() === q) ||
    s.seats.find((x) => x.student && x.student.name.toLowerCase().includes(q))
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
