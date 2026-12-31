// Radha deepuu AI brain — server-side Gemini call (text + image reading).
// The API key lives ONLY in Netlify environment variables (GEMINI_API_KEY),
// never in browser code or the repo. Without the key this returns 503 and
// the client falls back to the free model / local engine.
// Images arrive as base64 in the request body, are forwarded to Gemini for
// that one reply, and are never stored server-side.
import {
  getSessionCookieToken,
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

/** Build Gemini contents from history + message + optional image.
 * Gemini requires contents to START with a user turn and strictly
 * alternate user/model. Raw chat history breaks both: a -12 slice can
 * start with a bot reply, and the client stores the just-sent user
 * message before calling us, so appending it again made two user turns
 * in a row -> Gemini 400 -> the bot's dead-end fallback every time.
 * Normalise: drop empties, drop leading model turns, merge consecutive
 * same-role turns, and drop a trailing history turn identical to the
 * new message. */
export function buildContents({ history = [], message = '', image = null }) {
  const turns = [];
  for (const h of history) {
    const text = String(h?.text || '').trim().slice(0, 2000);
    if (!text) continue;
    const role = h.role === 'assistant' || h.role === 'model' || h.role === 'bot' ? 'model' : 'user';
    if (!turns.length && role === 'model') continue; // must start with user
    if (turns.length && turns[turns.length - 1].role === role) {
      const prev = turns[turns.length - 1].parts[0];
      if (prev.text.trim() !== text) prev.text += '\n' + text;
    } else {
      turns.push({ role, parts: [{ text }] });
    }
  }
  const msg = String(message || '').trim();
  const last = turns[turns.length - 1];
  if (last?.role === 'user' && last.parts[0].text.trim() === msg) turns.pop();
  const parts = [{ text: message }];
  if (image) parts.push({ inlineData: { mimeType: image.mime, data: image.base64 } });
  if (turns.length && turns[turns.length - 1].role === 'user') {
    turns[turns.length - 1].parts.push(...parts);
    return turns;
  }
  return [...turns, { role: 'user', parts }];
}

async function callGemini(model, apiKey, system, contents, image) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        contents,
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: image ? 1600 : 1200,
          // 2.5 Flash thinks by default and thinking tokens eat the
          // output cap, which can return an empty reply. Chat replies
          // do not need thinking.
          thinkingConfig: { thinkingBudget: 0 },
        },
      }),
    }
  );
  if (!res.ok) return { ok: false, status: res.status };
  const data = await res.json();
  const text = (data.candidates?.[0]?.content?.parts || [])
    .map((part) => part.text || '')
    .join('')
    .trim();
  return text ? { ok: true, text, model } : { ok: false, status: 0, empty: true };
}

export default async (req) => {
  if (req.method !== 'POST') {
    return jsonRes(405, { error: 'method_not_allowed', code: 'method_not_allowed' });
  }

  const user = await verifySessionFromRequestAsync(req);
  if (!user) {
    // Standalone Browser-Vault mode: no server auth configured yet (neither
    // env vars nor the one-time stored setup), so there is no session cookie
    // to verify. Allow same-origin browser requests only until setup exists.
    // Once server auth exists this stays CLOSED: an Origin header is
    // spoofable by non-browser clients, so same-origin alone must never
    // unlock the Gemini key (quota abuse). The reason field tells the
    // client whether the cookie was missing entirely (different browser /
    // cookie not stored) or present but invalid/expired.
    const serverAuthConfigured = await isServerAuthConfigured();
    const origin = req.headers.get('origin') || req.headers.get('referer') || '';
    let sameOrigin = false;
    try { sameOrigin = new URL(origin).host === new URL(req.url).host; } catch {}
    if (serverAuthConfigured || !sameOrigin) {
      const hasCookie = Boolean(getSessionCookieToken(req.headers.get('cookie') || ''));
      return jsonRes(401, {
        error: 'unauthorized',
        code: 'unauthorized',
        reason: hasCookie ? 'invalid_or_expired_session' : 'missing_session_cookie',
        serverConfigured: serverAuthConfigured,
      });
    }
  }

  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) return jsonRes(503, { error: 'no_api_key', code: 'no_api_key' });

  let body;
  try {
    body = await req.json();
  } catch {
    return jsonRes(400, { error: 'bad_json', code: 'bad_json' });
  }

  const system = String(body.system || '').slice(0, 12000);
  const message = String(body.message || '').slice(0, 14000);
  const history = Array.isArray(body.history) ? body.history.slice(-12) : [];
  if (!message.trim()) return jsonRes(400, { error: 'empty_message', code: 'empty_message' });

  let image = null;
  if (body.image) {
    const err = validateImage(body.image);
    if (err) return jsonRes(err === 'image_too_large' ? 413 : 400, { error: err, code: err });
    image = { base64: body.image.base64, mime: body.image.mime };
  }

  const contents = buildContents({ history, message, image });
  const models = [...new Set([MODEL, 'gemini-2.5-flash-lite', 'gemini-2.0-flash'])];

  try {
    let lastStatus = 0;
    let lastEmpty = false;
    const modelsTried = [];
    for (const model of models) {
      modelsTried.push(model);
      let r = await callGemini(model, apiKey, system, contents, image);
      if (!r.ok && r.status === 400 && contents.length > 1) {
        // History shape rejected for any reason: retry once, message only.
        r = await callGemini(model, apiKey, system,
          buildContents({ message, image }), image);
      }
      if (r.ok) return jsonRes(200, { reply: r.text, model: r.model });
      lastStatus = r.status;
      lastEmpty = Boolean(r.empty);
      // Only a missing/unavailable model is worth trying the next one;
      // auth/quota errors would fail identically on every model.
      if (r.status !== 404 && r.status !== 400 && !r.empty) break;
    }
    const code = lastEmpty && !lastStatus ? 'gemini_empty' : 'gemini_error';
    return jsonRes(502, { error: code, code, status: lastStatus, modelsTried });
  } catch (err) {
    return jsonRes(502, { error: 'gemini_unreachable', code: 'gemini_unreachable' });
  }
};
