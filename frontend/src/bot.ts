/**
 * deepuu — the Radha Study Hall assistant.
 *
 * Rules that fix the old bot:
 *  - Every number comes from deriveStats(store). Nothing is invented.
 *  - An action is confirmed ONLY after it was executed on the store,
 *    and the reply says exactly what changed.
 *  - The user's name is learned from chat, never assumed.
 *  - No markdown asterisks. Replies in English; understands Telugu
 *    transliteration input too.
 *  - General questions go to the Gemini function with a store summary;
 *    if that is unavailable, deepuu says so honestly.
 */
import {
  Gender, HallState, Shift, addDays, buildTodayReport, changeCapacity, clearChat, deriveStats, findSeat,
  findStudentSeat, getState, logActivity, planCapacityChange, resetAllData, resetSeating,
  extractUserName, todayStr, uid, update,
} from './store.ts';
import {
  feeReminderMessage, pendingFeeRows, receiptForFee, receiptText, smartSuggestions,
} from './insights.ts';

export interface BotReply {
  reply: string;
  changed: boolean;
}

export interface ChatAttachment {
  fileName: string;
  /** image payload (base64, no data: prefix) for Gemini multimodal */
  image?: { base64: string; mime: string };
  /** parsed data-file contents as text context */
  dataContext?: string;
}

const clean = (t: string) => t.replace(/\*\*/g, '').replace(/\*/g, '').trim();
const name = (s: HallState) => (s.userName ? ` ${s.userName}` : '');
const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

function isQuestion(lower: string): boolean {
  return (
    lower.endsWith('?') ||
    /^(how|what|who|when|where|why|which|is|are|can|do|does|entha|enni|evaru|eppudu|ekkada|enduku|emiti|ela)\b/.test(lower) ||
    /\b(entha mandi|enni unnayi|cheppu|telusa)\b/.test(lower)
  );
}

function seatCodeIn(text: string): string | null {
  const m = text.toUpperCase().match(/\b(AC|NA|A)-?(\d{1,2})\b/);
  if (!m) return null;
  const zone = m[1] === 'NA' ? 'NA' : 'AC';
  return `${zone}-${m[2].padStart(2, '0')}`;
}

function amountIn(text: string): number | null {
  const m = text.replace(/,/g, '').match(/(?:₹|rs\.?\s*)?(\d{3,6})\b/i);
  return m ? Number(m[1]) : null;
}

function shiftIn(lower: string): Shift | null {
  if (/\bmorning\b/.test(lower)) return 'morning';
  if (/\bafternoon\b/.test(lower)) return 'afternoon';
  if (/\bevening\b/.test(lower)) return 'evening';
  return null;
}

/** Gender mentioned in a message (female checked first: it contains "male"). */
function genderIn(lower: string): Gender | null {
  if (/female|ammayi|ammai|\bgirl\b/.test(lower)) return 'FEMALE';
  if (/\bmale\b|abbayi|abbai|\bboy\b/.test(lower)) return 'MALE';
  return null;
}

/** Learn the user's name from anything they said. Returns name if newly learned. */
export function learnNameFrom(text: string): string | null {
  const cased = extractUserName(text);
  if (!cased) return null;
  if (getState().userName !== cased) {
    update((d) => { d.userName = cased; });
    return cased;
  }
  return null;
}

/** Cap a seat list in replies: first 12, then "and X more". */
export function capList(items: string[], limit = 12): string {
  if (!items.length) return 'none';
  const shown = items.slice(0, limit).join(', ');
  return items.length > limit ? `${shown} and ${items.length - limit} more` : shown;
}

function draftNotice(text: string, lower: string): BotReply {
  const date = /\b(repu|tomorrow)\b/.test(lower) ? addDays(todayStr(), 1) : todayStr();
  const shift = shiftIn(lower);
  const nice = new Date(date + 'T00:00:00').toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
  });
  let topic = 'Important Announcement';
  let body =
    'Dear Students,\n\nPlease follow the study hall guidelines and maintain discipline at all times.\n\nThank you for your cooperation.';
  if (/(silence|quiet|noise|phone)/.test(lower)) {
    topic = 'Strict Silent Study Zone';
    body =
      'Dear Students,\n\nPlease maintain complete silence inside the study hall.\n1. Mobile phones must stay on silent mode.\n2. Phone calls are allowed only outside the hall.\n3. No whispering or group discussions inside.\n\nThank you for respecting everyone\'s preparation time.';
  } else if (/(fee|dues|payment)/.test(lower)) {
    topic = 'Monthly Fee Payment Reminder';
    body =
      'Dear Students,\n\nThis is a friendly reminder to complete your monthly fee payment on or before your due date to keep your seat reserved.\n\nThank you for your cooperation.';
  } else if (/(holiday|closed|leave)/.test(lower)) {
    topic = 'Study Hall Holiday Notice';
    body =
      'Dear Students,\n\nRadha Study Hall will remain closed on the above date. Regular timings resume the next day.\n\nThank you.';
  } else if (/(power|electricity|maintenance|ac\b)/.test(lower)) {
    topic = 'Scheduled Maintenance Notice';
    body =
      'Dear Students,\n\nScheduled maintenance will be carried out on the above date. Power backup will keep lights and Wi-Fi running.\n\nThank you for your patience.';
  }
  const notice = [
    '📢 RADHA STUDY HALL – OFFICIAL NOTICE',
    `📅 ${nice}`,
    shift ? `🕐 This notice applies to ${shift[0].toUpperCase() + shift.slice(1)} shift students.` : '',
    '',
    `Topic: ${topic}`,
    '',
    body,
    '',
    '— Management, Radha Study Hall',
  ].filter((l) => l !== '').join('\n');
  update((d) => {
    d.notices.unshift({ id: uid('notice'), date, shift: shift ?? undefined, topic, body: notice, createdAt: new Date().toISOString() });
  });
  return {
    reply: `✍️ Your notice is ready${name(getState())}:\n\n${notice}\n\nYou can copy it into WhatsApp. Want anything changed?`,
    changed: true,
  };
}

/** Local deterministic handling. Returns null if the message needs the AI. */
export function handleLocally(rawText: string): BotReply | null {
  const text = rawText.trim();
  const lower = text.toLowerCase();
  const learned = learnNameFrom(text);
  const s = getState();
  const st = deriveStats(s);

  // Name teaching / correction
  if (learned && /(peru|name|call me|kaadhu|kadu)/.test(lower) && !isQuestion(lower)) {
    return { reply: `Got it, ${learned} — I'll remember that ✓ I'll call you ${learned} from now on.`, changed: true };
  }
  if (/(ni peru|nee peru|your name)/.test(lower)) {
    return { reply: `My name is deepuu 😊 I'm your study hall assistant.`, changed: false };
  }
  if (/(na peru enti|what is my name)/.test(lower)) {
    return {
      reply: s.userName
        ? `Your name is ${s.userName} 😊`
        : `You haven't told me your name yet. Tell me and I'll remember it.`,
      changed: false,
    };
  }

  // Greeting
  if (/^(hi|hii+|hello|hey+|namaste)\b/.test(lower) && text.length < 40) {
    return {
      reply: `Hey${name(s)} 👋 I'm deepuu, looking after your study hall.\n\nWhat would you like to do? Ask about students, fees or attendance, tell me an admission or fee update to record, report a seat or repair issue, or ask me to draft a notice.`,
      changed: false,
    };
  }

  // Casual chat: never dead-end on friendly questions
  if (/(em chestun|emi chestun|enti chestun|what are you doing|what r u doing|busy na|busy aa|are you busy|how are you|ela unnav|ela unnaru)/.test(lower)) {
    const a = st.todayAttendance;
    const present = Math.max(a.morning, a.afternoon, a.evening);
    return {
      reply: `Just looking after your hall${name(s)} 😊 ${st.totalStudents} students are enrolled, ${present} marked present today so far, and ${st.empty} seats are empty. Tell me if you want fees, attendance, seating or anything else checked.`,
      changed: false,
    };
  }
  // Acknowledgements: never send "okay" to the AI brain.
  if (/^(ok|okay|okk|okayy|sare|sari|hmm+|mm+|avunu|yes|yeah|alright|fine)(\s+deepu+)?[.! ]*$/.test(lower)) {
    return {
      reply: `Okay${name(s)} 😊 I am here. ${st.totalStudents} students enrolled, ${st.empty} seats empty — ask me anything about the hall, or tell me an update to record.`,
      changed: false,
    };
  }
  if (/^(thanks|thank you|dhanyavadalu|super|great|nice|good job)\b/.test(lower) && text.length < 60) {
    return { reply: `Anytime${name(s)} 😊 I am here whenever you need the hall checked or updated.`, changed: false };
  }
  if (/^(bye|good night|goodnight|padukunta|velthunna)\b/.test(lower) && text.length < 60) {
    return { reply: `Good night${name(s)} 🌙 I will keep an eye on the hall. Rest well!`, changed: false };
  }
  if (/^(good morning|good afternoon|good evening)\b/.test(lower) && text.length < 60) {
    return { reply: `Hello${name(s)} 👋 ${st.totalStudents} students enrolled and ${st.empty} seats empty right now. What shall we check first?`, changed: false };
  }

  // Clear chat (also the Clear button): messages only, memories kept.
  if (/^(clear|delete|erase) (the )?chat[.! ]*$/.test(lower) || /^chat clear( chey)?[.! ]*$/.test(lower)) {
    const removed = clearChat();
    return {
      reply: removed
        ? `Chat cleared${name(s)} 🧹 Fresh start — I still remember your name and everything you taught me.`
        : `Chat is already empty${name(s)} 😊`,
      changed: removed > 0,
    };
  }

  // Excel bulk upload help
  if (/(excel|sheet upload|bulk)/.test(lower)) {
    return {
      reply: `Go to the Seating page${name(s)} 📊 Download the template, fill in the names and Gender column (Male/Female), then use "Excel upload". You'll see a preview first — seating updates all at once when you confirm. An empty name vacates that seat.`,
      changed: false,
    };
  }

  // Capabilities
  if (/(what can you do|em cheyagalaru|emi cheyagalaru|help)/.test(lower)) {
    return {
      reply: `Here's what I can do${name(s)} 😄\n• Answer students, seats, fees and attendance questions from real data — including male/female counts (seats are blue for male, pink for female)\n• Record admissions (say male/female and I will colour the seat), fee collections and attendance\n• Assign and vacate seats — for bulk updates, use Excel upload on the Seating page\n• Log repairs, waitlist and expenses, and draft notices\n• Fee reminders, receipts and smart suggestions — ask for fee reminders, a receipt, or suggestions; WhatsApp always opens for you to send\n• Read pictures and files you attach here — a fee receipt, seating photo, Excel sheet or list — and answer about them\n• Change hall capacity (say \u201cAC seats 70\u201d) and reset seating — only after you confirm in chat\n• Remember your name and the rules you teach me\n\nJust ask, and I'll get it done.`,
      changed: false,
    };
  }

  // Teach a rule/memory: "gurthu pettuko: ..." / "remember: ..."
  const teach = text.match(/^(?:gurthu pettuko|remember|note chey)[:\s]+(.+)/i);
  if (teach) {
    const content = teach[1].trim();
    update((d) => { d.memories.unshift({ id: uid('mem'), title: content.slice(0, 40), content, learnedAt: new Date().toISOString() }); logActivity(d, `Memory learned: ${content}`); });
    return { reply: `Got it${name(s)}, I'll remember that ✓ "${content}"`, changed: true };
  }

  // Reset: NEVER on a casual mention — exact confirmation phrase required.
  if (/^confirm reset seating[.!]?$/.test(lower)) {
    const removed = resetSeating();
    return {
      reply: `✅ Seating reset done${name(s)}. ${removed} student${removed === 1 ? '' : 's'} removed and every seat is now empty. Fees history, reports and settings are kept, and the reset syncs to all devices.`,
      changed: true,
    };
  }
  if (/^confirm reset all data[.!]?$/.test(lower)) {
    const removed = resetAllData();
    return {
      reply: `✅ Full data reset done${name(s)}. ${removed} student${removed === 1 ? '' : 's'} and all records (fees, attendance, repairs, notices, waitlist, expenses, reports, chat) are cleared. Settings and hall capacity are kept, and the reset syncs to all devices.`,
      changed: true,
    };
  }
  if (/reset/.test(lower) && /(seating|seat|hall|data|all|everything)/.test(lower)) {
    const full = /(all|everything|full|data)/.test(lower) && !/seating only/.test(lower);
    return {
      reply: full
        ? `⚠️ Careful${name(s)} — a full reset clears ${st.totalStudents} students and all records (fees, attendance, repairs, reports, chat) on every device. Settings and capacity stay. I have NOT reset anything.\n\nIf you are sure, type exactly: confirm reset all data\nFor seating only (keep fees history and reports), type: confirm reset seating`
        : `⚠️ Careful${name(s)} — resetting seating removes ${st.totalStudents} student${st.totalStudents === 1 ? '' : 's'} from ${st.occupied} occupied seats on every device. Fees history, reports and settings stay. I have NOT reset anything.\n\nTip: download an Excel backup from the Seating page first. If you are sure, type exactly: confirm reset seating`,
      changed: false,
    };
  }

  // Capacity change: "AC seats 70 chey" / "set Non-AC seats to 60"
  const capHit = lower.match(/\b(non[- ]?ac|ac)\s+(?:seats?|chairs?)\s+(?:to\s+)?(\d{1,3})\b/);
  if (capHit && /(set|change|chey|increase|decrease|make|kavali|update)/.test(lower) && !isQuestion(lower)) {
    const zone = /non/.test(capHit[1]) ? 'NON_AC' : 'AC';
    const target = Number(capHit[2]);
    const ac = zone === 'AC' ? target : s.settings.acSeats;
    const nonAc = zone === 'NON_AC' ? target : s.settings.nonAcSeats;
    const plan = planCapacityChange(s, ac, nonAc);
    if (!plan.ok) {
      return {
        reply: plan.blocked.length
          ? `I cannot reduce ${zone === 'AC' ? 'AC' : 'Non-AC'} seats to ${target}${name(s)} — these seats are occupied: ${capList(plan.blocked.map((b) => `${b.code} (${b.names.join(', ')})`))}. Vacate or move them first. Nothing was changed.`
          : `That capacity does not work${name(s)} — the hall needs at least 1 seat. Nothing was changed.`,
        changed: false,
      };
    }
    changeCapacity(ac, nonAc);
    const now = getState();
    return {
      reply: `✅ Hall capacity updated${name(s)}: AC ${now.settings.acSeats} seats, Non-AC ${now.settings.nonAcSeats} seats (total ${now.settings.acSeats + now.settings.nonAcSeats}).${plan.added.length ? ` Added ${capList(plan.added)}.` : ''}${plan.removed.length ? ` Removed empty seats ${capList(plan.removed)}.` : ''} It syncs to all devices.`,
      changed: true,
    };
  }

  // Waitlist add: "Ravi ni waitlist lo add chey, AC kavali" / question
  if (/waitlist|waiting list/.test(lower)) {
    if (isQuestion(lower) || /(entha|enni|eni|evaru|\blist\b)/.test(lower)) {
      if (!s.waitlist.length) return { reply: `The waitlist is empty${name(s)}.`, changed: false };
      const list = s.waitlist.slice(0, 15).map((w, i) => `${i + 1}. ${w.name} (${w.preferredZone === 'NON_AC' ? 'Non-AC' : w.preferredZone})`).join('\n');
      return { reply: `There are ${s.waitlist.length} people on the waitlist${name(s)}:\n${list}`, changed: false };
    }
    const nameHit = text.match(/^([A-Za-z][A-Za-z ]{1,30}?)\s+(?:ni\s+)?(?:waitlist|waiting)/i) ||
      text.match(/(?:add|cherchu)\s+([A-Za-z][A-Za-z ]{1,30}?)\s+(?:to|ki|waitlist)/i);
    if (nameHit) {
      const who = nameHit[1].trim();
      const zone = /non[- ]?ac/.test(lower) ? 'NON_AC' as const : /\bac\b/.test(lower) ? 'AC' as const : 'ANY' as const;
      update((d) => { d.waitlist.push({ id: uid('wl'), name: who, preferredZone: zone, preferredShift: shiftIn(lower) ?? 'full', createdAt: todayStr() }); logActivity(d, `Waitlist: ${who} added`); });
      return { reply: `✅ Added ${who} to the waitlist${name(s)} (${zone === 'NON_AC' ? 'Non-AC' : zone}). The waitlist now has ${getState().waitlist.length} people.`, changed: true };
    }
    return { reply: `Tell me who to add to the waitlist${name(s)} — for example: "Add Ravi to the waitlist, AC preferred".`, changed: false };
  }

  // Expense add: "electricity bill 4200 expense add chey" / question
  if (/(expense|kharchu|bill katt|rent katt)/.test(lower)) {
    if (isQuestion(lower) || /(entha|enni|total)/.test(lower)) {
      return { reply: `This month's expenses are ${inr(st.monthExpenses)}${name(s)}. Collections ${inr(st.monthFees)}, net ${inr(st.monthNet)}.`, changed: false };
    }
    const amount = amountIn(text);
    if (amount) {
      const category = /electric|current|ac\b/.test(lower) ? 'Electricity / AC' :
        /rent/.test(lower) ? 'Hall Rent' : /wifi|internet/.test(lower) ? 'Wi-Fi / Internet' :
        /water|clean/.test(lower) ? 'Water & Cleaning' : /salary|staff/.test(lower) ? 'Staff Salary' :
        /repair|maintenance/.test(lower) ? 'Maintenance' : 'Other';
      update((d) => { d.expenses.unshift({ id: uid('exp'), date: todayStr(), category, description: text, amount, paidVia: /upi/.test(lower) ? 'UPI' : /bank/.test(lower) ? 'Bank' : 'Cash' }); logActivity(d, `Expense: ${category} ${inr(amount)}`); });
      return { reply: `✅ Expense recorded${name(s)}: ${category} ${inr(amount)}. Total expenses this month: ${inr(deriveStats(getState()).monthExpenses)}.`, changed: true };
    }
    return { reply: `Tell me the expense amount${name(s)} — for example: "Add electricity bill expense 4200".`, changed: false };
  }

  // Notice drafting
  if (/(notice|message)/.test(lower) && /(draft|chey|rayi|raayi|prepare|kavali)/.test(lower)) {
    return draftNotice(text, lower);
  }

  // Today report
  if (/(report|daily report|8 ?pm report|9 ?pm report|report pampu)/.test(lower) && (isQuestion(lower) || /(generate|chey|ivvu|kavali|draft|pampu)/.test(lower))) {
    return { reply: buildTodayReport(s) + '\n\nYou can send or copy this from the Reports page.', changed: false };
  }

  /* -------- actions (executed, then confirmed) -------- */

  // Vacate seat: "AC-12 vacate chey" / "Kavya seat vacate chesindi"
  if (/(vacate|khali chey|teesi|remove)/.test(lower)) {
    const code = seatCodeIn(text);
    const seat = code ? findSeat(s, code) : undefined;
    if (seat?.student) {
      const who = seat.student.name;
      update((d) => { findSeat(d, seat.code)!.student = null; });
      return { reply: `✅ Seat ${seat.code} vacated${name(s)}. ${who}'s record was removed and the seat is now empty.`, changed: true };
    }
    if (seat) return { reply: `Seat ${seat.code} is already empty${name(s)}. Nothing was changed.`, changed: false };
    return { reply: `Tell me which seat to vacate${name(s)} — for example: "Vacate AC-12".`, changed: false };
  }

  // Repair log: "seat AC-12 light flicker avuthundi, repair log chey"
  if (/(repair|flicker|pani cheyatledu|panicheyatledu|not working|broken|leak|sarichey|log chey)/.test(lower) && !isQuestion(lower)) {
    const code = seatCodeIn(text);
    const item =
      /light/.test(lower) ? 'Lights' :
      /\bac\b|cooling/.test(lower) ? 'AC' :
      /fan/.test(lower) ? 'Fan' :
      /water|leak/.test(lower) ? 'Water' :
      /wifi|internet/.test(lower) ? 'Wi-Fi' :
      /chair|seat/.test(lower) ? 'Seat/Chair' : 'General';
    const location = code ? `Seat ${code}` : 'Study Hall';
    const detail = text.replace(/,?\s*repair log chey\.?$/i, '').trim();
    update((d) => {
      d.repairs.unshift({
        id: uid('repair'), title: item, detail, location,
        status: 'OPEN', createdAt: new Date().toISOString(),
      });
    });
    return {
      reply: `🛠️ Repair logged${name(s)}: ${item} — ${location}.\nDetail: "${detail}"\nIt's on the Repairs page. Open repairs now: ${getState().repairs.filter((r) => r.status === 'OPEN').length}.`,
      changed: true,
    };
  }

  // Attendance: "evening attendance 64" / "morning 42 mandi vaccharu"
  const shift = shiftIn(lower);
  if (shift && /(attendance|vaccharu|present|mandi)/.test(lower) && !isQuestion(lower)) {
    const num = lower.match(/(\d{1,3})/);
    if (num) {
      const count = Number(num[1]);
      update((d) => {
        const date = todayStr();
        let row = d.attendance.find((a) => a.date === date);
        if (!row) { row = { date, morning: 0, afternoon: 0, evening: 0 }; d.attendance.push(row); }
        row[shift] = count;
      });
      const a = deriveStats(getState()).todayAttendance;
      return {
        reply: `✅ ${shift[0].toUpperCase() + shift.slice(1)} attendance recorded as ${count}${name(s)}. Today — Morning: ${a.morning}, Afternoon: ${a.afternoon}, Evening: ${a.evening}.`,
        changed: true,
      };
    }
  }


  // Fee reminders / receipts / smart suggestions (admin-only features).
  // The bot never sends WhatsApp itself — it prepares the message and
  // points to the one-tap buttons; only the admin sends.
  if (/(suggestion|suggest|em cheyali|emi cheyali|what should i do|next em|ippudu em)/.test(lower)) {
    const list = smartSuggestions(s);
    if (!list.length)
      return { reply: `Everything looks good right now${name(s)} 🎉 No pending fees, old repairs or empty-seat worries. My smart suggestions are also on the Home page.`, changed: false };
    return {
      reply: `Here is what needs your attention${name(s)} ✨\n${list.map((x) => `${x.icon} ${x.title}`).join('\n')}\n\nThey are on the Home page too, with buttons to act on each one.`,
      changed: false,
    };
  }
  if (/(receipt|raseed|rasid)/.test(lower)) {
    const last = [...s.fees].reverse()[0];
    if (!last)
      return { reply: `No fee payments recorded yet${name(s)}, so there is no receipt to show. Record a payment on the Fees page and the receipt opens right away.`, changed: false };
    return {
      reply: `Here is the latest receipt${name(s)} 🧾\n\n${receiptText(receiptForFee(s, last))}\n\nOn the Fees page, tap Receipt beside any payment to WhatsApp, copy, download or print it. I cannot send it myself — WhatsApp opens for you to tap send.`,
      changed: false,
    };
  }
  if (/(reminder|remind|gurtu chey|gurthu chey|message pampu|msg pampu)/.test(lower) &&
      /(fee|pending|due|overdue|student|evar|who|andar|all)/.test(lower)) {
    const rows = pendingFeeRows(s);
    if (!rows.length)
      return { reply: `No fee reminders needed${name(s)} 🎉 Everyone has paid.`, changed: false };
    const list = rows.slice(0, 10).map((r) =>
      `• ${r.student.name} (${r.seatCode}) — ${inr(r.student.feeAmount)}${r.overdue ? ' OVERDUE' : ''}${r.student.lastRemindedAt ? `, reminded ${r.student.lastRemindedAt}` : ''}`).join('\n');
    const first = rows[0];
    return {
      reply: `${rows.length} student${rows.length === 1 ? '' : 's'} need a fee reminder${name(s)}:\n${list}${rows.length > 10 ? `\n…and ${rows.length - 10} more` : ''}\n\nOpen Fees → Pending / overdue fees and tap Remind beside each name — WhatsApp opens with the message ready, you tap send. I never send messages myself.\n\nExample message for ${first.student.name}:\n${feeReminderMessage(s, first)}`,
      changed: false,
    };
  }

  // Fee payment: "Kavya ₹1500 fee kattindi" / "collected 12500 from 8 students"
  if (/(fee|kattindi|kattadu|kattaru|paid|collected|collection)/.test(lower) && !isQuestion(lower) && !/(join|admission|new student|kotha student)/.test(lower)) {
    const amount = amountIn(text);
    const code = seatCodeIn(text);
    const seatByCode = code ? findSeat(s, code) : undefined;
    const nameHit = text.match(/^([A-Za-z][A-Za-z ]{1,30}?)\s+(?:₹|rs\.?|\d|fee|paid|katt)/i);
    const feeName = nameHit ? nameHit[1].replace(/\b(male|female|abbayi|abbai|ammayi|ammai|boy|girl)\b/gi, ' ').trim() : '';
    const seatByName = feeName ? findStudentSeat(s, feeName) : undefined;
    const seat = seatByCode?.student ? seatByCode : seatByName;
    if (amount) {
      update((d) => {
        d.fees.push({
          id: uid('fee'), date: todayStr(),
          studentName: seat?.student?.name ?? (feeName || 'Collection'),
          seatCode: seat?.code, amount,
          expiryDate: seat ? addDays(todayStr(), 30) : undefined,
        });
        if (seat) {
          const target = findSeat(d, seat.code)!;
          target.student!.feeStatus = 'PAID';
          target.student!.expiryDate = addDays(todayStr(), 30);
        }
      });
      const t = deriveStats(getState()).todayFees;
      return {
        reply: seat
          ? `✅ Fee of ${inr(amount)} recorded for ${seat.student!.name} (${seat.code})${name(s)}. Status is PAID, valid until ${addDays(todayStr(), 30)}. The receipt is on the Fees page (tap Receipt to WhatsApp it). Today's total collection: ${inr(t.total)} (${t.count} payments).`
          : `✅ Fee collection of ${inr(amount)} recorded${name(s)}. Today's total: ${inr(t.total)} (${t.count} payments). Tell me the student name or seat and I'll mark their status PAID too.`,
        changed: true,
      };
    }
    return { reply: `Tell me how much fee was collected${name(s)} — for example: "Kavya paid 1500 fee".`, changed: false };
  }

  // Admission: "Kavya AC-12 seat ki join ayindi, fee 1500" / "add Ravi to NA-05"
  if (/(join|admission|add|assign|seat ki|kotha student|new student)/.test(lower) && !isQuestion(lower)) {
    const code = seatCodeIn(text);
    const nameHit =
      text.match(/(?:add|assign)\s+([A-Za-z][A-Za-z ]{1,30}?)\s+(?:to|ki)\b/i) ||
      text.match(/^([A-Za-z][A-Za-z ]{1,30}?)\s+(?:AC|NA|A)-?\d/i) ||
      text.match(/([A-Za-z][A-Za-z ]{1,30}?)\s+(?:join|admission)/i);
    if (code && nameHit) {
      const seat = findSeat(s, code);
      if (!seat) return { reply: `There is no seat ${code}${name(s)}. Seats run from AC-01 to AC-${String(s.settings.acSeats).padStart(2, '0')} and NA-01 to NA-${String(s.settings.nonAcSeats).padStart(2, '0')} (hall capacity ${s.settings.acSeats + s.settings.nonAcSeats}).`, changed: false };
      if (seat.student && !/(shared|dual|second|rendova|share)/.test(lower)) return { reply: `Seat ${code} already has ${seat.student.name}${name(s)}. Say "shared" to add as a shared seat, or choose another seat. Nothing was changed.`, changed: false };
      if (seat.student && seat.student2) return { reply: `Seat ${code} already has two students${name(s)} (${seat.student.name}, ${seat.student2.name}). There is no room for another.`, changed: false };
      const fee = amountIn(text) ?? 0;
      const gender = genderIn(lower);
      const studentName = nameHit[1]
        .replace(/\b(male|female|abbayi|abbai|ammayi|ammai|boy|girl)\b/gi, ' ')
        .trim().replace(/\s+/g, ' ');
      const asSecond = Boolean(seat.student);
      update((d) => {
        const target = findSeat(d, code)!;
        const rec: import('./store.ts').Student = {
          name: studentName, gender: gender ?? undefined, feeAmount: fee,
          feeStatus: (fee > 0 && /(paid|katt)/.test(lower) ? 'PAID' : 'PENDING') as 'PAID' | 'PENDING',
          joinedDate: todayStr(), expiryDate: addDays(todayStr(), 30),
          shift: (shift ?? 'full') as import('./store.ts').Student['shift'],
        };
        if (asSecond) target.student2 = rec; else target.student = rec;
        logActivity(d, `Admission: ${studentName} → ${code}${asSecond ? ' (shared)' : ''}`);
      });
      return {
        reply: `✅ ${studentName} added to seat ${code}${asSecond ? ' as a shared seat' : ''}${name(s)}${gender ? ` (${gender === 'FEMALE' ? 'female, pink seat' : 'male, blue seat'})` : ''}. Fee ${inr(fee)}, status ${fee > 0 && /(paid|katt)/.test(lower) ? 'PAID' : 'PENDING'}, expiry ${addDays(todayStr(), 30)}. Active students now: ${deriveStats(getState()).totalStudents}.`,
        changed: true,
      };
    }
    return { reply: `For an admission, tell me the student name and seat${name(s)} — for example: "Kavya female joined seat AC-12, fee 1500".`, changed: false };
  }

  /* -------- exact data answers -------- */
  if (isQuestion(lower) || /(entha|enni|eni\b|how many|how much|chair|seating|non[- ]?ac|ammayi|ammai|abbayi|abbai|female|male|gender|members?|people|persons?)/.test(lower)) {
    if (/(female|male|ammayi|ammai|abbayi|abbai|gender)/.test(lower)) {
      const asked = genderIn(lower);
      const both = /female/.test(lower) && /\bmale\b/.test(lower.replace(/female/g, ''));
      const unknown = st.genderUnknownCount ? ` Gender is not set for ${st.genderUnknownCount} student${st.genderUnknownCount === 1 ? '' : 's'} yet — set it in the seat editor or Excel Gender column and their seats will turn blue/pink.` : '';
      if (asked && !both && !/gender/.test(lower)) {
        const n = asked === 'FEMALE' ? st.femaleCount : st.maleCount;
        const other = asked === 'FEMALE' ? st.maleCount : st.femaleCount;
        return {
          reply: `There are ${n} ${asked === 'FEMALE' ? 'female' : 'male'} students${name(s)} (${asked === 'FEMALE' ? 'pink' : 'blue'} seats). ${asked === 'FEMALE' ? 'Male' : 'Female'} students: ${other}. Total students: ${st.totalStudents}.${unknown}`,
          changed: false,
        };
      }
      return {
        reply: `Male students: ${st.maleCount} (blue seats), female students: ${st.femaleCount} (pink seats)${name(s)}. Total students: ${st.totalStudents}.${unknown}`,
        changed: false,
      };
    }
    if (/(pending|due|kattaledu|overdue)/.test(lower) && /(fee|student|evaru|who)/.test(lower)) {
      const pending = s.seats.filter((x) => x.student?.feeStatus === 'PENDING');
      if (!pending.length) return { reply: `No pending fees${name(s)} 🎉 Everyone has paid.`, changed: false };
      const list = pending.slice(0, 15).map((x) => `• ${x.student!.name} (${x.code}) — ${inr(x.student!.feeAmount)}`).join('\n');
      return { reply: `${pending.length} students have pending fees${name(s)}, totalling ${inr(st.pendingFeeAmount)}:\n${list}`, changed: false };
    }
    if (/(fee|collection|collect)/.test(lower)) {
      return { reply: `Fees collected today: ${inr(st.todayFees.total)} (${st.todayFees.count} payments)${name(s)}. Pending: ${st.pendingFeeCount} students, ${inr(st.pendingFeeAmount)}.`, changed: false };
    }
    if (/(attendance|vaccharu|present)/.test(lower)) {
      const a = st.todayAttendance;
      return { reply: `Today's attendance${name(s)} — Morning: ${a.morning}, Afternoon: ${a.afternoon}, Evening: ${a.evening}.`, changed: false };
    }
    if (/(repair|issue|problem)/.test(lower)) {
      const open = s.repairs.filter((r) => r.status === 'OPEN');
      if (!open.length) return { reply: `No open repairs${name(s)} ✓`, changed: false };
      return { reply: `There are ${open.length} open repairs${name(s)}:\n${open.slice(0, 10).map((r) => `• ${r.title} (${r.location}) — ${r.detail}`).join('\n')}`, changed: false };
    }
    if (/(seat|chair|seating|capacity|empty|khali|vacant|non[- ]?ac|\bac\b)/.test(lower)) {
      const emptyAc = s.seats.filter((x) => x.zone === 'AC' && !x.student).map((x) => x.code);
      const emptyNa = s.seats.filter((x) => x.zone === 'NON_AC' && !x.student).map((x) => x.code);
      const asksNonAc = /non[- ]?ac/.test(lower);
      const asksAcOnly = !asksNonAc && /\bac\b/.test(lower);
      if (asksNonAc && !/\bac\b/.test(lower.replace(/non[- ]?ac/g, ''))) {
        return { reply: `There are ${st.naTotal} Non-AC seats${name(s)}. Empty right now: ${emptyNa.length}.\nEmpty: ${capList(emptyNa)}`, changed: false };
      }
      if (asksAcOnly) {
        return { reply: `There are ${st.acTotal} AC seats${name(s)}. Empty right now: ${emptyAc.length}.\nEmpty: ${capList(emptyAc)}`, changed: false };
      }
      return {
        reply: `Hall capacity is ${st.totalSeats} seats in total${name(s)} — AC ${st.acTotal}, Non-AC ${st.naTotal}. Empty right now: ${st.empty} (AC ${emptyAc.length}, Non-AC ${emptyNa.length}).\nAC empty: ${capList(emptyAc)}\nNon-AC empty: ${capList(emptyNa)}`,
        changed: false,
      };
    }
    if (/(student|members?|people|persons?|admission|occupancy|entha mandi|mandi unnaru)/.test(lower)) {
      const acStudents = s.seats.filter((x) => x.zone === 'AC').reduce((n, x) => n + (x.student ? 1 : 0) + (x.student2 ? 1 : 0), 0);
      const naStudents = st.totalStudents - acStudents;
      return {
        reply: `There ${st.totalStudents === 1 ? 'is' : 'are'} ${st.totalStudents} member${st.totalStudents === 1 ? '' : 's'} in total (${st.totalStudents} active student${st.totalStudents === 1 ? '' : 's'})${name(s)} — AC: ${acStudents} student${acStudents === 1 ? '' : 's'} (${st.acOccupied}/${st.acTotal} seats occupied), Non-AC: ${naStudents} student${naStudents === 1 ? '' : 's'} (${st.naOccupied}/${st.naTotal} seats occupied). New admissions today: ${st.todayAdmissions}. Empty seats: ${st.empty}.`,
        changed: false,
      };
    }
  }

  return null; // needs AI / general chat
}

function systemPrompt(s: HallState): string {
  const st = deriveStats(s);
  const memories = s.memories.map((m) => `- ${m.title}: ${m.content}`).join('\n');
  return [
    `You are deepuu, the friendly assistant inside the Radha Study Hall app.`,
    `Talk warm and playful like a close friend, always in clear English. The user may write Telugu transliteration — understand it, but reply in English. Only if they write in Telugu script may you reply in Telugu script. Short replies, 1-4 lines unless asked for more. No markdown asterisks, no headings.`,
    s.userName
      ? `The user's name is ${s.userName}. Call them ${s.userName} naturally, not in every line.`
      : `You do not know the user's name yet. Never assume one; if it comes up, ask.`,
    `Live hall data (only source of truth, never invent numbers): Hall capacity ${st.totalSeats} seats (AC ${s.settings.acSeats}, Non-AC ${s.settings.nonAcSeats}), active students ${st.occupied}/${st.totalSeats} (AC ${st.acOccupied}/${st.acTotal}, Non-AC ${st.naOccupied}/${st.naTotal}), empty seats ${st.empty}, male students ${st.maleCount}, female students ${st.femaleCount}, gender not set ${st.genderUnknownCount}, fees collected today ₹${st.todayFees.total} from ${st.todayFees.count} payments, fees pending ${st.pendingFeeCount} students (₹${st.pendingFeeAmount}), attendance today morning ${st.todayAttendance.morning} afternoon ${st.todayAttendance.afternoon} evening ${st.todayAttendance.evening}, open repairs ${st.openRepairs}, new admissions today ${st.todayAdmissions}, waitlist ${st.waitlistCount}, this month collected ₹${st.monthFees}, expenses ₹${st.monthExpenses}, net ₹${st.monthNet}.`,
    `You cannot execute actions yourself in this chat path; admissions, fees, attendance, repairs and notices are handled by the app when the user states them plainly. Never claim you changed records. If data is missing or zero, say so honestly.`,
    memories ? `Learned memories:\n${memories}` : '',
  ].filter(Boolean).join('\n');
}

/** Human-readable cause for an AI failure code, so the next failure
 *  tells us WHY (missing session vs no key vs Gemini quota/error)
 *  instead of a generic "could not reach my AI brain". */
export function describeAiError(code: string, status?: number): string {
  switch (code) {
    case 'unauthorized':
      return 'my AI brain needs your signed-in session, and this browser did not send it. Please lock and unlock the app once in this same browser, then try again';
    case 'no_api_key':
      return 'my AI brain is not set up on the server yet (the Gemini key is missing in Netlify settings)';
    case 'gemini_error':
      return status === 429
        ? 'my AI brain hit its free usage limit for now (Gemini quota). Please try again after some time'
        : `the AI service returned an error${status ? ` (${status})` : ''}. Please try again in a moment`;
    case 'gemini_empty':
      return 'the AI service replied empty that time. Please ask again';
    case 'gemini_unreachable':
    case 'network_error':
      return 'I could not reach the AI service — please check the internet and try again';
    case 'timeout':
      return 'the AI service took too long to reply. Please try again';
    default:
      return 'I could not reach my AI brain for that one. Please try again in a moment';
  }
}

/** Full chat entry: local first, Gemini for the rest, honest fallback. */
export async function chat(rawText: string, attachment?: ChatAttachment): Promise<BotReply> {
  const hasAttachment = Boolean(attachment?.image || attachment?.dataContext);
  if (!hasAttachment) {
    const local = handleLocally(rawText);
    if (local) return { ...local, reply: clean(local.reply) };
  } else {
    learnNameFrom(rawText);
  }

  const s = getState();
  const st = deriveStats(s);
  const question = rawText.trim() || (attachment?.image
    ? 'Please read this image carefully and tell me what it shows. If it is a fee receipt, seating chart, notice or list, pull out the names, amounts, dates and seat numbers.'
    : 'Please read the attached file and summarise what it contains. Point out anything important for the study hall.');
  const message = attachment?.dataContext
    ? `${question}\n\n--- Attached data (${attachment.fileName}) ---\n${attachment.dataContext}`
    : question;
  let aiErrorCode = 'network_error';
  let aiErrorStatus: number | undefined;
  let aiErrorReason = '';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch('/.netlify/functions/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        system: systemPrompt(s) + (hasAttachment
          ? '\nThe user attached a file. Read it carefully and answer from its actual contents. Never invent details that are not in the attachment. If it looks like seating or fee data, summarise the key rows and totals. You still cannot change records yourself; if the app offers an import button, tell the user to review the preview and confirm.'
          : ''),
        history: s.chat.slice(-12).map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', text: m.text })),
        message,
        ...(attachment?.image ? { image: attachment.image } : {}),
      }),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.reply?.trim()) return { reply: clean(data.reply), changed: false };
    aiErrorCode = res.ok
      ? 'gemini_empty'
      : (typeof data?.code === 'string' && data.code) ||
        (typeof data?.error === 'string' && data.error) ||
        `http_${res.status}`;
    aiErrorStatus = typeof data?.status === 'number' ? data.status : res.status;
    aiErrorReason = typeof data?.reason === 'string' ? data.reason : '';
  } catch (err: any) {
    aiErrorCode = err?.name === 'AbortError' ? 'timeout' : 'network_error';
  } finally {
    clearTimeout(timeout);
  }
  // Short diagnostic in the console + a cause-specific fallback below,
  // so the next failure says exactly which path broke.
  console.warn('[deepuu ai]', aiErrorCode, aiErrorStatus ?? '', aiErrorReason);
  const cause = describeAiError(aiErrorCode, aiErrorStatus);

  if (attachment?.image) {
    return {
      reply: `I received your picture${name(s)}, but reading images needs my AI brain, and ${cause} 🙈 Nothing was changed. (${aiErrorCode})`,
      changed: false,
    };
  }
  if (attachment?.dataContext) {
    return {
      reply: `I received ${attachment.fileName}${name(s)} and parsed it, but ${cause}, so I cannot summarise it yet 🙈 If it is seating data, you can still use the import preview button below — nothing changes until you confirm. (${aiErrorCode})`,
      changed: false,
    };
  }
  return {
    reply: `I am here${name(s)} 😊 For that one, ${cause}. I can still help from live hall data: ${st.totalStudents} students enrolled, ${st.empty} seats empty, ${inr(st.todayFees.total)} collected today. Ask me about members, seats, fees or attendance, or tell me an admission, fee or repair update and I will record it. (${aiErrorCode})`,
    changed: false,
  };
}
