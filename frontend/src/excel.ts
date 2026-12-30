/**
 * Excel (.xlsx) bulk seating import/export — no dependencies.
 * Parser: ZIP central directory + DecompressionStream inflate + regex XML
 * (same approach as the v1 excelSeatParser, but DOMParser-free so it also
 * runs in Node tests). Writer: stored-zip workbook, multi-sheet.
 */
import {
  HallState, Shift, Student, addDays, getState, logActivity, normalizeGender, todayStr, update,
} from './store.ts';

/* ============================ xlsx writer ============================ */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; }
  return t;
})();
function crc32(b: Uint8Array) { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

function zipBytes(files: { name: string; content: string }[]): Uint8Array {
  const enc = new TextEncoder(); const parts: Uint8Array[] = []; const cd: Uint8Array[] = []; let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = enc.encode(f.content), crc = crc32(data);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true);
    head.setUint32(14, crc, true); head.setUint32(18, data.length, true); head.setUint32(22, data.length, true);
    head.setUint16(26, name.length, true);
    parts.push(new Uint8Array(head.buffer), name, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true);
    cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true);
    cen.setUint16(28, name.length, true); cen.setUint32(42, off, true);
    cd.push(new Uint8Array(cen.buffer), name);
    off += 30 + name.length + data.length;
  }
  const cdSize = cd.reduce((a, x) => a + x.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
  const all = [...parts, ...cd, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((a, x) => a + x.length, 0));
  let p = 0; for (const x of all) { out.set(x, p); p += x.length; }
  return out;
}

const xmlEsc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (j: number) => { let s = ''; j++; while (j > 0) { const m = (j - 1) % 26; s = String.fromCharCode(65 + m) + s; j = Math.floor((j - 1) / 26); } return s; };

export interface XlsxSheet { name: string; rows: (string | number)[][]; widths?: number[]; }

export function buildXlsxBytes(sheets: XlsxSheet[]): Uint8Array {
  const sheetXml = (sh: XlsxSheet) => {
    const cols = sh.widths?.length
      ? `<cols>${sh.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const body = sh.rows.map((r, i) => `<row r="${i + 1}">${r.map((c, j) => {
      const ref = `${colName(j)}${i + 1}`;
      const style = i === 0 ? ' s="1"' : '';
      if (c === '' || c === null || c === undefined) return `<c r="${ref}"${style}/>`;
      if (typeof c === 'number' && Number.isFinite(c)) return `<c r="${ref}"${style}><v>${c}</v></c>`;
      return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(String(c))}</t></is></c>`;
    }).join('')}</row>`).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${body}</sheetData></worksheet>`;
  };
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0B3D2E"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs></styleSheet>`;
  const files = [
    { name: '[Content_Types].xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((sh, i) => `<sheet name="${xmlEsc(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', content: styles },
    ...sheets.map((sh, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, content: sheetXml(sh) })),
  ];
  return zipBytes(files);
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export function buildXlsxBlob(sheets: XlsxSheet[]): Blob {
  return new Blob([buildXlsxBytes(sheets) as BlobPart], { type: XLSX_MIME });
}

/* ============================ xlsx / csv parser ============================ */
const xmlUnesc = (t: string) => t
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'").replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&amp;/g, '&');

async function unzipTexts(buffer: ArrayBuffer): Promise<Map<string, string>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('This is not a valid Excel (.xlsx) file');
  const total = view.getUint16(eocd + 10, true);
  let cursor = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder('utf-8');
  const out = new Map<string, string>();
  for (let i = 0; i < total && cursor + 46 <= bytes.length; i++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break;
    const method = view.getUint16(cursor + 10, true);
    const compSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localOff = view.getUint32(cursor + 42, true);
    const name = dec.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;
    if (!/\.xml$|\.rels$/.test(name)) continue;
    if (localOff + 30 > bytes.length || view.getUint32(localOff, true) !== 0x04034b50) continue;
    const lName = view.getUint16(localOff + 26, true);
    const lExtra = view.getUint16(localOff + 28, true);
    const start = localOff + 30 + lName + lExtra;
    const comp = bytes.subarray(start, start + compSize);
    if (method === 0) {
      out.set(name, dec.decode(comp));
    } else if (method === 8) {
      if (typeof DecompressionStream === 'undefined')
        throw new Error('This browser cannot open Excel files — please save as CSV and upload that');
      const copy = new Uint8Array(comp.byteLength); copy.set(comp);
      const stream = new Blob([copy as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      out.set(name, dec.decode(await new Response(stream).arrayBuffer()));
    }
  }
  return out;
}

function sharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => xmlUnesc(t[1])).join(''));
}

const colIndex = (ref: string) => {
  const letters = ref.replace(/[^A-Za-z]/g, '').toUpperCase();
  let col = 0;
  for (const ch of letters) col = col * 26 + (ch.charCodeAt(0) - 64);
  return Math.max(0, col - 1);
};

/** Parse an .xlsx file into a grid of strings (first/seating sheet). */
export async function parseXlsxGrid(buffer: ArrayBuffer): Promise<string[][]> {
  const files = await unzipTexts(buffer);
  const shared = sharedStrings(files.get('xl/sharedStrings.xml'));
  // pick the sheet: prefer one named seating/seats, else first worksheet
  let sheetPath = '';
  const wb = files.get('xl/workbook.xml') || '';
  const rels = files.get('xl/_rels/workbook.xml.rels') || '';
  const relMap = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g))
    relMap.set(m[1], m[2].replace(/^\//, '').replace(/^(?!xl\/)/, 'xl/'));
  const sheetTags = [...wb.matchAll(/<sheet[^>]*name="([^"]*)"[^>]*r:id="([^"]+)"/g)];
  const preferred = sheetTags.find((t) => /seat/i.test(t[1])) || sheetTags[0];
  if (preferred && relMap.has(preferred[2])) sheetPath = relMap.get(preferred[2])!;
  if (!files.has(sheetPath)) {
    sheetPath = [...files.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()[0] || '';
  }
  const xml = files.get(sheetPath);
  if (!xml) throw new Error('No sheet found in the Excel file');
  const grid: string[][] = [];
  for (const rowMatch of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const cell of rowMatch[1].matchAll(/<c\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cell[1], inner = cell[2] || '';
      const ref = attrs.match(/r="([A-Z]+\d+)"/i)?.[1] || '';
      const type = attrs.match(/t="([^"]+)"/)?.[1] || '';
      let val = '';
      if (type === 'inlineStr') {
        val = [...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => xmlUnesc(t[1])).join('');
      } else {
        const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '';
        val = type === 's' ? (shared[Number(v)] ?? '') : xmlUnesc(v);
      }
      const idx = ref ? colIndex(ref) : row.length;
      while (row.length < idx) row.push('');
      row[idx] = val.trim();
    }
    grid.push(row);
  }
  return grid;
}

export function parseCsvGrid(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cur = '', q = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cur.trim()); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cur.trim()); cur = '';
      if (row.some((x) => x)) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur.trim());
  if (row.some((x) => x)) rows.push(row);
  return rows;
}

/* ============================ import plan ============================ */
export type ImportAction = 'assign' | 'update' | 'replace' | 'vacate' | 'unchanged' | 'skip';
export interface ImportRow {
  rowNum: number; // 1-based sheet row
  seatCode: string;
  slot: 1 | 2;
  action: ImportAction;
  student?: Student;
  existingName?: string;
  reason?: string;
}
export interface ImportPlan {
  rows: ImportRow[];
  counts: { detected: number; assign: number; update: number; replace: number; vacate: number; unchanged: number; skipped: number };
}

const normHeader = (h: string) => h.toLowerCase().replace(/[^a-z]/g, '');
const HEADER_ALIASES: Record<string, string[]> = {
  seat: ['seat', 'seatcode', 'seatno', 'seatnumber', 'chair', 'chairno', 'cabin', 'cabincode'],
  zone: ['zone', 'hall', 'type', 'actype', 'room'],
  slot: ['slot', 'shared', 'occupant', 'person'],
  name: ['name', 'student', 'studentname', 'candidate', 'aspirant'],
  gender: ['gender', 'sex', 'malefemale', 'mf'],
  phone: ['phone', 'mobile', 'contact', 'whatsapp', 'phonenumber', 'mobilenumber'],
  fee: ['fee', 'feeamount', 'monthlyfee', 'amount', 'rent', 'price'],
  feeStatus: ['feestatus', 'status', 'paid', 'paymentstatus', 'feepaid'],
  joined: ['joineddate', 'joined', 'admissiondate', 'admission', 'startdate', 'fromdate', 'joiningdate'],
  expiry: ['expirydate', 'expiry', 'validuntil', 'validto', 'enddate', 'duedate', 'renewaldate'],
  shift: ['shift', 'timing', 'batch'],
  notes: ['notes', 'note', 'remark', 'remarks', 'examtarget', 'target', 'comment'],
};

export function parseDateCell(raw: string): string | null {
  const t = (raw || '').trim();
  if (!t) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  // Excel serial number
  if (/^\d{5}(\.\d+)?$/.test(t)) {
    const n = Number(t);
    if (n > 20000 && n < 80000) {
      const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 864e5);
      return d.toISOString().slice(0, 10);
    }
  }
  const m = t.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
  if (m) {
    let [, a, b, y] = m; let yr = Number(y); if (yr < 100) yr += 2000;
    let day = Number(a), mon = Number(b);
    if (mon > 12 && day <= 12) [day, mon] = [mon, day]; // mm/dd/yyyy
    if (day >= 1 && day <= 31 && mon >= 1 && mon <= 12)
      return `${yr}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  const d = new Date(t);
  if (!Number.isNaN(d.getTime()) && /[a-zA-Z]/.test(t)) return todayStr(d);
  return null;
}

function resolveSeatCode(raw: string, zoneRaw: string): string | null {
  const t = (raw || '').toUpperCase().replace(/\s+/g, '');
  let m = t.match(/^(AC|NA|NONAC|NON-AC)-?0*(\d{1,3})$/);
  if (m) {
    const prefix = m[1] === 'AC' ? 'AC' : 'NA';
    return `${prefix}-${String(Number(m[2])).padStart(2, '0')}`;
  }
  m = t.match(/^0*(\d{1,3})$/);
  if (m) {
    const z = (zoneRaw || '').toLowerCase();
    const num = String(Number(m[1])).padStart(2, '0');
    if (/non|na\b/.test(z)) return `NA-${num}`;
    if (/ac/.test(z)) return `AC-${num}`;
    return null; // plain number without zone is ambiguous
  }
  return null;
}

const parseShift = (raw: string): Shift | 'full' | undefined => {
  const t = (raw || '').toLowerCase();
  if (/morn/.test(t)) return 'morning';
  if (/after|noon/.test(t)) return 'afternoon';
  if (/even|night/.test(t)) return 'evening';
  if (/full/.test(t)) return 'full';
  return undefined;
};

export function buildImportPlan(grid: string[][], state: HallState): ImportPlan {
  // find header row (first 6 rows) containing a seat or name column
  let headerAt = -1; let cols: Record<string, number> = {};
  for (let i = 0; i < Math.min(6, grid.length); i++) {
    const norm = grid[i].map(normHeader);
    const found: Record<string, number> = {};
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      const idx = norm.findIndex((h) => aliases.includes(h));
      if (idx >= 0) found[field] = idx;
    }
    if (found.seat !== undefined || found.name !== undefined) { headerAt = i; cols = found; break; }
  }
  if (headerAt < 0) throw new Error('Seat / Name columns not found in the sheet — please download the template and use that format');
  if (cols.seat === undefined) throw new Error('Seat column is missing — please use the template format');

  const cell = (row: string[], field: string) => (cols[field] !== undefined ? String(row[cols[field]] ?? '').trim() : '');
  const rows: ImportRow[] = [];
  const seen = new Map<string, number>(); // seat+slot -> rows index (last wins)

  for (let i = headerAt + 1; i < grid.length; i++) {
    const row = grid[i];
    if (!row.some((c) => c.trim())) continue;
    const rowNum = i + 1;
    const seatRaw = cell(row, 'seat');
    const code = resolveSeatCode(seatRaw, cell(row, 'zone'));
    if (!code) {
      rows.push({ rowNum, seatCode: seatRaw || '?', slot: 1, action: 'skip',
        reason: /^\d+$/.test(seatRaw.trim()) ? 'Seat number needs a Zone (AC/Non-AC) column' : `Could not understand seat code: "${seatRaw}"` });
      continue;
    }
    const seat = state.seats.find((x) => x.code === code);
    if (!seat) {
      rows.push({ rowNum, seatCode: code, slot: 1, action: 'skip', reason: `Seat ${code} does not exist in the hall` });
      continue;
    }
    const slot: 1 | 2 = /^2|second|shared/i.test(cell(row, 'slot')) ? 2 : 1;
    const key = `${code}#${slot}`;
    if (seen.has(key)) {
      const prev = rows[seen.get(key)!];
      prev.action = 'skip'; prev.reason = `Duplicate row — using the later row (row ${rowNum})`; prev.student = undefined;
    }
    seen.set(key, rows.length);

    const existing = slot === 1 ? seat.student : seat.student2;
    const name = cell(row, 'name');
    const statusRaw = cell(row, 'feeStatus');
    const wantsVacate = !name || /^(empty|vacant|vacate)$/i.test(statusRaw);

    if (wantsVacate) {
      rows.push(existing
        ? { rowNum, seatCode: code, slot, action: 'vacate', existingName: existing.name }
        : { rowNum, seatCode: code, slot, action: 'unchanged', reason: 'Already empty' });
      continue;
    }

    const feeRaw = cell(row, 'fee').replace(/[^\d.]/g, '');
    const joined = parseDateCell(cell(row, 'joined'));
    const expiry = parseDateCell(cell(row, 'expiry'));
    const samePerson = !!existing && existing.name.trim().toLowerCase() === name.toLowerCase();
    const base: Student = samePerson ? { ...existing } : {
      name,
      feeAmount: seat.zone === 'AC' ? state.settings.defaultFeeAC : state.settings.defaultFeeNonAC,
      feeStatus: 'PENDING',
      joinedDate: todayStr(),
      expiryDate: addDays(todayStr(), 30),
    };
    const student: Student = {
      ...base,
      name,
      gender: normalizeGender(cell(row, 'gender')) || base.gender,
      phone: cell(row, 'phone').replace(/[^\d+]/g, '') || base.phone,
      feeAmount: feeRaw ? Number(feeRaw) : base.feeAmount,
      feeStatus: /paid|yes|✓|done/i.test(statusRaw) ? 'PAID'
        : /pending|due|no|unpaid/i.test(statusRaw) ? 'PENDING' : base.feeStatus,
      joinedDate: joined || base.joinedDate,
      expiryDate: expiry || base.expiryDate,
      shift: parseShift(cell(row, 'shift')) || base.shift,
      notes: cell(row, 'notes') || base.notes,
    };
    const action: ImportAction = !existing ? 'assign' : samePerson ? 'update' : 'replace';
    rows.push({ rowNum, seatCode: code, slot, action, student, existingName: existing?.name });
  }

  const counts = { detected: rows.length, assign: 0, update: 0, replace: 0, vacate: 0, unchanged: 0, skipped: 0 };
  for (const r of rows) {
    if (r.action === 'skip') counts.skipped++;
    else counts[r.action]++;
  }
  return { rows, counts };
}

/** Apply a confirmed plan in ONE store update. Returns summary counts. */
export function applyImportPlan(plan: ImportPlan) {
  const summary = { assign: 0, update: 0, replace: 0, vacate: 0 };
  update((d) => {
    for (const r of plan.rows) {
      if (r.action === 'skip' || r.action === 'unchanged') continue;
      const seat = d.seats.find((x) => x.code === r.seatCode);
      if (!seat) continue;
      if (r.action === 'vacate') {
        if (r.slot === 1) { seat.student = seat.student2 || null; seat.student2 = null; }
        else seat.student2 = null;
        summary.vacate++;
      } else if (r.student) {
        if (r.slot === 1) seat.student = r.student; else seat.student2 = r.student;
        summary[r.action]++;
      }
    }
    logActivity(d, `Excel import: ${summary.assign} new, ${summary.update} updated, ${summary.replace} replaced, ${summary.vacate} vacated`);
  });
  return summary;
}

/** Parse an uploaded .xlsx/.csv file into an import plan (preview, no changes). */
export async function planSeatFileImport(file: File): Promise<ImportPlan> {
  const grid = /\.csv$/i.test(file.name)
    ? parseCsvGrid(await file.text())
    : await parseXlsxGrid(await file.arrayBuffer());
  if (!grid.length) throw new Error('The file is empty');
  return buildImportPlan(grid, getState());
}

/* ============================ template ============================ */
export const TEMPLATE_HEADERS = ['Seat', 'Zone', 'Slot', 'Name', 'Gender', 'Phone', 'Fee', 'Fee Status', 'Joined Date', 'Expiry Date', 'Shift', 'Notes'];

export function templateSheets(state: HallState): XlsxSheet[] {
  const rows: (string | number)[][] = [TEMPLATE_HEADERS];
  for (const seat of state.seats) {
    const zone = seat.zone === 'AC' ? 'AC' : 'Non-AC';
    const push = (slot: number, st: Student | null | undefined) => rows.push([
      seat.code, zone, slot, st?.name || '',
      st?.gender === 'MALE' ? 'Male' : st?.gender === 'FEMALE' ? 'Female' : '', st?.phone || '',
      st ? st.feeAmount : (seat.zone === 'AC' ? state.settings.defaultFeeAC : state.settings.defaultFeeNonAC),
      st?.feeStatus || '', st?.joinedDate || '', st?.expiryDate || '', st?.shift || '', st?.notes || '',
    ]);
    push(1, seat.student);
    if (seat.student2) push(2, seat.student2);
  }
  const example: (string | number)[][] = [
    ['Radha Study Hall — How to upload the Excel sheet'],
    ['1. In the "Seating" sheet, write student names in the Name column. Seat codes are already filled in.'],
    ['2. An empty Name vacates that seat. A name assigns or updates the student.'],
    ['3. Gender: Male or Female (M / F also works) — seats are colour-coded blue for male and pink for female.'],
    ['4. Fee Status: PAID or PENDING. Dates: 2027-01-15 or 15/01/2027 format.'],
    ['5. Shift: morning / afternoon / evening / full. For a shared seat, add a Slot 2 row.'],
    ['6. Save the file and upload it in the app under Seating → Excel upload. Check the preview, then confirm.'],
    [],
    TEMPLATE_HEADERS,
    ['AC-01', 'AC', 1, 'Kavya Sharma', 'Female', '9876543210', 1500, 'PAID', '2026-12-01', '2027-01-01', 'full', 'UPSC'],
    ['AC-02', 'AC', 1, 'Ravi Kumar', 'Male', '9123456780', 1500, 'PENDING', '2026-12-15', '2027-01-15', 'morning', ''],
    ['NA-01', 'Non-AC', 1, 'Sneha', 'F', '', 1000, 'PAID', '', '', 'evening', 'If dates are empty, 30 days from today'],
  ];
  return [
    { name: 'Seating', rows, widths: [10, 10, 7, 24, 11, 15, 9, 12, 13, 13, 11, 20] },
    { name: 'Example', rows: example, widths: [10, 10, 7, 24, 11, 15, 9, 12, 13, 13, 11, 34] },
  ];
}

export function templateXlsxBlob(state: HallState): Blob {
  return buildXlsxBlob(templateSheets(state));
}
