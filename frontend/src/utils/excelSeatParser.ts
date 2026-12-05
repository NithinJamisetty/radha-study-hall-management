import { Gender, ShiftType, ZoneType } from '../services/seatService.ts';

export interface ParsedSeatRow {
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

export interface ParsedSeatSheetResult {
  rows: ParsedSeatRow[];
  sourceName: string;
  sheetName?: string;
  detectedColumns: string[];
  warnings: string[];
}

type CanonicalField =
  | 'seatNumber'
  | 'seatCode'
  | 'zone'
  | 'name'
  | 'gender'
  | 'phone'
  | 'shift'
  | 'monthlyFee'
  | 'feeStatus'
  | 'status'
  | 'lockerNumber'
  | 'admissionDate'
  | 'validUntil'
  | 'examTarget'
  | 'notes';

const FIELD_LABELS: Record<CanonicalField, string> = {
  seatNumber: 'Seat No',
  seatCode: 'Seat Code',
  zone: 'Zone',
  name: 'Student Name',
  gender: 'Gender',
  phone: 'Phone',
  shift: 'Shift',
  monthlyFee: 'Monthly Fee',
  feeStatus: 'Fee Status',
  status: 'Status',
  lockerNumber: 'Locker',
  admissionDate: 'Joined Date',
  validUntil: 'Valid Until',
  examTarget: 'Exam Target',
  notes: 'Notes',
};

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function readUint16LE(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}

function readUint32LE(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

function findEndOfCentralDirectory(bytes: Uint8Array, view: DataView): number {
  const minOffset = Math.max(0, bytes.length - 65558);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      return i;
    }
  }
  return -1;
}

function parseZipEntries(buffer: ArrayBuffer): { bytes: Uint8Array; view: DataView; entries: Map<string, ZipEntry> } {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const eocdOffset = findEndOfCentralDirectory(bytes, view);
  if (eocdOffset < 0) {
    throw new Error('Invalid .xlsx file: missing ZIP central directory.');
  }

  const totalEntries = readUint16LE(view, eocdOffset + 10);
  const cdOffset = readUint32LE(view, eocdOffset + 16);
  const decoder = new TextDecoder('utf-8');
  const entries = new Map<string, ZipEntry>();

  let cursor = cdOffset;
  for (let i = 0; i < totalEntries && cursor + 46 <= bytes.length; i++) {
    if (readUint32LE(view, cursor) !== 0x02014b50) break;
    const method = readUint16LE(view, cursor + 10);
    const compressedSize = readUint32LE(view, cursor + 20);
    const uncompressedSize = readUint32LE(view, cursor + 24);
    const nameLen = readUint16LE(view, cursor + 28);
    const extraLen = readUint16LE(view, cursor + 30);
    const commentLen = readUint16LE(view, cursor + 32);
    const localHeaderOffset = readUint32LE(view, cursor + 42);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));

    entries.set(name, {
      name,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return { bytes, view, entries };
}

async function extractZipText(
  zip: { bytes: Uint8Array; view: DataView; entries: Map<string, ZipEntry> },
  entryName: string
): Promise<string | null> {
  const entry = zip.entries.get(entryName);
  if (!entry) return null;

  const { bytes, view } = zip;
  const off = entry.localHeaderOffset;
  if (off + 30 > bytes.length || readUint32LE(view, off) !== 0x04034b50) {
    throw new Error(`Corrupt ZIP entry for ${entryName}`);
  }
  const nameLen = readUint16LE(view, off + 26);
  const extraLen = readUint16LE(view, off + 28);
  const dataStart = off + 30 + nameLen + extraLen;
  const compressed = bytes.subarray(dataStart, dataStart + entry.compressedSize);

  const decoder = new TextDecoder('utf-8');
  if (entry.method === 0) {
    return decoder.decode(compressed);
  }
  if (entry.method === 8) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser lacks native Deflate decompression. Save the file as .csv or connect the local backend.');
    }
    const ds = new DecompressionStream('deflate-raw');
    const copy = new Uint8Array(compressed.byteLength);
    copy.set(compressed);
    const stream = new Blob([copy]).stream().pipeThrough(ds);
    const decompressedBuf = await new Response(stream).arrayBuffer();
    return decoder.decode(decompressedBuf);
  }
  throw new Error(`Unsupported ZIP compression method (${entry.method}) in ${entryName}.`);
}

function columnLettersToIndex(ref: string): number {
  const letters = ref.replace(/[^A-Za-z]/g, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

function parseSharedStrings(xmlText: string | null): string[] {
  if (!xmlText) return [];
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const siNodes = Array.from(doc.getElementsByTagName('si'));
  return siNodes.map((si) => {
    const tNodes = Array.from(si.getElementsByTagName('t'));
    return tNodes.map((t) => t.textContent ?? '').join('');
  });
}

function findBestSheetPath(workbookXml: string | null, relsXml: string | null, entryNames: string[]): { path: string; sheetName: string } {
  const parser = new DOMParser();
  const relMap = new Map<string, string>();

  if (relsXml) {
    const relDoc = parser.parseFromString(relsXml, 'application/xml');
    const rels = Array.from(relDoc.getElementsByTagName('Relationship'));
    for (const rel of rels) {
      const id = rel.getAttribute('Id') ?? '';
      const target = rel.getAttribute('Target') ?? '';
      if (id && target) {
        const stripped = target.replace(/^(\.\.\/)+/, '');
        const clean = stripped.startsWith('/') ? stripped.slice(1) : stripped.startsWith('xl/') ? stripped : `xl/${stripped}`;
        relMap.set(id, clean);
      }
    }
  }

  if (workbookXml) {
    const wbDoc = parser.parseFromString(workbookXml, 'application/xml');
    const sheets = Array.from(wbDoc.getElementsByTagName('sheet'));
    const candidates: { name: string; path: string }[] = [];
    for (const s of sheets) {
      const name = s.getAttribute('name') ?? 'Sheet1';
      const rId = s.getAttribute('r:id') ?? s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? '';
      const mapped = relMap.get(rId);
      if (mapped) {
        candidates.push({ name, path: mapped });
      }
    }
    const preferred = candidates.find((c) => /seat|student|roster|hall/i.test(c.name));
    if (preferred) return { path: preferred.path, sheetName: preferred.name };
    if (candidates.length > 0) return { path: candidates[0].path, sheetName: candidates[0].name };
  }

  const fallback = entryNames.find((n) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(n)) ?? 'xl/worksheets/sheet1.xml';
  return { path: fallback, sheetName: 'Sheet1' };
}

function formatExcelDateSerial(serial: number): string {
  const wholeDays = Math.floor(serial);
  if (wholeDays < 20000 || wholeDays > 80000) return String(serial);
  const utcMs = Date.UTC(1899, 11, 30) + wholeDays * 86400000;
  return new Date(utcMs).toISOString().slice(0, 10);
}

function normalizePhoneText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^\d+(\.\d+)?[eE][+-]?\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isFinite(num)) return String(Math.round(num));
  }
  if (/^\d{8,13}\.0+$/.test(trimmed)) {
    return trimmed.replace(/\.0+$/, '');
  }
  return trimmed;
}

async function extractXlsxTable(file: File): Promise<{ table: string[][]; sheetName: string }> {
  const buffer = await file.arrayBuffer();
  const zip = parseZipEntries(buffer);
  const [sharedXml, workbookXml, relsXml] = await Promise.all([
    extractZipText(zip, 'xl/sharedStrings.xml'),
    extractZipText(zip, 'xl/workbook.xml'),
    extractZipText(zip, 'xl/_rels/workbook.xml.rels'),
  ]);

  const sharedStrings = parseSharedStrings(sharedXml);
  const { path, sheetName } = findBestSheetPath(workbookXml, relsXml, Array.from(zip.entries.keys()));
  const sheetXml = await extractZipText(zip, path);
  if (!sheetXml) {
    throw new Error(`Worksheet '${path}' was not found inside '${file.name}'.`);
  }

  const doc = new DOMParser().parseFromString(sheetXml, 'application/xml');
  const rowNodes = Array.from(doc.getElementsByTagName('row'));
  const table: string[][] = [];

  for (const rowNode of rowNodes) {
    const cells = Array.from(rowNode.getElementsByTagName('c'));
    const rowValues: string[] = [];
    let anyNonEmpty = false;

    for (let idx = 0; idx < cells.length; idx++) {
      const cell = cells[idx];
      const ref = cell.getAttribute('r');
      const colIdx = ref ? columnLettersToIndex(ref) : idx;
      const cellType = cell.getAttribute('t') ?? '';

      let value = '';
      if (cellType === 'inlineStr') {
        const tNodes = Array.from(cell.getElementsByTagName('t'));
        value = tNodes.map((n) => n.textContent ?? '').join('');
      } else {
        const vNode = cell.getElementsByTagName('v')[0];
        const rawV = vNode?.textContent?.trim() ?? '';
        if (cellType === 's' && rawV !== '') {
          const ssIndex = Number.parseInt(rawV, 10);
          value = sharedStrings[ssIndex] ?? '';
        } else if (cellType === 'b') {
          value = rawV === '1' ? 'TRUE' : 'FALSE';
        } else {
          value = rawV;
        }
      }

      value = value.trim();
      if (value) anyNonEmpty = true;
      while (rowValues.length <= colIdx) rowValues.push('');
      rowValues[colIdx] = value;
    }

    if (anyNonEmpty) {
      table.push(rowValues);
    }
  }

  return { table, sheetName };
}

function detectDelimiter(text: string): string {
  let inQuotes = false;
  let tabs = 0;
  let semis = 0;
  let commas = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes) {
      if (ch === '\n' || ch === '\r') {
        if (tabs + semis + commas > 0) break;
      } else if (ch === '\t') tabs++;
      else if (ch === ';') semis++;
      else if (ch === ',') commas++;
    }
  }
  if (tabs > 0 && tabs >= commas) return '\t';
  if (semis > 0 && commas === 0) return ';';
  return ',';
}

function parseDelimitedTable(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  if (!clean.trim()) return [];
  const delimiter = detectDelimiter(clean);
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '"') {
      if (inQuotes && clean[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      row.push(cur.trim());
      cur = '';
    } else if ((ch === '\r' || ch === '\n') && !inQuotes) {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cur.trim());
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
      cur = '';
    } else if ((ch === '\r' || ch === '\n') && inQuotes) {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      cur += ' ';
    } else {
      cur += ch;
    }
  }

  row.push(cur.trim());
  if (row.some((c) => c.length > 0)) {
    rows.push(row);
  }
  return rows;
}

const MONTH_HEADER_NAMES = new Set([
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec'
]);

function detectHeaderMappingDetails(headers: string[]): {
  map: Map<number, CanonicalField>;
  monthFeeCols: number[];
} {
  const map = new Map<number, CanonicalField>();
  const usedFields = new Set<CanonicalField>();
  const monthFeeCols: number[] = [];

  headers.forEach((raw, idx) => {
    const norm = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!norm) return;

    if (MONTH_HEADER_NAMES.has(norm)) {
      monthFeeCols.push(idx);
      return;
    }

    let field: CanonicalField | null = null;
    if (norm.includes('seatcode') || norm === 'code' || norm === 'chair') field = 'seatCode';
    else if (
      norm.includes('seatno') ||
      norm.includes('seatnum') ||
      norm.includes('cabin') ||
      norm.includes('chairno') ||
      norm.includes('chairnum') ||
      norm === 'seat' ||
      norm === 'desk' ||
      norm === 'slot'
    ) field = 'seatNumber';
    else if (norm.includes('zone') || norm.includes('hall') || norm.includes('acnonac') || norm === 'ac') field = 'zone';
    else if (norm === 'name' || norm.includes('studentname') || norm.includes('fullname') || norm.includes('occupant') || norm === 'student') field = 'name';
    else if (norm.includes('gender') || norm === 'sex' || norm === 'mf') field = 'gender';
    else if (norm.includes('phone') || norm.includes('mobile') || norm.includes('contact') || norm.includes('whatsapp')) field = 'phone';
    else if (norm.includes('shift') || norm.includes('timing') || norm.includes('batch')) field = 'shift';
    else if (norm.includes('feestatus') || norm.includes('paymentstatus') || norm === 'paid' || norm === 'due') field = 'feeStatus';
    else if (norm === 'status' || norm.includes('seatstatus')) field = 'status';
    else if (norm.includes('fee') || norm.includes('amount') || norm.includes('rent') || norm.includes('charge')) field = 'monthlyFee';
    else if (norm.includes('locker')) field = 'lockerNumber';
    else if (norm.includes('admission') || norm.includes('joined') || norm.includes('startdate') || norm.includes('joining')) field = 'admissionDate';
    else if (norm.includes('valid') || norm.includes('expiry') || norm.includes('duedate') || norm.includes('renewal')) field = 'validUntil';
    else if (norm.includes('exam') || norm.includes('target') || norm.includes('course') || norm.includes('prep')) field = 'examTarget';
    else if (norm.includes('note') || norm.includes('remark') || norm.includes('comment')) field = 'notes';

    if (field && !usedFields.has(field)) {
      map.set(idx, field);
      usedFields.add(field);
    }
  });

  // Secondary fallback mappings for common register headers (Date/Time -> admissionDate, Qualification -> examTarget)
  headers.forEach((raw, idx) => {
    if (map.has(idx)) return;
    const norm = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!norm) return;
    if (!usedFields.has('admissionDate') && (norm === 'datetime' || norm === 'timestamp' || norm === 'date')) {
      map.set(idx, 'admissionDate');
      usedFields.add('admissionDate');
    } else if (!usedFields.has('examTarget') && (norm.includes('qualification') || norm.includes('degree') || norm.includes('education'))) {
      map.set(idx, 'examTarget');
      usedFields.add('examTarget');
    }
  });

  return { map, monthFeeCols };
}

function detectHeaderMapping(headers: string[]): Map<number, CanonicalField> {
  return detectHeaderMappingDetails(headers).map;
}

function normalizeZoneValue(raw: string): ZoneType | undefined {
  const lower = raw.toLowerCase().trim();
  if (!lower) return undefined;
  if (lower.includes('non') || lower.startsWith('na') || lower === 'no') return 'NON_AC';
  if (lower.includes('ac') || lower === 'yes') return 'AC';
  return undefined;
}

function cleanStudentName(raw: string): string {
  return raw
    .replace(/^(?:(?:mr|mrs|ms|miss|dr|prof|sri|smt|shri|kumari|mx)\.?\s+)+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function inferGenderFromHonorific(raw: string): Gender | undefined {
  const trimmed = raw.trim().toLowerCase();
  if (/^(?:mrs|ms|miss|smt|kumari)\.?\s+/.test(trimmed)) return 'female';
  if (/^(?:mr|sri|shri)\.?\s+/.test(trimmed)) return 'male';
  return undefined;
}

function normalizeGenderValue(raw: string): Gender {
  const lower = raw.toLowerCase().trim();
  if (lower.startsWith('f') || lower.includes('girl') || lower.includes('woman') || lower.includes('lady')) {
    return 'female';
  }
  return 'male';
}

function normalizeShiftValue(raw: string): ShiftType {
  const lower = raw.toLowerCase().trim();
  if (lower.includes('morn')) return 'Morning';
  if (lower.includes('after') || lower.includes('noon')) return 'Afternoon';
  if (lower.includes('even') || lower.includes('night')) return 'Evening';
  return 'Full Day';
}

function normalizeFeeStatusValue(raw: string): 'PAID' | 'PENDING' {
  const lower = raw.toLowerCase().trim();
  if (lower.includes('pend') || lower.includes('due') || lower.includes('unpaid') || lower === 'no') {
    return 'PENDING';
  }
  return 'PAID';
}

function normalizeDateString(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^\d{5}(\.\d+)?$/.test(trimmed)) {
    return formatExcelDateSerial(Number.parseFloat(trimmed));
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const isoPrefixMatch = /^(\d{4}-\d{2}-\d{2})(?:[T\s].*)?$/.exec(trimmed);
  if (isoPrefixMatch) return isoPrefixMatch[1];
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(trimmed);
  if (dmyMatch) {
    const first = Number.parseInt(dmyMatch[1], 10);
    const second = Number.parseInt(dmyMatch[2], 10);
    let year = Number.parseInt(dmyMatch[3], 10);
    if (year < 100) year += 2000;
    const day = first > 12 ? first : second > 12 ? second : first;
    const month = first > 12 ? second : second > 12 ? first : second;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  return trimmed;
}

function mapRawTableToSeatRows(table: string[][], sourceName: string, sheetName?: string): ParsedSeatSheetResult {
  if (table.length < 2) {
    return {
      rows: [],
      sourceName,
      sheetName,
      detectedColumns: [],
      warnings: ['No student data rows found below headers.'],
    };
  }

  let headerRowIdx = 0;
  let mapping = new Map<number, CanonicalField>();
  let monthFeeCols: number[] = [];
  for (let r = 0; r < Math.min(table.length, 15); r++) {
    const candidate = detectHeaderMappingDetails(table[r]);
    const fields = new Set(candidate.map.values());
    if (fields.has('name') || fields.has('seatCode') || fields.has('seatNumber')) {
      headerRowIdx = r;
      mapping = candidate.map;
      monthFeeCols = candidate.monthFeeCols;
      break;
    }
  }

  if (mapping.size === 0) {
    const fallback = detectHeaderMappingDetails(table[0]);
    mapping = fallback.map;
    monthFeeCols = fallback.monthFeeCols;
  }

  const detectedColumns = Array.from(mapping.values()).map((f) => FIELD_LABELS[f]);
  const warnings: string[] = [];

  if (mapping.size === 0) {
    warnings.push('Could not recognize standard column headers (try Seat Code / Student Name / Gender / Phone / Shift).');
    return { rows: [], sourceName, sheetName, detectedColumns, warnings };
  }

  const rows: ParsedSeatRow[] = [];
  for (let r = headerRowIdx + 1; r < table.length; r++) {
    const cells = table[r];
    const record: Partial<Record<CanonicalField, string>> = {};
    let hasValue = false;

    mapping.forEach((field, colIdx) => {
      const val = (cells[colIdx] ?? '').trim();
      if (val) {
        record[field] = val;
        hasValue = true;
      }
    });

    if (!hasValue) continue;

    const rawSeatRef = record.seatCode || record.seatNumber || '';
    const parsedRow: ParsedSeatRow = {};

    if (record.seatCode) {
      parsedRow.seatCode = record.seatCode.trim();
    }
    if (record.seatNumber) {
      const numericMatch = /^\d+$/.exec(record.seatNumber.replace(/\.0+$/, '').trim());
      if (numericMatch) {
        parsedRow.seatNumber = Number.parseInt(numericMatch[0], 10);
      } else if (!parsedRow.seatCode) {
        parsedRow.seatCode = record.seatNumber.trim();
      }
    }

    if (record.zone) {
      parsedRow.zone = normalizeZoneValue(record.zone);
    }

    const rawStatus = (record.status ?? '').trim().toUpperCase();
    const rawName = (record.name ?? '').trim();
    const normName = rawName.toLowerCase().replace(/[^a-z]/g, '');
    if (
      (MONTH_HEADER_NAMES.has(normName) || /^(total|subtotal|grandtotal)$/.test(normName)) &&
      !rawSeatRef &&
      !record.phone
    ) {
      continue;
    }
    const isVacant =
      rawStatus === 'EMPTY' ||
      rawStatus === 'VACANT' ||
      rawStatus === 'AVAILABLE' ||
      /^(empty|vacant|available|none|free|-)$/i.test(rawName);

    if (isVacant) {
      parsedRow.status = 'EMPTY';
      parsedRow.vacate = true;
    } else {
      parsedRow.status = 'OCCUPIED';
      if (rawName) {
        const cleanedName = cleanStudentName(rawName);
        parsedRow.name = cleanedName || rawName;
      }
      if (record.gender) {
        parsedRow.gender = normalizeGenderValue(record.gender);
      } else if (rawName) {
        const inferredGender = inferGenderFromHonorific(rawName);
        if (inferredGender) parsedRow.gender = inferredGender;
      }
      if (record.phone) parsedRow.phone = normalizePhoneText(record.phone);
      if (record.shift) parsedRow.shift = normalizeShiftValue(record.shift);
      if (record.monthlyFee) {
        const feeNum = Number.parseFloat(record.monthlyFee.replace(/[^0-9.]/g, ''));
        if (Number.isFinite(feeNum) && feeNum > 0) {
          parsedRow.monthlyFee = Math.round(feeNum);
        }
      }
      if (!parsedRow.monthlyFee && monthFeeCols.length > 0) {
        for (let m = monthFeeCols.length - 1; m >= 0; m--) {
          const cellVal = (cells[monthFeeCols[m]] ?? '').trim();
          if (!cellVal) continue;
          const feeNum = Number.parseFloat(cellVal.replace(/[^0-9.]/g, ''));
          if (Number.isFinite(feeNum) && feeNum > 0 && feeNum <= 50000) {
            parsedRow.monthlyFee = Math.round(feeNum);
            break;
          }
        }
      }
      if (record.feeStatus) parsedRow.feeStatus = normalizeFeeStatusValue(record.feeStatus);
      if (record.lockerNumber) {
        parsedRow.lockerNumber = record.lockerNumber.replace(/\.0+$/, '').trim();
      }
      if (record.admissionDate) parsedRow.admissionDate = normalizeDateString(record.admissionDate);
      if (record.validUntil) parsedRow.validUntil = normalizeDateString(record.validUntil);
      if (record.examTarget) parsedRow.examTarget = record.examTarget;
      if (record.notes) parsedRow.notes = record.notes;
    }

    if (!parsedRow.name && !parsedRow.vacate && !rawSeatRef) {
      continue;
    }

    rows.push(parsedRow);
  }

  return {
    rows,
    sourceName,
    sheetName,
    detectedColumns,
    warnings,
  };
}

export async function parseSeatSpreadsheetFile(file: File): Promise<ParsedSeatSheetResult> {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xlsm')) {
    const { table, sheetName } = await extractXlsxTable(file);
    return mapRawTableToSeatRows(table, file.name, sheetName);
  }
  if (lowerName.endsWith('.csv') || lowerName.endsWith('.tsv') || lowerName.endsWith('.txt')) {
    const text = await file.text();
    const table = parseDelimitedTable(text);
    return mapRawTableToSeatRows(table, file.name);
  }
  if (lowerName.endsWith('.xls')) {
    throw new Error('Legacy binary .xls files require saving as .xlsx or .csv (or running with the local Spring Boot backend).');
  }
  throw new Error(`Unsupported file '${file.name}'. Please upload .xlsx or .csv.`);
}

export function parseSeatSpreadsheetText(text: string, sourceName = 'Pasted Excel Sheet'): ParsedSeatSheetResult {
  const table = parseDelimitedTable(text);
  return mapRawTableToSeatRows(table, sourceName);
}

export function looksLikeSpreadsheetText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const table = parseDelimitedTable(trimmed);
  if (table.length < 2) return false;
  for (let r = 0; r < Math.min(table.length, 6); r++) {
    if (table[r].length < 3) continue;
    const mapping = detectHeaderMapping(table[r]);
    const fields = new Set(mapping.values());
    if (mapping.size >= 2 && (fields.has('name') || fields.has('seatCode') || fields.has('seatNumber'))) {
      return true;
    }
  }
  return false;
}

export function buildSampleSeatingCsv(): string {
  return [
    'Seat Code,Student Name,Gender,Phone,Zone,Shift,Monthly Fee,Fee Status,Locker,Joined Date,Valid Until,Exam Target,Notes',
    'AC-01,Aarav Sharma,Male,+91 9876543210,AC,Full Day,2200,PAID,L-001,2026-11-01,2026-12-31,UPSC CSE,Morning punch punctual',
    'AC-02,Ananya Reddy,Female,+91 9876543211,AC,Full Day,2200,PAID,L-002,2026-11-05,2026-12-31,NEET PG,Quiet corner desk',
    'AC-05,Diya Nair,Female,+91 9876543212,AC,Morning,1400,PENDING,,2026-11-10,2026-12-10,CA Final,Fee renewal reminder sent',
    'AC-12,Karthik Verma,Male,+91 9876543213,AC,Evening,1400,PAID,L-012,2026-11-12,2026-12-28,GATE CS,',
    'NA-01,Priya Kulkarni,Female,+91 9876543214,Non-AC,Full Day,1500,PAID,,2026-11-15,2026-12-31,SSC CGL,',
    'NA-02,Rohan Deshmukh,Male,+91 9876543215,Non-AC,Afternoon,950,PENDING,,2026-11-18,2026-12-18,Bank PO,Will pay by Friday',
  ].join('\n');
}
