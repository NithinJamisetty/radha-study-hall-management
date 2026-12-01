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

/** Remove any legacy unencrypted seat PII stored in browser localStorage. */
export function purgeLegacyLocalSeatData() {
  if (typeof localStorage === 'undefined') return;
  for (const key of LEGACY_STORAGE_KEYS) {
    localStorage.removeItem(key);
  }
}

export async function fetchSeats(): Promise<SeatRecord[]> {
  purgeLegacyLocalSeatData();
  return api.getSeatsFromServer();
}

export async function assignSeat(
  seatNumber: number,
  occupant: SeatOccupant
): Promise<SeatRecord[]> {
  purgeLegacyLocalSeatData();
  return api.assignSeatOnServer(seatNumber, occupant as unknown as Record<string, unknown>);
}

export async function vacateSeat(seatNumber: number): Promise<SeatRecord[]> {
  purgeLegacyLocalSeatData();
  return api.vacateSeatOnServer(seatNumber);
}

export async function resetSeatsToDefault(): Promise<SeatRecord[]> {
  purgeLegacyLocalSeatData();
  return api.resetSeatsOnServer();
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
