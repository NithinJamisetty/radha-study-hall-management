import { api } from './api.ts';

export type Gender = 'male' | 'female';
export type ShiftType = 'Full Day' | 'Morning' | 'Afternoon' | 'Evening';
export type ZoneType = 'AC' | 'NON_AC';
export type HallName = string;

export interface SeatOccupant {
  name: string;
  gender: Gender;
  phone: string;
  shift: ShiftType;
  monthlyFee: number;
  feeStatus: 'PAID' | 'PENDING';
  lockerNumber?: string;
  admissionDate: string;
  validUntil: string;
  examTarget: string;
  notes?: string;
}

export interface SeatRecord {
  seatNumber: number; // 1..100
  seatCode: string; // AC-01..AC-55, NA-01..NA-45
  zone: ZoneType;
  hall: HallName;
  rowLabel: string;
  colIndex: number;
  isAcZone: boolean;
  hasPowerSocket: boolean;
  status: 'OCCUPIED' | 'EMPTY';
  occupant?: SeatOccupant;
  secondaryOccupant?: SeatOccupant;
}

export interface ZoneBreakdown {
  zone: ZoneType;
  hall: HallName;
  total: number;
  occupied: number;
  empty: number;
  maleCount: number;
  femaleCount: number;
}

export interface SeatSummary {
  total: number;
  occupied: number;
  empty: number;
  maleCount: number;
  femaleCount: number;
  occupancyRate: number;
  feePendingCount: number;
  overdueCount: number;
  expiringSoonCount: number;
  dualShiftCount: number;
  halls: ZoneBreakdown[];
}

const LEGACY_STORAGE_KEYS = [
  'radha_study_hall_seats_100_v2',
  'radha_study_hall_seats_v1'
];
const STANDALONE_SEATS_KEY = 'radha_netlify_seats_v1';
const STANDALONE_UNDO_KEY = 'radha_netlify_seats_undo_v1';

// Standalone session cache (backed by Netlify Cloud DB when deployed, plus localStorage)
let standaloneSeatCache: SeatRecord[] | null = null;
let cloudSeatsHydrated = false;

export function getSeatExpiryStatus(occupant?: SeatOccupant): 'OVERDUE' | 'EXPIRING_SOON' | 'OK' {
  if (!occupant) return 'OK';
  if (occupant.feeStatus === 'PENDING') return 'OVERDUE';
  if (!occupant.validUntil) return 'OK';
  const todayMs = new Date(new Date().toISOString().slice(0, 10)).getTime();
  const validMs = new Date(occupant.validUntil.slice(0, 10)).getTime();
  if (!Number.isFinite(validMs)) return 'OK';
  const diffDays = Math.ceil((validMs - todayMs) / 86400000);
  if (diffDays >= 0 && diffDays <= 3) return 'EXPIRING_SOON';
  return 'OK';
}

export function setStandaloneSeatCacheFromCloud(seats: SeatRecord[]) {
  if (Array.isArray(seats) && seats.length > 0) {
    cloudSeatsHydrated = true;
    standaloneSeatCache = seats;
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(STANDALONE_SEATS_KEY, JSON.stringify(seats));
      } catch {}
    }
  }
}

function saveUndoSnapshotLocal(prevSeats: SeatRecord[]) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STANDALONE_UNDO_KEY, JSON.stringify(prevSeats));
  } catch {}
}

function loadStandaloneSeats(): SeatRecord[] {
  if (standaloneSeatCache && standaloneSeatCache.length > 0) return standaloneSeatCache;
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(STANDALONE_SEATS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          standaloneSeatCache = parsed as SeatRecord[];
          return standaloneSeatCache;
        }
      }
    } catch {
      // fallback to fresh default seats
    }
  }
  standaloneSeatCache = generateStandaloneFallbackSeats();
  return standaloneSeatCache;
}

async function saveStandaloneSeats(seats: SeatRecord[], saveUndo = true) {
  if (saveUndo && standaloneSeatCache && standaloneSeatCache.length > 0) {
    saveUndoSnapshotLocal(standaloneSeatCache);
  }
  standaloneSeatCache = seats;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STANDALONE_SEATS_KEY, JSON.stringify(seats));
    } catch {
      // ignore quota errors
    }
  }
  if (api.isCloudDbActive()) {
    await api.cloudSaveSeats(seats, saveUndo);
  }
}

function generateStandaloneFallbackSeats(): SeatRecord[] {
  const maleFirst = [
    'Aarav', 'Vivaan', 'Aditya', 'Vihaan', 'Arjun', 'Sai', 'Reyansh', 'Ayaan', 'Krishna', 'Ishaan',
    'Shaurya', 'Atharv', 'Rohan', 'Karthik', 'Nikhil', 'Siddharth', 'Pranav', 'Harsha', 'Varun', 'Tejas'
  ];
  const femaleFirst = [
    'Ananya', 'Diya', 'Saanvi', 'Aadhya', 'Pari', 'Myra', 'Ira', 'Kavya', 'Neha', 'Pooja',
    'Sneha', 'Priya', 'Divya', 'Keerthi', 'Swathi', 'Meghana', 'Harini', 'Roshni', 'Shruti', 'Nandini'
  ];
  const lastNames = ['Sharma', 'Reddy', 'Verma', 'Patel', 'Nair', 'Rao', 'Gupta', 'Iyer', 'Singh', 'Mehta'];
  const exams = ['UPSC CSE', 'SSC CGL', 'NEET PG', 'CA Final', 'GATE CS', 'Bank PO'];
  const shifts: ShiftType[] = ['Full Day', 'Morning', 'Afternoon', 'Evening'];
  const emptySet = new Set([5, 12, 18, 24, 31, 37, 43, 48, 51, 53, 55, 59, 64, 69, 73, 78, 82, 87, 91, 95, 98, 100]);
  const acRows = ['A', 'B', 'C', 'D', 'E', 'F'];
  const nonAcRows = ['G', 'H', 'J', 'K', 'L'];

  let m = 0;
  let f = 0;
  const out: SeatRecord[] = [];
  for (let i = 0; i < 100; i++) {
    const seatNumber = i + 1;
    const isAcZone = seatNumber <= 55;
    const zone: ZoneType = isAcZone ? 'AC' : 'NON_AC';
    const hall: HallName = isAcZone ? 'AC Zone (55 Seats)' : 'Non-AC Zone (45 Seats)';
    const idx = isAcZone ? seatNumber - 1 : seatNumber - 56;
    const rowLabel = (isAcZone ? acRows : nonAcRows)[Math.floor(idx / 10)];
    const colIndex = (idx % 10) + 1;
    const seatCode = isAcZone
      ? `AC-${String(seatNumber).padStart(2, '0')}`
      : `NA-${String(idx + 1).padStart(2, '0')}`;

    if (emptySet.has(seatNumber)) {
      out.push({
        seatNumber,
        seatCode,
        zone,
        hall,
        rowLabel,
        colIndex,
        isAcZone,
        hasPowerSocket: isAcZone || colIndex <= 3 || colIndex >= 8,
        status: 'EMPTY'
      });
      continue;
    }

    const isFemale = (seatNumber * 5 + colIndex * 3) % 11 < 5;
    const gender: Gender = isFemale ? 'female' : 'male';
    const name = isFemale
      ? `${femaleFirst[f % femaleFirst.length]} ${lastNames[(f++ * 2 + colIndex) % lastNames.length]}`
      : `${maleFirst[m % maleFirst.length]} ${lastNames[(m++ * 3 + colIndex) % lastNames.length]}`;
    const shift = shifts[(seatNumber + colIndex) % shifts.length];
    const pending = seatNumber % 8 === 0;
    const monthlyFee = isAcZone ? (shift === 'Full Day' ? 2200 : 1400) : (shift === 'Full Day' ? 1500 : 950);

    out.push({
      seatNumber,
      seatCode,
      zone,
      hall,
      rowLabel,
      colIndex,
      isAcZone,
      hasPowerSocket: isAcZone || colIndex <= 3 || colIndex >= 8,
      status: 'OCCUPIED',
      occupant: {
        name,
        gender,
        phone: `+91 98700${String(4120 + seatNumber * 9).padStart(5, '0')}`,
        shift,
        monthlyFee,
        feeStatus: pending ? 'PENDING' : 'PAID',
        lockerNumber: seatNumber % 3 === 0 ? `L-${String(seatNumber).padStart(3, '0')}` : undefined,
        admissionDate: '2026-09-15',
        validUntil: pending ? '2026-11-30' : '2026-12-20',
        examTarget: exams[(seatNumber + colIndex) % exams.length],
        notes: pending ? 'Fee renewal reminder sent' : undefined
      }
    });
  }
  return out;
}

/** Remove any legacy unencrypted seat PII stored in browser localStorage. */
export function purgeLegacyLocalSeatData() {
  if (typeof localStorage === 'undefined') return;
  for (const key of LEGACY_STORAGE_KEYS) {
    localStorage.removeItem(key);
  }
}

export async function fetchSeats(): Promise<SeatRecord[]> {
  purgeLegacyLocalSeatData();
  try {
    const serverSeats = await api.getSeatsFromServer();
    standaloneSeatCache = null;
    return serverSeats;
  } catch (err: any) {
    if (!api.isBackendAvailable() || err?.message === 'STANDALONE_MODE') {
      if (!cloudSeatsHydrated && api.isAuthServerAvailable()) {
        const cloudState = await api.cloudGetState();
        cloudSeatsHydrated = true;
        if (cloudState?.ok && Array.isArray(cloudState.seats) && cloudState.seats.length > 0) {
          setStandaloneSeatCacheFromCloud(cloudState.seats as SeatRecord[]);
          return [...(cloudState.seats as SeatRecord[])];
        }
        if (cloudState?.ok && !cloudState.seats) {
          const initial = loadStandaloneSeats();
          void api.cloudSaveSeats(initial, false);
          return [...initial];
        }
      }
      return [...loadStandaloneSeats()];
    }
    throw err;
  }
}

export async function assignSeat(
  seatNumber: number,
  occupant: SeatOccupant,
  secondaryOccupant?: SeatOccupant | null
): Promise<SeatRecord[]> {
  purgeLegacyLocalSeatData();
  if (api.isBackendAvailable()) {
    const payload: Record<string, unknown> = { ...(occupant as unknown as Record<string, unknown>) };
    if (secondaryOccupant !== undefined) {
      payload.secondaryOccupant = secondaryOccupant;
    }
    return api.assignSeatOnServer(seatNumber, payload);
  }
  const current = loadStandaloneSeats();
  saveUndoSnapshotLocal(current);
  const next = current.map((s) =>
    s.seatNumber === seatNumber
      ? {
          ...s,
          status: 'OCCUPIED' as const,
          occupant: { ...occupant },
          secondaryOccupant:
            secondaryOccupant === null
              ? undefined
              : secondaryOccupant !== undefined
              ? { ...secondaryOccupant }
              : s.secondaryOccupant
        }
      : s
  );
  await saveStandaloneSeats(next);
  return [...next];
}

export async function vacateSeat(seatNumber: number): Promise<SeatRecord[]> {
  purgeLegacyLocalSeatData();
  if (api.isBackendAvailable()) {
    return api.vacateSeatOnServer(seatNumber);
  }
  const current = loadStandaloneSeats();
  saveUndoSnapshotLocal(current);
  const next = current.map((s) =>
    s.seatNumber === seatNumber
      ? { ...s, status: 'EMPTY' as const, occupant: undefined, secondaryOccupant: undefined }
      : s
  );
  await saveStandaloneSeats(next);
  return [...next];
}

export async function resetSeatsToDefault(): Promise<SeatRecord[]> {
  purgeLegacyLocalSeatData();
  if (api.isBackendAvailable()) {
    return api.resetSeatsOnServer();
  }
  const current = loadStandaloneSeats();
  saveUndoSnapshotLocal(current);
  const fresh = generateStandaloneFallbackSeats();
  await saveStandaloneSeats(fresh);
  return [...fresh];
}

export async function clearAllSeats(): Promise<SeatRecord[]> {
  purgeLegacyLocalSeatData();
  if (api.isBackendAvailable()) {
    return api.clearAllSeatsOnServer();
  }
  const current = loadStandaloneSeats();
  saveUndoSnapshotLocal(current);
  const blank = current.map((s) => ({
    ...s,
    status: 'EMPTY' as const,
    occupant: undefined,
    secondaryOccupant: undefined
  }));
  await saveStandaloneSeats(blank);
  return [...blank];
}

export async function undoLastSeatChange(): Promise<SeatRecord[]> {
  if (api.isBackendAvailable()) {
    const res = await api.undoSeatsOnServer();
    return res.seats as SeatRecord[];
  }
  if (api.isCloudDbActive()) {
    const cloudUndo = await api.cloudUndoSeats();
    if (cloudUndo?.ok && Array.isArray(cloudUndo.seats) && cloudUndo.seats.length > 0) {
      const restored = cloudUndo.seats as SeatRecord[];
      standaloneSeatCache = restored;
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STANDALONE_SEATS_KEY, JSON.stringify(restored));
      }
      return [...restored];
    }
  }
  if (typeof localStorage !== 'undefined') {
    const raw = localStorage.getItem(STANDALONE_UNDO_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const current = loadStandaloneSeats();
        saveUndoSnapshotLocal(current);
        await saveStandaloneSeats(parsed as SeatRecord[], false);
        return [...(parsed as SeatRecord[])];
      }
    }
  }
  throw new Error('No previous seating change found to undo.');
}

export interface BulkImportSeatRow {
  seatNumber?: number;
  seatCode?: string;
  zone?: ZoneType;
  name?: string;
  gender?: Gender;
  phone?: string;
  shift?: ShiftType;
  monthlyFee?: number;
  feeStatus?: 'PAID' | 'PENDING';
  lockerNumber?: string;
  admissionDate?: string;
  validUntil?: string;
  examTarget?: string;
  notes?: string;
  status?: 'OCCUPIED' | 'EMPTY';
  vacate?: boolean;
}

export interface BulkSeatImportResult {
  seats: SeatRecord[];
  updatedCount: number;
  vacatedCount: number;
  skippedCount: number;
  addedChairsCount?: number;
  acAddedCount?: number;
  nonAcAddedCount?: number;
  errors: string[];
}

const AC_ROW_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M', 'N', 'P', 'Q', 'R', 'S', 'T'];
const NON_AC_ROW_LABELS = ['G', 'H', 'J', 'K', 'L', 'M', 'N', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'];

function parseZoneCodeIndex(seat: SeatRecord): number {
  const m = /(\d+)$/.exec(seat.seatCode);
  return m ? Number.parseInt(m[1], 10) : seat.seatNumber;
}

function appendZoneChairsInMemory(seats: SeatRecord[], zone: ZoneType, count: number): SeatRecord[] {
  if (count <= 0) return seats;
  const isAc = zone === 'AC';
  const existingZoneCount = seats.filter((s) => s.zone === zone).length;
  const nextZoneTotal = existingZoneCount + count;
  const hallLabel = isAc ? `AC Zone (${nextZoneTotal} Seats)` : `Non-AC Zone (${nextZoneTotal} Seats)`;
  let maxSeatNum = seats.reduce((max, s) => Math.max(max, s.seatNumber), 0);

  const updated = seats.map((s) => (s.zone === zone ? { ...s, hall: hallLabel } : s));
  const rowLabels = isAc ? AC_ROW_LABELS : NON_AC_ROW_LABELS;

  for (let i = 0; i < count; i++) {
    const idx = existingZoneCount + i;
    const seatNumber = ++maxSeatNum;
    const rowIdx = Math.floor(idx / 10);
    const rowLabel = rowLabels[rowIdx] || `${isAc ? 'AR' : 'NR'}${rowIdx + 1}`;
    const colIndex = (idx % 10) + 1;
    const seatCode = `${isAc ? 'AC' : 'NA'}-${String(idx + 1).padStart(2, '0')}`;

    updated.push({
      seatNumber,
      seatCode,
      zone,
      hall: hallLabel,
      rowLabel,
      colIndex,
      isAcZone: isAc,
      hasPowerSocket: isAc || colIndex <= 3 || colIndex >= 8,
      status: 'EMPTY'
    });
  }

  updated.sort((a, b) => {
    if (a.zone !== b.zone) return a.zone === 'AC' ? -1 : 1;
    return parseZoneCodeIndex(a) - parseZoneCodeIndex(b);
  });
  return updated;
}

export async function addChairs(
  zone: ZoneType | 'BOTH',
  count: number
): Promise<{ seats: SeatRecord[]; addedAc: number; addedNonAc: number }> {
  const safeCount = Math.max(1, Math.min(200, Math.floor(count)));
  purgeLegacyLocalSeatData();
  if (api.isBackendAvailable()) {
    return api.addChairsOnServer(zone, safeCount);
  }

  const current = loadStandaloneSeats();
  saveUndoSnapshotLocal(current);

  let next: SeatRecord[] = current.map((s) => ({ ...s, occupant: s.occupant ? { ...s.occupant } : undefined }));
  let addedAc = 0;
  let addedNonAc = 0;

  if (zone === 'BOTH') {
    addedAc = Math.ceil(safeCount / 2);
    addedNonAc = Math.floor(safeCount / 2);
    if (addedAc > 0) next = appendZoneChairsInMemory(next, 'AC', addedAc);
    if (addedNonAc > 0) next = appendZoneChairsInMemory(next, 'NON_AC', addedNonAc);
  } else if (zone === 'AC') {
    addedAc = safeCount;
    next = appendZoneChairsInMemory(next, 'AC', addedAc);
  } else {
    addedNonAc = safeCount;
    next = appendZoneChairsInMemory(next, 'NON_AC', addedNonAc);
  }

  await saveStandaloneSeats(next);
  return { seats: [...next], addedAc, addedNonAc };
}

function normalizeSeatCodeKey(code: string): string {
  const upper = code.toUpperCase().replace(/[\s_-]+/g, '');
  const m = /^(AC|NONAC|NA)0*(\d+)$/.exec(upper);
  if (m) {
    const prefix = m[1] === 'AC' ? 'AC' : 'NA';
    const num = Number.parseInt(m[2], 10);
    return `${prefix}${String(num).padStart(2, '0')}`;
  }
  return upper;
}

function parseRequestedZoneAndIndex(row: BulkImportSeatRow): { zone: ZoneType; index: number } | null {
  const combined = (row.seatCode || (row.seatNumber !== undefined ? String(row.seatNumber) : '')).trim();
  if (!combined) return null;
  const upper = combined.toUpperCase().replace(/[\s_-]+/g, '');

  if (upper.startsWith('AC')) {
    const n = Number.parseInt(upper.slice(2).replace(/\D/g, ''), 10);
    if (Number.isFinite(n) && n >= 1 && n <= 500) return { zone: 'AC', index: n };
  }
  if (upper.startsWith('NONAC') || upper.startsWith('NA')) {
    const n = Number.parseInt(upper.replace(/^(NONAC|NA)/, '').replace(/\D/g, ''), 10);
    if (Number.isFinite(n) && n >= 1 && n <= 500) return { zone: 'NON_AC', index: n };
  }
  if (/^\d+$/.test(combined.replace(/\.0+$/, ''))) {
    const n = Number.parseInt(combined.replace(/\.0+$/, ''), 10);
    if (Number.isFinite(n) && n >= 1 && n <= 500) {
      if (row.zone) return { zone: row.zone, index: n };
    }
  }
  return null;
}

function resolveStandaloneSeatIndex(
  row: BulkImportSeatRow,
  seats: SeatRecord[],
  byCode: Map<string, number>
): number {
  const combined = (row.seatCode || (row.seatNumber !== undefined ? String(row.seatNumber) : '')).trim();
  if (!combined) return -1;

  const key = normalizeSeatCodeKey(combined);
  if (byCode.has(key)) return byCode.get(key)!;

  const zoneIdx = parseRequestedZoneAndIndex(row);
  if (zoneIdx) {
    const zoneKey = `${zoneIdx.zone === 'AC' ? 'AC' : 'NA'}${String(zoneIdx.index).padStart(2, '0')}`;
    if (byCode.has(zoneKey)) return byCode.get(zoneKey)!;
  }

  const num = Number.parseInt(combined.replace(/\.0+$/, '').replace(/\D/g, ''), 10);
  if (Number.isFinite(num) && !row.zone) {
    return seats.findIndex((s) => s.seatNumber === num);
  }
  return -1;
}

function applyRowToStandaloneSeat(seat: SeatRecord, row: BulkImportSeatRow): SeatRecord {
  const today = new Date().toISOString().slice(0, 10);
  const validDefault = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const shift: ShiftType = row.shift ?? 'Full Day';
  const defaultFee = seat.isAcZone ? (shift === 'Full Day' ? 2200 : 1400) : (shift === 'Full Day' ? 1500 : 950);

  return {
    ...seat,
    status: 'OCCUPIED',
    occupant: {
      name: row.name?.trim() || 'Student',
      gender: row.gender === 'female' ? 'female' : 'male',
      phone: row.phone?.trim() || '+91 9800000000',
      shift,
      monthlyFee: row.monthlyFee && row.monthlyFee > 0 ? Math.round(row.monthlyFee) : defaultFee,
      feeStatus: row.feeStatus === 'PENDING' ? 'PENDING' : 'PAID',
      lockerNumber: row.lockerNumber?.trim() || undefined,
      admissionDate: row.admissionDate?.trim() || today,
      validUntil: row.validUntil?.trim() || validDefault,
      examTarget: row.examTarget?.trim() || 'Competitive Exams',
      notes: row.notes?.trim() || undefined
    }
  };
}

export async function bulkImportSeats(
  rows: BulkImportSeatRow[],
  replaceAll = false
): Promise<BulkSeatImportResult> {
  purgeLegacyLocalSeatData();
  if (api.isBackendAvailable()) {
    return api.bulkImportSeatsOnServer(rows as unknown as Array<Record<string, unknown>>, replaceAll);
  }

  const current = loadStandaloneSeats();
  saveUndoSnapshotLocal(current);
  const initialOccupied = new Set(current.filter((s) => s.status === 'OCCUPIED').map((s) => s.seatNumber));
  let working: SeatRecord[] = current.map((s) =>
    replaceAll
      ? { ...s, status: 'EMPTY', occupant: undefined }
      : { ...s, occupant: s.occupant ? { ...s.occupant } : undefined }
  );

  const rebuildCodeIndex = (list: SeatRecord[]) => {
    const map = new Map<string, number>();
    list.forEach((s, idx) => map.set(normalizeSeatCodeKey(s.seatCode), idx));
    return map;
  };
  let byCode = rebuildCodeIndex(working);

  const touched = new Set<number>();
  const autoAssign: BulkImportSeatRow[] = [];
  const errors: string[] = [];
  let updatedCount = 0;
  let explicitVacatedCount = 0;
  let skippedCount = 0;
  let acAddedCount = 0;
  let nonAcAddedCount = 0;

  rows.forEach((row, i) => {
    let idx = resolveStandaloneSeatIndex(row, working, byCode);
    const hasRef = Boolean(row.seatCode?.trim() || row.seatNumber !== undefined);
    const isVacate = Boolean(row.vacate || row.status === 'EMPTY');

    if (idx < 0 && hasRef && !isVacate) {
      const req = parseRequestedZoneAndIndex(row);
      if (req) {
        const curZoneCount = working.filter((s) => s.zone === req.zone).length;
        if (req.index > curZoneCount) {
          const toAdd = req.index - curZoneCount;
          working = appendZoneChairsInMemory(working, req.zone, toAdd);
          byCode = rebuildCodeIndex(working);
          if (req.zone === 'AC') acAddedCount += toAdd;
          else nonAcAddedCount += toAdd;
          idx = resolveStandaloneSeatIndex(row, working, byCode);
        }
      }
    }

    if (idx >= 0) {
      const targetSeat = working[idx];
      touched.add(targetSeat.seatNumber);
      if (isVacate) {
        working[idx] = { ...targetSeat, status: 'EMPTY', occupant: undefined };
        explicitVacatedCount++;
      } else {
        working[idx] = applyRowToStandaloneSeat(targetSeat, row);
        updatedCount++;
      }
    } else if (hasRef) {
      skippedCount++;
      errors.push(`Row ${i + 1}: unknown seat '${row.seatCode ?? row.seatNumber ?? '?'}'`);
    } else if (!isVacate && row.name?.trim()) {
      autoAssign.push(row);
    } else {
      skippedCount++;
    }
  });

  for (const row of autoAssign) {
    let availableIdx = working.findIndex(
      (s) => !touched.has(s.seatNumber) && s.status === 'EMPTY' && (!row.zone || s.zone === row.zone)
    );
    if (availableIdx < 0) {
      const expandZone: ZoneType = row.zone || 'NON_AC';
      working = appendZoneChairsInMemory(working, expandZone, 1);
      byCode = rebuildCodeIndex(working);
      if (expandZone === 'AC') acAddedCount += 1;
      else nonAcAddedCount += 1;
      availableIdx = working.findIndex(
        (s) => !touched.has(s.seatNumber) && s.status === 'EMPTY' && s.zone === expandZone
      );
    }
    if (availableIdx < 0) {
      skippedCount++;
      errors.push(`No empty seat left${row.zone ? ` in ${row.zone} zone` : ''} for ${row.name ?? 'student'}`);
      continue;
    }
    const target = working[availableIdx];
    touched.add(target.seatNumber);
    working[availableIdx] = applyRowToStandaloneSeat(target, row);
    updatedCount++;
  }

  let vacatedCount = explicitVacatedCount;
  if (replaceAll) {
    vacatedCount = working.filter((s) => initialOccupied.has(s.seatNumber) && s.status === 'EMPTY').length;
  }

  await saveStandaloneSeats(working);
  const addedChairsCount = acAddedCount + nonAcAddedCount;
  return {
    seats: [...working],
    updatedCount,
    vacatedCount,
    skippedCount,
    addedChairsCount,
    acAddedCount,
    nonAcAddedCount,
    errors
  };
}

export async function importSeatsExcelFile(
  file: File,
  parsedRows: BulkImportSeatRow[],
  replaceAll = false
): Promise<BulkSeatImportResult> {
  if (api.isBackendAvailable() && file.name.toLowerCase().endsWith('.xls')) {
    return api.importSeatsExcelOnServer(file, replaceAll);
  }
  return bulkImportSeats(parsedRows, replaceAll);
}

export function getSeatSummary(seats: SeatRecord[]): SeatSummary {
  const total = seats.length;
  const occupiedSeats = seats.filter((s) => s.status === 'OCCUPIED');
  const occupied = occupiedSeats.length;
  const empty = total - occupied;
  const maleCount = occupiedSeats.filter((s) => s.occupant?.gender === 'male').length;
  const femaleCount = occupiedSeats.filter((s) => s.occupant?.gender === 'female').length;
  const feePendingCount = occupiedSeats.filter((s) => s.occupant?.feeStatus === 'PENDING').length;
  const overdueCount = occupiedSeats.filter((s) => getSeatExpiryStatus(s.occupant) === 'OVERDUE').length;
  const expiringSoonCount = occupiedSeats.filter((s) => getSeatExpiryStatus(s.occupant) === 'EXPIRING_SOON').length;
  const dualShiftCount = occupiedSeats.filter((s) => Boolean(s.secondaryOccupant?.name)).length;

  const acTotal = seats.filter((s) => s.zone === 'AC').length;
  const nonAcTotal = seats.filter((s) => s.zone === 'NON_AC').length;

  const zones: Array<{ zone: ZoneType; hall: HallName }> = [
    { zone: 'AC', hall: `AC Zone (${acTotal} Seats)` },
    { zone: 'NON_AC', hall: `Non-AC Zone (${nonAcTotal} Seats)` }
  ];

  const halls: ZoneBreakdown[] = zones.map(({ zone, hall }) => {
    const hs = seats.filter((s) => s.zone === zone);
    const ho = hs.filter((s) => s.status === 'OCCUPIED');
    return {
      zone,
      hall,
      total: hs.length,
      occupied: ho.length,
      empty: hs.length - ho.length,
      maleCount: ho.filter((s) => s.occupant?.gender === 'male').length,
      femaleCount: ho.filter((s) => s.occupant?.gender === 'female').length
    };
  });

  return {
    total,
    occupied,
    empty,
    maleCount,
    femaleCount,
    occupancyRate: total > 0 ? Math.round((occupied / total) * 100) : 0,
    feePendingCount,
    overdueCount,
    expiringSoonCount,
    dualShiftCount,
    halls
  };
}
