// Radha deepuu AI brain — server-side Gemini call (text + image reading).
// The API key lives ONLY in Netlify environment variables (GEMINI_API_KEY),
// never in browser code or the repo. Without the key this returns 503 and
// the client falls back to the free model / local engine.
// Images arrive as base64 in the request body, are forwarded to Gemini for
// that one reply, and are never stored server-side.
import {
  isServerAuthConfigured,
  jsonRes,
  verifySessionFromRequestAsync
} from './lib/shared.mjs';

const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

/** Validate an {base64, mime} image payload. Returns error code or null. */
export function validateImage(image) {
  if (!image || typeof image !== 'object') return 'bad_image';
  if (!IMAGE_MIMES.includes(image.mime)) return 'bad_image_type';
  const b64 = image.base64;
  if (typeof b64 !== 'string' || !b64) return 'bad_image';
  if (!/^[A-Za-z0-9+/=\s]+$/.test(b64)) return 'bad_image';
  const clean = b64.replace(/\s/g, '');
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const bytes = Math.floor((clean.length * 3) / 4) - pad;
  if (bytes > MAX_IMAGE_BYTES) return 'image_too_large';
  return null;
}

/** Build Gemini contents from history + message + optional image. */
export function buildContents({ history = [], message = '', image = null }) {
  const parts = [{ text: message }];
  if (image) parts.push({ inlineData: { mimeType: image.mime, data: image.base64 } });
  return [
    ...history.map((h) => ({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(h.text || '').slice(0, 2000) }],
    })),
    { role: 'user', parts },
  ];
}

export default async (req) => {
  if (req.method !== 'POST') return jsonRes(405, { error: 'method_not_allowed' });

  const user = await verifySessionFromRequestAsync(req);
  if (!user) {
    // Standalone Browser-Vault mode: no server auth configured yet (neither
    // env vars nor the one-time stored setup), so there is no session cookie
    // to verify. Allow same-origin browser requests only until setup exists.
    const serverAuthConfigured = await isServerAuthConfigured();
    const origin = req.headers.get('origin') || req.headers.get('referer') || '';
    let sameOrigin = false;
    try { sameOrigin = new URL(origin).host === new URL(req.url).host; } catch {}
    if (serverAuthConfigured || !sameOrigin) return jsonRes(401, { error: 'unauthorized' });
  }

  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) return jsonRes(503, { error: 'no_api_key' });

  let body;
  try {
    body = await req.json();
  } catch {
    return jsonRes(400, { error: 'bad_json' });
  }

  const system = String(body.system || '').slice(0, 12000);
  const message = String(body.message || '').slice(0, 14000);
  const history = Array.isArray(body.history) ? body.history.slice(-12) : [];
  if (!message.trim()) return jsonRes(400, { error: 'empty_message' });

  let image = null;
  if (body.image) {
    const err = validateImage(body.image);
    if (err) return jsonRes(err === 'image_too_large' ? 413 : 400, { error: err });
    image = { base64: body.image.base64, mime: body.image.mime };
  }

  const contents = buildContents({ history, message, image });

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents,
          generationConfig: { temperature: 0.7, maxOutputTokens: image ? 1200 : 800 },
        }),
      }
    );

    if (!res.ok) {
      return jsonRes(502, { error: 'gemini_error', status: res.status });
    }

    const data = await res.json();
    const text = (data.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || '')
      .join('')
      .trim();

    if (!text) return jsonRes(502, { error: 'empty_reply' });
    return jsonRes(200, { reply: text, model: MODEL });
  } catch (err) {
    return jsonRes(502, { error: 'gemini_unreachable' });
  }
};
