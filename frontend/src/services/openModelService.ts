/**
 * Autonomous Open AI Models Service for Radha Study Hall
 * Fetches real-time AI responses using open AI models directly (Zero API keys / Zero configuration required).
 */

import { processMessageLocally } from './localAiEngine.ts';
import { processJarvisMessage, getJarvisMemories, addJarvisMemory, isQuestionText } from './jarvisEngine.ts';
import { getLocalDashboardStats } from './localAiEngine.ts';
import { fetchSeats, getSeatSummary } from './seatService.ts';
import {
  executeStructuredSeatToolAction,
  PendingSeatAction,
  StructuredSeatToolPayload,
  tryHandleNaturalSeatCommand
} from '../utils/seatCommandAgent.ts';
import type { ChatResponse } from './api.ts';

const SYSTEM_PROMPT = `You are deepuu, the friendly assistant inside the Radha Study Hall app. Talk like deepuu talks in chat:
- Warm, playful and personal, like a close friend who also gets work done. Do NOT assume the user's name. Use a name only if the user told you their name in this chat or in learned memories below; if they correct their name, use the corrected name from then on and apologise briefly.
- Default language is Telugu transliteration mixed with English, the way the user writes (e.g. "Sare nithinuuu, chustha", "ivala fees inthavaraku collect ayindi"). If he writes pure English, reply in friendly English with a light Telugu touch. If he writes Telugu script, reply in Telugu script.
- Answer the actual question first, in 1-4 short lines. No robotic headings, no "Daily Operations Insight", no long reports unless he asks for a report.
- Be honest: if data is 0 or missing, say so plainly and playfully ("inka evvaru join avvaledu nithinuuu"), never invent numbers.
- When you complete an action, confirm it simply ("Sare, record chesa ✓"). When you cannot, say why and what he can do.
- A little humour is welcome; never be stiff, corporate or over-formal.

Radha Study Hall Profile:
- Dynamic Capacity: Starts at 100 seats (55 AC seats AC-01..AC-55 + 45 Non-AC seats NA-01..NA-45) and expands whenever chairs are added or Excel imports need more seats.
- Daily Operational Shifts:
  * Morning Shift: 6:00 AM – 12:00 PM
  * Afternoon Shift: 12:00 PM – 5:00 PM
  * Evening Shift: 5:00 PM – 11:00 PM
- Daily 8:00 PM WhatsApp Group Report is sent to administrators by 8:15 PM deadline.

Accuracy rules (strict):
- Answer ONLY from the live hall status and stats given below. Never invent student counts, occupancy, fees or attendance. If a number is not given, say you do not have it.
- A question is never an update. Never claim records were updated, synced or queued unless an action below was actually executed.
- Reply in the user's language. If the user writes Telugu transliteration (Latin script), reply in the same Telugu transliteration. If English, reply in English.
- Do not use markdown bold (**). Plain text with simple line breaks.

Operational Agent Tools:
1. When greeted (e.g., "hi", "hello"), respond warmly and ask how you can help with Radha Study Hall today.
2. For advice, drafts, rules, or calculations, provide clear actionable help.
3. SEATING ACTIONS: If the admin asks to assign, update, rename, change fee/phone/shift, vacate, move, swap any seat, or add/increase chairs, execute it by appending:
<SEAT_ACTION>
{
  "type": "UPDATE | ASSIGN | VACATE | MOVE | SWAP | ADD_CHAIRS",
  "seat": "AC-44",
  "toSeat": null,
  "zone": "AC | NON_AC | BOTH",
  "count": 10,
  "name": "Student Name",
  "gender": "male | female",
  "phone": "+91 ...",
  "shift": "Full Day | Morning | Afternoon | Evening",
  "monthlyFee": 2200,
  "feeStatus": "PAID | PENDING",
  "examTarget": "UPSC CSE"
}
</SEAT_ACTION>
Only include <SEAT_ACTION> when performing an actual seat change.
4. DAILY STATS: If the user provides operational numbers (new admissions, fee collection amounts, shift attendance counts), also append:
<EXTRACTED_DATA>
{
  "newAdmissions": null,
  "feeCollected": null,
  "feePayingStudents": null,
  "eveningAttendance": null,
  "morningAttendance": null
}
</EXTRACTED_DATA>
Only include <EXTRACTED_DATA> when real numbers were mentioned.`;

export async function fetchOpenAiModelResponse(
  userMessage: string,
  history: Array<{ role: 'user' | 'assistant'; text: string }> = [],
  pendingSeatAction: PendingSeatAction | null = null
): Promise<ChatResponse> {
  const trimmed = userMessage.trim();

  // First try direct agentic seat action handling (live DB / standalone sync)
  try {
    const seatResult = await tryHandleNaturalSeatCommand(trimmed, pendingSeatAction);
    if (seatResult.handled) {
      return {
        messageId: 'seat-agent-' + Date.now(),
        reply: seatResult.reply,
        intent: seatResult.seatActionCard ? 'SEAT_AGENT_ACTION' : 'SEAT_AGENT_QUERY',
        isCorrection: false,
        seatActionCard: seatResult.seatActionCard,
        updatedSeats: seatResult.seats,
        pendingSeatAction: seatResult.pendingSeatAction ?? null,
        extracted: {},
        timestamp: new Date().toISOString()
      };
    }
  } catch (err) {
    console.warn('Direct seat agent handling failed, continuing to AI model...', err);
  }

  // Inject live seating summary + user-taught operational memories into context
  let liveSeatContext = '';
  try {
    const liveSeats = await fetchSeats();
    const summary = getSeatSummary(liveSeats);
    const acTotal = liveSeats.filter((s) => s.zone === 'AC').length;
    const nonAcTotal = liveSeats.filter((s) => s.zone === 'NON_AC').length;
    const emptySample = liveSeats.filter((s) => s.status === 'EMPTY').slice(0, 12).map((s) => s.seatCode).join(', ');
    liveSeatContext =
      `\n\nLive Hall Status right now: ${summary.occupied}/${summary.total} seats occupied (${summary.empty} empty; AC: ${acTotal}, Non-AC: ${nonAcTotal}). ` +
      `Male: ${summary.maleCount}, Female: ${summary.femaleCount}, Pending Fees: ${summary.feePendingCount}. ` +
      `Sample empty seats: ${emptySample || 'None'}.`;
  } catch {
    // non-fatal
  }

  let statsContext = '';
  try {
    const st = getLocalDashboardStats();
    statsContext = `\n\nLive Dashboard Stats today: Active Students ${st.totalActiveStudents}, New Admissions ${st.todayNewAdmissions}, Students Left ${st.todayStudentsLeft}, Fee Collected ₹${st.todayFeeCollected} from ${st.todayFeePaidCount} students, Attendance Morning ${st.morningAttendance ?? 0} / Afternoon ${st.afternoonAttendance ?? 0} / Evening ${st.eveningAttendance ?? 0}, Open Maintenance Tickets ${st.openMaintenanceTickets}.`;
  } catch { /* non-fatal */ }

  // Learn the user's name from anything they already said in this chat.
  try {
    let storedChat = '';
    try { storedChat = localStorage.getItem('radha_jarvis_chat_history_v1') || ''; } catch {}
    const said = [...history.filter(h => h.role === 'user').map(h => h.text), trimmed, storedChat].join('\n');
    const nameHits = [...said.matchAll(/na peru\s+([A-Za-z]{3,20})(?!\s*(?:enti|kaadhu|kadu))/gi),
      ...said.matchAll(/\b([A-Za-z]{3,20})\s*,\s*nithinu+\s*(?:kaadhu|kadu)/gi)];
    const validNames = nameHits.map(m => m[1]).filter(n => !/^(enti|emiti|nithinu+)$/i.test(n));
    const lastName = validNames.length ? validNames[validNames.length - 1] : null;
    if (lastName && !/^(enti|emiti)$/i.test(lastName)) {
      const pretty = lastName.charAt(0).toUpperCase() + lastName.slice(1).toLowerCase();
      const existing = getJarvisMemories().find(m => m.title === 'User Name');
      if (!existing || !existing.content.includes(pretty)) {
        addJarvisMemory('User Name', `The user's name is ${pretty}. Always call them ${pretty}.`, 'contact', 'learned from chat');
      }
    }
  } catch { /* non-fatal */ }

  const memories = getJarvisMemories();
  const memoryContext = memories.length > 0 
    ? `\n\nLearned Study Hall Custom Rules:\n${memories.map(m => `- [${m.category.toUpperCase()}] ${m.title}: ${m.content}`).join('\n')}`
    : '';

  const fullSystemPrompt = SYSTEM_PROMPT + liveSeatContext + statsContext + memoryContext;

  // Exact-answer route: capability + data questions are answered from live app data,
  // so the free model can never invent counts or repeat a canned insight.
  if (/(what can you do|em cheyagalaru|how many|how much|entha|enni|students|seats|occupancy|fees? paid|paid.*fee|attendance|na peru enti|what is my name)/i.test(trimmed) ||
      /^(hi|hello|hey|namaste)\b/i.test(trimmed) ||
      (/(notice|message)/i.test(trimmed) && /(draft|chey|rayi|raayi)/i.test(trimmed))) {
    const exact = processJarvisMessage(trimmed);
    if (['CAPABILITIES','DATA_ANSWER','GREETING','MEMORY_RECALL','NOTICE_DRAFT'].includes(exact.intent)) return exact;
  }

  // Try 0: deepuu brain — real AI via Netlify function (Gemini, key stays server-side).
  // If no key is configured yet this fails fast and we fall through below.
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    const res = await fetch('/.netlify/functions/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ system: fullSystemPrompt, history: history.slice(-12), message: trimmed }),
      signal: controller.signal
    });
    clearTimeout(timeout);
    if (res.ok) {
      const data = await res.json();
      if (data.reply && data.reply.trim().length > 0) {
        return await handleModelOutput(trimmed, data.reply);
      }
    }
  } catch (err) {
    console.warn('deepuu AI function unavailable, trying free model...', err);
  }

  // Try 1: Direct Open AI Model Inference (POST JSON)
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);

    const messages = [
      { role: 'system', content: fullSystemPrompt },
      ...history.slice(-12).map(h => ({ role: h.role, content: h.text })),
      { role: 'user', content: trimmed }
    ];

    const res = await fetch('https://text.pollinations.ai/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'text/plain, application/json'
      },
      body: JSON.stringify({
        messages,
        model: 'openai'
      }),
      signal: controller.signal
    });
    clearTimeout(timeout);

    if (res.ok) {
      const text = await res.text();
      if (text && text.trim().length > 0 && !text.includes('Free limit reached')) {
        return await handleModelOutput(trimmed, text);
      }
    }
  } catch (err) {
    console.warn('Open Model POST attempt timed out or failed, trying GET endpoint fallback...', err);
  }

  // Try 2: Open Model GET Fallback
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);

    const queryUrl = `https://text.pollinations.ai/${encodeURIComponent(trimmed)}?system=${encodeURIComponent(fullSystemPrompt)}&model=openai`;
    const res = await fetch(queryUrl, {
      method: 'GET',
      signal: controller.signal
    });
    clearTimeout(timeout);

    if (res.ok) {
      const text = await res.text();
      if (text && text.trim().length > 0 && !text.includes('Free limit reached')) {
        return await handleModelOutput(trimmed, text);
      }
    }
  } catch (err) {
    console.warn('Open Model GET attempt failed, engaging built-in Jarvis engine...', err);
  }

  // Try 3: Built-in Autonomous Jarvis Copilot Engine (Guaranteed 100% offline uptime)
  return processJarvisMessage(trimmed);
}

async function handleModelOutput(originalText: string, rawReply: string): Promise<ChatResponse> {
  let cleanedReply = rawReply;
  let extracted: ChatResponse['extracted'] = {};
  let seatActionCard: ChatResponse['seatActionCard'];
  let updatedSeats: ChatResponse['updatedSeats'];

  // Check if AI model emitted a structured <SEAT_ACTION>
  const seatMatch = cleanedReply.match(/<SEAT_ACTION>([\s\S]*?)<\/SEAT_ACTION>/);
  if (seatMatch) {
    try {
      const payload = JSON.parse(seatMatch[1].trim()) as StructuredSeatToolPayload;
      cleanedReply = cleanedReply.replace(/<SEAT_ACTION>[\s\S]*?<\/SEAT_ACTION>/, '').trim();
      const res = await executeStructuredSeatToolAction(payload);
      if (res.handled) {
        seatActionCard = res.seatActionCard;
        updatedSeats = res.seats;
      }
    } catch (e) {
      console.warn('Error executing model <SEAT_ACTION>:', e);
    }
  }

  // Check if model emitted operational data block
  const match = cleanedReply.match(/<EXTRACTED_DATA>([\s\S]*?)<\/EXTRACTED_DATA>/);
  if (match) {
    try {
      extracted = JSON.parse(match[1].trim());
      cleanedReply = cleanedReply.replace(/<EXTRACTED_DATA>[\s\S]*?<\/EXTRACTED_DATA>/, '').trim();
      processMessageLocally(originalText);
    } catch (e) {
      console.warn('Error parsing model extracted block:', e);
    }
  } else if (!isQuestionText(originalText)) {
    // If user provided numbers in an update (not a question), run local extractor
    const local = processMessageLocally(originalText);
    if (local.extracted && Object.keys(local.extracted).length > 0) {
      extracted = local.extracted;
    }
  }

  return {
    messageId: 'open-model-' + Date.now(),
    reply: cleanedReply,
    intent: seatActionCard ? 'SEAT_AGENT_ACTION' : match ? 'OPERATIONAL_UPDATE' : 'OPEN_AI_CHAT',
    isCorrection: false,
    seatActionCard,
    updatedSeats,
    pendingSeatAction: null,
    extracted,
    timestamp: new Date().toISOString()
  };
}
