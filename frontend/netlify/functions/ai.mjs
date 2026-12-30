// Radha deepuu AI brain — server-side Gemini call.
// The API key lives ONLY in Netlify environment variables (GEMINI_API_KEY),
// never in browser code or the repo. Without the key this returns 503 and
// the client falls back to the free model / local engine.
import {
  isServerAuthConfigured,
  jsonRes,
  verifySessionFromRequestAsync
} from './lib/shared.mjs';

const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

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
  const message = String(body.message || '').slice(0, 4000);
  const history = Array.isArray(body.history) ? body.history.slice(-12) : [];
  if (!message.trim()) return jsonRes(400, { error: 'empty_message' });

  const contents = [
    ...history.map((h) => ({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(h.text || '').slice(0, 2000) }],
    })),
    { role: 'user', parts: [{ text: message }] },
  ];

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents,
          generationConfig: { temperature: 0.7, maxOutputTokens: 800 },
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
