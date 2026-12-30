var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};

// src/store.ts
var store_exports = {};
__export(store_exports, {
  STORE_KEY: () => STORE_KEY,
  __resetStore: () => __resetStore,
  addDays: () => addDays,
  buildTodayReport: () => buildTodayReport,
  deriveStats: () => deriveStats,
  emptySeats: () => emptySeats,
  emptyState: () => emptyState,
  findSeat: () => findSeat,
  findStudentSeat: () => findStudentSeat,
  getState: () => getState,
  subscribe: () => subscribe,
  todayStr: () => todayStr,
  uid: () => uid,
  update: () => update
});
var STORE_KEY = "radha_v2_store";
function todayStr(d = /* @__PURE__ */ new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function addDays(dateStr, days) {
  const d = /* @__PURE__ */ new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + days);
  return todayStr(d);
}
function emptySeats() {
  const seats = [];
  for (let i = 1; i <= 55; i++)
    seats.push({ code: `AC-${String(i).padStart(2, "0")}`, zone: "AC", student: null });
  for (let i = 1; i <= 45; i++)
    seats.push({ code: `NA-${String(i).padStart(2, "0")}`, zone: "NON_AC", student: null });
  return seats;
}
function emptyState() {
  return {
    version: 2,
    seats: emptySeats(),
    fees: [],
    attendance: [],
    repairs: [],
    notices: [],
    chat: [],
    memories: [],
    userName: null,
    migratedFromV1: false
  };
}
function migrateFromV1(state2) {
  try {
    const rawSeats = localStorage.getItem("radha_netlify_seats_v1");
    if (rawSeats) {
      const old = JSON.parse(rawSeats);
      if (Array.isArray(old)) {
        for (const rec of old) {
          const seat = state2.seats.find((s) => s.code === rec?.seatCode);
          const occ = rec?.occupant;
          if (seat && occ && typeof occ.name === "string" && occ.name.trim()) {
            seat.student = {
              name: occ.name.trim(),
              phone: occ.phone || void 0,
              feeAmount: Number(occ.monthlyFee) || 0,
              feeStatus: occ.feeStatus === "PAID" ? "PAID" : "PENDING",
              joinedDate: (occ.admissionDate || todayStr()).slice(0, 10),
              expiryDate: (occ.validUntil || addDays(todayStr(), 30)).slice(0, 10)
            };
          }
        }
      }
    }
    const rawStats = localStorage.getItem("radha_study_hall_stats_v2");
    if (rawStats) {
      const stats = JSON.parse(rawStats);
      const tickets = Array.isArray(stats?.recentMaintenance) ? stats.recentMaintenance : [];
      for (const t of tickets) {
        const title = t?.itemName || t?.item || "";
        const detail = t?.issueDescription || t?.issue || "";
        if (!title && !detail) continue;
        state2.repairs.push({
          id: String(t.id || "rep-" + Math.random().toString(36).slice(2, 8)),
          title: title || "Repair",
          detail,
          location: t.location || "Study Hall",
          status: t.status === "RESOLVED" ? "RESOLVED" : "OPEN",
          createdAt: t.reportedDate || (/* @__PURE__ */ new Date()).toISOString()
        });
      }
    }
    const rawMem = localStorage.getItem("radha_jarvis_memories_v2");
    if (rawMem) {
      const mems = JSON.parse(rawMem);
      if (Array.isArray(mems)) {
        for (const m of mems) {
          if (m?.title && m?.content && m.title !== "User Name") {
            state2.memories.push({
              id: String(m.id || "mem-" + Math.random().toString(36).slice(2, 8)),
              title: String(m.title),
              content: String(m.content),
              learnedAt: m.learnedAt || (/* @__PURE__ */ new Date()).toISOString()
            });
          }
          if (m?.title === "User Name") {
            const hit = String(m.content).match(/name is ([A-Za-z ]+?)\./);
            if (hit) state2.userName = hit[1].trim();
          }
        }
      }
    }
    const rawChat = localStorage.getItem("radha_jarvis_chat_history_v1");
    if (rawChat) {
      const parsed = JSON.parse(rawChat);
      const msgs = Array.isArray(parsed?.messages) ? parsed.messages : [];
      state2.chat = msgs.slice(-80).map((m, i) => ({
        id: String(m.id || "old-" + i),
        role: m.sender === "user" ? "user" : "bot",
        text: String(m.text || ""),
        at: m.timestamp || (/* @__PURE__ */ new Date()).toISOString()
      })).filter((m) => m.text);
    }
  } catch {
  }
  state2.migratedFromV1 = true;
  return state2;
}
var state = null;
var listeners = /* @__PURE__ */ new Set();
function getState() {
  if (state) return state;
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.version === 2 && Array.isArray(parsed.seats) && parsed.seats.length === 100) {
        state = parsed;
        return state;
      }
    }
  } catch {
  }
  state = migrateFromV1(emptyState());
  persist();
  return state;
}
function persist() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
  }
}
function update(mutator) {
  const current = getState();
  const draft = JSON.parse(JSON.stringify(current));
  mutator(draft);
  state = draft;
  persist();
  listeners.forEach((fn) => fn());
  return state;
}
function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function __resetStore() {
  state = null;
  try {
    localStorage.removeItem(STORE_KEY);
  } catch {
  }
}
function deriveStats(s, date = todayStr()) {
  const occupiedSeats = s.seats.filter((x) => x.student);
  const pending = occupiedSeats.filter((x) => x.student.feeStatus === "PENDING");
  const soonLimit = addDays(date, 3);
  const todayFeeRows = s.fees.filter((f) => f.date === date);
  return {
    totalSeats: s.seats.length,
    occupied: occupiedSeats.length,
    empty: s.seats.length - occupiedSeats.length,
    acOccupied: s.seats.filter((x) => x.zone === "AC" && x.student).length,
    acTotal: s.seats.filter((x) => x.zone === "AC").length,
    naOccupied: s.seats.filter((x) => x.zone === "NON_AC" && x.student).length,
    naTotal: s.seats.filter((x) => x.zone === "NON_AC").length,
    pendingFeeCount: pending.length,
    pendingFeeAmount: pending.reduce((sum, x) => sum + (x.student.feeAmount || 0), 0),
    expiringSoon: occupiedSeats.filter((x) => x.student.expiryDate >= date && x.student.expiryDate <= soonLimit).map((x) => ({ seatCode: x.code, name: x.student.name, expiryDate: x.student.expiryDate })),
    todayAdmissions: occupiedSeats.filter((x) => x.student.joinedDate === date).length,
    todayFees: {
      total: todayFeeRows.reduce((sum, f) => sum + f.amount, 0),
      count: todayFeeRows.length
    },
    todayAttendance: s.attendance.find((a) => a.date === date) ?? { date, morning: 0, afternoon: 0, evening: 0 },
    openRepairs: s.repairs.filter((r) => r.status === "OPEN").length
  };
}
function findSeat(s, code) {
  const norm = code.toUpperCase().replace(/\s+/g, "");
  return s.seats.find((x) => x.code === norm || x.code.replace("-", "") === norm);
}
function findStudentSeat(s, name2) {
  const q = name2.trim().toLowerCase();
  if (!q) return void 0;
  return s.seats.find((x) => x.student && x.student.name.toLowerCase() === q) || s.seats.find((x) => x.student && x.student.name.toLowerCase().includes(q));
}
var uid = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
function buildTodayReport(s, date = todayStr()) {
  const st = deriveStats(s, date);
  const nice = (/* @__PURE__ */ new Date(date + "T00:00:00")).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
  const open = s.repairs.filter((r) => r.status === "OPEN");
  const lines = [
    `\u{1F4CB} RADHA STUDY HALL \u2013 DAILY REPORT`,
    `\u{1F4C5} ${nice}`,
    ``,
    `\u{1F465} Active students: ${st.occupied}/${st.totalSeats} (AC ${st.acOccupied}/${st.acTotal}, Non-AC ${st.naOccupied}/${st.naTotal})`,
    `\u{1F195} New admissions today: ${st.todayAdmissions}`,
    `\u{1F4B0} Fee collected today: \u20B9${st.todayFees.total.toLocaleString("en-IN")} (${st.todayFees.count} payments)`,
    `\u23F3 Fees pending: ${st.pendingFeeCount} students (\u20B9${st.pendingFeeAmount.toLocaleString("en-IN")})`,
    `\u{1F550} Attendance \u2014 Morning: ${st.todayAttendance.morning}, Afternoon: ${st.todayAttendance.afternoon}, Evening: ${st.todayAttendance.evening}`,
    `\u{1F6E0}\uFE0F Open repairs: ${st.openRepairs}`
  ];
  for (const r of open.slice(0, 5)) lines.push(`   \u2022 ${r.title} (${r.location}) \u2014 ${r.detail}`);
  if (st.expiringSoon.length) {
    lines.push(`\u26A0\uFE0F Expiring in 3 days: ${st.expiringSoon.map((e) => `${e.name} (${e.seatCode}, ${e.expiryDate})`).join(", ")}`);
  }
  lines.push(``, `\u2014 Radha Study Hall`);
  return lines.join("\n");
}

// src/bot.ts
var bot_exports = {};
__export(bot_exports, {
  chat: () => chat,
  handleLocally: () => handleLocally,
  learnNameFrom: () => learnNameFrom
});
var clean = (t) => t.replace(/\*\*/g, "").replace(/\*/g, "").trim();
var name = (s) => s.userName ? ` ${s.userName}` : "";
var inr = (n) => `\u20B9${n.toLocaleString("en-IN")}`;
function isQuestion(lower) {
  return lower.endsWith("?") || /^(how|what|who|when|where|why|which|is|are|can|do|does|entha|enni|evaru|eppudu|ekkada|enduku|emiti|ela)\b/.test(lower) || /\b(entha mandi|enni unnayi|cheppu|telusa)\b/.test(lower);
}
function seatCodeIn(text) {
  const m = text.toUpperCase().match(/\b(AC|NA|A)-?(\d{1,2})\b/);
  if (!m) return null;
  const zone = m[1] === "NA" ? "NA" : "AC";
  return `${zone}-${m[2].padStart(2, "0")}`;
}
function amountIn(text) {
  const m = text.replace(/,/g, "").match(/(?:₹|rs\.?\s*)?(\d{3,6})\b/i);
  return m ? Number(m[1]) : null;
}
function shiftIn(lower) {
  if (/\bmorning\b/.test(lower)) return "morning";
  if (/\bafternoon\b/.test(lower)) return "afternoon";
  if (/\bevening\b/.test(lower)) return "evening";
  return null;
}
function learnNameFrom(text) {
  const patterns = [
    /na peru\s+([A-Za-z]{3,20})(?!\s*(?:enti|kaadhu|kadu))/gi,
    /\b([A-Za-z]{3,20})\s*,\s*nithinu+\s*(?:kaadhu|kadu)/gi,
    /(?:my name is|call me)\s+([A-Za-z]{3,20})/gi
  ];
  const hits = [];
  for (const re of patterns) for (const m of text.matchAll(re)) hits.push(m[1]);
  const valid = hits.filter((n) => !/^(enti|emiti|nithinu+)$/i.test(n));
  if (!valid.length) return null;
  const pretty = valid[valid.length - 1];
  const cased = pretty.charAt(0).toUpperCase() + pretty.slice(1).toLowerCase();
  if (getState().userName !== cased) {
    update((d) => {
      d.userName = cased;
    });
    return cased;
  }
  return null;
}
function draftNotice(text, lower) {
  const date = /\b(repu|tomorrow)\b/.test(lower) ? addDays(todayStr(), 1) : todayStr();
  const shift = shiftIn(lower);
  const nice = (/* @__PURE__ */ new Date(date + "T00:00:00")).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
  let topic = "Important Announcement";
  let body = "Dear Students,\n\nPlease follow the study hall guidelines and maintain discipline at all times.\n\nThank you for your cooperation.";
  if (/(silence|quiet|noise|phone)/.test(lower)) {
    topic = "Strict Silent Study Zone";
    body = "Dear Students,\n\nPlease maintain complete silence inside the study hall.\n1. Mobile phones must stay on silent mode.\n2. Phone calls are allowed only outside the hall.\n3. No whispering or group discussions inside.\n\nThank you for respecting everyone's preparation time.";
  } else if (/(fee|dues|payment)/.test(lower)) {
    topic = "Monthly Fee Payment Reminder";
    body = "Dear Students,\n\nThis is a friendly reminder to complete your monthly fee payment on or before your due date to keep your seat reserved.\n\nThank you for your cooperation.";
  } else if (/(holiday|closed|leave)/.test(lower)) {
    topic = "Study Hall Holiday Notice";
    body = "Dear Students,\n\nRadha Study Hall will remain closed on the above date. Regular timings resume the next day.\n\nThank you.";
  } else if (/(power|electricity|maintenance|ac\b)/.test(lower)) {
    topic = "Scheduled Maintenance Notice";
    body = "Dear Students,\n\nScheduled maintenance will be carried out on the above date. Power backup will keep lights and Wi-Fi running.\n\nThank you for your patience.";
  }
  const notice = [
    "\u{1F4E2} RADHA STUDY HALL \u2013 OFFICIAL NOTICE",
    `\u{1F4C5} ${nice}`,
    shift ? `\u{1F550} ${shift[0].toUpperCase() + shift.slice(1)} shift students ki ee notice varthisthundi.` : "",
    "",
    `Topic: ${topic}`,
    "",
    body,
    "",
    "\u2014 Management, Radha Study Hall"
  ].filter((l) => l !== "").join("\n");
  update((d) => {
    d.notices.unshift({ id: uid("notice"), date, shift: shift ?? void 0, topic, body: notice, createdAt: (/* @__PURE__ */ new Date()).toISOString() });
  });
  return {
    reply: `\u270D\uFE0F Notice ready${name(getState())}, chudu:

${notice}

Copy button tho WhatsApp lo paste cheyachu. Edaina marchala?`,
    changed: true
  };
}
function handleLocally(rawText) {
  const text = rawText.trim();
  const lower = text.toLowerCase();
  const learned = learnNameFrom(text);
  const s = getState();
  const st = deriveStats(s);
  if (learned && /(peru|name|call me|kaadhu|kadu)/.test(lower) && !isQuestion(lower)) {
    return { reply: `Sare ${learned}, gurthu pettukunna \u2713 Inka ninnu ${learned} ane pilustha.`, changed: true };
  }
  if (/(na peru enti|what is my name)/.test(lower)) {
    return {
      reply: s.userName ? `Nee peru ${s.userName} \u{1F60A}` : `Nuvvu inka nee peru cheppaledu naaku. Cheppu, gurthu pettukunta.`,
      changed: false
    };
  }
  if (/^(hi|hii+|hello|hey+|namaste)\b/.test(lower) && text.length < 40) {
    return {
      reply: `Heyy${name(s)} \u{1F44B} Nenu deepuu, nee study hall chusukuntunna.

Em cheyamantav? Students/fees/attendance adugu, admission leda fee update cheppu record chestha, seat/repair issue unte cheppu, notice kavala draft chestha.

Cheppu, em pani undi?`,
      changed: false
    };
  }
  if (/(what can you do|em cheyagalaru|emi cheyagalaru|help)/.test(lower)) {
    return {
      reply: `Cheppu${name(s)}, nenu nee study hall panulu anni chustha \u{1F604}
\u2022 Students, seats, fees, attendance \u2014 real data tho answer istha
\u2022 Admission, fee collection, attendance record chestha
\u2022 Seat assign, vacate chestha
\u2022 Repairs log chestha, notices draft chestha
\u2022 Nuvvu cheppina peru mariyu rules gurthu pettukunta

Em kavalo adugu, chesestha.`,
      changed: false
    };
  }
  if (/(notice|message)/.test(lower) && /(draft|chey|rayi|raayi|prepare|kavali)/.test(lower)) {
    return draftNotice(text, lower);
  }
  if (/(report|daily report|8 ?pm report)/.test(lower) && (isQuestion(lower) || /(generate|chey|ivvu|kavali|draft)/.test(lower))) {
    return { reply: buildTodayReport(s), changed: false };
  }
  if (/(vacate|khali chey|teesi|remove)/.test(lower)) {
    const code = seatCodeIn(text);
    const seat = code ? findSeat(s, code) : void 0;
    if (seat?.student) {
      const who = seat.student.name;
      update((d) => {
        findSeat(d, seat.code).student = null;
      });
      return { reply: `\u2705 ${seat.code} seat vacate chesa${name(s)}. ${who} record teesesa, seat ippudu empty.`, changed: true };
    }
    if (seat) return { reply: `${seat.code} seat already empty${name(s)}, evaru leru andulo. Em change cheyaledu.`, changed: false };
    return { reply: `E seat vacate cheyalo cheppu${name(s)} \u2014 example: "AC-12 vacate chey".`, changed: false };
  }
  if (/(repair|flicker|pani cheyatledu|panicheyatledu|not working|broken|leak|sarichey|log chey)/.test(lower) && !isQuestion(lower)) {
    const code = seatCodeIn(text);
    const item = /light/.test(lower) ? "Lights" : /\bac\b|cooling/.test(lower) ? "AC" : /fan/.test(lower) ? "Fan" : /water|leak/.test(lower) ? "Water" : /wifi|internet/.test(lower) ? "Wi-Fi" : /chair|seat/.test(lower) ? "Seat/Chair" : "General";
    const location = code ? `Seat ${code}` : "Study Hall";
    const detail = text.replace(/,?\s*repair log chey\.?$/i, "").trim();
    update((d) => {
      d.repairs.unshift({
        id: uid("repair"),
        title: item,
        detail,
        location,
        status: "OPEN",
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      });
    });
    return {
      reply: `\u{1F6E0}\uFE0F Repair log chesa${name(s)}: ${item} \u2014 ${location}.
Detail: "${detail}"
Repairs page lo kanipisthundi, open repairs ippudu ${getState().repairs.filter((r) => r.status === "OPEN").length}.`,
      changed: true
    };
  }
  const shift = shiftIn(lower);
  if (shift && /(attendance|vaccharu|present|mandi)/.test(lower) && !isQuestion(lower)) {
    const num = lower.match(/(\d{1,3})/);
    if (num) {
      const count = Number(num[1]);
      update((d) => {
        const date = todayStr();
        let row = d.attendance.find((a2) => a2.date === date);
        if (!row) {
          row = { date, morning: 0, afternoon: 0, evening: 0 };
          d.attendance.push(row);
        }
        row[shift] = count;
      });
      const a = deriveStats(getState()).todayAttendance;
      return {
        reply: `\u2705 ${shift} attendance ${count} ga record chesa${name(s)}. Ivala \u2014 Morning: ${a.morning}, Afternoon: ${a.afternoon}, Evening: ${a.evening}.`,
        changed: true
      };
    }
  }
  if (/(fee|kattindi|kattadu|kattaru|paid|collected|collection)/.test(lower) && !isQuestion(lower) && !/(join|admission|new student|kotha student)/.test(lower)) {
    const amount = amountIn(text);
    const code = seatCodeIn(text);
    const seatByCode = code ? findSeat(s, code) : void 0;
    const nameHit = text.match(/^([A-Za-z][A-Za-z ]{1,30}?)\s+(?:₹|rs\.?|\d|fee|paid|katt)/i);
    const seatByName = nameHit ? findStudentSeat(s, nameHit[1]) : void 0;
    const seat = seatByCode?.student ? seatByCode : seatByName;
    if (amount) {
      update((d) => {
        d.fees.push({
          id: uid("fee"),
          date: todayStr(),
          studentName: seat?.student?.name ?? (nameHit ? nameHit[1].trim() : "Collection"),
          seatCode: seat?.code,
          amount
        });
        if (seat) {
          const target = findSeat(d, seat.code);
          target.student.feeStatus = "PAID";
          target.student.expiryDate = addDays(todayStr(), 30);
        }
      });
      const t = deriveStats(getState()).todayFees;
      return {
        reply: seat ? `\u2705 ${seat.student.name} (${seat.code}) fee ${inr(amount)} record chesa${name(s)}. Status PAID, expiry ${addDays(todayStr(), 30)} varaku. Ivala total collection ${inr(t.total)} (${t.count} payments).` : `\u2705 Fee collection ${inr(amount)} record chesa${name(s)}. Ivala total ${inr(t.total)} (${t.count} payments). Student peru/seat chepthe valla status kuda PAID ga marchutha.`,
        changed: true
      };
    }
    return { reply: `Entha fee collect ayindo cheppu${name(s)} \u2014 example: "Kavya 1500 fee kattindi".`, changed: false };
  }
  if (/(join|admission|add|assign|seat ki|kotha student|new student)/.test(lower) && !isQuestion(lower)) {
    const code = seatCodeIn(text);
    const nameHit = text.match(/^([A-Za-z][A-Za-z ]{1,30}?)\s+(?:AC|NA|A)-?\d/i) || text.match(/(?:add|assign)\s+([A-Za-z][A-Za-z ]{1,30}?)\s+(?:to|ki)\b/i) || text.match(/([A-Za-z][A-Za-z ]{1,30}?)\s+(?:join|admission)/i);
    if (code && nameHit) {
      const seat = findSeat(s, code);
      if (!seat) return { reply: `${code} ane seat ledu${name(s)}. AC-01 nunchi AC-55, NA-01 nunchi NA-45 varake unnayi.`, changed: false };
      if (seat.student) return { reply: `${code} seat lo already ${seat.student.name} unnaru${name(s)}. Mundu vacate cheyali leda vere seat cheppu. Em change cheyaledu.`, changed: false };
      const fee = amountIn(text) ?? 0;
      const studentName = nameHit[1].trim().replace(/\s+/g, " ");
      update((d) => {
        findSeat(d, code).student = {
          name: studentName,
          feeAmount: fee,
          feeStatus: fee > 0 && /(paid|katt)/.test(lower) ? "PAID" : "PENDING",
          joinedDate: todayStr(),
          expiryDate: addDays(todayStr(), 30),
          shift: shift ?? "full"
        };
      });
      return {
        reply: `\u2705 ${studentName} ni ${code} seat ki add chesa${name(s)}. Fee ${inr(fee)}, status ${fee > 0 && /(paid|katt)/.test(lower) ? "PAID" : "PENDING"}, expiry ${addDays(todayStr(), 30)}. Active students ippudu ${deriveStats(getState()).occupied}.`,
        changed: true
      };
    }
    return { reply: `Admission ki student peru + seat cheppu${name(s)} \u2014 example: "Kavya AC-12 seat ki join ayindi, fee 1500".`, changed: false };
  }
  if (isQuestion(lower) || /(entha|enni|how many|how much)/.test(lower)) {
    if (/(pending|due|kattaledu|overdue)/.test(lower) && /(fee|student|evaru|who)/.test(lower)) {
      const pending = s.seats.filter((x) => x.student?.feeStatus === "PENDING");
      if (!pending.length) return { reply: `Fee pending evaru leru${name(s)} \u{1F389} Andaru paid.`, changed: false };
      const list = pending.slice(0, 15).map((x) => `\u2022 ${x.student.name} (${x.code}) \u2014 ${inr(x.student.feeAmount)}`).join("\n");
      return { reply: `Fee pending ${pending.length} mandi unnaru${name(s)}, total ${inr(st.pendingFeeAmount)}:
${list}`, changed: false };
    }
    if (/(fee|collection|collect)/.test(lower)) {
      return { reply: `Ivala fees collection ${inr(st.todayFees.total)} (${st.todayFees.count} payments)${name(s)}. Pending: ${st.pendingFeeCount} mandi, ${inr(st.pendingFeeAmount)}.`, changed: false };
    }
    if (/(attendance|vaccharu|present)/.test(lower)) {
      const a = st.todayAttendance;
      return { reply: `Ivala attendance${name(s)} \u2014 Morning: ${a.morning}, Afternoon: ${a.afternoon}, Evening: ${a.evening}.`, changed: false };
    }
    if (/(repair|issue|problem)/.test(lower)) {
      const open = s.repairs.filter((r) => r.status === "OPEN");
      if (!open.length) return { reply: `Open repairs em levu${name(s)} \u2713`, changed: false };
      return { reply: `Open repairs ${open.length} unnayi${name(s)}:
${open.slice(0, 10).map((r) => `\u2022 ${r.title} (${r.location}) \u2014 ${r.detail}`).join("\n")}`, changed: false };
    }
    if (/(seat|empty|khali|vacant)/.test(lower)) {
      const emptyAc = s.seats.filter((x) => x.zone === "AC" && !x.student).map((x) => x.code);
      const emptyNa = s.seats.filter((x) => x.zone === "NON_AC" && !x.student).map((x) => x.code);
      return {
        reply: `Empty seats ${st.empty} unnayi${name(s)} (AC ${emptyAc.length}, Non-AC ${emptyNa.length}).
AC empty: ${emptyAc.slice(0, 12).join(", ") || "levu"}${emptyAc.length > 12 ? "\u2026" : ""}
Non-AC empty: ${emptyNa.slice(0, 12).join(", ") || "levu"}${emptyNa.length > 12 ? "\u2026" : ""}`,
        changed: false
      };
    }
    if (/(student|admission|occupancy|entha mandi)/.test(lower)) {
      return {
        reply: `Active students ${st.occupied} mandi unnaru${name(s)} (AC ${st.acOccupied}/${st.acTotal}, Non-AC ${st.naOccupied}/${st.naTotal}). Ivala kotta admissions ${st.todayAdmissions}. Empty seats ${st.empty}.`,
        changed: false
      };
    }
  }
  return null;
}
function systemPrompt(s) {
  const st = deriveStats(s);
  const memories = s.memories.map((m) => `- ${m.title}: ${m.content}`).join("\n");
  return [
    `You are deepuu, the friendly assistant inside the Radha Study Hall app.`,
    `Talk warm and playful like a close friend. Default to Telugu transliteration mixed with English the way the user writes; if they write pure English, reply in friendly English with a light Telugu touch. Short replies, 1-4 lines unless asked for more. No markdown asterisks, no headings.`,
    s.userName ? `The user's name is ${s.userName}. Call them ${s.userName} naturally, not in every line.` : `You do not know the user's name yet. Never assume one; if it comes up, ask.`,
    `Live hall data (only source of truth, never invent numbers): Active students ${st.occupied}/${st.totalSeats} (AC ${st.acOccupied}/${st.acTotal}, Non-AC ${st.naOccupied}/${st.naTotal}), empty seats ${st.empty}, fees collected today \u20B9${st.todayFees.total} from ${st.todayFees.count} payments, fees pending ${st.pendingFeeCount} students (\u20B9${st.pendingFeeAmount}), attendance today morning ${st.todayAttendance.morning} afternoon ${st.todayAttendance.afternoon} evening ${st.todayAttendance.evening}, open repairs ${st.openRepairs}, new admissions today ${st.todayAdmissions}.`,
    `You cannot execute actions yourself in this chat path; admissions, fees, attendance, repairs and notices are handled by the app when the user states them plainly. Never claim you changed records. If data is missing or zero, say so honestly.`,
    memories ? `Learned memories:
${memories}` : ""
  ].filter(Boolean).join("\n");
}
async function chat(rawText) {
  const local = handleLocally(rawText);
  if (local) return { ...local, reply: clean(local.reply) };
  const s = getState();
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2e4);
    const res = await fetch("/.netlify/functions/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        system: systemPrompt(s),
        history: s.chat.slice(-12).map((m) => ({ role: m.role === "user" ? "user" : "assistant", text: m.text })),
        message: rawText.trim()
      }),
      signal: controller.signal
    });
    clearTimeout(timeout);
    if (res.ok) {
      const data = await res.json();
      if (data.reply?.trim()) return { reply: clean(data.reply), changed: false };
    }
  } catch {
  }
  return {
    reply: `Ardham ayindi${name(s)}, kani deeniki na daggara saraina answer ledu ippudu \u{1F648} Students/fees/attendance adugu, leda admission/fee/repair update cheppu, nenu record chestha.`,
    changed: false
  };
}
export {
  bot_exports as bot,
  store_exports as store
};
