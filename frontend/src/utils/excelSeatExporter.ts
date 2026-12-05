import { SeatRecord, getSeatExpiryStatus } from '../services/seatService.ts';
import { getHallSettings } from '../services/operationsStore.ts';

function xmlEscape(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function colIndexToLetters(idx: number): string {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildStoredZipBlob(files: Array<{ name: string; content: string }>): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = encoder.encode(file.content);
    const crc = crc32(dataBytes);

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true); // stored (uncompressed) for universal browser support
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    localParts.push(local, dataBytes);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    cdParts.push(cd);

    offset += local.length + dataBytes.length;
  }

  const cdLen = cdParts.reduce((acc, part) => acc + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdLen, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const blobParts: BlobPart[] = [...localParts, ...cdParts, eocd].map((u8) => {
    const copy = new Uint8Array(u8.byteLength);
    copy.set(u8);
    return copy;
  });

  return new Blob(blobParts, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
}

function buildSeatRowsMatrix(seats: SeatRecord[]): Array<Array<string | number>> {
  const headers = [
    'Seat Code',
    'Seat Number',
    'Zone',
    'Status',
    'Student Name',
    'Gender',
    'Phone',
    'Shift',
    'Monthly Fee',
    'Fee Status',
    'Expiry Alert',
    'Locker',
    'Joined Date',
    'Valid Until',
    'Exam Target',
    'Shared 2nd Shift Student',
    'Notes'
  ];

  const rows: Array<Array<string | number>> = [headers];
  const sorted = [...seats].sort((a, b) => a.seatNumber - b.seatNumber);

  for (const s of sorted) {
    const o = s.occupant;
    const expiry = s.status === 'OCCUPIED' ? getSeatExpiryStatus(o) : 'OK';
    const secondarySummary = s.secondaryOccupant?.name
      ? `${s.secondaryOccupant.name} (${s.secondaryOccupant.shift}, ₹${s.secondaryOccupant.monthlyFee}, ${s.secondaryOccupant.feeStatus})`
      : '';

    rows.push([
      s.seatCode,
      s.seatNumber,
      s.zone === 'AC' ? 'AC' : 'Non-AC',
      s.status,
      o?.name || '',
      o?.gender ? (o.gender === 'female' ? 'Female' : 'Male') : '',
      o?.phone || '',
      o?.shift || '',
      o?.monthlyFee ?? '',
      o?.feeStatus || '',
      s.status === 'OCCUPIED' ? expiry : '',
      o?.lockerNumber || '',
      o?.admissionDate || '',
      o?.validUntil || '',
      o?.examTarget || '',
      secondarySummary,
      o?.notes || ''
    ]);
  }
  return rows;
}

export function exportSeatsToXlsx(seats: SeatRecord[], filename?: string): string {
  const matrix = buildSeatRowsMatrix(seats);
  const sheetRowsXml = matrix
    .map((cells, rIdx) => {
      const rNum = rIdx + 1;
      const cellXml = cells
        .map((val, cIdx) => {
          const ref = `${colIndexToLetters(cIdx)}${rNum}`;
          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<c r="${ref}"><v>${val}</v></c>`;
          }
          const strVal = String(val ?? '');
          if (!strVal) return '';
          return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(strVal)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rNum}">${cellXml}</row>`;
    })
    .join('');

  const sheetXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRowsXml}</sheetData></worksheet>`;

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets><sheet name="Seats Roster" sheetId="1" r:id="rId1"/></sheets>' +
    '</workbook>';

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '</Types>';

  const rootRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';

  const wbRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '</Relationships>';

  const blob = buildStoredZipBlob([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: wbRelsXml },
    { name: 'xl/worksheets/sheet1.xml', content: sheetXml }
  ]);

  const today = new Date().toISOString().slice(0, 10);
  const outName = filename || `radha_study_hall_seating_${today}.xlsx`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = outName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return outName;
}

export function buildWhatsAppFeeReminderText(seat: SeatRecord): string {
  const o = seat.occupant;
  if (!o) return '';
  const { upiId, upiPayeeName } = getHallSettings();
  const upiBlock = upiId
    ? `\n\nPay via UPI ID: *${upiId}*\nQuick Pay Link: upi://pay?pa=${encodeURIComponent(
        upiId
      )}&pn=${encodeURIComponent(upiPayeeName)}&am=${o.monthlyFee}&cu=INR&tn=${encodeURIComponent(
        `Radha Study Hall Seat ${seat.seatCode}`
      )}`
    : '\n\nPlease clear the renewal at the desk or via UPI at your earliest convenience.';

  return (
    `*RADHA STUDY HALL – FEE REMINDER*\n\n` +
    `Hello ${o.name},\n` +
    `Your seat *${seat.seatCode}* (${seat.hall}, ${o.shift}) monthly fee of *₹${o.monthlyFee.toLocaleString()}* is due` +
    (o.validUntil ? ` (Validity: ${o.validUntil}).` : '.') +
    upiBlock +
    '\nThank you!'
  );
}

export function buildWhatsAppAdmissionReceiptText(seat: SeatRecord): string {
  const o = seat.occupant;
  if (!o) return '';
  const { upiId, upiPayeeName } = getHallSettings();
  const upiLine = upiId ? `UPI ID: ${upiId} (${upiPayeeName})\n` : '';
  return (
    `*RADHA STUDY HALL – SEAT RECEIPT*\n` +
    `--------------------------------\n` +
    `Student: *${o.name}*\n` +
    `Seat: *${seat.seatCode}* (${seat.hall})\n` +
    `Shift: ${o.shift} • Target: ${o.examTarget}\n` +
    `Monthly Fee: *₹${o.monthlyFee.toLocaleString()}* (${o.feeStatus})\n` +
    (o.lockerNumber ? `Locker: ${o.lockerNumber}\n` : '') +
    `Valid Until: ${o.validUntil || 'Next 30 Days'}\n` +
    upiLine +
    `--------------------------------\n` +
    `Quiet Study • Wi-Fi • Power Backup`
  );
}
