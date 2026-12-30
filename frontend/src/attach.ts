/**
 * Chat attachments for deepuu — images and data files.
 *
 * Images are downscaled in the browser (max 1280px JPEG) and sent to the
 * Gemini function as base64; nothing is stored server-side. Only a small
 * thumbnail is kept in the chat history so localStorage stays light.
 * Data files (.xlsx/.csv/.txt/.md) are parsed locally with the existing
 * Excel parser, summarised for the bot, and — when they look like seating
 * data — turned into an import plan the user can confirm (never auto-applied).
 */
import { ImportPlan, buildImportPlan, parseCsvGrid, parseXlsxGrid } from './excel.ts';
import { getState } from './store.ts';

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // decoded cap, enforced client + server
export const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;

export type AttachmentKind = 'image' | 'sheet' | 'text' | 'unsupported';

export interface PreparedAttachment {
  kind: 'image' | 'data';
  name: string;
  size: number;
  /** image only: base64 payload for the AI function + small thumb for history */
  image?: { base64: string; mime: string; thumb: string };
  /** data only: text context for the bot + human summary + optional import plan */
  data?: {
    context: string;
    summary: string;
    rows: number;
    columns: string[];
    plan: ImportPlan | null;
  };
}

export function classifyFile(name: string, mime = ''): AttachmentKind {
  const n = name.toLowerCase();
  if (mime.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic|heif|bmp)$/.test(n)) return 'image';
  if (/\.(xlsx|csv)$/.test(n) || /spreadsheet|csv/.test(mime)) return 'sheet';
  if (/\.(txt|md|markdown|log)$/.test(n) || mime.startsWith('text/')) return 'text';
  return 'unsupported';
}

/** Decoded byte size of a base64 string (no data: prefix). */
export function base64Bytes(b64: string): number {
  const clean = b64.replace(/\s/g, '');
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.floor((clean.length * 3) / 4) - pad;
}

/** Validate an image payload exactly like the server does. Returns error or null. */
export function validateImagePayload(base64: unknown, mime: unknown): string | null {
  if (typeof mime !== 'string' || !(IMAGE_MIMES as readonly string[]).includes(mime))
    return 'Only JPEG, PNG, WebP or GIF images can be read';
  if (typeof base64 !== 'string' || !base64) return 'Image data is missing';
  if (!/^[A-Za-z0-9+/=\s]+$/.test(base64)) return 'Image data is not valid base64';
  if (base64Bytes(base64) > MAX_IMAGE_BYTES) return 'Image is too large (max 4 MB after resizing)';
  return null;
}

/** Gemini generateContent part for an image. */
export function imagePart(base64: string, mime: string) {
  return { inlineData: { mimeType: mime, data: base64 } };
}

/* ---------------- data summarising ---------------- */
const MAX_CONTEXT_CHARS = 9000;

export function gridContext(name: string, grid: string[][]): { context: string; rows: number; columns: string[] } {
  const rows = grid.filter((r) => r.some((c) => String(c).trim()));
  const header = rows[0] || [];
  const columns = header.map((h) => String(h).trim()).filter(Boolean);
  const body = rows.slice(1);
  const lines = rows.slice(0, 120).map((r) => r.map((c) => String(c).trim()).join(' | '));
  let context = [
    `Attached file: ${name}`,
    `Rows: ${body.length} data rows, columns: ${columns.join(', ') || '(none)'}`,
    'Contents (pipe-separated):',
    ...lines,
    rows.length > 120 ? `... (${rows.length - 120} more rows not shown)` : '',
  ].filter(Boolean).join('\n');
  if (context.length > MAX_CONTEXT_CHARS) context = context.slice(0, MAX_CONTEXT_CHARS) + '\n... (truncated)';
  return { context, rows: body.length, columns };
}

export function textContext(name: string, text: string): { context: string; rows: number } {
  const clean = text.replace(/\r\n/g, '\n').trim();
  const rows = clean ? clean.split('\n').length : 0;
  let context = `Attached file: ${name}\nLines: ${rows}\nContents:\n${clean}`;
  if (context.length > MAX_CONTEXT_CHARS) context = context.slice(0, MAX_CONTEXT_CHARS) + '\n... (truncated)';
  return { context, rows };
}

/**
 * Detect seating data: a grid the import planner accepts AND that would
 * actually change something (or at least names real seats). Returns the
 * plan, or null when the file is not seating data.
 */
export function detectSeatingPlan(grid: string[][]): ImportPlan | null {
  try {
    const plan = buildImportPlan(grid, getState());
    const c = plan.counts;
    const meaningful = c.assign + c.update + c.replace + c.vacate + c.unchanged;
    if (meaningful === 0) return null;
    return plan;
  } catch {
    return null;
  }
}

export function planSummary(plan: ImportPlan): string {
  const c = plan.counts;
  const bits = [
    c.assign ? `${c.assign} new` : '',
    c.update ? `${c.update} updates` : '',
    c.replace ? `${c.replace} replacements` : '',
    c.vacate ? `${c.vacate} vacates` : '',
    c.unchanged ? `${c.unchanged} unchanged` : '',
    c.skipped ? `${c.skipped} skipped` : '',
  ].filter(Boolean);
  return bits.join(', ') || 'no changes';
}

/* ---------------- browser preparation ---------------- */
function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not open that image')); };
    img.src = url;
  });
}

function scaledJpeg(img: HTMLImageElement, maxPx: number, quality: number): string {
  const scale = Math.min(1, maxPx / Math.max(img.naturalWidth, img.naturalHeight, 1));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

const stripDataUrl = (d: string) => d.slice(d.indexOf(',') + 1);

/** Prepare any supported file for the chat. Throws with a friendly message. */
export async function prepareAttachment(file: File): Promise<PreparedAttachment> {
  const kind = classifyFile(file.name, file.type);
  if (kind === 'unsupported')
    throw new Error('I can read images, Excel (.xlsx), CSV and text files. That file type is not supported yet.');
  if (file.size > 15 * 1024 * 1024) throw new Error('That file is too large (max 15 MB).');

  if (kind === 'image') {
    const img = await loadImage(file);
    const full = scaledJpeg(img, 1280, 0.85);
    const base64 = stripDataUrl(full);
    const err = validateImagePayload(base64, 'image/jpeg');
    if (err) throw new Error(err);
    return {
      kind: 'image', name: file.name, size: file.size,
      image: { base64, mime: 'image/jpeg', thumb: scaledJpeg(img, 360, 0.72) },
    };
  }

  if (kind === 'sheet') {
    const grid = /\.csv$/i.test(file.name)
      ? parseCsvGrid(await file.text())
      : await parseXlsxGrid(await file.arrayBuffer());
    if (!grid.length) throw new Error('That file looks empty.');
    const { context, rows, columns } = gridContext(file.name, grid);
    const plan = detectSeatingPlan(grid);
    return {
      kind: 'data', name: file.name, size: file.size,
      data: {
        context, rows, columns, plan,
        summary: plan
          ? `${rows} rows · looks like seating data (${planSummary(plan)})`
          : `${rows} rows · ${columns.length} columns`,
      },
    };
  }

  const text = await file.text();
  if (!text.trim()) throw new Error('That file looks empty.');
  const { context, rows } = textContext(file.name, text);
  return {
    kind: 'data', name: file.name, size: file.size,
    data: { context, rows, columns: [], plan: null, summary: `${rows} lines of text` },
  };
}
