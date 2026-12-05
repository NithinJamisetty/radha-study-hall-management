import type { Gender, SeatRecord, ShiftType, ZoneType } from './seatService.ts';

export interface HallSettings {
  upiId: string;
  upiPayeeName: string;
}

export interface WaitlistEntry {
  id: string;
  name: string;
  gender: Gender;
  phone: string;
  preferredZone: ZoneType | 'ANY';
  preferredShift: ShiftType;
  examTarget: string;
  notes?: string;
  createdAt: string;
}

export type ExpenseCategory =
  | 'Electricity / AC'
  | 'Hall Rent'
  | 'Wi-Fi / Internet'
  | 'Water & Cleaning'
  | 'Staff Salary'
  | 'Maintenance'
  | 'Other';

export interface ExpenseEntry {
  id: string;
  date: string; // YYYY-MM-DD
  category: ExpenseCategory;
  description: string;
  amount: number;
  paidVia: 'UPI' | 'Cash' | 'Bank';
}

export interface MonthlyPnLSummary {
  monthKey: string;
  collectedPrimary: number;
  collectedShared: number;
  totalCollected: number;
  pendingReceivables: number;
  totalExpenses: number;
  netProfit: number;
  expenseCount: number;
  expensesByCategory: Record<string, number>;
}

const KEY_SETTINGS = 'radha_study_hall_settings_v1';
const KEY_WAITLIST = 'radha_study_hall_waitlist_v1';
const KEY_EXPENSES = 'radha_study_hall_expenses_v1';

type OpsCloudListener = (patch: Record<string, unknown>) => void;
let opsCloudSync: OpsCloudListener | null = null;

export function setOperationsCloudSync(listener: OpsCloudListener | null) {
  opsCloudSync = listener;
}

const DEFAULT_SETTINGS: HallSettings = {
  upiId: '',
  upiPayeeName: 'Radha Study Hall'
};

export function getHallSettings(): HallSettings {
  if (typeof localStorage === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(KEY_SETTINGS);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveHallSettings(settings: HallSettings, skipCloudEcho = false) {
  const clean: HallSettings = {
    upiId: settings.upiId.trim(),
    upiPayeeName: settings.upiPayeeName.trim() || 'Radha Study Hall'
  };
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(KEY_SETTINGS, JSON.stringify(clean));
  }
  if (!skipCloudEcho && opsCloudSync) {
    opsCloudSync({ hallSettings: clean });
  }
}

export function getWaitlist(): WaitlistEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(KEY_WAITLIST);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveWaitlist(entries: WaitlistEntry[], skipCloudEcho = false) {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(KEY_WAITLIST, JSON.stringify(entries));
  }
  if (!skipCloudEcho && opsCloudSync) {
    opsCloudSync({ waitlist: entries });
  }
}

export function addWaitlistEntry(
  input: Omit<WaitlistEntry, 'id' | 'createdAt'>
): WaitlistEntry[] {
  const next: WaitlistEntry[] = [
    ...getWaitlist(),
    {
      ...input,
      id: 'wl-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      createdAt: new Date().toISOString().slice(0, 10)
    }
  ];
  saveWaitlist(next);
  return next;
}

export function removeWaitlistEntry(id: string): WaitlistEntry[] {
  const next = getWaitlist().filter((w) => w.id !== id);
  saveWaitlist(next);
  return next;
}

export function getExpenses(): ExpenseEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(KEY_EXPENSES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveExpenses(entries: ExpenseEntry[], skipCloudEcho = false) {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(KEY_EXPENSES, JSON.stringify(entries));
  }
  if (!skipCloudEcho && opsCloudSync) {
    opsCloudSync({ expenses: entries });
  }
}

export function addExpenseEntry(
  input: Omit<ExpenseEntry, 'id'>
): ExpenseEntry[] {
  const next: ExpenseEntry[] = [
    {
      ...input,
      id: 'exp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)
    },
    ...getExpenses()
  ];
  saveExpenses(next);
  return next;
}

export function deleteExpenseEntry(id: string): ExpenseEntry[] {
  const next = getExpenses().filter((e) => e.id !== id);
  saveExpenses(next);
  return next;
}

export function computeMonthlyPnL(
  seats: SeatRecord[],
  expenses: ExpenseEntry[],
  monthKey = new Date().toISOString().slice(0, 7)
): MonthlyPnLSummary {
  const occupied = seats.filter((s) => s.status === 'OCCUPIED' && s.occupant);
  const collectedPrimary = occupied
    .filter((s) => s.occupant?.feeStatus === 'PAID')
    .reduce((sum, s) => sum + (s.occupant?.monthlyFee || 0), 0);

  const collectedShared = occupied
    .filter((s) => s.secondaryOccupant?.feeStatus === 'PAID')
    .reduce((sum, s) => sum + (s.secondaryOccupant?.monthlyFee || 0), 0);

  const pendingPrimary = occupied
    .filter((s) => s.occupant?.feeStatus === 'PENDING')
    .reduce((sum, s) => sum + (s.occupant?.monthlyFee || 0), 0);

  const pendingShared = occupied
    .filter((s) => s.secondaryOccupant?.feeStatus === 'PENDING')
    .reduce((sum, s) => sum + (s.secondaryOccupant?.monthlyFee || 0), 0);

  const monthExpenses = expenses.filter((e) => e.date?.startsWith(monthKey));
  const totalExpenses = monthExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const expensesByCategory: Record<string, number> = {};
  for (const exp of monthExpenses) {
    expensesByCategory[exp.category] =
      (expensesByCategory[exp.category] || 0) + (Number(exp.amount) || 0);
  }

  const totalCollected = collectedPrimary + collectedShared;
  return {
    monthKey,
    collectedPrimary,
    collectedShared,
    totalCollected,
    pendingReceivables: pendingPrimary + pendingShared,
    totalExpenses,
    netProfit: totalCollected - totalExpenses,
    expenseCount: monthExpenses.length,
    expensesByCategory
  };
}
