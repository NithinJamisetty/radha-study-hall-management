/**
 * Multi-device live sync.
 *
 * One versioned document in Netlify Blobs (via the cloud function):
 *   { version, updatedAt, deviceId, state }
 * Every local change is pushed debounced with baseVersion. The server
 * rejects a stale base with 409 + the current doc; the client then
 * mergeStates() (per-record newest-wins, tombstones for deletions) and
 * retries — so 5 devices editing at once never silently lose a fee or
 * seat record. Poll every 5s + on focus/visibility/online; a newer cloud
 * version is merged in place (no reload, page/scroll/chat input kept).
 * An empty device never overwrites a non-empty cloud (client + server guard).
 */
import { HallState, Tombstone, emptyState, getState, replaceState, subscribe } from './store.ts';

export interface SyncStatus {
  state: 'synced' | 'syncing' | 'offline' | 'error';
  at: string | null; // last successful sync ISO time
  version: number;
}

/** Key-order-insensitive stringify, so merged states compare equal to the
 * cloud doc they came from (prevents version ping-pong between devices). */
export function canonical(v: any): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return '{' + Object.keys(v).sort()
    .filter((k) => v[k] !== undefined)
    .map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
}

const recTime = (r: any): string =>
  r?.updatedAt || r?.at || r?.createdAt || r?.learnedAt || r?.sentAt || '';

export function isEmptyState(s: HallState): boolean {
  return (
    !s.seats.some((x) => x.student || x.student2) &&
    s.fees.length === 0 && s.repairs.length === 0 && s.waitlist.length === 0 &&
    s.expenses.length === 0 && s.memories.length === 0 && s.notices.length === 0 &&
    s.reports.length === 0 && s.attendance.length === 0 && !s.userName
  );
}

function mergeIdCollection<T extends { id: string }>(
  local: T[], remote: T[], tombstones: Tombstone[], collection: string,
): T[] {
  const byId = new Map<string, T>();
  for (const rec of remote) byId.set(rec.id, rec);
  for (const rec of local) {
    const other = byId.get(rec.id);
    if (!other || recTime(rec) >= recTime(other)) byId.set(rec.id, rec);
  }
  const dead = new Map(
    tombstones.filter((t) => t.collection === collection).map((t) => [t.id, t.at]),
  );
  return [...byId.values()].filter((rec) => {
    const at = dead.get(rec.id);
    return !at || recTime(rec) > at; // a record edited after deletion survives
  });
}

/** Per-record newest-wins merge of two hall states. Pure; unit-tested. */
export function mergeStates(localIn: HallState, remoteIn: HallState): HallState {
  const local: HallState = { ...emptyState(), ...localIn };
  const remote: HallState = { ...emptyState(), ...remoteIn };
  const out: HallState = { ...emptyState(), version: 3 };

  // tombstones: union, newest per record, prune older than 90 days
  const tombMap = new Map<string, Tombstone>();
  for (const t of [...(remote.tombstones || []), ...(local.tombstones || [])]) {
    const key = `${t.collection}:${t.id}`;
    if (!tombMap.has(key) || t.at > tombMap.get(key)!.at) tombMap.set(key, t);
  }
  const cutoff = new Date(Date.now() - 90 * 864e5).toISOString();
  out.tombstones = [...tombMap.values()].filter((t) => t.at >= cutoff).slice(-500);

  // seats by code: newest updatedAt wins; on a tie never drop an occupant
  const remoteSeats = new Map(remote.seats.map((s) => [s.code, s]));
  out.seats = local.seats.map((seat) => {
    const other = remoteSeats.get(seat.code);
    if (!other) return seat;
    const lt = seat.updatedAt || '', rt = other.updatedAt || '';
    if (lt > rt) return seat;
    if (rt > lt) return other;
    const localOcc = Boolean(seat.student || seat.student2);
    const remoteOcc = Boolean(other.student || other.student2);
    if (localOcc && !remoteOcc) return seat;
    if (remoteOcc && !localOcc) return other;
    return JSON.stringify(seat) === JSON.stringify(other) ? seat : other;
  });

  out.fees = mergeIdCollection(local.fees, remote.fees, out.tombstones, 'fees')
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  out.repairs = mergeIdCollection(local.repairs, remote.repairs, out.tombstones, 'repairs')
    .sort((a, b) => (recTime(a) < recTime(b) ? 1 : -1));
  out.notices = mergeIdCollection(local.notices, remote.notices, out.tombstones, 'notices')
    .sort((a, b) => (recTime(a) < recTime(b) ? 1 : -1));
  out.memories = mergeIdCollection(local.memories, remote.memories, out.tombstones, 'memories')
    .sort((a, b) => (recTime(a) < recTime(b) ? 1 : -1));
  out.waitlist = mergeIdCollection(local.waitlist, remote.waitlist, out.tombstones, 'waitlist');
  out.expenses = mergeIdCollection(local.expenses, remote.expenses, out.tombstones, 'expenses')
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  out.reports = mergeIdCollection(local.reports, remote.reports, out.tombstones, 'reports')
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  // attendance by date: newest wins; tie keeps the larger counts
  const attMap = new Map(remote.attendance.map((a) => [a.date, a]));
  for (const day of local.attendance) {
    const other = attMap.get(day.date);
    if (!other) { attMap.set(day.date, day); continue; }
    const lt = day.updatedAt || '', rt = other.updatedAt || '';
    if (lt > rt) attMap.set(day.date, day);
    else if (lt === rt) attMap.set(day.date, {
      ...other,
      morning: Math.max(day.morning, other.morning),
      afternoon: Math.max(day.afternoon, other.afternoon),
      evening: Math.max(day.evening, other.evening),
    });
  }
  out.attendance = [...attMap.values()].sort((a, b) => (a.date < b.date ? -1 : 1));

  // chat + activity: union by id, chronological, capped
  const chatMap = new Map(remote.chat.map((m) => [m.id, m]));
  for (const m of local.chat) if (!chatMap.has(m.id)) chatMap.set(m.id, m);
  out.chat = [...chatMap.values()].sort((a, b) => (a.at < b.at ? -1 : 1)).slice(-120);
  const actMap = new Map(remote.activity.map((a) => [a.id, a]));
  for (const a of local.activity) if (!actMap.has(a.id)) actMap.set(a.id, a);
  out.activity = [...actMap.values()].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 100);

  // settings + name: newest stamp wins; a known name beats unknown
  const ls = local.settingsUpdatedAt || '', rs = remote.settingsUpdatedAt || '';
  out.settings = ls >= rs ? local.settings : remote.settings;
  out.settingsUpdatedAt = ls >= rs ? local.settingsUpdatedAt : remote.settingsUpdatedAt;
  const ln = local.userNameUpdatedAt || '', rn = remote.userNameUpdatedAt || '';
  if (local.userName && remote.userName) {
    out.userName = ln >= rn ? local.userName : remote.userName;
    out.userNameUpdatedAt = ln >= rn ? local.userNameUpdatedAt : remote.userNameUpdatedAt;
  } else {
    out.userName = local.userName || remote.userName;
    out.userNameUpdatedAt = local.userName ? local.userNameUpdatedAt : remote.userNameUpdatedAt;
  }
  out.migratedFromV1 = local.migratedFromV1 || remote.migratedFromV1;
  return out;
}

/* ============================ sync engine ============================ */
const SYNC_URL = '/.netlify/functions/cloud/sync';
const DEVICE_KEY = 'radha_device_id';

export function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = 'dev-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return 'dev-unknown';
  }
}

interface CloudDoc { version: number; updatedAt: string; deviceId: string; state: HallState; }

let running = false;
let knownVersion = 0;
let lastSyncedJson = '';
let dirty = false;
let pushing = false;
let applyingRemote = false;
let statusCb: (s: SyncStatus) => void = () => {};
let status: SyncStatus = { state: 'syncing', at: null, version: 0 };
let timers: ReturnType<typeof setInterval>[] = [];
let debounce: ReturnType<typeof setTimeout> | undefined;
let unsub: (() => void) | null = null;

function setStatus(state: SyncStatus['state']) {
  status = { state, at: state === 'synced' ? new Date().toISOString() : status.at, version: knownVersion };
  statusCb({ ...status });
}

async function fetchDoc(): Promise<CloudDoc | null> {
  const res = await fetch(SYNC_URL, { credentials: 'include' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`sync pull ${res.status}`);
  const data = await res.json();
  return data?.doc ?? null;
}

function applyMerged(merged: HallState) {
  if (canonical(merged) === canonical(getState())) return;
  applyingRemote = true;
  try { replaceState(merged); } finally { applyingRemote = false; }
}

/** Push local state; on version conflict merge with server doc and retry. */
async function push(attempt = 0): Promise<void> {
  if (pushing && attempt === 0) { dirty = true; return; }
  const local = getState();
  if (canonical(local) === lastSyncedJson && !dirty) { setStatus('synced'); return; }
  pushing = true;
  setStatus('syncing');
  try {
    const res = await fetch(SYNC_URL, {
      method: 'PUT', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseVersion: knownVersion, deviceId: deviceId(), state: local }),
    });
    if (res.status === 409) {
      const data = await res.json().catch(() => ({}));
      const doc: CloudDoc | null = data?.doc ?? null;
      if (doc?.state) {
        knownVersion = doc.version;
        // empty local must never wipe cloud: just take the cloud copy
        const merged = isEmptyState(local) && !isEmptyState(doc.state)
          ? { ...emptyState(), ...doc.state }
          : mergeStates(local, doc.state);
        applyMerged(merged);
        lastSyncedJson = canonical(doc.state);
        dirty = canonical(merged) !== lastSyncedJson;
        pushing = false;
        if (dirty && attempt < 4) return push(attempt + 1);
        setStatus('synced');
        return;
      }
      throw new Error('sync conflict without doc');
    }
    if (!res.ok) throw new Error(`sync push ${res.status}`);
    const data = await res.json();
    knownVersion = data.version ?? knownVersion + 1;
    lastSyncedJson = canonical(local);
    dirty = canonical(getState()) !== lastSyncedJson;
    setStatus('synced');
    if (dirty) schedulePush();
  } catch {
    dirty = true; // offline queue: retried on poll / online / next change
    setStatus(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error');
  } finally {
    pushing = false;
  }
}

function schedulePush() {
  dirty = true;
  clearTimeout(debounce);
  debounce = setTimeout(() => { void push(); }, 800);
}

async function pull() {
  try {
    const doc = await fetchDoc();
    if (!doc) {
      // first device seeds the cloud (only if it actually has data)
      knownVersion = 0;
      if (!isEmptyState(getState())) { dirty = true; await push(); }
      else { lastSyncedJson = canonical(getState()); setStatus('synced'); }
      return;
    }
    if (doc.version > knownVersion) {
      const local = getState();
      const merged = isEmptyState(local) && !isEmptyState(doc.state)
        ? { ...emptyState(), ...doc.state }
        : mergeStates(local, doc.state);
      knownVersion = doc.version;
      applyMerged(merged);
      lastSyncedJson = canonical(doc.state);
      dirty = canonical(merged) !== lastSyncedJson;
      if (dirty) await push();
      else setStatus('synced');
      return;
    }
    if (dirty) await push();
    else if (status.state !== 'synced') setStatus('synced');
  } catch {
    setStatus(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error');
  }
}

/** Start live sync. Returns a stop function. Safe to call once unlocked. */
export function startSync(onStatus: (s: SyncStatus) => void): () => void {
  if (running) { statusCb = onStatus; onStatus({ ...status }); return stopSync; }
  running = true;
  statusCb = onStatus;
  setStatus('syncing');
  unsub = subscribe(() => {
    if (applyingRemote) return;
    if (canonical(getState()) !== lastSyncedJson) schedulePush();
  });
  const onWake = () => { if (document.visibilityState !== 'hidden') void pull(); };
  document.addEventListener('visibilitychange', onWake);
  window.addEventListener('focus', onWake);
  window.addEventListener('online', onWake);
  timers.push(setInterval(() => { void pull(); }, 5000));
  void pull();
  (startSync as any)._cleanup = () => {
    document.removeEventListener('visibilitychange', onWake);
    window.removeEventListener('focus', onWake);
    window.removeEventListener('online', onWake);
  };
  return stopSync;
}

export function stopSync() {
  running = false;
  timers.forEach(clearInterval); timers = [];
  clearTimeout(debounce);
  if (unsub) { unsub(); unsub = null; }
  (startSync as any)._cleanup?.();
}

/** Manual "sync now" for Settings buttons. */
export async function syncNow(): Promise<string> {
  await pull();
  if (dirty) await push();
  if (status.state === 'synced') return 'Synced with cloud ✓';
  throw new Error('Could not reach the cloud — will retry automatically');
}
