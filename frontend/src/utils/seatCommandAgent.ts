import {
  Gender,
  SeatOccupant,
  SeatRecord,
  ShiftType,
  ZoneType,
  addChairs,
  assignSeat,
  bulkImportSeats,
  clearAllSeats,
  fetchSeats,
  getSeatExpiryStatus,
  getSeatSummary,
  undoLastSeatChange,
  vacateSeat
} from '../services/seatService.ts';
import {
  buildWhatsAppAdmissionReceiptText,
  buildWhatsAppFeeReminderText,
  exportSeatsToXlsx
} from './excelSeatExporter.ts';
import {
  ExpenseCategory,
  addExpenseEntry,
  addWaitlistEntry,
  computeMonthlyPnL,
  getExpenses,
  getHallSettings,
  getWaitlist,
  removeWaitlistEntry,
  saveHallSettings
} from '../services/operationsStore.ts';
import { api } from '../services/api.ts';

export interface PendingSeatAction {
  seatNumber: number;
  seatCode: string;
  zone: ZoneType;
  intent: 'UPDATE' | 'ASSIGN';
}

export interface SeatActionCardSummary {
  action: 'ASSIGNED' | 'UPDATED' | 'VACATED' | 'MOVED' | 'SWAPPED';
  seatNumber: number;
  seatCode: string;
  hall: string;
  studentName?: string;
  gender?: Gender;
  phone?: string;
  shift?: ShiftType;
  monthlyFee?: number;
  feeStatus?: 'PAID' | 'PENDING';
  examTarget?: string;
  lockerNumber?: string;
  secondarySeatCode?: string;
}

export interface SeatAgentExecutionResult {
  handled: boolean;
  reply: string;
  seats?: SeatRecord[];
  seatActionCard?: SeatActionCardSummary;
  pendingSeatAction?: PendingSeatAction | null;
}

export interface StructuredSeatToolPayload {
  type?: 'UPDATE' | 'ASSIGN' | 'VACATE' | 'MOVE' | 'SWAP' | 'QUERY' | 'ADD_CHAIRS' | 'INCREASE_CHAIRS';
  seat?: string | number;
  toSeat?: string | number;
  toZone?: 'AC' | 'NON_AC';
  zone?: 'AC' | 'NON_AC' | 'BOTH';
  count?: number;
  name?: string;
  gender?: 'male' | 'female';
  phone?: string;
  shift?: ShiftType;
  monthlyFee?: number;
  feeStatus?: 'PAID' | 'PENDING';
  lockerNumber?: string;
  examTarget?: string;
  notes?: string;
}

const KNOWN_FEMALE_FIRST_NAMES = new Set([
  'ananya', 'diya', 'saanvi', 'aadhya', 'pari', 'myra', 'ira', 'kavya', 'neha', 'pooja',
  'sneha', 'priya', 'divya', 'keerthi', 'swathi', 'meghana', 'harini', 'roshni', 'shruti', 'nandini',
  'lakshmi', 'padma', 'aishwarya', 'bhavana', 'deepika', 'gayathri', 'jahnavi', 'lavanya', 'mounika',
  'nikita', 'nikitha', 'pavani', 'ramya', 'sahithi', 'sravani', 'tejaswini', 'radha', 'sita', 'geetha',
  'anitha', 'sunitha', 'kavitha', 'madhavi', 'rekha', 'jyothi', 'suma', 'sireesha', 'vasavi', 'roja',
  'shreya', 'anjali', 'ritika', 'meera', 'nisha', 'riya', 'tanya', 'vaishnavi', 'haritha', 'bindu',
  'alekhya', 'bhargavi', 'chandana', 'chaitra', 'dhanya', 'esha', 'fathima', 'gowthami', 'hema',
  'indira', 'janaki', 'kalyani', 'latha', 'manasa', 'navya', 'ojaswini', 'pallavi', 'rachana',
  'sandhya', 'trisha', 'uma', 'varsha', 'yamini'
]);

const KNOWN_MALE_FIRST_NAMES = new Set([
  'aarav', 'vivaan', 'aditya', 'vihaan', 'arjun', 'sai', 'reyansh', 'ayaan', 'krishna', 'ishaan',
  'shaurya', 'atharv', 'rohan', 'karthik', 'nikhil', 'siddharth', 'pranav', 'harsha', 'varun', 'tejas',
  'manish', 'deepak', 'vikram', 'rahul', 'suresh', 'mahesh', 'kiran', 'naveen', 'tarun', 'abhishek',
  'pavan', 'gaurav', 'akhil', 'yash', 'dev', 'kunal', 'ashwin', 'nithin', 'sandeep', 'chaitanya',
  'lokesh', 'dinesh', 'rajesh', 'vishnu', 'bharath', 'ravi', 'ramesh', 'srinivas', 'prakash', 'anil',
  'sunil', 'venkat', 'ram', 'shiva', 'vijay', 'ajay', 'santhosh', 'ganesh', 'harish', 'vinay'
]);

function inferGenderFromName(name: string): Gender | undefined {
  const first = name.trim().toLowerCase().split(/\s+/)[0]?.replace(/[^a-z]/g, '');
  if (!first) return undefined;
  if (KNOWN_FEMALE_FIRST_NAMES.has(first)) return 'female';
  if (KNOWN_MALE_FIRST_NAMES.has(first)) return 'male';
  return undefined;
}

function titleCase(str: string): string {
  return str
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function findSeatInZoneByIndex(seats: SeatRecord[], zone: ZoneType, num: number): SeatRecord | null {
  if (num < 1) return null;
  const prefix = zone === 'AC' ? 'AC' : 'NA';
  const expectedCode = `${prefix}-${String(num).padStart(2, '0')}`;
  const byCode = seats.find((s) => s.zone === zone && s.seatCode.toUpperCase() === expectedCode);
  if (byCode) return byCode;
  const zoneSeats = seats.filter((s) => s.zone === zone);
  return zoneSeats[num - 1] ?? null;
}

export function resolveSeatFromText(text: string, seats: SeatRecord[]): SeatRecord | null {
  const raw = text.trim();
  const codeAcMatch = /\bac[\s-]?0*(\d{1,3})\b/i.exec(raw);
  if (codeAcMatch) {
    const num = Number.parseInt(codeAcMatch[1], 10);
    const hit = findSeatInZoneByIndex(seats, 'AC', num);
    if (hit) return hit;
  }

  const codeNaMatch = /\b(?:non[\s-]?ac|na)[\s-]?0*(\d{1,3})\b/i.exec(raw);
  if (codeNaMatch) {
    const idx = Number.parseInt(codeNaMatch[1], 10);
    const hit = findSeatInZoneByIndex(seats, 'NON_AC', idx);
    if (hit) return hit;
  }

  const seatNumMatch = /\b(?:seat(?:\s+(?:no|number|#))?|chair(?:\s+(?:no|number|#))?|cabin(?:\s+(?:no|number|#))?|#)\s*:?\s*0*(\d{1,3})\b/i.exec(raw);
  if (seatNumMatch) {
    const num = Number.parseInt(seatNumMatch[1], 10);
    const mentionsNonAc = /\bnon[\s-]?ac\b|\bna\b/i.test(raw);
    const mentionsAc = !mentionsNonAc && /\bac\b/i.test(raw);
    if (mentionsNonAc) {
      const hit = findSeatInZoneByIndex(seats, 'NON_AC', num);
      if (hit) return hit;
    } else if (mentionsAc) {
      const hit = findSeatInZoneByIndex(seats, 'AC', num);
      if (hit) return hit;
    }
    return seats.find((s) => s.seatNumber === num) ?? null;
  }

  // Fallback for bare number + ac/non-ac, e.g. "44 ac" or "44 in ac"
  const reversedMatch = /\b0*(\d{1,3})\s*(?:in|of)?\s*(non[\s-]?ac|na|ac)\b/i.exec(raw);
  if (reversedMatch) {
    const num = Number.parseInt(reversedMatch[1], 10);
    const zoneToken = reversedMatch[2].toLowerCase();
    if (zoneToken.startsWith('n')) {
      const hit = findSeatInZoneByIndex(seats, 'NON_AC', num);
      if (hit) return hit;
    } else {
      const hit = findSeatInZoneByIndex(seats, 'AC', num);
      if (hit) return hit;
    }
  }

  return null;
}

function resolveSeatRefValue(ref: string | number | undefined, seats: SeatRecord[]): SeatRecord | null {
  if (ref === undefined || ref === null) return null;
  const s = String(ref).trim();
  if (/^\d+$/.test(s)) {
    const num = Number.parseInt(s, 10);
    return seats.find((seat) => seat.seatNumber === num) ?? null;
  }
  return resolveSeatFromText(s, seats);
}

interface ExtractedFields {
  name?: string;
  gender?: Gender;
  phone?: string;
  shift?: ShiftType;
  monthlyFee?: number;
  feeStatus?: 'PAID' | 'PENDING';
  lockerNumber?: string;
  examTarget?: string;
  notes?: string;
}

function stripSeatPhrases(input: string): string {
  return input
    .replace(/\b(?:non[\s-]?ac|ac)\s*[-]?\s*\d{1,3}\b/gi, ' ')
    .replace(/\b(?:in|of|at|on|for|from)?\s*(?:seat(?:\s+(?:no|number|#))?|chair(?:\s+(?:no|number|#))?|#)\s*:?\s*\d{1,3}(?:\s*(?:in|of)?\s*(?:non[\s-]?ac|na|ac))?\b/gi, ' ')
    .replace(/\b(?:in|of)\s*(?:non[\s-]?ac|ac)\s*(?:zone|hall)?\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanExtractedNameCandidate(candidate: string): string | undefined {
  let cleaned = candidate
    .replace(/^[:=\-\s"']+/, '')
    .replace(/["']+$/, '');
  // Stop at trailing field keywords
  cleaned = cleaned.split(/\s*(?:,|;|\b(?:with|phone|mobile|contact|gender|sex|male|female|girl|boy|shift|morning|afternoon|evening|full\s*day|fee|fees|paid|pending|unpaid|due|locker|exam|course|notes?|remark|in\s+seat|at\s+seat|seat\s+no|seat\s+number|ac|non[\s-]?ac)\b)/i)[0] ?? '';
  cleaned = stripSeatPhrases(cleaned)
    .replace(/^(?:a\s+|the\s+)?(?:person|student|occupant|candidate|user|his|her)?\s*name\s*(?:is|to|as|:|=)?\s*/i, '')
    .replace(/\b(?:person|student|occupant)\s+name\b/gi, '')
    .trim();

  if (!cleaned || cleaned.length < 2) return undefined;
  if (/^(update|change|edit|set|assign|put|add|rename|vacate|empty|seat|name|person|student)$/i.test(cleaned)) {
    return undefined;
  }
  return titleCase(cleaned);
}

function extractOccupantFieldsFromText(text: string, allowBareName = false): ExtractedFields {
  const fields: ExtractedFields = {};

  if (/\b(?:female|girl|woman|lady|ms\.?|mrs\.?)\b/i.test(text)) {
    fields.gender = 'female';
  } else if (/\b(?:male|boy|man|mr\.?)\b/i.test(text)) {
    fields.gender = 'male';
  }

  const phoneMatch = /(?:(?:\+?91[\s-]?)?([6-9]\d{9}))|(?:\b(?:phone|mobile|contact|mob)\s*(?:no|number|is|:|=)?\s*(\+?\d[\d\s-]{8,14}))/i.exec(text);
  if (phoneMatch) {
    const rawPhone = (phoneMatch[1] || phoneMatch[2] || '').trim();
    if (rawPhone) {
      const digits = rawPhone.replace(/\D/g, '');
      fields.phone = digits.length === 10 ? `+91 ${digits}` : rawPhone;
    }
  }

  if (/\bmorning\b/i.test(text)) fields.shift = 'Morning';
  else if (/\bafternoon\b/i.test(text)) fields.shift = 'Afternoon';
  else if (/\bevening\b/i.test(text)) fields.shift = 'Evening';
  else if (/\bfull\s*day\b/i.test(text)) fields.shift = 'Full Day';

  if (/\b(?:pending|unpaid|due|not\s+paid)\b/i.test(text)) fields.feeStatus = 'PENDING';
  else if (/\bpaid\b/i.test(text)) fields.feeStatus = 'PAID';

  const feeMatch = /(?:\b(?:fee|fees|amount|rent|rs|inr)\b\s*[:=]?\s*(?:₹|rs\.?|inr)?\s*|\₹\s*)(\d{3,5})\b/i.exec(text);
  if (feeMatch) {
    const val = Number.parseInt(feeMatch[1], 10);
    if (val >= 200 && val <= 20000) fields.monthlyFee = val;
  }

  const lockerMatch = /\blocker\s*(?:no|number|#|:|=)?\s*(L-?\d+|\d{1,3})\b/i.exec(text);
  if (lockerMatch) {
    const rawL = lockerMatch[1].toUpperCase();
    fields.lockerNumber = rawL.startsWith('L') ? (rawL.includes('-') ? rawL : `L-${rawL.slice(1).padStart(3, '0')}`) : `L-${rawL.padStart(3, '0')}`;
  }

  const examMatch = /\b(?:exam(?:\s+target)?|preparing\s+for|target|course)\s*(?:is|:|=)?\s*([A-Za-z0-9\s/&-]{2,30}?)(?=$|,|;|\b(?:phone|mobile|fee|paid|pending|shift|male|female|locker|seat)\b)/i.exec(text);
  if (examMatch) {
    const cleanedExam = examMatch[1].trim();
    if (cleanedExam) fields.examTarget = cleanedExam;
  }

  const noteMatch = /\b(?:notes?|remark)\s*(?:is|:|=)\s*(.+)$/i.exec(text);
  if (noteMatch) {
    fields.notes = noteMatch[1].trim();
  }

  // Name extraction patterns (from most explicit to contextual)
  const strippedText = stripSeatPhrases(text);
  const explicitNameMatch =
    /\bname\s*(?:to|as|is|:|=)\s*([^,;\n]+)/i.exec(text) ||
    /(?:\bto|\bas|\bwith)\s+([A-Za-z][A-Za-z.\s]{1,40}?)(?=$|,|;|\b(?:in|of|at|on|phone|mobile|gender|male|female|girl|boy|shift|morning|afternoon|evening|full\s*day|fee|paid|pending|locker|exam)\b)/i.exec(
      strippedText
    ) ||
    /\b(?:assign|put|add|seat)\s+([A-Za-z][A-Za-z.\s]{1,40}?)\s+(?:to|in|at|on)\b/i.exec(text) ||
    /\b(?:update|change|rename|set)\s+([A-Za-z][A-Za-z.\s]{1,40}?)\s+(?:in|on|at)\b/i.exec(text) ||
    /\b(?:update|change|rename|edit|set|assign|put|add)\s+([A-Za-z][A-Za-z.\s]{1,40}?)(?=$|,|;|\d|\b(?:phone|mobile|gender|male|female|girl|boy|shift|morning|afternoon|evening|full\s*day|fee|paid|pending|locker|exam)\b)/i.exec(
      strippedText
    );

  if (explicitNameMatch) {
    const candidate = cleanExtractedNameCandidate(explicitNameMatch[1]);
    if (candidate) fields.name = candidate;
  } else if (allowBareName) {
    const bare = cleanExtractedNameCandidate(text);
    if (bare) fields.name = bare;
  }

  return fields;
}

function buildMergedOccupant(
  targetSeat: SeatRecord,
  patch: ExtractedFields
): SeatOccupant {
  const existing = targetSeat.occupant;
  const today = new Date().toISOString().slice(0, 10);
  const validDefault = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const nextName = patch.name || existing?.name || 'Student';
  const shift: ShiftType = patch.shift ?? existing?.shift ?? 'Full Day';
  const defaultFee = targetSeat.isAcZone
    ? (shift === 'Full Day' ? 2200 : 1400)
    : (shift === 'Full Day' ? 1500 : 950);

  let nextGender: Gender = existing?.gender ?? 'male';
  if (patch.gender) {
    nextGender = patch.gender;
  } else if (patch.name) {
    const inferred = inferGenderFromName(patch.name);
    if (inferred) nextGender = inferred;
  }

  return {
    name: nextName,
    gender: nextGender,
    phone: patch.phone ?? existing?.phone ?? '+91 9800000000',
    shift,
    monthlyFee: patch.monthlyFee ?? existing?.monthlyFee ?? defaultFee,
    feeStatus: patch.feeStatus ?? existing?.feeStatus ?? 'PAID',
    lockerNumber: patch.lockerNumber ?? existing?.lockerNumber,
    admissionDate: existing?.admissionDate || today,
    validUntil: existing?.validUntil || validDefault,
    examTarget: patch.examTarget ?? existing?.examTarget ?? 'Competitive Exams',
    notes: patch.notes ?? existing?.notes
  };
}

function formatSeatDetailsText(seat: SeatRecord): string {
  if (seat.status === 'EMPTY' || !seat.occupant) {
    return `Seat **${seat.seatCode}** (${seat.hall}, Row ${seat.rowLabel}, Seat #${seat.seatNumber}) is currently **EMPTY**.`;
  }
  const o = seat.occupant;
  const chairLabel = o.gender === 'female' ? 'Female (Light Purple)' : 'Male (Light Blue)';
  return (
    `Seat **${seat.seatCode}** (${seat.hall}, #${seat.seatNumber}) is currently assigned to **${o.name}**\n` +
    `• Gender & Chair: ${chairLabel}\n` +
    `• Shift: ${o.shift} • Fee: ₹${o.monthlyFee.toLocaleString()} (${o.feeStatus})\n` +
    `• Phone: ${o.phone} • Exam: ${o.examTarget}` +
    (o.lockerNumber ? ` • Locker: ${o.lockerNumber}` : '')
  );
}

function buildCardSummary(
  action: SeatActionCardSummary['action'],
  seat: SeatRecord,
  occupant?: SeatOccupant,
  secondarySeatCode?: string
): SeatActionCardSummary {
  return {
    action,
    seatNumber: seat.seatNumber,
    seatCode: seat.seatCode,
    hall: seat.hall,
    studentName: occupant?.name,
    gender: occupant?.gender,
    phone: occupant?.phone,
    shift: occupant?.shift,
    monthlyFee: occupant?.monthlyFee,
    feeStatus: occupant?.feeStatus,
    examTarget: occupant?.examTarget,
    lockerNumber: occupant?.lockerNumber,
    secondarySeatCode
  };
}

export async function tryHandleNaturalSeatCommand(
  userText: string,
  pendingAction: PendingSeatAction | null
): Promise<SeatAgentExecutionResult> {
  const trimmed = userText.trim();
  const lower = trimmed.toLowerCase();

  // Check if user wants to cancel a pending follow-up
  if (pendingAction && /^(cancel|nevermind|never mind|stop|skip|no)$/i.test(trimmed)) {
    return {
      handled: true,
      reply: `Okay, cancelled updating seat **${pendingAction.seatCode}**. Let me know whenever you want to make a change.`,
      pendingSeatAction: null
    };
  }

  // Handle pending seat follow-up (e.g. "update a person name in seat 44 in ac" -> user replies "Rahul Verma")
  if (pendingAction && !/\b(?:seat|chair)\s+\d+/i.test(trimmed)) {
    const seats = await fetchSeats();
    const target = seats.find((s) => s.seatNumber === pendingAction.seatNumber);
    if (target) {
      const fields = extractOccupantFieldsFromText(trimmed, true);
      if (Object.keys(fields).length > 0) {
        const merged = buildMergedOccupant(target, fields);
        const updatedSeats = await assignSeat(target.seatNumber, merged);
        const verb = target.status === 'OCCUPIED' ? 'UPDATED' : 'ASSIGNED';
        return {
          handled: true,
          reply:
            `✅ Updated seat **${target.seatCode}** (${target.hall}) to **${merged.name}**!\n` +
            `• Gender: ${merged.gender === 'female' ? 'Female (Light Purple chair)' : 'Male (Light Blue chair)'}\n` +
            `• Shift: ${merged.shift} • Fee: ₹${merged.monthlyFee.toLocaleString()} (${merged.feeStatus}) • Phone: ${merged.phone}`,
          seats: updatedSeats,
          seatActionCard: buildCardSummary(verb, target, merged),
          pendingSeatAction: null
        };
      }
    }
  }

  const mentionsSeatOrZone =
    /\bseats?\b|\bchairs?\b|\bcabins?\b|\bseating\b|\bcapacity\b|\bac[\s-]?\d+|\bna[\s-]?\d+|\bnon[\s-]?ac\b|\bempty\s+seats?\b|\bpending\s+fees?\b|\bexpir|\boverdue|\bundo\b|\brevert\b|\bexport\b|\bdownload\b|\brevenue\b|\bwhatsapp\s+reminder\b|\breceipt\b|\bvacate\b|\bupi\b|\bwait\s*list\b|\bwaiting\s+list\b|\bexpense\b|\bspent\b|\bnet\s*profit\b|\bp&l\b|\bprofit\b/i.test(lower);

  if (!mentionsSeatOrZone) {
    return { handled: false, reply: '' };
  }

  // -2. UPI ID setup / query
  if (/\bupi\b/i.test(lower)) {
    const upiMatch = /([a-zA-Z0-9._-]{2,}@[a-zA-Z0-9.-]{2,})/i.exec(trimmed);
    if (upiMatch) {
      const current = getHallSettings();
      saveHallSettings({ ...current, upiId: upiMatch[1] });
      return {
        handled: true,
        reply: `💳 Saved study hall UPI ID **${upiMatch[1]}**! All WhatsApp Fee Reminders & Receipts will now include your UPI ID and instant Pay link.`,
        pendingSeatAction: null
      };
    }
    const settings = getHallSettings();
    return {
      handled: true,
      reply: settings.upiId
        ? `💳 Current Study Hall UPI ID: **${settings.upiId}** (${settings.upiPayeeName}). To change it, type e.g. \`Set UPI ID to yourname@ybl\`.`
        : '💳 No UPI ID saved yet. Set one anytime by typing e.g. `Set UPI ID to radhastudyhall@ybl`.',
      pendingSeatAction: null
    };
  }

  // -1. Expense logging & Monthly Net Profit
  if (/\b(?:expense|spent|paid\s+bill|electricity\s+bill|water\s+bill|wifi\s+bill|hall\s+rent|cleaner\s+salary)\b/i.test(lower) && /\d{2,6}/.test(trimmed) && !/\bseat\b/i.test(lower)) {
    const amtMatch = /(?:₹|rs\.?|inr)?\s*(\d{2,6})/i.exec(trimmed);
    const amount = amtMatch ? Number.parseInt(amtMatch[1], 10) : 0;
    if (amount > 0) {
      let category: ExpenseCategory = 'Other';
      if (/electric|power|ac\b|current|bill/i.test(lower)) category = 'Electricity / AC';
      else if (/rent|lease/i.test(lower)) category = 'Hall Rent';
      else if (/wifi|wi-fi|internet|broadband/i.test(lower)) category = 'Wi-Fi / Internet';
      else if (/water|clean|sweeper|housekeeping/i.test(lower)) category = 'Water & Cleaning';
      else if (/salary|staff|warden/i.test(lower)) category = 'Staff Salary';
      else if (/repair|maint|plumb|fan/i.test(lower)) category = 'Maintenance';

      const paidVia: 'UPI' | 'Cash' | 'Bank' = /\bcash\b/i.test(lower)
        ? 'Cash'
        : /\bbank|neft|imps\b/i.test(lower)
        ? 'Bank'
        : 'UPI';

      const desc = trimmed
        .replace(/^(?:add|log|record)\s+expense\s*/i, '')
        .replace(/(?:₹|rs\.?|inr)?\s*\d{2,6}\s*(?:for|on)?\s*/i, '')
        .trim() || category;

      const updatedExpenses = addExpenseEntry({
        date: new Date().toISOString().slice(0, 10),
        category,
        description: desc,
        amount,
        paidVia
      });
      const currentSeats = await fetchSeats();
      const pnl = computeMonthlyPnL(currentSeats, updatedExpenses);
      return {
        handled: true,
        reply:
          `🧾 Logged **₹${amount.toLocaleString()}** expense under **${category}** (${paidVia}).\n` +
          `• Gross Collected Fees: **₹${pnl.totalCollected.toLocaleString()}**\n` +
          `• Month Expenses: **₹${pnl.totalExpenses.toLocaleString()}**\n` +
          `• Net Monthly Profit: **₹${pnl.netProfit.toLocaleString()}**`,
        pendingSeatAction: null
      };
    }
  }

  if (/\b(?:net\s*profit|monthly\s*profit|p&l|show\s+expenses?|check\s+expenses?)\b/i.test(lower)) {
    const currentSeats = await fetchSeats();
    const expenses = getExpenses();
    const pnl = computeMonthlyPnL(currentSeats, expenses);
    const recentExp = expenses
      .slice(0, 5)
      .map((e) => `• ${e.date}: ${e.category} — ₹${e.amount.toLocaleString()} (${e.description})`)
      .join('\n');
    return {
      handled: true,
      reply:
        `📈 **Monthly Profit & Loss (${pnl.monthKey})**\n` +
        `• Fee Revenue Collected: **₹${pnl.totalCollected.toLocaleString()}**\n` +
        `• Pending Fee Receivables: ₹${pnl.pendingReceivables.toLocaleString()}\n` +
        `• Total Expenses (${pnl.expenseCount}): **₹${pnl.totalExpenses.toLocaleString()}**\n` +
        `• **Net Profit: ₹${pnl.netProfit.toLocaleString()}**` +
        (recentExp ? `\n\nRecent Expenses:\n${recentExp}` : '\n\nTip: Log expenses anytime, e.g. `Add expense 4500 for electricity bill`'),
      pendingSeatAction: null
    };
  }

  // 0. Waiting List commands (Add / Show / Assign)
  if (/\b(?:wait\s*list|waiting\s+list)\b/i.test(lower)) {
    if (/\b(?:assign|move|allocate)\b/i.test(lower)) {
      const list = getWaitlist();
      if (list.length === 0) {
        return { handled: true, reply: '🪑 The waiting list is currently empty.', pendingSeatAction: null };
      }
      const numMatch = /#?(\d+)/.exec(lower);
      const entryIdx = numMatch ? Math.max(0, Math.min(list.length - 1, Number.parseInt(numMatch[1], 10) - 1)) : 0;
      const entry = list[entryIdx];
      const liveSeats = await fetchSeats();
      const specificSeat = resolveSeatFromText(trimmed, liveSeats);
      const target =
        specificSeat && specificSeat.status === 'EMPTY'
          ? specificSeat
          : liveSeats.find(
              (s) =>
                s.status === 'EMPTY' &&
                (entry.preferredZone === 'ANY' || s.zone === entry.preferredZone)
            );
      if (!target) {
        return {
          handled: true,
          reply: `⚠️ No empty seat available for **${entry.name}** (${entry.preferredZone} zone).`,
          pendingSeatAction: null
        };
      }
      const occ = buildMergedOccupant(target, {
        name: entry.name,
        gender: entry.gender,
        phone: entry.phone,
        shift: entry.preferredShift,
        examTarget: entry.examTarget
      });
      const updatedSeats = await assignSeat(target.seatNumber, occ);
      removeWaitlistEntry(entry.id);
      return {
        handled: true,
        reply: `🎉 Assigned waitlisted student **${entry.name}** to **${target.seatCode}** (${target.hall}) and removed from waitlist!`,
        seats: updatedSeats,
        seatActionCard: buildCardSummary('ASSIGNED', target, occ),
        pendingSeatAction: null
      };
    }

    if (/\b(?:add|put|register|new)\b/i.test(lower)) {
      const cleanedForWaitlist = trimmed.replace(
        /\b(?:(?:to|in|into|on|for)\s+(?:the\s+)?)?(?:(?:non[\s-]?ac|na|ac)\s+)?(?:wait\s*list|waiting\s+list)\b/gi,
        ''
      );
      const fields = extractOccupantFieldsFromText(cleanedForWaitlist, false);
      if (fields.name) {
        const prefZone: ZoneType | 'ANY' = /\bnon[\s-]?ac\b|\bna\b/i.test(lower)
          ? 'NON_AC'
          : /\bac\b/i.test(lower)
          ? 'AC'
          : 'ANY';
        const gender = fields.gender ?? inferGenderFromName(fields.name) ?? 'male';
        const list = addWaitlistEntry({
          name: fields.name,
          gender,
          phone: fields.phone || '+91 9800000000',
          preferredZone: prefZone,
          preferredShift: fields.shift || 'Full Day',
          examTarget: fields.examTarget || 'Competitive Exams',
          notes: fields.notes
        });
        return {
          handled: true,
          reply: `📝 Added **${fields.name}** (${gender}, ${prefZone} Zone, ${fields.shift || 'Full Day'}) to Waiting List #${list.length}!`,
          pendingSeatAction: null
        };
      }
    }

    const list = getWaitlist();
    if (list.length === 0) {
      return {
        handled: true,
        reply: '📝 Waiting List is empty right now. Add someone like: `Add Ramesh Kumar 9876543210 male to AC waitlist`.',
        pendingSeatAction: null
      };
    }
    const formatted = list
      .map((w, idx) => `${idx + 1}. **${w.name}** (${w.gender}) — ${w.preferredZone} • ${w.preferredShift} • ${w.phone}`)
      .join('\n');
    return {
      handled: true,
      reply: `📝 **Study Hall Waiting List (${list.length})**\n${formatted}\n\nSay \`Assign waitlist #1\` to seat the next student automatically.`,
      pendingSeatAction: null
    };
  }

  // 0a. Undo last seat change
  if (/\b(?:undo|revert)\b[\s\w]*(?:seat|change|last|import|update)?/i.test(lower)) {
    try {
      const restored = await undoLastSeatChange();
      return {
        handled: true,
        reply: `↩️ Reverted the last seating change cleanly across all ${restored.length} seats!`,
        seats: restored,
        pendingSeatAction: null
      };
    } catch (err: any) {
      return {
        handled: true,
        reply: `⚠️ ${err?.message || 'No previous seat change available to undo yet.'}`,
        pendingSeatAction: null
      };
    }
  }

  const seats = await fetchSeats();

  // 0a-1. Reset all seating to blank ("reset seating to blank", "clear all seats", "make all chairs empty")
  if (
    /\b(?:reset|clear|empty|blank|vacate)\b[\s\S]*\b(?:all\s+)?(?:seating|seats|chairs)\b/i.test(lower) &&
    (/\b(?:all|blank|empty|clear|reset)\b/i.test(lower)) &&
    !/\b(?:seat|chair|cabin)\s*(?:no|number|#)?\s*\d+\b/i.test(lower) &&
    !/\bdemo\b/i.test(lower)
  ) {
    const cleared = await clearAllSeats();
    return {
      handled: true,
      reply: `🧹 Reset all **${cleared.length} chairs** to blank (Empty). You can upload a fresh Excel sheet or click **Undo** anytime to restore.`,
      seats: cleared,
      pendingSeatAction: null
    };
  }

  // 0a-2. Increase / Add Chairs or Seats ("increase the chairs", "add 10 non-ac chairs", "set AC chairs to 65")
  const wantsChairIncrease =
    /\b(?:increase|expand|extend|grow|raise|add\s+more|add\s+\d+|more)\b[\s\S]*\b(?:chairs?|seats?|cabins?|capacity)\b/i.test(lower) ||
    /\b(?:set|make)\b[\s\S]*\b(?:chairs?|seats?|cabins?|capacity)\b[\s\S]*\bto\s+\d+\b/i.test(lower) ||
    /\b(?:chairs?|seats?|cabins?)\b[\s\S]*\b(?:not\s+sufficient|insufficient|not\s+enough|short|full|increase)\b/i.test(lower);
  const targetsSingleSpecificSeat = /\b(?:seat|chair|cabin)\s*(?:no|number|#)?\s*\d+\b/i.test(lower);

  if (wantsChairIncrease && !targetsSingleSpecificSeat && !/\b(?:revenue|occupancy|price|fee|fees)\b/i.test(lower)) {
    const zone: ZoneType | 'BOTH' = /\bnon[\s-]?ac\b|\bna\b/i.test(lower)
      ? 'NON_AC'
      : /\bac\b/i.test(lower)
      ? 'AC'
      : 'BOTH';

    const curAc = seats.filter((s) => s.zone === 'AC').length;
    const curNonAc = seats.filter((s) => s.zone === 'NON_AC').length;
    const curScopeTotal = zone === 'AC' ? curAc : zone === 'NON_AC' ? curNonAc : seats.length;

    const toMatch = /\b(?:to|till|upto|up\s+to)\s+(\d{1,3})\b/i.exec(lower);
    const byMatch =
      /\b(?:by|add|plus|\+)\s+(\d{1,3})\b/i.exec(lower) ||
      /\b(\d{1,3})\s+(?:more\s+|extra\s+|new\s+)?(?:(?:non[\s-]?ac|na|ac)\s+)?(?:chairs?|seats?|cabins?)\b/i.exec(lower);

    let addCount = 0;
    if (toMatch) {
      const targetTotal = Number.parseInt(toMatch[1], 10);
      if (targetTotal <= curScopeTotal) {
        const label = zone === 'AC' ? 'AC Zone' : zone === 'NON_AC' ? 'Non-AC Zone' : 'Study Hall';
        return {
          handled: true,
          reply: `🪑 **${label}** already has **${curScopeTotal} chairs** (AC: ${curAc}, Non-AC: ${curNonAc}). To add more, say e.g. \`Add 10 chairs\` or \`Increase ${zone === 'NON_AC' ? 'Non-AC' : 'AC'} chairs to ${curScopeTotal + 10}\`.`,
          pendingSeatAction: null
        };
      }
      addCount = targetTotal - curScopeTotal;
    } else if (byMatch) {
      addCount = Number.parseInt(byMatch[1], 10);
    } else {
      addCount = zone === 'BOTH' ? 10 : 5;
    }

    if (addCount > 0) {
      const res = await addChairs(zone, addCount);
      const nextSummary = getSeatSummary(res.seats);
      const nextAc = nextSummary.halls.find((h) => h.zone === 'AC')?.total ?? 0;
      const nextNonAc = nextSummary.halls.find((h) => h.zone === 'NON_AC')?.total ?? 0;
      const parts: string[] = [];
      if (res.addedAc > 0) parts.push(`+${res.addedAc} AC`);
      if (res.addedNonAc > 0) parts.push(`+${res.addedNonAc} Non-AC`);

      return {
        handled: true,
        reply:
          `🪑 Increased seating capacity by **${res.addedAc + res.addedNonAc} chairs** (${parts.join(', ')})!\n` +
          `• Total Chairs Now: **${nextSummary.total}** (AC: ${nextAc} • Non-AC: ${nextNonAc})\n` +
          `• Empty Chairs Available: **${nextSummary.empty}**`,
        seats: res.seats,
        pendingSeatAction: null
      };
    }
  }

  // 0b. Export seating sheet to Excel
  if (/\b(?:export|download)\b[\s\S]*\b(?:seat|seating|excel|xlsx|roster|sheet)\b/i.test(lower)) {
    const fileName = exportSeatsToXlsx(seats);
    return {
      handled: true,
      reply: `📥 Downloaded **${fileName}** with all ${seats.length} AC & Non-AC seats, student details, fee statuses, and shared 2nd-shift records!`,
      pendingSeatAction: null
    };
  }

  // 0c. Analytics: Expiring / Overdue Fees & Total Revenue
  if (/\b(?:expir\w*|overdue|due\s+(?:soon|this\s+week))\b/i.test(lower) && !/\b(?:update|change|set|mark|put|assign)\b/i.test(lower)) {
    const flagged = seats.filter((s) => {
      if (s.status !== 'OCCUPIED' || !s.occupant) return false;
      const st = getSeatExpiryStatus(s.occupant);
      return st === 'OVERDUE' || st === 'EXPIRING_SOON';
    });
    if (flagged.length === 0) {
      return {
        handled: true,
        reply: '✅ Great news — zero students have overdue or expiring-within-3-days fees right now!',
        pendingSeatAction: null
      };
    }
    const listText = flagged
      .slice(0, 15)
      .map((s) => {
        const st = getSeatExpiryStatus(s.occupant);
        return `• **${s.seatCode}** (${s.occupant?.name}) — ₹${s.occupant?.monthlyFee} (${st === 'OVERDUE' ? 'Overdue' : 'Expiring'}) • ${s.occupant?.validUntil}`;
      })
      .join('\n');
    return {
      handled: true,
      reply:
        `⏰ **${flagged.length} students** need fee renewal / follow-up:\n${listText}` +
        (flagged.length > 15 ? `\n... (+${flagged.length - 15} more in Seating Map -> Expiring/Pending filter)` : ''),
      pendingSeatAction: null
    };
  }

  if (/\b(?:calculate|total|show)\b[\s\S]*\b(?:revenue|pending\s+fees?|collection)\b/i.test(lower)) {
    const occupied = seats.filter((s) => s.status === 'OCCUPIED' && s.occupant);
    const paidSum = occupied
      .filter((s) => s.occupant?.feeStatus === 'PAID')
      .reduce((sum, s) => sum + (s.occupant?.monthlyFee || 0), 0);
    const pendingSum = occupied
      .filter((s) => s.occupant?.feeStatus === 'PENDING')
      .reduce((sum, s) => sum + (s.occupant?.monthlyFee || 0), 0);
    const sharedBonus = occupied.reduce(
      (sum, s) => sum + (s.secondaryOccupant?.monthlyFee || 0),
      0
    );
    return {
      handled: true,
      reply:
        `📊 **Live Monthly Revenue Snapshot (${occupied.length}/${seats.length} Seats Occupied)**\n` +
        `• Paid Primary Fees: **₹${paidSum.toLocaleString()}**\n` +
        `• Pending / Overdue Fees: **₹${pendingSum.toLocaleString()}** (${occupied.filter((s) => s.occupant?.feeStatus === 'PENDING').length} students)\n` +
        (sharedBonus > 0 ? `• Shared 2nd-Shift Fees: **₹${sharedBonus.toLocaleString()}**\n` : '') +
        `• Projected Monthly Total: **₹${(paidSum + pendingSum + sharedBonus).toLocaleString()}**`,
      pendingSeatAction: null
    };
  }

  // 0d. Quick WhatsApp Fee Reminder or Receipt for a specific seat
  if (/\b(?:whatsapp|send\s+reminder|fee\s+reminder|receipt)\b/i.test(lower)) {
    const specific = resolveSeatFromText(trimmed, seats);
    if (specific && specific.status === 'OCCUPIED' && specific.occupant) {
      const isReceipt = /\breceipt\b/i.test(lower);
      const msgText = isReceipt
        ? buildWhatsAppAdmissionReceiptText(specific)
        : buildWhatsAppFeeReminderText(specific);
      api.openWhatsAppToPhone(specific.occupant.phone, msgText);
      return {
        handled: true,
        reply: `💬 Opened WhatsApp ${isReceipt ? 'Receipt' : 'Fee Reminder'} for **${specific.occupant.name}** (${specific.seatCode} • ${specific.occupant.phone}):\n\n${msgText}`,
        pendingSeatAction: null
      };
    }
  }

  // 0e. Batch fee status update across multiple seats ("mark seats AC-10 and AC-12 paid")
  if (/\b(?:mark|set|update)\b/i.test(lower) && /\b(?:paid|pending|unpaid)\b/i.test(lower)) {
    const codeTokens = trimmed.match(/\b(?:ac|non[\s-]?ac|na)[\s-]?\d{1,2}\b/gi) || [];
    if (codeTokens.length >= 2) {
      const targetStatus: 'PAID' | 'PENDING' = /\b(?:pending|unpaid)\b/i.test(lower) ? 'PENDING' : 'PAID';
      const batchRows: Array<Record<string, unknown>> = [];
      const updatedCodes: string[] = [];
      for (const token of codeTokens) {
        const s = resolveSeatFromText(token, seats);
        if (s && s.status === 'OCCUPIED' && s.occupant && !updatedCodes.includes(s.seatCode)) {
          updatedCodes.push(s.seatCode);
          batchRows.push({
            seatNumber: s.seatNumber,
            seatCode: s.seatCode,
            ...s.occupant,
            feeStatus: targetStatus
          });
        }
      }
      if (batchRows.length > 0) {
        const res = await bulkImportSeats(batchRows as any, false);
        return {
          handled: true,
          reply: `✅ Marked **${updatedCodes.length} seats** (${updatedCodes.join(', ')}) as **${targetStatus}**.`,
          seats: res.seats,
          pendingSeatAction: null
        };
      }
    }
  }

  // 1. Live Hall / Filter Queries
  if (/\b(?:who\s+is|show|check|find|details?\s+(?:of|for)|info\s+(?:of|about))\b/i.test(lower) && !/\b(update|change|rename|assign|vacate|empty\s+seat\s+\d+|remove|move|swap)\b/i.test(lower)) {
    const specificSeat = resolveSeatFromText(trimmed, seats);
    if (specificSeat) {
      return {
        handled: true,
        reply: formatSeatDetailsText(specificSeat),
        pendingSeatAction: null
      };
    }

    if (/\bempty|vacant|available|free\b/i.test(lower)) {
      const wantAc = /\bac\b/i.test(lower) && !/\bnon[\s-]?ac\b/i.test(lower);
      const wantNonAc = /\bnon[\s-]?ac\b|\bna\b/i.test(lower);
      const emptyList = seats.filter((s) => s.status === 'EMPTY' && (!wantAc || s.zone === 'AC') && (!wantNonAc || s.zone === 'NON_AC'));
      const scopeLabel = wantAc ? 'AC Zone' : wantNonAc ? 'Non-AC Zone' : 'Study Hall';
      const preview = emptyList.slice(0, 15).map((s) => s.seatCode).join(', ');
      return {
        handled: true,
        reply:
          emptyList.length === 0
            ? `All seats in **${scopeLabel}** are currently occupied (0 empty).`
            : `🪑 There are **${emptyList.length} empty seats** in **${scopeLabel}**:\n• ${preview}${emptyList.length > 15 ? ` ... (+${emptyList.length - 15} more)` : ''}`,
        pendingSeatAction: null
      };
    }

    if (/\bpending|due|unpaid\b/i.test(lower)) {
      const pending = seats.filter((s) => s.status === 'OCCUPIED' && s.occupant?.feeStatus === 'PENDING');
      const preview = pending
        .slice(0, 12)
        .map((s) => `${s.seatCode}: ${s.occupant?.name} (₹${s.occupant?.monthlyFee})`)
        .join('\n• ');
      return {
        handled: true,
        reply:
          pending.length === 0
            ? '✅ All occupied seats have fees marked **PAID**.'
            : `💰 **${pending.length} seats** currently have **PENDING** fees:\n• ${preview}${pending.length > 12 ? `\n... (+${pending.length - 12} more)` : ''}`,
        pendingSeatAction: null
      };
    }
  }

  // 2. Move / Swap two seats
  const twoSeatMatch = /\b(swap|move|shift|transfer)\b[\s\S]*?\b(?:from\s+)?((?:ac|non[\s-]?ac|na)[\s-]?\d{1,2}|(?:seat(?:\s+(?:no|number|#))?\s*\d{1,3}(?:\s*(?:in|of)?\s*(?:non[\s-]?ac|na|ac))?))\s+(?:to|and|with)\s+((?:ac|non[\s-]?ac|na)[\s-]?\d{1,2}|(?:seat(?:\s+(?:no|number|#))?\s*\d{1,3}(?:\s*(?:in|of)?\s*(?:non[\s-]?ac|na|ac))?))/i.exec(trimmed);
  if (twoSeatMatch) {
    const verb = twoSeatMatch[1].toLowerCase();
    const fromSeat = resolveSeatFromText(twoSeatMatch[2], seats);
    const toSeat = resolveSeatFromText(twoSeatMatch[3], seats);
    if (fromSeat && toSeat && fromSeat.seatNumber !== toSeat.seatNumber) {
      if (fromSeat.status === 'EMPTY' || !fromSeat.occupant) {
        return {
          handled: true,
          reply: `Seat **${fromSeat.seatCode}** is currently empty, so there is no student to ${verb}.`,
          pendingSeatAction: null
        };
      }
      const fromOccupant = { ...fromSeat.occupant };
      if (verb === 'swap' || toSeat.status === 'OCCUPIED') {
        const toOccupant = toSeat.occupant ? { ...toSeat.occupant } : null;
        await assignSeat(toSeat.seatNumber, fromOccupant);
        const latestSeats = toOccupant
          ? await assignSeat(fromSeat.seatNumber, toOccupant)
          : await vacateSeat(fromSeat.seatNumber);
        return {
          handled: true,
          reply: toOccupant
            ? `🔄 Swapped **${fromOccupant.name}** (${fromSeat.seatCode}) with **${toOccupant.name}** (${toSeat.seatCode}).`
            : `➡️ Moved **${fromOccupant.name}** from **${fromSeat.seatCode}** to **${toSeat.seatCode}**.`,
          seats: latestSeats,
          seatActionCard: buildCardSummary(toOccupant ? 'SWAPPED' : 'MOVED', toSeat, fromOccupant, fromSeat.seatCode),
          pendingSeatAction: null
        };
      }
      await assignSeat(toSeat.seatNumber, fromOccupant);
      const latestSeats = await vacateSeat(fromSeat.seatNumber);
      return {
        handled: true,
        reply: `➡️ Moved **${fromOccupant.name}** from **${fromSeat.seatCode}** to **${toSeat.seatCode}**.`,
        seats: latestSeats,
        seatActionCard: buildCardSummary('MOVED', toSeat, fromOccupant, fromSeat.seatCode),
        pendingSeatAction: null
      };
    }
  }

  // 3. Single target seat operations (Vacate / Update / Rename / Assign)
  const targetSeat = resolveSeatFromText(trimmed, seats);
  if (!targetSeat) {
    return { handled: false, reply: '' };
  }

  const isVacateCommand = /\b(?:vacate|remove\s+(?:student|person|occupant|from)|clear\s+seat|mark\s+(?:as\s+)?empty|left\s+(?:study\s+hall|seat)|make\s+empty)\b/i.test(lower);
  if (isVacateCommand) {
    const oldName = targetSeat.occupant?.name;
    const latestSeats = await vacateSeat(targetSeat.seatNumber);
    return {
      handled: true,
      reply: oldName
        ? `🪑 Vacated seat **${targetSeat.seatCode}** (${targetSeat.hall}). Removed **${oldName}** — chair is now White (Empty).`
        : `🪑 Seat **${targetSeat.seatCode}** (${targetSeat.hall}) is now **EMPTY**.`,
      seats: latestSeats,
      seatActionCard: buildCardSummary('VACATED', targetSeat),
      pendingSeatAction: null
    };
  }

  const isEditOrAssignVerb = /\b(?:update|change|rename|edit|modify|set|assign|put|add|allocate|replace|mark)\b/i.test(lower);
  const fields = extractOccupantFieldsFromText(trimmed, false);
  const hasAnyField = Object.values(fields).some((v) => v !== undefined);

  if (hasAnyField) {
    const merged = buildMergedOccupant(targetSeat, fields);
    const latestSeats = await assignSeat(targetSeat.seatNumber, merged);
    const wasEmpty = targetSeat.status === 'EMPTY';
    const previousName = targetSeat.occupant?.name;
    const renameNote =
      !wasEmpty && previousName && fields.name && previousName.toLowerCase() !== merged.name.toLowerCase()
        ? ` (replaced ${previousName})`
        : '';

    return {
      handled: true,
      reply:
        `✅ ${wasEmpty ? 'Assigned' : 'Updated'} seat **${targetSeat.seatCode}** (${targetSeat.hall}) to **${merged.name}**${renameNote}!\n` +
        `• Gender: ${merged.gender === 'female' ? 'Female (Light Purple chair)' : 'Male (Light Blue chair)'}\n` +
        `• Shift: ${merged.shift} • Fee: ₹${merged.monthlyFee.toLocaleString()} (${merged.feeStatus}) • Phone: ${merged.phone}`,
      seats: latestSeats,
      seatActionCard: buildCardSummary(wasEmpty ? 'ASSIGNED' : 'UPDATED', targetSeat, merged),
      pendingSeatAction: null
    };
  }

  if (isEditOrAssignVerb) {
    const nextPending: PendingSeatAction = {
      seatNumber: targetSeat.seatNumber,
      seatCode: targetSeat.seatCode,
      zone: targetSeat.zone,
      intent: targetSeat.status === 'OCCUPIED' ? 'UPDATE' : 'ASSIGN'
    };
    const currentText = formatSeatDetailsText(targetSeat);
    return {
      handled: true,
      reply:
        `${currentText}\n\n` +
        `✏️ Tell me the new details for **${targetSeat.seatCode}** — you can just type the student's name (e.g., **"Priya Sharma, female, phone 9876543210, paid"**) and I will update the seating right away.`,
      pendingSeatAction: nextPending
    };
  }

  return { handled: false, reply: '' };
}

export async function executeStructuredSeatToolAction(
  payload: StructuredSeatToolPayload
): Promise<SeatAgentExecutionResult> {
  const seats = await fetchSeats();
  const actionType = (payload.type || 'UPDATE').toUpperCase();

  if (actionType === 'ADD_CHAIRS' || actionType === 'INCREASE_CHAIRS') {
    const zone = payload.zone || 'BOTH';
    const count = Math.max(1, Math.min(200, Math.round(payload.count || 10)));
    const res = await addChairs(zone, count);
    const nextSummary = getSeatSummary(res.seats);
    return {
      handled: true,
      reply: `🪑 Increased seating capacity by **${res.addedAc + res.addedNonAc} chairs** (now ${nextSummary.total} total seats).`,
      seats: res.seats
    };
  }

  if (actionType === 'VACATE') {
    const target = resolveSeatRefValue(payload.seat, seats);
    if (!target) {
      return { handled: false, reply: '' };
    }
    const oldName = target.occupant?.name;
    const updatedSeats = await vacateSeat(target.seatNumber);
    return {
      handled: true,
      reply: `🪑 Vacated seat **${target.seatCode}**${oldName ? ` (${oldName})` : ''}.`,
      seats: updatedSeats,
      seatActionCard: buildCardSummary('VACATED', target)
    };
  }

  if (actionType === 'MOVE' || actionType === 'SWAP') {
    const fromSeat = resolveSeatRefValue(payload.seat, seats);
    let toSeat = resolveSeatRefValue(payload.toSeat, seats);
    if (!toSeat && payload.toZone) {
      toSeat = seats.find((s) => s.status === 'EMPTY' && s.zone === payload.toZone) ?? null;
    }
    if (!fromSeat || !toSeat || fromSeat.status === 'EMPTY' || !fromSeat.occupant) {
      return { handled: false, reply: '' };
    }
    const fromOcc = { ...fromSeat.occupant };
    const toOcc = toSeat.occupant ? { ...toSeat.occupant } : null;
    await assignSeat(toSeat.seatNumber, fromOcc);
    const updatedSeats = toOcc
      ? await assignSeat(fromSeat.seatNumber, toOcc)
      : await vacateSeat(fromSeat.seatNumber);
    return {
      handled: true,
      reply: toOcc
        ? `🔄 Swapped **${fromOcc.name}** (${fromSeat.seatCode}) and **${toOcc.name}** (${toSeat.seatCode}).`
        : `➡️ Moved **${fromOcc.name}** from **${fromSeat.seatCode}** to **${toSeat.seatCode}**.`,
      seats: updatedSeats,
      seatActionCard: buildCardSummary(toOcc ? 'SWAPPED' : 'MOVED', toSeat, fromOcc, fromSeat.seatCode)
    };
  }

  const target = resolveSeatRefValue(payload.seat, seats);
  if (!target) {
    return { handled: false, reply: '' };
  }
  const merged = buildMergedOccupant(target, {
    name: payload.name,
    gender: payload.gender,
    phone: payload.phone,
    shift: payload.shift,
    monthlyFee: payload.monthlyFee,
    feeStatus: payload.feeStatus,
    lockerNumber: payload.lockerNumber,
    examTarget: payload.examTarget,
    notes: payload.notes
  });
  const wasEmpty = target.status === 'EMPTY';
  const updatedSeats = await assignSeat(target.seatNumber, merged);
  return {
    handled: true,
    reply: `✅ ${wasEmpty ? 'Assigned' : 'Updated'} seat **${target.seatCode}** to **${merged.name}**.`,
    seats: updatedSeats,
    seatActionCard: buildCardSummary(wasEmpty ? 'ASSIGNED' : 'UPDATED', target, merged)
  };
}
