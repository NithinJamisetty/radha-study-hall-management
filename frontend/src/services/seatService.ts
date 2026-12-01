import { api } from './api.ts';

export type Gender = 'male' | 'female';
export type ShiftType = 'Full Day' | 'Morning' | 'Afternoon' | 'Evening';
export type ZoneType = 'AC' | 'NON_AC';
export type HallName = 'AC Zone (55 Seats)' | 'Non-AC Zone (45 Seats)';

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
  halls: ZoneBreakdown[];
}

const LEGACY_STORAGE_KEYS = [
  'radha_study_hall_seats_100_v2',
  'radha_study_hall_seats_v1'
];

// Standalone session cache (used ONLY when no Spring Boot backend is attached, e.g., Netlify static site)
let standaloneSeatCache: SeatRecord[] | null = null;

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
      if (!standaloneSeatCache) standaloneSeatCache = generateStandaloneFallbackSeats();
      return [...standaloneSeatCache];
    }
    throw err;
  }
}

export async function assignSeat(
  seatNumber: number,
  occupant: SeatOccupant
): Promise<SeatRecord[]> {
  purgeLegacyLocalSeatData();
  if (api.isBackendAvailable()) {
    return api.assignSeatOnServer(seatNumber, occupant as unknown as Record<string, unknown>);
  }
  if (!standaloneSeatCache) standaloneSeatCache = generateStandaloneFallbackSeats();
  standaloneSeatCache = standaloneSeatCache.map((s) =>
    s.seatNumber === seatNumber ? { ...s, status: 'OCCUPIED', occupant: { ...occupant } } : s
  );
  return [...standaloneSeatCache];
}

export async function vacateSeat(seatNumber: number): Promise<SeatRecord[]> {
  purgeLegacyLocalSeatData();
  if (api.isBackendAvailable()) {
    return api.vacateSeatOnServer(seatNumber);
  }
  if (!standaloneSeatCache) standaloneSeatCache = generateStandaloneFallbackSeats();
  standaloneSeatCache = standaloneSeatCache.map((s) =>
    s.seatNumber === seatNumber ? { ...s, status: 'EMPTY', occupant: undefined } : s
  );
  return [...standaloneSeatCache];
}

export async function resetSeatsToDefault(): Promise<SeatRecord[]> {
  purgeLegacyLocalSeatData();
  if (api.isBackendAvailable()) {
    return api.resetSeatsOnServer();
  }
  standaloneSeatCache = generateStandaloneFallbackSeats();
  return [...standaloneSeatCache];
}

export function getSeatSummary(seats: SeatRecord[]): SeatSummary {
  const total = seats.length;
  const occupiedSeats = seats.filter((s) => s.status === 'OCCUPIED');
  const occupied = occupiedSeats.length;
  const empty = total - occupied;
  const maleCount = occupiedSeats.filter((s) => s.occupant?.gender === 'male').length;
  const femaleCount = occupiedSeats.filter((s) => s.occupant?.gender === 'female').length;
  const feePendingCount = occupiedSeats.filter((s) => s.occupant?.feeStatus === 'PENDING').length;

  const zones: Array<{ zone: ZoneType; hall: HallName }> = [
    { zone: 'AC', hall: 'AC Zone (55 Seats)' },
    { zone: 'NON_AC', hall: 'Non-AC Zone (45 Seats)' }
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
    halls
  };
}
