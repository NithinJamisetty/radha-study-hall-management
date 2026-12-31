// Node test for store + bot logic. Run: npm test (bundles TS with esbuild first).
import assert from 'node:assert';

// stub localStorage before importing bundled modules
const backing = new Map();
globalThis.localStorage = {
  getItem: (k) => (backing.has(k) ? backing.get(k) : null),
  setItem: (k, v) => backing.set(k, String(v)),
  removeItem: (k) => backing.delete(k),
};
globalThis.sessionStorage = globalThis.localStorage;

const { store, bot, auth, excel, attach, sync, utils, world, notifications, viewport, insights } = await import('./.bundle/entry.mjs');

let passed = 0;
const check = (label, fn) => { fn(); passed++; console.log('ok -', label); };

// 1. fresh state: empty, no seed numbers
store.__resetStore();
let s = store.getState();
check('fresh state has 100 empty seats, zero counts', () => {
  const st = store.deriveStats(s);
  assert.equal(st.totalSeats, 100);
  assert.equal(st.occupied, 0);
  assert.equal(st.todayFees.total, 0);
  assert.equal(st.openRepairs, 0);
  assert.equal(s.userName, null);
});

// 2. name learning, never assumed
check('name question before teaching is honest', () => {
  const r = bot.handleLocally('na peru enti?');
  assert.match(r.reply, /haven't told me your name/);
});
check('name correction is learned', () => {
  const r = bot.handleLocally('deepthi , nithinuu kaadhu');
  assert.match(r.reply, /Deepthi/);
  assert.equal(store.getState().userName, 'Deepthi');
  const r2 = bot.handleLocally('na peru enti?');
  assert.match(r2.reply, /Deepthi/);
});

// 3. admission via chat actually executes
check('admission adds student to seat', () => {
  const r = bot.handleLocally('Kavya AC-12 seat ki join ayindi, fee 1500');
  assert.equal(r.changed, true);
  const seat = store.findSeat(store.getState(), 'AC-12');
  assert.equal(seat.student.name, 'Kavya');
  assert.equal(seat.student.feeAmount, 1500);
  assert.equal(seat.student.feeStatus, 'PENDING');
});
check('admission to occupied seat is refused honestly', () => {
  const r = bot.handleLocally('Ravi AC-12 seat ki join ayadu, fee 1200');
  assert.equal(r.changed, false);
  assert.match(r.reply, /already has Kavya/);
});

// 4. data answers match the store exactly
check('student count answer is derived, not invented', () => {
  const r = bot.handleLocally('students entha mandi unnaru?');
  assert.match(r.reply, /1 member in total \(1 active student\)/);
  assert.doesNotMatch(r.reply, /\*/);
});
check('pending fee list is exact', () => {
  const r = bot.handleLocally('fee pending evaru?');
  assert.match(r.reply, /Kavya \(AC-12\)/);
  assert.match(r.reply, /₹1,500/);
});

// 5. fee payment executes + flips status
check('fee payment records and marks PAID', () => {
  const r = bot.handleLocally('Kavya 1500 fee kattindi');
  assert.equal(r.changed, true);
  s = store.getState();
  assert.equal(store.findSeat(s, 'AC-12').student.feeStatus, 'PAID');
  assert.equal(store.deriveStats(s).todayFees.total, 1500);
  const q = bot.handleLocally('ivala fees entha collect ayindi?');
  assert.match(q.reply, /₹1,500 \(1 payments\)/);
});

// 6. attendance executes
check('attendance recorded per shift', () => {
  bot.handleLocally('evening attendance 64');
  bot.handleLocally('morning 42 mandi vaccharu');
  const a = store.deriveStats(store.getState()).todayAttendance;
  assert.equal(a.evening, 64);
  assert.equal(a.morning, 42);
  const q = bot.handleLocally('attendance entha?');
  assert.match(q.reply, /Morning: 42/);
  assert.match(q.reply, /Evening: 64/);
});

// 7. repair keeps full details
check('repair log keeps seat + detail', () => {
  const r = bot.handleLocally('seat AC-12 light flicker avuthundi, repair log chey');
  assert.equal(r.changed, true);
  const rep = store.getState().repairs[0];
  assert.equal(rep.title, 'Lights');
  assert.equal(rep.location, 'Seat AC-12');
  assert.match(rep.detail, /flicker/);
  const q = bot.handleLocally('open repairs enni?');
  assert.match(q.reply, /Lights \(Seat AC-12\)/);
});

// 8. notice uses tomorrow + shift, clean formatting
check('notice draft has tomorrow date, shift, no asterisks', () => {
  const r = bot.handleLocally('repu morning shift ki notice draft chey, silence maintain cheyamani');
  const tomorrow = new Date(Date.now() + 86400000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  assert.ok(r.reply.includes(tomorrow), `expected ${tomorrow} in notice`);
  assert.match(r.reply, /Morning shift/);
  assert.doesNotMatch(r.reply, /\*/);
  assert.equal(store.getState().notices.length, 1);
});

// 9. vacate executes; report matches store
check('vacate empties the seat', () => {
  const r = bot.handleLocally('AC-12 vacate chey');
  assert.equal(r.changed, true);
  assert.equal(store.findSeat(store.getState(), 'AC-12').student, null);
  assert.equal(store.deriveStats(store.getState()).occupied, 0);
});
check('today report numbers match store', () => {
  const report = store.buildTodayReport(store.getState());
  assert.match(report, /Active students: 0\/100/);
  assert.match(report, /Fee collected today: ₹1,500 \(1 payments\)/);
  assert.match(report, /Evening: 64/);
  assert.match(report, /Open repairs: 1/);
});

// 10. greeting uses learned name, no wrong name anywhere
check('greeting uses Deepthi, never nithinuuu', () => {
  const r = bot.handleLocally('hi deepuu');
  assert.match(r.reply, /Deepthi/);
  assert.doesNotMatch(r.reply, /nithinuuu/i);
});

// 11. migration from v1 keys
check('v1 migration imports real records only', () => {
  store.__resetStore();
  backing.clear();
  backing.set('radha_netlify_seats_v1', JSON.stringify([
    { seatCode: 'NA-05', status: 'OCCUPIED', occupant: { name: 'Ravi', phone: '999', monthlyFee: 1000, feeStatus: 'PAID', admissionDate: '2026-12-01', validUntil: '2027-01-01' } },
    { seatCode: 'AC-01', status: 'EMPTY' },
  ]));
  backing.set('radha_study_hall_stats_v2', JSON.stringify({
    totalActiveStudents: 78,
    recentMaintenance: [{ id: 't1', item: 'AC', issue: 'not cooling', location: 'Hall', status: 'OPEN' }],
  }));
  const migrated = store.getState();
  assert.equal(store.findSeat(migrated, 'NA-05').student.name, 'Ravi');
  assert.equal(store.deriveStats(migrated).occupied, 1); // not 78
  assert.equal(migrated.repairs.length, 1);
  assert.equal(migrated.repairs[0].detail, 'not cooling');
});

// 12. v3: waitlist + expense + teach memory via bot
check('waitlist add + list via bot', () => {
  store.__resetStore(); backing.clear(); store.getState();
  let r = bot.handleLocally('Ravi ni waitlist lo add chey, AC kavali');
  assert.match(r.reply, /Added Ravi to the waitlist/);
  r = bot.handleLocally('waitlist lo evaru unnaru?');
  assert.match(r.reply, /Ravi/);
  assert.equal(store.deriveStats(store.getState()).waitlistCount, 1);
});
check('expense add + month net via bot', () => {
  let r = bot.handleLocally('electricity bill 4200 expense add chey');
  assert.match(r.reply, /Expense recorded/);
  const st = store.deriveStats(store.getState());
  assert.equal(st.monthExpenses, 4200);
  r = bot.handleLocally('ee month expenses entha?');
  assert.match(r.reply, /4,200/);
});
check('teach memory via bot', () => {
  const r = bot.handleLocally('gurthu pettuko: Sunday hall 2pm varake');
  assert.match(r.reply, /I'll remember that/);
  assert.equal(store.getState().memories.length, 1);
});
check('dual/shared seat admission', () => {
  bot.handleLocally('Kavya AC-12 seat ki join ayindi, fee 1500');
  let r = bot.handleLocally('Ananya AC-12 seat ki shared ga join ayindi, fee 800');
  assert.match(r.reply, /shared seat/);
  const st = store.deriveStats(store.getState());
  assert.equal(st.totalStudents, 2);
  assert.equal(st.occupied, 1);
  assert.equal(st.dualSeats, 1);
  r = bot.handleLocally('students entha mandi unnaru?');
  assert.match(r.reply, /2 active students/);
});
check('report pampu prepares report with month P&L', () => {
  const r = bot.handleLocally('report pampu');
  assert.match(r.reply, /DAILY REPORT/);
  assert.match(r.reply, /This month/);
  assert.doesNotMatch(r.reply, /\*/);
});
check('v1 waitlist/expenses/settings migration', () => {
  store.__resetStore(); backing.clear();
  backing.set('radha_study_hall_waitlist_v1', JSON.stringify([{ id:'w1', name:'Sita', phone:'900', preferredZone:'AC', preferredShift:'Morning' }]));
  backing.set('radha_study_hall_expenses_v1', JSON.stringify([{ id:'e1', date: store.todayStr(), category:'Hall Rent', description:'rent', amount:15000, paidVia:'UPI' }]));
  backing.set('radha_study_hall_settings_v1', JSON.stringify({ upiId:'radha@upi', upiPayeeName:'Radha Study Hall' }));
  backing.set('radha_netlify_seats_v1', JSON.stringify([
    { seatCode:'AC-02', occupant:{ name:'A', monthlyFee:1500, feeStatus:'PAID' },
      secondaryOccupant:{ name:'B', monthlyFee:800, feeStatus:'PENDING' } },
  ]));
  const m = store.getState();
  assert.equal(m.waitlist[0].name, 'Sita');
  assert.equal(m.expenses[0].amount, 15000);
  assert.equal(m.settings.upiId, 'radha@upi');
  assert.equal(m.settings.reportTime, '21:00');
  assert.equal(store.deriveStats(m).totalStudents, 2);
  assert.equal(store.deriveStats(m).pendingFeeCount, 1);
});
check('v2 store upgrade to v3', () => {
  store.__resetStore(); backing.clear();
  const v2 = { version:2, seats: store.emptySeats(), fees:[], attendance:[], repairs:[], notices:[], chat:[], memories:[], userName:'Deepthi', migratedFromV1:true };
  v2.seats[0].student = { name:'Kavya', feeAmount:1500, feeStatus:'PAID', joinedDate: store.todayStr(), expiryDate: store.addDays(store.todayStr(),30) };
  backing.set('radha_v2_store', JSON.stringify(v2));
  const m = store.getState();
  assert.equal(m.version, 3);
  assert.equal(m.userName, 'Deepthi');
  assert.equal(store.deriveStats(m).totalStudents, 1);
  assert.deepEqual(m.waitlist, []);
});


// 13. v1 vault unlocks v3 with OLD password + Authenticator, zero re-setup
{
  backing.clear();
  // Simulate a vault created by the OLD app: same keys/format auth.ts writes.
  const info = auth.getStandaloneSetupInfo();
  const secret = info.manualKey;
  const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const decode = (t) => { let bits=0,val=0; const out=[];
    for (const ch of t.replace(/=+$/,'')) { val=(val<<5)|B32.indexOf(ch); bits+=5;
      if (bits>=8) { out.push((val>>>(bits-8))&0xff); bits-=8; } } return new Uint8Array(out); };
  const totp = async () => {
    const bucket = Math.floor(Date.now()/1000/30);
    const msg = new DataView(new ArrayBuffer(8)); msg.setUint32(4, bucket);
    const key = await crypto.subtle.importKey('raw', decode(secret), {name:'HMAC',hash:'SHA-1'}, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg.buffer));
    const off = sig[sig.length-1] & 0x0f;
    const bin = ((sig[off]&0x7f)<<24)|((sig[off+1]&0xff)<<16)|((sig[off+2]&0xff)<<8)|(sig[off+3]&0xff);
    return String(bin % 1000000).padStart(6,'0');
  };
  await auth.completeStandaloneSetup('old-password-123', await totp());
  // fresh visit: session gone, vault remains (exactly like opening v3 on same origin)
  backing.delete('radha_vault_session_v1');
  const status = auth.getStandaloneAuthStatus();
  check('v1 vault: no re-setup required in v3', () => {
    assert.equal(status.setupRequired, false);
    assert.equal(status.authenticated, false);
  });
  const login = await auth.loginStandalone('old-password-123', await totp(), true);
  check('v1 vault: OLD password + Authenticator unlock v3', () => {
    assert.equal(login.authenticated, true);
    assert.equal(auth.getStandaloneAuthStatus().authenticated, true);
  });
  let rejected = false;
  try { await auth.loginStandalone('wrong-password', await totp(), true); } catch { rejected = true; }
  check('v1 vault: wrong password rejected', () => assert.equal(rejected, true));
}


// Excel bulk seating upload
{
  store.__resetStore();
  let st = store.getState();
  // seed two occupants: AC-01 Kavya, NA-01 Sneha
  store.update((d) => {
    const mk = (name, fee) => ({ name, feeAmount: fee, feeStatus: 'PENDING', joinedDate: '2026-12-01', expiryDate: '2027-01-01' });
    d.seats.find((x) => x.code === 'AC-01').student = mk('Kavya', 1500);
    d.seats.find((x) => x.code === 'NA-01').student = mk('Sneha', 1000);
  });
  st = store.getState();

  // template: header + 100 seats prefilled, current occupants included
  const sheets = excel.templateSheets(st);
  check('template has 100 seat rows + example sheet', () => {
    assert.equal(sheets[0].name, 'Seating');
    assert.equal(sheets[0].rows.length, 101);
    assert.deepEqual(sheets[0].rows[0], excel.TEMPLATE_HEADERS);
    assert.equal(sheets[0].rows[1][0], 'AC-01');
    assert.equal(sheets[0].rows[1][3], 'Kavya');
    assert.equal(sheets[0].rows[100][0], 'NA-45');
    assert.equal(sheets[1].name, 'Example');
  });

  // build an upload sheet: update Kavya (paid), replace NA-01 Sneha->Priya,
  // new AC-02, vacate AC-03 (empty name, was empty=unchanged), plain number+zone NA 2,
  // bad seat, plain number without zone
  const upload = [
    excel.TEMPLATE_HEADERS,
    ['AC-01', 'AC', 1, 'Kavya', 'Female', '9876543210', 1500, 'PAID', '01/12/2026', '01/01/2027', 'full', 'UPSC'],
    ['NA-01', 'Non-AC', 1, 'Priya', 'F', '', 1000, 'PENDING', '', '', 'evening', ''],
    ['AC-02', 'AC', 1, 'Ravi Kumar', 'Male', '9123456780', 1500, 'PAID', '2026-12-15', '2027-01-15', 'morning', ''],
    ['AC-03', 'AC', 1, '', '', '', '', '', '', '', '', ''],
    ['2', 'Non-AC', 1, 'Anitha', 'Female', '', '', '', '', '', '', ''],
    ['AC-99', 'AC', 1, 'Ghost', '', '', '', '', '', '', '', ''],
    ['5', '', 1, 'NoZone', '', '', '', '', '', '', '', ''],
  ];
  const bytes = excel.buildXlsxBytes([{ name: 'Seating', rows: upload }]);
  const grid = await excel.parseXlsxGrid(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  check('xlsx parse round-trips cells', () => {
    assert.equal(grid[1][0], 'AC-01');
    assert.equal(grid[1][3], 'Kavya');
    assert.equal(grid[3][3], 'Ravi Kumar');
  });
  const plan = excel.buildImportPlan(grid, store.getState());
  check('import plan counts: assign/update/replace/unchanged/skipped', () => {
    assert.equal(plan.counts.assign, 2);      // AC-02 Ravi, NA-02 Anitha (plain number + zone)
    assert.equal(plan.counts.update, 1);      // Kavya same person
    assert.equal(plan.counts.replace, 1);     // NA-01 conflict Sneha -> Priya
    assert.equal(plan.counts.unchanged, 1);   // AC-03 already empty
    assert.equal(plan.counts.skipped, 2);     // AC-99, plain number no zone
    const conflict = plan.rows.find((r) => r.action === 'replace');
    assert.equal(conflict.existingName, 'Sneha');
    assert.equal(conflict.student.name, 'Priya');
  });
  const summary = excel.applyImportPlan(plan);
  check('apply import updates store in one go', () => {
    assert.deepEqual(summary, { assign: 2, update: 1, replace: 1, vacate: 0 });
    const after = store.getState();
    assert.equal(store.findSeat(after, 'AC-01').student.feeStatus, 'PAID');
    assert.equal(store.findSeat(after, 'AC-01').student.notes, 'UPSC');
    assert.equal(store.findSeat(after, 'NA-01').student.name, 'Priya');
    assert.equal(store.findSeat(after, 'AC-02').student.name, 'Ravi Kumar');
    assert.equal(store.findSeat(after, 'NA-02').student.name, 'Anitha');
    assert.equal(store.findSeat(after, 'NA-02').student.feeAmount, 1000); // zone default
  });

  // vacate-on-empty: sheet row present, name blank
  const vacPlan = excel.buildImportPlan(
    [excel.TEMPLATE_HEADERS, ['AC-02', 'AC', 1, '', '', '', '', '', '', '', '', '']],
    store.getState());
  check('empty name vacates occupied seat', () => {
    assert.equal(vacPlan.counts.vacate, 1);
    assert.equal(vacPlan.rows[0].existingName, 'Ravi Kumar');
    excel.applyImportPlan(vacPlan);
    assert.equal(store.findSeat(store.getState(), 'AC-02').student, null);
  });

  // template file itself parses back and is a no-op plan
  const tplBytes = excel.buildXlsxBytes(excel.templateSheets(store.getState()));
  const tplGrid = await excel.parseXlsxGrid(tplBytes.buffer.slice(tplBytes.byteOffset, tplBytes.byteOffset + tplBytes.byteLength));
  const tplPlan = excel.buildImportPlan(tplGrid, store.getState());
  check('template re-upload is unchanged/no-op', () => {
    assert.equal(tplPlan.counts.assign + tplPlan.counts.replace + tplPlan.counts.vacate, 0);
    assert.equal(tplPlan.counts.skipped, 0);
  });

  // CSV path shares the same plan logic
  const csvPlan = excel.buildImportPlan(
    excel.parseCsvGrid('Seat,Name,Fee,Fee Status\nAC-10,Meena,1500,PAID\n'),
    store.getState());
  check('csv import plan works', () => {
    assert.equal(csvPlan.counts.assign, 1);
    assert.equal(csvPlan.rows[0].student.name, 'Meena');
  });
}


// English everywhere: bot replies must not contain Telugu transliteration markers
check('bot replies are in English', () => {
  const markers = /\b(chey|cheppu|unnayi|unnaru|mandi|kavali|ayindi|pampu|chudu|gurthu|nenu|ivala|repu|ledu|levu|chestha|adugu|ippudu|motham|leda|chesa|peru)\b/i;
  for (const q of ['hi deepuu', 'eni chairs unayi', 'Non-AC eni', 'ni peru enti',
                   'students entha mandi unnaru?', 'ivala fees entha?', 'what can you do?']) {
    const r = bot.handleLocally(q);
    assert.ok(r, `no reply for ${q}`);
    assert.doesNotMatch(r.reply, markers, `Telugu marker in reply to "${q}": ${r.reply}`);
  }
});

check('bot members/people count = students with AC/Non-AC split', () => {
  store.__resetStore(); store.getState();
  bot.handleLocally('Kavya female AC-12 seat ki join ayindi, fee 1500');
  bot.handleLocally('Ravi abbayi NA-05 seat ki join ayadu, fee 1000');
  for (const q of ['how many members are there', 'how many people are there?',
                   'how many persons', 'members entha', 'entha mandi unnaru',
                   'how many students are there?']) {
    const r = bot.handleLocally(q);
    assert.ok(r, `no reply for ${q}`);
    assert.match(r.reply, /2 members in total \(2 active students\)/, q);
    assert.match(r.reply, /AC: 1 student /, q);
    assert.match(r.reply, /Non-AC: 1 student /, q);
    assert.doesNotMatch(r.reply, /good answer/, q);
  }
});
check('bot casual chat never dead-ends (em chestunav / what are you doing)', () => {
  for (const q of ['em chestunav', 'em chestunnav', 'what are you doing',
                   'busy na', 'how are you']) {
    const r = bot.handleLocally(q);
    assert.ok(r, `no reply for ${q}`);
    assert.match(r.reply, /looking after your hall/, q);
    assert.match(r.reply, /2 students are enrolled/, q);
    assert.match(r.reply, /seats are empty/, q);
    assert.doesNotMatch(r.reply, /good answer/, q);
  }
  assert.match(bot.handleLocally('thank you').reply, /Anytime/);
  assert.match(bot.handleLocally('good night').reply, /Good night/);
  // acknowledgements are answered locally, never sent to the AI brain
  for (const q of ['okay', 'ok', 'sare', 'hmm', 'okay deepuu', 'avunu']) {
    const r = bot.handleLocally(q);
    assert.ok(r, `no reply for ${q}`);
    assert.match(r.reply, /^Okay/, q);
    assert.doesNotMatch(r.reply, /AI brain/, q);
  }
  // AI failure causes are distinguishable in the fallback
  assert.match(bot.describeAiError('unauthorized'), /signed-in session/);
  assert.match(bot.describeAiError('no_api_key'), /not set up/);
  assert.match(bot.describeAiError('gemini_error', 429), /usage limit/);
  assert.match(bot.describeAiError('gemini_error', 500), /error \(500\)/);
  assert.match(bot.describeAiError('timeout'), /too long/);
});

// 14. Server-side auth: one fixed setup in the cloud doc (auth.mjs handler
// with stubbed doc store) + shared session verification for ai/cloud/push.
const acheck = async (label, fn) => { await fn(); passed++; console.log('ok -', label); };
const nodeCrypto = await import('node:crypto');
const { createAuthHandler, default: authDefaultExport } = await import('../netlify/functions/auth.mjs');
const shared = await import('../netlify/functions/lib/shared.mjs');

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32decode = (t) => { let bits = 0, val = 0; const out = [];
  for (const ch of t) { val = (val << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 0xff); bits -= 8; } } return Buffer.from(out); };
const totpNow = (secret) => {
  const buf = Buffer.alloc(8); buf.writeUInt32BE(Math.floor(Date.now() / 1000 / 30), 4);
  const h = nodeCrypto.createHmac('sha1', b32decode(secret)).update(buf).digest();
  const o = h[h.length - 1] & 0x0f;
  const bin = ((h[o] & 0x7f) << 24) | ((h[o + 1] & 0xff) << 16) | ((h[o + 2] & 0xff) << 8) | (h[o + 3] & 0xff);
  return String(bin % 1000000).padStart(6, '0');
};
const wrongTotp = (secret) => (totpNow(secret) === '000000' ? '111111' : '000000');

{
  const docs = new Map();
  const readDoc = async (k, fb = null) => (docs.has(k) ? structuredClone(docs.get(k)) : fb);
  const writeDoc = async (k, v) => { docs.set(k, structuredClone(v)); };
  const sleeps = [];
  // v2 handler: drive it with Request objects; wrap the Response back into
  // { statusCode, body, headers } so the assertions below stay readable.
  const wrapAuth = (h) => async (req) => {
    const r = await h(req);
    return { statusCode: r.status, body: await r.text(),
      headers: { 'set-cookie': r.headers.get('set-cookie') || '' } };
  };
  const handler = wrapAuth(createAuthHandler({ readDoc, writeDoc, env: {}, sleep: async (ms) => { sleeps.push(ms); } }));
  const ev = (method, path, body, headers = {}) => new Request(
    `https://radha.example/.netlify/functions/auth${path}`,
    { method, headers: { origin: 'https://radha.example', ...headers },
      body: body ? JSON.stringify(body) : undefined });
  const secret = [...nodeCrypto.randomBytes(32)].map((b) => B32[b % 32]).join('');
  const salt = nodeCrypto.randomBytes(16);
  const hash = nodeCrypto.pbkdf2Sync('correct-password', salt, 210000, 32, 'sha256');
  const setupBody = () => ({
    username: 'admin',
    passwordSaltB64: salt.toString('base64'),
    passwordHashB64: hash.toString('base64'),
    totpSecret: secret,
    totpCode: totpNow(secret)
  });

  await acheck('server status: setup required before one-time setup', async () => {
    const r = await handler(ev('GET', '/status'));
    const b = JSON.parse(r.body);
    assert.equal(r.statusCode, 200);
    assert.equal(b.setupRequired, true);
    assert.equal(b.serverConfigured, false);
    assert.equal(b.authenticated, false);
  });
  await acheck('server auth: v2 default export, Request in -> Response out', async () => {
    assert.equal(typeof authDefaultExport, 'function');
    const h = createAuthHandler({ readDoc, writeDoc, env: {}, sleep: async () => {} });
    const r = await h(ev('GET', '/status'));
    assert.ok(r instanceof Response);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'application/json');
    assert.equal(JSON.parse(await r.text()).setupRequired, true);
    const opt = await h(ev('OPTIONS', '/status'));
    assert.equal(opt.status, 204);
    assert.equal(opt.headers.get('allow'), 'GET, POST, OPTIONS');
  });
  await acheck('server setup: cross-origin request refused, nothing saved', async () => {
    const r = await handler(ev('POST', '/setup', setupBody(), { origin: 'https://evil.example' }));
    assert.equal(r.statusCode, 403);
    assert.equal(docs.size, 0);
  });
  await acheck('server setup: wrong Authenticator code refused, nothing saved', async () => {
    const r = await handler(ev('POST', '/setup', { ...setupBody(), totpCode: wrongTotp(secret) }));
    assert.equal(r.statusCode, 400);
    assert.equal(docs.size, 0);
    assert.equal(sleeps[sleeps.length - 1], 600);
  });
  await acheck('server setup: malformed password hash refused', async () => {
    const r = await handler(ev('POST', '/setup', { ...setupBody(), passwordHashB64: '!!!' }));
    assert.equal(r.statusCode, 400);
    assert.equal(docs.size, 0);
  });

  let setupCookie = '';
  await acheck('server setup: saves one fixed config and sets session cookie', async () => {
    const r = await handler(ev('POST', '/setup', setupBody()));
    assert.equal(r.statusCode, 200);
    setupCookie = r.headers['set-cookie'];
    assert.match(setupCookie, /RADHA_ADMIN_SESSION=/);
    assert.match(setupCookie, /HttpOnly/);
    const doc = docs.get('system/admin_auth_v1');
    assert.equal(doc.setupCompleted, true);
    assert.equal(doc.passHash, `${salt.toString('base64')}:${hash.toString('base64')}`);
    assert.equal(doc.totpSecret, secret);
    assert.ok(doc.sessionSecret);
  });
  await acheck('server status: configured, cookie authenticates, no secrets leaked', async () => {
    const anon = JSON.parse((await handler(ev('GET', '/status'))).body);
    assert.equal(anon.setupRequired, false);
    assert.equal(anon.serverConfigured, true);
    assert.equal(anon.authenticated, false); // new browser: sign-in, never setup
    const r = await handler(ev('GET', '/status', null, { cookie: setupCookie.split(';')[0] }));
    const b = JSON.parse(r.body);
    assert.equal(b.authenticated, true);
    assert.ok(!r.body.includes(secret));
    assert.ok(!r.body.includes(hash.toString('base64')));
    assert.ok(!r.body.includes(docs.get('system/admin_auth_v1').sessionSecret));
  });
  await acheck('server setup: second setup refused with 403', async () => {
    const r = await handler(ev('POST', '/setup', setupBody()));
    assert.equal(r.statusCode, 403);
    assert.match(JSON.parse(r.body).error, /already completed/);
  });
  await acheck('server login: wrong password rejected with delay', async () => {
    const before = sleeps.length;
    const r = await handler(ev('POST', '/login', { password: 'wrong-password', totpCode: totpNow(secret) }));
    assert.equal(r.statusCode, 401);
    assert.equal(sleeps.length, before + 1);
    assert.equal(sleeps[sleeps.length - 1], 600);
  });
  await acheck('server login: wrong Authenticator code rejected', async () => {
    const r = await handler(ev('POST', '/login', { password: 'correct-password', totpCode: wrongTotp(secret) }));
    assert.equal(r.statusCode, 401);
  });
  await acheck('server login: correct password + code, cookie length honours rememberMe', async () => {
    const remembered = await handler(ev('POST', '/login',
      { password: 'correct-password', totpCode: totpNow(secret), rememberMe: true }));
    assert.equal(remembered.statusCode, 200);
    assert.match(remembered.headers['set-cookie'], /Max-Age=2592000/);
    assert.match(remembered.headers['set-cookie'], /Expires=/); // WKWebView persistence
    assert.match(remembered.headers['set-cookie'], /Path=\/; HttpOnly; Secure; SameSite=Lax/);
    const short = await handler(ev('POST', '/login',
      { password: 'correct-password', totpCode: totpNow(secret), rememberMe: false }));
    assert.equal(short.statusCode, 200);
    assert.match(short.headers['set-cookie'], /Max-Age=43200/);
  });
  await acheck('shared async verify accepts blob-issued session (ai/cloud/push)', async () => {
    const req = new Request('https://radha.example/api/cloud/state',
      { headers: { cookie: setupCookie.split(';')[0] } });
    assert.equal(await shared.verifySessionFromRequestAsync(req, { readDoc, env: {} }), 'admin');
    assert.equal(await shared.isServerAuthConfigured({ readDoc, env: {} }), true);
    const empty = async () => null;
    assert.equal(await shared.isServerAuthConfigured({ readDoc: empty, env: {} }), false);
    assert.equal(await shared.verifySessionFromRequestAsync(req, { readDoc: empty, env: {} }), null);
  });
  await acheck('server logout clears the cookie', async () => {
    const r = await handler(ev('POST', '/logout', {}));
    assert.equal(r.statusCode, 200);
    assert.match(r.headers['set-cookie'], /Max-Age=0/);
  });
  await acheck('env config counts as configured, blocks setup, login works', async () => {
    const env = {
      RADHA_ADMIN_PASS_HASH: `${salt.toString('base64')}:${hash.toString('base64')}`,
      RADHA_ADMIN_TOTP_SECRET: secret
    };
    const h2 = wrapAuth(createAuthHandler({ readDoc: async () => null, writeDoc, env, sleep: async () => {} }));
    const status = JSON.parse((await h2(ev('GET', '/status'))).body);
    assert.equal(status.serverConfigured, true);
    assert.equal(status.serverEnvConfigured, true);
    assert.equal(status.setupRequired, false);
    assert.equal((await h2(ev('POST', '/setup', setupBody()))).statusCode, 403);
    const login = await h2(ev('POST', '/login',
      { password: 'correct-password', totpCode: totpNow(secret), rememberMe: true }));
    assert.equal(login.statusCode, 200);
  });
}

// 15. Client async auth API (src/auth.ts) against a stubbed /api/auth/*.
{
  const jsonStub = (status, obj) => ({ ok: status >= 200 && status < 300, status, json: async () => obj });
  let fetchCalls = [];
  const stubFetch = (impl) => {
    fetchCalls = [];
    globalThis.fetch = async (url, init) => { fetchCalls.push({ url, init }); return impl(url, init); };
  };
  const statusUnconfigured = () =>
    jsonStub(200, { authenticated: false, setupRequired: true, serverConfigured: false, username: 'admin', totpEnabled: true });
  const statusConfigured = () =>
    jsonStub(200, { authenticated: false, setupRequired: false, serverConfigured: true, username: 'admin', totpEnabled: true });

  // (a) Server already set up, brand-new browser: sign-in only, no setup QR.
  backing.clear();
  stubFetch((url) => (url.endsWith('/status') ? statusConfigured() : jsonStub(200, { authenticated: true })));
  await acheck('client: server configured -> no setup, source server', async () => {
    const st = await auth.getAuthStatus();
    assert.equal(st.setupRequired, false);
    assert.equal(st.source, 'server');
    assert.equal(await auth.getSetupInfo(), null);
  });
  await acheck('client: server login sets offline marker; logout clears it', async () => {
    await auth.login('any-password', '123456', true);
    const marker = JSON.parse(backing.get('radha_vault_session_v1'));
    assert.equal(marker.server, true);
    stubFetch(() => { throw new Error('offline'); });
    const st = await auth.getAuthStatus();
    assert.equal(st.authenticated, true); // marker keeps UI unlocked offline
    assert.equal(st.setupRequired, false);
    stubFetch(() => jsonStub(200, { authenticated: false }));
    await auth.logout();
    assert.ok(fetchCalls.some((c) => c.url.endsWith('/logout')));
    assert.equal(backing.has('radha_vault_session_v1'), false);
  });
  await acheck('client: server login wrong credentials -> clear error', async () => {
    stubFetch((url) => (url.endsWith('/status') ? statusConfigured() : jsonStub(401, { error: 'x' })));
    await assert.rejects(auth.login('bad-password', '000000', true), /Invalid password or Google Authenticator code/);
  });

  // (b) Nothing set up anywhere: setup once, saved only to the server.
  backing.clear();
  let setupPosted = null;
  stubFetch((url, init) => {
    if (url.endsWith('/status')) return statusUnconfigured();
    if (url.endsWith('/setup')) { setupPosted = JSON.parse(init.body); return jsonStub(200, { authenticated: true }); }
    return jsonStub(404, {});
  });
  await acheck('client: first setup posts to server, stores only session marker', async () => {
    const st = await auth.getAuthStatus();
    assert.equal(st.setupRequired, true);
    assert.equal(st.source, 'server');
    const info = await auth.getSetupInfo();
    assert.ok(info.manualKey);
    // Same-phone setup: otpauth link labelled deepu / Radha Study Hall.
    assert.equal(info.username, 'deepu');
    assert.ok(info.otpauthUri.startsWith('otpauth://totp/Radha%20Study%20Hall:deepu?'));
    assert.ok(info.otpauthUri.includes('issuer=Radha%20Study%20Hall'));
    await auth.completeSetup('new-password-1', totpNow(info.manualKey));
    assert.equal(setupPosted.totpSecret, info.manualKey);
    assert.ok(setupPosted.passwordSaltB64 && setupPosted.passwordHashB64);
    assert.equal(backing.has('radha_vault_cfg_v1'), false);
    assert.equal(backing.has('radha_pending_setup_secret_v1'), false);
    assert.equal(JSON.parse(backing.get('radha_vault_session_v1')).server, true);
  });

  // (c) Setup raced another browser: 403 -> clear error, no local credential.
  backing.clear();
  stubFetch((url) => (url.endsWith('/status') ? statusUnconfigured() : jsonStub(403, { error: 'already' })));
  await acheck('client: setup 403 clears pending/local state, tells user to sign in', async () => {
    const info = await auth.getSetupInfo();
    await assert.rejects(
      auth.completeSetup('new-password-1', totpNow(info.manualKey)),
      /already completed.*existing password/
    );
    assert.equal(backing.has('radha_vault_cfg_v1'), false);
    assert.equal(backing.has('radha_pending_setup_secret_v1'), false);
    assert.equal(backing.has('radha_vault_session_v1'), false);
  });

  // (d) Server reset + stale local vault: setup always wins; old credentials
  // are cleared and never migrated back to the server.
  backing.clear();
  const oldInfo = auth.getStandaloneSetupInfo();
  await auth.completeStandaloneSetup('old-password-123', totpNow(oldInfo.manualKey));
  assert.equal(backing.has('radha_vault_cfg_v1'), true);
  assert.equal(backing.has('radha_vault_session_v1'), true);
  setupPosted = null;
  stubFetch((url, init) => {
    if (url.endsWith('/status')) return statusUnconfigured();
    if (url.endsWith('/setup')) { setupPosted = JSON.parse(init.body); return jsonStub(200, { authenticated: true }); }
    return jsonStub(404, {});
  });
  await acheck('client: server setupRequired + stale local vault -> setup, no migration', async () => {
    const st = await auth.getAuthStatus();
    assert.equal(st.setupRequired, true);
    assert.equal(st.source, 'server');
    assert.equal(st.authenticated, false);
    assert.equal(backing.has('radha_vault_cfg_v1'), false);
    assert.equal(backing.has('radha_vault_session_v1'), false);

    await assert.rejects(
      auth.login('old-password-123', totpNow(oldInfo.manualKey), true),
      /First-time setup is required/
    );
    assert.equal(setupPosted, null); // login did not resurrect/migrate old vault
    assert.equal(fetchCalls.some((c) => c.url.endsWith('/setup')), false);

    const info = await auth.getSetupInfo();
    assert.ok(info.manualKey);
    assert.notEqual(info.manualKey, oldInfo.manualKey);
    await auth.completeSetup('replacement-password-1', totpNow(info.manualKey));
    assert.equal(setupPosted.totpSecret, info.manualKey);
    assert.notEqual(setupPosted.totpSecret, oldInfo.manualKey);
    assert.equal(backing.has('radha_vault_cfg_v1'), false);
    assert.equal(backing.has('radha_pending_setup_secret_v1'), false);
    assert.equal(JSON.parse(backing.get('radha_vault_session_v1')).server, true);
  });

  // (e) Server configured + stale local vault: unlock only; local credential
  // is removed and no setup/migration request is made.
  backing.clear();
  const staleInfo = auth.getStandaloneSetupInfo();
  await auth.completeStandaloneSetup('stale-password-123', totpNow(staleInfo.manualKey));
  stubFetch((url) => (url.endsWith('/status') ? statusConfigured() : jsonStub(200, { authenticated: true })));
  await acheck('client: server configured + stale local vault -> unlock only', async () => {
    const st = await auth.getAuthStatus();
    assert.equal(st.setupRequired, false);
    assert.equal(st.source, 'server');
    assert.equal(backing.has('radha_vault_cfg_v1'), false);
    assert.equal(await auth.getSetupInfo(), null);
    assert.equal(backing.has('radha_pending_setup_secret_v1'), false);
    await auth.login('server-password', '123456', true);
    assert.equal(fetchCalls.some((c) => c.url.endsWith('/setup')), false);
    assert.equal(fetchCalls.some((c) => c.url.endsWith('/login')), true);
    assert.equal(JSON.parse(backing.get('radha_vault_session_v1')).server, true);
  });

  // (f) Offline fallback is only for an already-completed local vault.
  backing.clear();
  const offlineInfo = auth.getStandaloneSetupInfo();
  await auth.completeStandaloneSetup('old-password-123', totpNow(offlineInfo.manualKey));
  backing.delete('radha_vault_session_v1');
  stubFetch(() => { throw new Error('offline'); });
  await acheck('client: offline falls back clearly to existing local vault', async () => {
    const st = await auth.getAuthStatus();
    assert.equal(st.source, 'local');
    assert.equal(st.offline, true);
    assert.equal(st.setupRequired, false);
    await auth.login('old-password-123', totpNow(offlineInfo.manualKey), true);
    assert.equal(auth.getStandaloneAuthStatus().authenticated, true);
  });

  // (g) Offline with no local vault: do not invent another Authenticator.
  backing.clear();
  stubFetch(() => { throw new Error('offline'); });
  await acheck('client: offline without local vault creates no setup secret', async () => {
    const st = await auth.getAuthStatus();
    assert.equal(st.source, 'local');
    assert.equal(st.offline, true);
    assert.equal(st.setupRequired, false);
    assert.equal(await auth.getSetupInfo(), null);
    await assert.rejects(
      auth.completeSetup('offline-pass-1', '123456'),
      /Setup needs a connection/
    );
    await assert.rejects(auth.login('offline-pass-1', '123456', true), /Please reconnect/);
    assert.equal(backing.has('radha_vault_cfg_v1'), false);
    assert.equal(backing.has('radha_pending_setup_secret_v1'), false);
    assert.equal(backing.has('radha_vault_session_v1'), false);
  });
}

// 15. Chat attachments: classify, image payload, data context, import offer
check('attachment classify: image/sheet/text/unsupported', () => {
  assert.equal(attach.classifyFile('receipt.jpg', 'image/jpeg'), 'image');
  assert.equal(attach.classifyFile('seating.xlsx', ''), 'sheet');
  assert.equal(attach.classifyFile('list.csv', 'text/csv'), 'sheet');
  assert.equal(attach.classifyFile('notes.md', ''), 'text');
  assert.equal(attach.classifyFile('app.exe', ''), 'unsupported');
});
check('image payload validation + Gemini part shaping', () => {
  const tiny = Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64');
  assert.equal(attach.validateImagePayload(tiny, 'image/jpeg'), null);
  assert.match(attach.validateImagePayload(tiny, 'image/tiff'), /Only JPEG/);
  assert.match(attach.validateImagePayload('!!!not-base64!!!', 'image/png'), /base64/);
  const huge = 'A'.repeat(Math.ceil((attach.MAX_IMAGE_BYTES + 10) * 4 / 3));
  assert.match(attach.validateImagePayload(huge, 'image/jpeg'), /too large/);
  assert.deepEqual(attach.imagePart(tiny, 'image/jpeg'),
    { inlineData: { mimeType: 'image/jpeg', data: tiny } });
});
{
  const ai = await import('../netlify/functions/ai.mjs');
  check('ai function: image validation + multimodal contents', () => {
    const tiny = Buffer.from([1, 2, 3]).toString('base64');
    assert.equal(ai.validateImage({ base64: tiny, mime: 'image/png' }), null);
    assert.equal(ai.validateImage({ base64: tiny, mime: 'application/pdf' }), 'bad_image_type');
    assert.equal(ai.validateImage({ base64: '***', mime: 'image/png' }), 'bad_image');
    const contents = ai.buildContents({
      history: [{ role: 'assistant', text: 'hi' }],
      message: 'read this receipt',
      image: { base64: tiny, mime: 'image/png' },
    });
    // Gemini: contents must start with user and alternate roles.
    assert.equal(contents[0].role, 'user');
    assert.equal(contents[0].parts[0].text, 'read this receipt');
    assert.deepEqual(contents[0].parts[1], { inlineData: { mimeType: 'image/png', data: tiny } });
    // Just-sent message already in history + consecutive roles merge.
    const dup = ai.buildContents({
      history: [
        { role: 'bot', text: 'old reply' },
        { role: 'user', text: 'em chestunav' },
        { role: 'user', text: 'em chestunav' },
      ],
      message: 'em chestunav',
    });
    assert.deepEqual(dup.map((c) => c.role), ['user']);
    assert.equal(dup[0].parts[0].text, 'em chestunav');
    const alt = ai.buildContents({
      history: [
        { role: 'user', text: 'hi' }, { role: 'assistant', text: 'hello' },
        { role: 'assistant', text: 'again' }, { role: 'user', text: '' },
      ],
      message: 'what are you doing',
    });
    assert.deepEqual(alt.map((c) => c.role), ['user', 'model', 'user']);
    assert.match(alt[1].parts[0].text, /hello\nagain/);
    const textOnly = ai.buildContents({ message: 'hello' });
    assert.equal(textOnly[0].parts.length, 1);
  });
}
check('data attachment: csv context + seating import detection', () => {
  store.__resetStore(); store.getState();
  const grid = excel.parseCsvGrid('Seat,Name,Fee,Fee Status\nAC-10,Meena,1500,PAID\nNA-03,Arun,1000,PENDING\n');
  const { context, rows, columns } = attach.gridContext('seats.csv', grid);
  assert.equal(rows, 2);
  assert.deepEqual(columns, ['Seat', 'Name', 'Fee', 'Fee Status']);
  assert.match(context, /AC-10 \| Meena/);
  const plan = attach.detectSeatingPlan(grid);
  assert.ok(plan, 'seating plan detected');
  assert.equal(plan.counts.assign, 2);
  assert.match(attach.planSummary(plan), /2 new/);
  // detection never applies anything
  assert.equal(store.findSeat(store.getState(), 'AC-10').student, null);
  const notSeating = attach.detectSeatingPlan(excel.parseCsvGrid('Fruit,Price\nMango,100\n'));
  assert.equal(notSeating, null);
  const txt = attach.textContext('notes.txt', 'line one\nline two');
  assert.equal(txt.rows, 2);
  assert.match(txt.context, /line one/);
});
{
  // xlsx attachment path: parse + detect
  const bytes = excel.buildXlsxBytes([{ name: 'Seating', rows: [
    excel.TEMPLATE_HEADERS,
    ['AC-20', 'AC', 1, 'Divya', 'Female', '', 1500, 'PAID', '', '', 'full', ''],
  ] }]);
  const grid = await excel.parseXlsxGrid(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  check('xlsx attachment: parsed and seating plan detected', () => {
    const plan = attach.detectSeatingPlan(grid);
    assert.ok(plan);
    assert.equal(plan.counts.assign, 1);
    assert.equal(plan.rows[0].student.name, 'Divya');
  });
}

// 16. Multi-device sync merge
{
  const base = () => { store.__resetStore(); return JSON.parse(JSON.stringify(store.getState())); };
  const student = (name) => ({ name, feeAmount: 1500, feeStatus: 'PAID', joinedDate: '2026-12-01', expiryDate: '2027-01-01' });
  const T1 = '2026-12-31T10:00:00.000Z', T2 = '2026-12-31T10:01:00.000Z', T3 = '2026-12-31T10:02:00.000Z';

  check('sync merge: two devices edit different seats, both survive', () => {
    const a = base(), b = base();
    a.seats.find((x) => x.code === 'AC-01').student = student('Kavya');
    a.seats.find((x) => x.code === 'AC-01').updatedAt = T1;
    b.seats.find((x) => x.code === 'NA-05').student = student('Ravi');
    b.seats.find((x) => x.code === 'NA-05').updatedAt = T1;
    a.fees.push({ id: 'fee-a', date: '2026-12-31', studentName: 'Kavya', amount: 1500, updatedAt: T1 });
    b.fees.push({ id: 'fee-b', date: '2026-12-31', studentName: 'Ravi', amount: 1000, updatedAt: T1 });
    const m = sync.mergeStates(a, b);
    assert.equal(m.seats.find((x) => x.code === 'AC-01').student.name, 'Kavya');
    assert.equal(m.seats.find((x) => x.code === 'NA-05').student.name, 'Ravi');
    assert.equal(m.fees.length, 2); // no fee record lost
  });

  check('sync merge: same seat conflict, newest wins', () => {
    const a = base(), b = base();
    const sa = a.seats.find((x) => x.code === 'AC-01');
    sa.student = student('Old Name'); sa.updatedAt = T1;
    const sb = b.seats.find((x) => x.code === 'AC-01');
    sb.student = student('New Name'); sb.updatedAt = T2;
    assert.equal(sync.mergeStates(a, b).seats.find((x) => x.code === 'AC-01').student.name, 'New Name');
    assert.equal(sync.mergeStates(b, a).seats.find((x) => x.code === 'AC-01').student.name, 'New Name');
    // vacate (newer, empty) also wins over older occupant
    const c = base();
    const sc = c.seats.find((x) => x.code === 'AC-01');
    sc.student = null; sc.updatedAt = T3;
    assert.equal(sync.mergeStates(b, c).seats.find((x) => x.code === 'AC-01').student, null);
  });

  check('sync merge: empty device never wipes non-empty data', () => {
    const empty = base(), full = base();
    full.seats.find((x) => x.code === 'AC-01').student = student('Kavya');
    full.seats.find((x) => x.code === 'AC-01').updatedAt = T1;
    full.fees.push({ id: 'fee-1', date: '2026-12-31', studentName: 'Kavya', amount: 1500, updatedAt: T1 });
    assert.equal(sync.isEmptyState(empty), true);
    assert.equal(sync.isEmptyState(full), false);
    const m = sync.mergeStates(empty, full);
    assert.equal(m.seats.find((x) => x.code === 'AC-01').student.name, 'Kavya');
    assert.equal(m.fees.length, 1);
  });

  check('sync merge: deletion tombstone wins, later edit survives', () => {
    const a = base(), b = base();
    const rec = { id: 'rep-1', title: 'Fan', detail: 'noise', location: 'AC-01', status: 'OPEN', createdAt: T1, updatedAt: T1 };
    a.repairs.push({ ...rec });
    b.tombstones = [{ collection: 'repairs', id: 'rep-1', at: T2 }];
    assert.equal(sync.mergeStates(a, b).repairs.length, 0);
    const c = base();
    c.repairs.push({ ...rec, status: 'RESOLVED', updatedAt: T3 });
    const m = sync.mergeStates(c, b);
    assert.equal(m.repairs.length, 1);
    assert.equal(m.repairs[0].status, 'RESOLVED');
  });

  check('sync merge: chat, name and settings merge sensibly', () => {
    const a = base(), b = base();
    a.chat.push({ id: 'm1', role: 'user', text: 'hi', at: T1 });
    b.chat.push({ id: 'm2', role: 'bot', text: 'hello', at: T2 });
    b.userName = 'Deepthi'; b.userNameUpdatedAt = T1;
    a.settings = { ...a.settings, reportTime: '20:00' }; a.settingsUpdatedAt = T2;
    b.settings = { ...b.settings, reportTime: '21:00' }; b.settingsUpdatedAt = T1;
    const m = sync.mergeStates(a, b);
    assert.deepEqual(m.chat.map((x) => x.id), ['m1', 'm2']);
    assert.equal(m.userName, 'Deepthi');
    assert.equal(m.settings.reportTime, '20:00');
  });

  check('sync merge is idempotent under canonical compare (no ping-pong)', () => {
    const a = base(), b = base();
    a.seats.find((x) => x.code === 'AC-01').student = student('Kavya');
    a.seats.find((x) => x.code === 'AC-01').updatedAt = T1;
    a.fees.push({ id: 'fee-1', date: '2026-12-31', studentName: 'Kavya', amount: 1500, updatedAt: T1 });
    const merged = sync.mergeStates(b, a);
    const again = sync.mergeStates(merged, merged);
    assert.equal(sync.canonical(again), sync.canonical(merged));
    assert.equal(sync.canonical({ b: 1, a: { d: 2, c: 3 } }), sync.canonical({ a: { c: 3, d: 2 }, b: 1 }));
  });

  check('store update stamps changed seat + tombstones deletions', () => {
    store.__resetStore(); store.getState();
    store.update((d) => {
      d.seats.find((x) => x.code === 'AC-07').student = student('Meena');
      d.repairs.push({ id: 'rep-x', title: 'Light', detail: 'flicker', location: 'AC-07', status: 'OPEN', createdAt: T1 });
    });
    let s = store.getState();
    assert.ok(s.seats.find((x) => x.code === 'AC-07').updatedAt);
    assert.ok(s.repairs[0].updatedAt);
    store.update((d) => { d.repairs = []; });
    s = store.getState();
    assert.ok(s.tombstones.some((t) => t.collection === 'repairs' && t.id === 'rep-x'));
  });
}



// 17. Gender: seat colours data, Excel column, bot counts, sync preservation
{
  check('normalizeGender accepts M/F/Male/Female/abbayi/ammayi', () => {
    assert.equal(store.normalizeGender('M'), 'MALE');
    assert.equal(store.normalizeGender('male'), 'MALE');
    assert.equal(store.normalizeGender('abbayi'), 'MALE');
    assert.equal(store.normalizeGender('F'), 'FEMALE');
    assert.equal(store.normalizeGender('Female'), 'FEMALE');
    assert.equal(store.normalizeGender('ammayi'), 'FEMALE');
    assert.equal(store.normalizeGender(''), undefined);
    assert.equal(store.normalizeGender('xyz'), undefined);
    assert.equal(store.normalizeGender(undefined), undefined);
  });

  store.__resetStore(); backing.clear(); store.getState();
  check('bot admission understands male/female/abbayi/ammayi', () => {
    let r = bot.handleLocally('Kavya female AC-12 seat ki join ayindi, fee 1500');
    assert.equal(r.changed, true);
    assert.match(r.reply, /female, pink seat/);
    assert.equal(store.findSeat(store.getState(), 'AC-12').student.name, 'Kavya');
    assert.equal(store.findSeat(store.getState(), 'AC-12').student.gender, 'FEMALE');
    r = bot.handleLocally('Ravi abbayi NA-05 seat ki join ayadu, fee 1000');
    assert.equal(store.findSeat(store.getState(), 'NA-05').student.name, 'Ravi');
    assert.equal(store.findSeat(store.getState(), 'NA-05').student.gender, 'MALE');
    r = bot.handleLocally('add Sneha ammayi to NA-06');
    assert.equal(store.findSeat(store.getState(), 'NA-06').student.name, 'Sneha');
    assert.equal(store.findSeat(store.getState(), 'NA-06').student.gender, 'FEMALE');
  });
  check('bot gender counts in English (incl. eni ammayilu)', () => {
    let r = bot.handleLocally('how many female students are there?');
    assert.match(r.reply, /2 female students/);
    assert.match(r.reply, /Male students: 1/);
    r = bot.handleLocally('eni ammayilu unnaru');
    assert.match(r.reply, /2 female students/);
    r = bot.handleLocally('eni abbayilu unnaru?');
    assert.match(r.reply, /1 male students/);
    r = bot.handleLocally('what can you do?');
    assert.match(r.reply, /male\/female counts/);
    const st = store.deriveStats(store.getState());
    assert.equal(st.maleCount, 1);
    assert.equal(st.femaleCount, 2);
    assert.equal(st.genderUnknownCount, 0);
    assert.match(store.buildTodayReport(store.getState()), /Male: 1, Female: 2/);
  });

  check('excel template has Gender column prefilled with current values', () => {
    const sheets = excel.templateSheets(store.getState());
    assert.equal(excel.TEMPLATE_HEADERS[4], 'Gender');
    assert.equal(sheets[0].rows[0][4], 'Gender');
    const ac12 = sheets[0].rows.find((r) => r[0] === 'AC-12');
    assert.equal(ac12[3], 'Kavya');
    assert.equal(ac12[4], 'Female');
    const na05 = sheets[0].rows.find((r) => r[0] === 'NA-05');
    assert.equal(na05[4], 'Male');
    assert.ok(sheets[1].rows.some((r) => String(r[0]).includes('Gender: Male or Female')));
  });
  check('excel import parses Gender M/F/Male/Female, blank keeps existing', () => {
    const plan = excel.buildImportPlan([
      ['Seat', 'Name', 'Gender', 'Fee', 'Fee Status'],
      ['AC-02', 'Meena', 'F', '1500', 'PAID'],
      ['AC-03', 'Arun', 'Male', '1500', 'PENDING'],
      ['AC-04', 'Divya', 'female', '1500', 'PAID'],
      ['AC-05', 'Kiran', 'M', '1500', 'PAID'],
      ['AC-12', 'Kavya', '', '1500', 'PAID'],
    ], store.getState());
    const bySeat = Object.fromEntries(plan.rows.map((r) => [r.seatCode, r.student?.gender]));
    assert.deepEqual(bySeat, { 'AC-02': 'FEMALE', 'AC-03': 'MALE', 'AC-04': 'FEMALE', 'AC-05': 'MALE', 'AC-12': 'FEMALE' });
    excel.applyImportPlan(plan);
    const st = store.deriveStats(store.getState());
    assert.equal(st.femaleCount, 4);
    assert.equal(st.maleCount, 3);
  });
  check('csv export includes Gender and re-imports it', () => {
    const csv = utils.seatsCsv(store.getState());
    assert.match(csv.split('\n')[0], /Name,Gender,Phone/);
    assert.match(csv, /Kavya,Female/);
    assert.match(csv, /Ravi,Male/);
    const plan = excel.buildImportPlan(excel.parseCsvGrid(csv), store.getState());
    assert.equal(plan.rows.find((r) => r.seatCode === 'AC-12').student.gender, 'FEMALE');
    assert.equal(plan.counts.skipped, 0);
  });
  check('sync merge preserves gender (tie blank vs known, both directions)', () => {
    const base = () => { store.__resetStore(); return JSON.parse(JSON.stringify(store.getState())); };
    const T = '2026-12-31T10:00:00.000Z';
    const mk = (gender) => ({ name: 'Kavya', ...(gender ? { gender } : {}), feeAmount: 1500, feeStatus: 'PAID', joinedDate: '2026-12-01', expiryDate: '2027-01-01' });
    const a = base(), b = base();
    const sa = a.seats.find((x) => x.code === 'AC-01'); sa.student = mk(null); sa.updatedAt = T;
    const sb = b.seats.find((x) => x.code === 'AC-01'); sb.student = mk('FEMALE'); sb.updatedAt = T;
    assert.equal(sync.mergeStates(a, b).seats.find((x) => x.code === 'AC-01').student.gender, 'FEMALE');
    assert.equal(sync.mergeStates(b, a).seats.find((x) => x.code === 'AC-01').student.gender, 'FEMALE');
    // loose values from another device are normalised, not dropped
    const c = base();
    const sc = c.seats.find((x) => x.code === 'AC-02'); sc.student = mk('female'); sc.updatedAt = T;
    assert.equal(sync.mergeStates(base(), c).seats.find((x) => x.code === 'AC-02').student.gender, 'FEMALE');
  });
}


// 18. Hall capacity + reset seating / full reset
{
  const stu = (name, gender) => ({ name, ...(gender ? { gender } : {}), feeAmount: 1500, feeStatus: 'PAID', joinedDate: '2026-12-01', expiryDate: '2027-01-01' });
  store.__resetStore(); backing.clear(); store.getState();

  check('capacity increase adds seats with next codes, template adapts', () => {
    const plan = store.changeCapacity(70, 60);
    assert.equal(plan.ok, true);
    assert.equal(plan.added.length, 30); // AC-56..70 + NA-46..60
    assert.ok(plan.added.includes('AC-70') && plan.added.includes('NA-60'));
    const s = store.getState();
    assert.equal(s.seats.length, 130);
    assert.equal(s.settings.acSeats, 70);
    assert.equal(s.settings.nonAcSeats, 60);
    const st = store.deriveStats(s);
    assert.equal(st.totalSeats, 130);
    assert.equal(st.acTotal, 70);
    assert.equal(st.naTotal, 60);
    const sheets = excel.templateSheets(s);
    assert.equal(sheets[0].rows.length, 131); // header + 130 seats
    assert.equal(sheets[0].rows[130][0], 'NA-60');
    const r = bot.handleLocally('hall capacity enti?');
    assert.match(r.reply, /capacity is 130 seats/);
    assert.match(r.reply, /AC 70, Non-AC 60/);
  });

  check('capacity reduce blocked when end seats occupied, allowed when empty', () => {
    store.update((d) => { d.seats.find((x) => x.code === 'AC-70').student = stu('Kavya', 'FEMALE'); });
    const blocked = store.changeCapacity(69, 60);
    assert.equal(blocked.ok, false);
    assert.deepEqual(blocked.blocked, [{ code: 'AC-70', names: ['Kavya'] }]);
    assert.equal(store.getState().seats.length, 130); // nothing changed
    const r = bot.handleLocally('AC seats 69 chey');
    assert.equal(r.changed, false);
    assert.match(r.reply, /AC-70 \(Kavya\)/);
    // vacate, then reduction works and tombstones the removed seat
    store.update((d) => { d.seats.find((x) => x.code === 'AC-70').student = null; });
    const plan = store.changeCapacity(69, 60);
    assert.equal(plan.ok, true);
    assert.deepEqual(plan.removed, ['AC-70']);
    const s = store.getState();
    assert.equal(s.seats.length, 129);
    assert.ok(s.tombstones.some((x) => x.collection === 'seats' && x.id === 'AC-70'));
  });

  check('sync: capacity reduction + reset do not resurrect on other devices', () => {
    const reduced = JSON.parse(JSON.stringify(store.getState()));
    // other device still has AC-70 (empty, older) and an occupant on AC-01
    const other = JSON.parse(JSON.stringify(reduced));
    other.seats.push({ code: 'AC-70', zone: 'AC', student: null, updatedAt: '2026-12-01T00:00:00.000Z' });
    other.settings.acSeats = 70;
    other.capacityUpdatedAt = '2026-12-01T00:00:00.000Z';
    const m = sync.mergeStates(reduced, other);
    assert.equal(m.seats.some((x) => x.code === 'AC-70'), false);
    assert.equal(m.settings.acSeats, 69);
    // re-adding AC-70 later beats the old tombstone
    store.changeCapacity(70, 60);
    const readded = JSON.parse(JSON.stringify(store.getState()));
    const m2 = sync.mergeStates(readded, reduced);
    assert.equal(m2.seats.some((x) => x.code === 'AC-70'), true);
    assert.equal(m2.settings.acSeats, 70);
  });

  check('bot reset: casual mention never resets, confirm phrase does', () => {
    store.update((d) => {
      d.seats.find((x) => x.code === 'AC-01').student = stu('Kavya', 'FEMALE');
      d.seats.find((x) => x.code === 'NA-01').student = stu('Ravi', 'MALE');
      d.fees.push({ id: 'fee-keep', date: store.todayStr(), studentName: 'Kavya', amount: 1500 });
    });
    let r = bot.handleLocally('reset seating');
    assert.equal(r.changed, false);
    assert.match(r.reply, /NOT reset anything/);
    assert.match(r.reply, /confirm reset seating/);
    assert.equal(store.deriveStats(store.getState()).totalStudents, 2);
    r = bot.handleLocally('reset seating option unda?');
    assert.equal(r.changed, false);
    assert.equal(store.deriveStats(store.getState()).totalStudents, 2);
    const before = JSON.parse(JSON.stringify(store.getState()));
    r = bot.handleLocally('confirm reset seating');
    assert.equal(r.changed, true);
    const s = store.getState();
    assert.equal(store.deriveStats(s).totalStudents, 0);
    assert.equal(s.fees.length, 1); // fees history kept
    assert.equal(s.settings.acSeats, 70); // capacity kept
    // merge with the pre-reset device: seats stay empty
    const m = sync.mergeStates(s, before);
    assert.equal(store.deriveStats(m).totalStudents, 0);
    assert.equal(m.fees.length, 1);
  });

  check('full reset clears records + tombstones stop resurrection', () => {
    store.update((d) => {
      d.seats.find((x) => x.code === 'AC-02').student = stu('Meena', 'FEMALE');
      d.attendance.push({ date: store.todayStr(), morning: 10, afternoon: 5, evening: 8 });
      d.chat.push({ id: 'chat-old', role: 'user', text: 'hi', at: '2026-12-01T00:00:00.000Z' });
      d.repairs.push({ id: 'rep-old', title: 'Fan', detail: 'noise', location: 'AC-02', status: 'OPEN', createdAt: '2026-12-01T00:00:00.000Z' });
      d.userName = 'Deepthi';
    });
    const before = JSON.parse(JSON.stringify(store.getState()));
    let r = bot.handleLocally('reset all data');
    assert.equal(r.changed, false);
    assert.equal(store.deriveStats(store.getState()).totalStudents, 1);
    r = bot.handleLocally('confirm reset all data');
    assert.equal(r.changed, true);
    const s = store.getState();
    assert.equal(store.deriveStats(s).totalStudents, 0);
    assert.equal(s.fees.length, 0);
    assert.equal(s.attendance.length, 0);
    assert.equal(s.repairs.length, 0);
    assert.equal(s.chat.length, 0);
    assert.equal(s.userName, null);
    assert.equal(s.settings.acSeats, 70); // settings + capacity kept
    const m = sync.mergeStates(s, before);
    assert.equal(store.deriveStats(m).totalStudents, 0);
    assert.equal(m.fees.length, 0);
    assert.equal(m.attendance.length, 0);
    assert.equal(m.repairs.length, 0);
    assert.equal(m.chat.length, 0);
    assert.equal(m.userName, null);
  });

  check('bot capacity change command adds chairs', () => {
    const r = bot.handleLocally('AC seats 75 chey');
    assert.equal(r.changed, true);
    assert.match(r.reply, /AC 75 seats, Non-AC 60 seats \(total 135\)/);
    assert.ok(store.findSeat(store.getState(), 'AC-75'));
    // back to default-ish for any later checks
    store.changeCapacity(55, 45);
    assert.equal(store.getState().seats.length, 100);
  });
  check('3D world hotspots route to real pages', () => {
    const tabs = ['home','seating','students','fees','attendance','chat','reports','repairs','ops','studio','settings'];
    const byId = Object.fromEntries(world.WORLD_HOTSPOTS.map((h) => [h.id, h]));
    assert.equal(byId.deepuu.tab, 'chat');
    assert.equal(byId.laptop.tab, 'home');
    assert.equal(byId['left-desk'].tab, 'seating');
    assert.equal(byId.bookshelf.tab, 'students');
    assert.equal(byId['fee-jar'].tab, 'fees');
    assert.equal(byId.calendar.tab, 'attendance');
    assert.equal(byId.papers.tab, 'reports');
    assert.equal(byId.toolbox.tab, 'repairs');
    assert.equal(byId['notice-board'].tab, 'studio');
    assert.equal(byId.door.tab, 'settings');
    for (const h of world.WORLD_HOTSPOTS) {
      assert.ok(tabs.includes(h.tab), h.id);
      assert.ok(h.x >= 0 && h.y >= 0 && h.x + h.w <= 100 && h.y + h.h <= 100, h.id + ' inside scene');
      assert.ok(h.label && h.hint, h.id + ' labelled');
    }
  });
}


// 19. Chat migration repairs: timestamps, order, asterisks, name, seat lists
{
  check('chat timestamps normalise seconds/ms/ISO/missing, never Invalid Date', () => {
    const sec = 1767225600; // 2026-01-01T00:00:00Z in seconds
    assert.equal(store.normalizeChatTimestamp(sec), '2026-01-01T00:00:00.000Z');
    assert.equal(store.normalizeChatTimestamp(sec * 1000), '2026-01-01T00:00:00.000Z');
    assert.equal(store.normalizeChatTimestamp(String(sec)), '2026-01-01T00:00:00.000Z');
    assert.equal(store.normalizeChatTimestamp('2026-01-01T00:00:00.000Z'), '2026-01-01T00:00:00.000Z');
    for (const bad of [undefined, null, '', 'garbage', NaN, 0, -5, {}]) {
      const out = store.normalizeChatTimestamp(bad, sec * 1000);
      assert.ok(!Number.isNaN(Date.parse(out)), String(bad));
      assert.doesNotMatch(store.formatChatTime(bad), /Invalid/);
    }
  });
  check('migrated chat sorts ascending, stable for equal times, missing interpolated', () => {
    const msgs = store.normalizeChatMessages([
      { id: 'c', sender: 'bot', text: 'third', timestamp: 1767225720 },
      { id: 'a', sender: 'user', text: 'first', timestamp: '2026-01-01T00:00:00.000Z' },
      { id: 'b1', sender: 'bot', text: 'second-a', timestamp: 1767225660000 },
      { id: 'b2', sender: 'user', text: 'second-b', timestamp: 1767225660 },
      { id: 'x', sender: 'bot', text: 'no time, stays after c' },
    ]);
    assert.deepEqual(msgs.map((m) => m.id), ['a', 'b1', 'b2', 'c', 'x']);
    assert.equal(msgs[0].role, 'user');
    for (const m of msgs) assert.ok(!Number.isNaN(Date.parse(m.at)));
  });
  check('old bot markdown asterisks/backticks strip for display', () => {
    assert.equal(store.stripChatMarkdown('**Active Students:** 185, `paid` __now__'),
      'Active Students: 185, paid now');
    assert.doesNotMatch(store.stripChatMarkdown('**a** and `b`'), /[*`]/);
  });
  check('v1 chat migration learns name from correction, replies in English', () => {
    store.__resetStore(); backing.clear();
    const todaySec = Math.floor(Date.now() / 1000) - 120;
    backing.set('radha_jarvis_chat_history_v1', JSON.stringify({ messages: [
      { sender: 'bot', text: '**Daily Operations Insight**', timestamp: 'not-a-date' },
      { sender: 'user', text: 'deepthi, nithinuu kaadhu', timestamp: todaySec },
      { sender: 'bot', text: 'ok', timestamp: (todaySec + 60) * 1000 },
    ] }));
    const m = store.getState();
    assert.equal(m.userName, 'Deepthi');
    assert.deepEqual(m.chat.map((x) => x.text),
      ['**Daily Operations Insight**', 'deepthi, nithinuu kaadhu', 'ok']);
    for (const x of m.chat) assert.ok(!Number.isNaN(Date.parse(x.at)));
    const r = bot.handleLocally('na peru enti?');
    assert.match(r.reply, /Your name is Deepthi/);
  });
  check('already-migrated v3 state repairs jumbled chat + name on load', () => {
    store.__resetStore(); backing.clear();
    const st = store.emptyState();
    st.chat = [
      { id: 'm1', role: 'user', text: 'na peru Deepthi', at: Math.floor(Date.now() / 1000) - 120 },
      { id: 'm2', role: 'bot', text: 'later', at: 'garbage' },
    ];
    backing.set('radha_v3_store', JSON.stringify(st));
    const m = store.getState();
    assert.equal(m.userName, 'Deepthi');
    assert.deepEqual(m.chat.map((x) => x.id), ['m1', 'm2']);
  });
  check('sync merge repairs + sorts chat from both devices', () => {
    const a = store.emptyState(), b = store.emptyState();
    const baseMs = Date.now() - 180000;
    a.chat = [{ id: 'm2', role: 'bot', text: 'two', at: Math.floor((baseMs + 120000) / 1000) }];
    b.chat = [
      { id: 'm1', role: 'user', text: 'one', at: new Date(baseMs).toISOString() },
      { id: 'm3', role: 'bot', text: 'three', at: 'junk' },
    ];
    const m = sync.mergeStates(a, b);
    // m3 had no usable time: repaired to just after its neighbour m1
    assert.deepEqual(m.chat.map((x) => x.id), ['m1', 'm3', 'm2']);
    for (const x of m.chat) assert.ok(!Number.isNaN(Date.parse(x.at)));
  });
  check('seat answers cap empty lists at 12 with "and X more"', () => {
    store.__resetStore(); backing.clear();
    store.getState();
    const r = bot.handleLocally('hall capacity enti?');
    assert.match(r.reply, /AC-12 and 43 more/);
    assert.match(r.reply, /NA-12 and 33 more/);
    assert.doesNotMatch(r.reply, /AC-13|NA-13/);
    assert.equal(bot.capList(['a', 'b']), 'a, b');
    assert.equal(bot.capList([]), 'none');
  });
  const fs = await import('node:fs');
  check('3D scene items have no visible name labels, hotspots stay accessible', () => {
    const scene = fs.readFileSync('src/scene.tsx', 'utf8');
    const css = fs.readFileSync('src/index.css', 'utf8');
    assert.doesNotMatch(scene, /world-hotspot-label/);
    assert.doesNotMatch(css, /world-hotspot-label/);
    assert.match(scene, /aria-label=\{h\.hint\}/);
    assert.doesNotMatch(scene, /world-hotspot-ring/); // no visible circles on items
    assert.doesNotMatch(css, /world-hotspot-ring|world-ring/);
    assert.match(css, /\.world-hotspot:hover/);
    const app = fs.readFileSync('src/App.tsx', 'utf8');
    assert.doesNotMatch(app, /Room shortcuts/); // no name chips row under the scene
    assert.doesNotMatch(app, /WORLD_HOTSPOTS\.map/);
    assert.doesNotMatch(app, /Tap deepuu on the table/); // no hint line listing names
    assert.doesNotMatch(scene, /world-room-stats/); // no stats overlay pill on the scene
    assert.doesNotMatch(css, /world-room-stats/);
    assert.doesNotMatch(app, /occupancy=\{|todayFees=\{/); // stats live in hero/cards below
  });
  check('mobile: slim bottom nav, sticky seat Save, 5 big seat tiles per row', () => {
    const app = fs.readFileSync('src/App.tsx', 'utf8');
    const css2 = fs.readFileSync('src/index.css', 'utf8');
    assert.match(app, /min-h-\[44px\] rounded-\[14px\]/); // slim nav buttons
    assert.doesNotMatch(app, /min-h-\[52px\] rounded-\[20px\]/);
    assert.match(app, /pb-28 lg:pb-10/); // non-chat pages clear the nav
    assert.match(app, /sticky bottom-0 z-10[^"]*Save seat|sticky bottom-0/); // sticky editor footer
    assert.match(app, /hall-row grid/);
    assert.match(css2, /\.hall-row \{ grid-template-columns: repeat\(5, minmax\(0, 1fr\)\); \}/);
    assert.match(app, /min-h-\[70px\] sm:min-h-\[66px\]/); // taller mobile tiles
    assert.match(app, /seat-name block text-\[11\.5px\]/); // readable name, wraps not truncates
    assert.doesNotMatch(app, /truncate font-bold mt-1/);
  });

  check('mobile: bottom nav hides while drawer/modal open, Save never blocked', () => {
    const app = fs.readFileSync('src/App.tsx', 'utf8');
    const css = fs.readFileSync('src/index.css', 'utf8');
    assert.match(app, /classList\.add\('overlay-open'\)/); // Sheet registers overlay
    assert.match(app, /dataset\.overlayOpen/); // nested sheets counted
    assert.match(css, /body\.overlay-open \.mobile-bottom-nav \{ display: none !important; \}/);
    assert.match(app, /mobile-bottom-nav lg:hidden fixed bottom-0/);
    assert.match(app, /h-\[100dvh\] sm:h-full/); // seat drawer full-height on mobile
    assert.match(app, /sticky bottom-0[\s\S]{0,400}Save seat/); // sticky Save footer
    assert.match(app, /-mt-3 w-\[44px\] h-\[44px\]/); // smaller orb, less protrusion
    assert.doesNotMatch(app, /-mt-6 w-\[50px\]/);
  });
  check('mobile: chat fits viewport, composer above nav, messages scroll only', () => {
    const app = fs.readFileSync('src/App.tsx', 'utf8');
    const css = fs.readFileSync('src/index.css', 'utf8');
    assert.match(app, /chat-shell flex flex-col min-h-0/);
    assert.doesNotMatch(app, /100dvh-215px/); // old overflowing fixed height gone
    assert.match(css, /\.chat-page \{[\s\S]*?height: calc\(100dvh - 44px - env\(safe-area-inset-top\)\);/); // pure dvh flex sizing, no viewport hacks
    assert.match(css, /padding-bottom: calc\(74px \+ env\(safe-area-inset-bottom\)\);/); // composer clears nav + raised orb
    assert.match(css, /\.chat-shell \{ flex: 1; min-height: 0; \}/);
    assert.match(app, /chat-card chat-bg flex flex-col flex-1 min-h-0 overflow-hidden/); // ONE card
    assert.match(app, /chat-messages relative flex-1 overflow-y-auto overscroll-contain[\s\S]{0,80}min-h-0/);
    assert.match(app, /messagesRef\.current/); // scroll container, not page
    assert.doesNotMatch(app, /scrollIntoView/);
    assert.match(app, /max-w-\[140px\] lg:max-w-\[330px\]/); // empty illustration shrinks on mobile
    assert.match(app, /tab === 'chat' \? 'chat-page/); // chat tab gets viewport-fit wrapper
  });
}


  const fs2 = await import('node:fs');
  check('chat: full-screen messages, compact chrome, auto-scroll to latest', () => {
    const app = fs2.readFileSync('src/App.tsx', 'utf8');
    const css = fs2.readFileSync('src/index.css', 'utf8');
    // app header collapses on chat tab: chips row hidden, compact padding/logo
    assert.match(app, /tab !== 'chat' && \([\s\S]{0,80}col-span-3 order-last flex gap-1\.5/); // no chips row on chat
    assert.match(app, /tab === 'chat' \? 'py-1' : 'py-2'/);
    assert.match(app, /LogoMark size=\{tab === 'chat' \? 28 : 36\}/);
    // deepuu animation hero is desktop-only: removed on mobile (<lg)
    // so messages gain the space; chips only before first message
    assert.match(app, /chat-hero[^"]*hidden lg:flex/);
    assert.match(css, /@media \(max-width: 1023px\) \{[\s\S]*?\.chat-hero \{ display: none !important; \}/);
    assert.match(app, /DeepuuAvatar size=\{34\} bob interactive/);
    assert.match(app, /s\.chat\.length === 0 && \(\s*<div className="chat-chips/);
    // compact bubbles so more of the message fits
    assert.match(app, /max-w-\[78%\][^"]*px-2\.5 py-1\.5[^"]*text-\[14px\]/);
    assert.match(app, /DeepuuAvatar size=\{26\} subtle/); // small inline avatar, no overlap
    assert.match(css, /body\.chat-tab \.mobile-bottom-nav button \{ min-height: 40px !important; \}/); // slim nav on chat
    assert.match(css, /body\.chat-tab \.mobile-bottom-nav \.nav-orb \{[\s\S]*?width: 36px; height: 36px; margin-top: -6px;/);
    assert.match(app, /nav-orb -mt-3 w-\[44px\] h-\[44px\]/);
    // auto-scroll: helper, mount jump, send/reply follow, keyboard re-pin
    assert.match(app, /const scrollToLatest = /);
    assert.match(app, /data-chat-last=\{i === s\.chat\.length - 1/);
    assert.match(app, /last\.offsetHeight > el\.clientHeight - 16/); // long reply: show its start
    assert.match(app, /requestAnimationFrame\(\(\) => scrollToLatest\('auto'\)\)/); // on open
    assert.match(app, /\[s\.chat\.length, busy, importOffer\]/); // on send/reply
    // keyboard close/open: re-pin latest after layout settles, only when
    // the user was near the bottom (never yank history readers)
    assert.match(app, /nearBottomRef\.current = el\.scrollHeight - el\.scrollTop - el\.clientHeight <= 120/);
    assert.match(app, /new ResizeObserver/);
    assert.match(app, /visualViewport/);
    assert.match(app, /addEventListener\('resize', onVvResize\)/); // scroll pinning only
    assert.match(app, /pinLatestAfterSettle/);
    assert.match(app, /\}, 350\);/); // settle delay before pinning
    assert.match(app, /onBlur=\{\(\) => pinLatestAfterSettle\(\)\}/); // keyboard close
    assert.doesNotMatch(app, /450\);|650\);/); // no old settle re-pin timeouts
    assert.match(app, /ONE smooth scroll per change/);
    assert.match(css, /@keyframes msg-in-l \{ from \{ opacity: 0; \}/); // fade only, no push
    assert.match(app, /minHeight: 52, minWidth: 72/); // typing bubble reserves reply space
    assert.match(app, /DeepuuAvatar size=\{26\} subtle mood="thinking"/); // same avatar as reply
    assert.match(app, /onFocus=\{\(\) => pinLatestAfterSettle\('smooth'\)\}/); // keyboard open re-pin
    // height budget: 44px header + slim hero + 44px composer + 56px nav
    // leaves >=65% of a 780px iPhone screen for messages
    assert.match(css, /- 44px - env\(safe-area-inset-top\)/);
    assert.match(css, /@media \(min-width: 1024px\) \{[\s\S]*?\.chat-card \{ min-height: min\(580px/); // taller desktop card
  });

  check('mobile: iOS keyboard hides nav/chips, composer sits above keyboard', () => {
    const app = fs2.readFileSync('src/App.tsx', 'utf8');
    const css = fs2.readFileSync('src/index.css', 'utf8');
    // focus detection only drives body.keyboard-open; sizing is CSS dvh
    assert.match(app, /function useKeyboardFlag\(\)/);
    assert.doesNotMatch(app, /--vvh|visualViewport\.height/); // viewport used for scroll pinning only, no height hacks
    assert.doesNotMatch(css, /--vvh/);
    assert.match(app, /addEventListener\('focusin'/);
    assert.match(app, /addEventListener\('focusout'/);
    assert.match(app, /classList\.toggle\('keyboard-open'/);
    assert.doesNotMatch(app, /--vvh/);
    assert.match(app, /useKeyboardFlag\(\);/); // mounted at App root (all inputs)
    // nav + chips hide while typing, composer padding collapses to keyboard
    assert.match(css, /body\.keyboard-open \.mobile-bottom-nav \{ display: none !important; \}/);
    assert.match(css, /body\.keyboard-open \.chat-chips \{ display: none !important; \}/);
    assert.match(css, /body\.keyboard-open\.chat-tab \.chat-page \{[\s\S]*?padding-bottom: 6px;/); // composer docks directly above keyboard
    // typing: app header hides, chat owns full visual viewport,
    // height-only sizing (transform caused bubble ghosting on iOS)
    assert.match(css, /body\.keyboard-open\.chat-tab \.mobile-app-header \{ display: none !important; \}/);
    assert.match(app, /mobile-app-header lg:hidden sticky/);
    assert.match(css, /body\.keyboard-open\.chat-tab \.chat-page \{[\s\S]*?height: 100dvh;[\s\S]*?padding-top: calc\(env\(safe-area-inset-top\) \+ 8px\);/);
    assert.doesNotMatch(css, /--vv-offset-top/); // no transform compensation (ghosting)
    assert.doesNotMatch(app, /--vv-offset-top/);
    assert.match(css, /body\.keyboard-open \.msg-in-l[\s\S]*?animation: none !important;/); // no ghosting animations while typing
    // composer is NOT a <form>: iOS shows prev/next/done accessory bar for
    // multi-field forms; single text input with enterkeyhint instead
    assert.doesNotMatch(app, /<form className="chat-composer/);
    // contenteditable composer: no iOS form-accessory (green) bar
    assert.doesNotMatch(app, /<input type="text" name="deepuu-message"/);
    assert.match(app, /contentEditable=\{!busy && !reading\}/);
    assert.match(app, /role="textbox" aria-multiline="true" aria-label="Message deepuu"/);
    assert.match(app, /data-placeholder=/);
    assert.match(css, /\.chat-editor:empty::before \{ content: attr\(data-placeholder\);/);
    assert.match(css, /\.chat-editor \{ font-size: 16px;/); // no iOS focus zoom
    assert.match(app, /getData\('text\/plain'\)/); // paste plain text only
    assert.match(app, /enterKeyHint="send"/);
    assert.match(app, /autoCapitalize="sentences" autoCorrect="on"/);
    assert.match(app, /if \(e\.key === 'Enter' && !e\.shiftKey/);
    assert.doesNotMatch(app, /window\.scrollTo\(0, 0\)/); // no scroll pinning hacks
    assert.match(css, /body\.chat-tab \{ overscroll-behavior: none; overflow: hidden; \}/);
    assert.match(css, /body\.chat-tab #root \{ height: 100dvh; overflow: hidden; \}/);
    assert.match(app, /chat-chips flex gap-2/);
    assert.match(app, /chat-composer flex items-center gap-2[^"]*border-t/); // composer = card footer below divider
    // ONE box: card opens before messages, composer inside it, file input outside
    assert.ok(app.indexOf('chat-card chat-bg') < app.indexOf('chat-messages relative'));
    assert.ok(app.indexOf('chat-messages relative') < app.indexOf('chat-composer flex'));
    assert.ok(app.indexOf('chat-composer flex') < app.indexOf('<input ref={fileRef} type="file" className="hidden" aria-hidden')); // hidden file input outside card
    // body scroll locked on chat tab: no page shove-up on keyboard open
    assert.match(app, /classList\.toggle\('chat-tab'/);
    assert.doesNotMatch(css, /body\.chat-tab \{[^}]*position: fixed/); // fixed body lock blanked iOS chat
    assert.match(css, /body\.chat-tab \{ overscroll-behavior: none; overflow: hidden; \}/);
    // composer controls stay compact 44px on mobile
    assert.match(app, /w-\[44px\] h-\[44px\] sm:w-\[54px\]/);
  });
  check('mobile: no horizontal overflow at 320-430px (grid base column + guards)', () => {
    const app = fs2.readFileSync('src/App.tsx', 'utf8');
    const css = fs2.readFileSync('src/index.css', 'utf8');
    // root cause: `grid lg:grid-cols-3` has no template below lg -> implicit
    // column sized to max-content, cards wider than the phone
    assert.match(css, /@layer base \{[\s\S]*?\.grid \{ grid-template-columns: minmax\(0, 1fr\); \}/);
    assert.match(css, /\.grid > \* \{ min-width: 0; \}/);
    assert.match(css, /html, body, #root \{ max-width: 100%; overflow-x: clip; \}/);
    assert.match(css, /img, svg, video, canvas \{ max-width: 100%; \}/);
    assert.match(css, /\.card \{\n  min-width: 0; max-width: 100%; overflow-wrap: break-word;/);
    // 16px inputs stop iOS focus auto-zoom
    assert.match(css, /\.input \{[\s\S]*?font-size: 16px;/);
    // no fixed min-widths forcing overflow on mobile
    assert.doesNotMatch(app, /min-w-\[240px\]|min-w-\[200px\]|min-w-\[118px\]/);
    // header: two rows, chips full-width row, bell visible
    assert.match(app, /grid grid-cols-\[auto_minmax\(0,1fr\)_auto\]/);
    assert.match(app, /col-span-3 order-last flex gap-1\.5 overflow-x-auto/);
    assert.match(app, /LogoMark size=\{tab === 'chat' \? 28 : 36\}/); // compact on chat, 36 elsewhere
    // calmer mobile type: page title 24, hero 27, stat 25, chat bubble 82%/15px
    assert.match(app, /font-display text-\[24px\] sm:text-\[38px\]/);
    assert.match(app, /font-display text-\[27px\] sm:text-\[44px\]/);
    assert.match(app, /font-display text-\[25px\] sm:text-\[34px\]/);
    assert.match(app, /max-w-\[78%\] lg:max-w-\[68%\] min-w-0[^"]*text-\[14px\]/);
    assert.match(css, /@media \(max-width: 639px\) \{[\s\S]*?body \{ font-size: 15px; \}/);
  });

  /* ---- notifications + iOS chat viewport ---- */
  const serverNotif = await import('../netlify/functions/lib/notifications.mjs');
  const sampleState = () => {
    const st = store.emptyState();
    const today = '2026-12-31';
    st.seats[0].student = { name: 'Kavya', feeAmount: 1500, feeStatus: 'PENDING', joinedDate: '2026-12-01', expiryDate: '2026-12-30' };
    st.seats[1].student = { name: 'Ravi', feeAmount: 1500, feeStatus: 'PAID', joinedDate: '2026-12-01', expiryDate: '2027-01-02' };
    st.fees = [{ id: 'f1', date: today, studentName: 'Ravi', amount: 1500 }];
    st.attendance = [{ date: today, morning: 20, afternoon: 15, evening: 0 }];
    st.repairs = [{ id: 'r1', title: 'AC not cooling', detail: 'x', location: 'AC hall', status: 'OPEN', createdAt: '2026-12-27T10:00:00.000Z' }];
    st.waitlist = [{ id: 'w1', name: 'Sneha', preferredZone: 'ANY', preferredShift: 'full', createdAt: today }];
    return st;
  };
  // IST 07:30 on 2026-12-31 == 02:00 UTC
  const ist = (hhmm) => new Date(`2026-12-31T${hhmm}:00.000Z`);
  check('notifications: good morning message uses live counts, English', () => {
    const m = notifications.buildNotification('goodMorning', sampleState(), '2026-12-31');
    assert.match(m.title, /Good morning/);
    assert.match(m.body, /2 students expected today/);
    assert.match(m.body, /1 fee due/);
    assert.match(m.body, /1 membership expiring soon/);
    assert.equal(m.url, '/?tab=home');
  });
  check('notifications: event slots fire only when condition holds', () => {
    const st = sampleState();
    assert.match(notifications.buildNotification('feeOverdue', st, '2026-12-31').body, /Kavya/);
    assert.match(notifications.buildNotification('expiringSoon', st, '2026-12-31').body, /Ravi/);
    assert.match(notifications.buildNotification('repairStale', st, '2026-12-31').body, /AC not cooling/);
    assert.match(notifications.buildNotification('waitlistWaiting', st, '2026-12-31').body, /1 student is on the waitlist/);
    assert.equal(notifications.buildNotification('hallFull', st, '2026-12-31'), null);
    const empty = store.emptyState();
    assert.equal(notifications.buildNotification('feeOverdue', empty, '2026-12-31'), null);
    assert.match(notifications.buildNotification('waterMorning', empty, '2026-12-31').body, /drink water/);
    assert.match(notifications.buildNotification('afternoonCheck', st, '2026-12-31').body, /20 students have come in/);
    assert.match(notifications.buildNotification('dayWrapUp', st, '2026-12-31').body, /Collected ₹1,500 today/);
  });
  check('notifications: due logic, dedupe, master/slot toggles', () => {
    const st = sampleState();
    const due = notifications.dueNotifications(st, ist('02:00')); // 07:30 IST
    assert.deepEqual(due.map((d) => d.id), ['goodMorning']);
    const sent = new Set(['2026-12-31:goodMorning']);
    assert.equal(notifications.dueNotifications(st, ist('02:00'), sent).length, 0);
    // too early / catch-up window passed
    assert.equal(notifications.dueNotifications(st, ist('01:00')).length, 0); // 06:30 IST
    assert.equal(notifications.dueNotifications(st, ist('05:00')).filter((d) => d.id === 'goodMorning').length, 0); // 10:30 IST, stale
    // master off, slot off, custom time
    st.settings.notifications = { enabled: false, slots: {} };
    assert.equal(notifications.dueNotifications(st, ist('02:00')).length, 0);
    st.settings.notifications = { enabled: true, slots: { goodMorning: { enabled: false, time: '07:30' } } };
    assert.equal(notifications.dueNotifications(st, ist('02:00')).length, 0);
    st.settings.notifications = { enabled: true, slots: { goodMorning: { enabled: true, time: '08:15' } } };
    assert.deepEqual(notifications.dueNotifications(st, ist('02:45')).map((d) => d.id), ['goodMorning']); // 08:15 IST
  });
  check('notifications: quiet hours 10PM-7AM, report exempt', () => {
    assert.equal(notifications.inQuietHours(23 * 60), true);
    assert.equal(notifications.inQuietHours(6 * 60 + 30), true);
    assert.equal(notifications.inQuietHours(7 * 60), false);
    assert.equal(notifications.inQuietHours(21 * 60, 'dailyReport'), false);
    const st = sampleState();
    // 21:00 IST == 15:30 UTC: daily report due; 23:00 IST: nothing
    assert.deepEqual(notifications.dueNotifications(st, ist('15:30')).map((d) => d.id), ['dayWrapUp', 'dailyReport']); // 21:00 IST, wrap-up in catch-up
    assert.equal(notifications.dueNotifications(st, ist('17:30')).length, 0);
    // report follows settings time/enabled
    st.settings.reportEnabled = false;
    assert.deepEqual(notifications.dueNotifications(st, ist('15:30')).map((d) => d.id), ['dayWrapUp']);
  });
  check('notifications: server cron logic matches client', () => {
    const st = sampleState();
    assert.deepEqual(serverNotif.dueNotifications(st, ist('02:00')).map((d) => d.id), ['goodMorning']);
    assert.match(serverNotif.buildNotification('goodMorning', st, '2026-12-31').body, /2 students expected/);
    assert.equal(serverNotif.dueNotifications(st, ist('17:30')).length, 0); // quiet
    const fs3 = fs2;
    const cron = fs3.readFileSync('netlify/functions/push-cron.mjs', 'utf8');
    assert.match(cron, /schedule: '0,30 \* \* \* \*'/);
    assert.match(cron, /sync_state_v1/);
    assert.match(cron, /notif_sent_v1/);
    const app = fs3.readFileSync('src/App.tsx', 'utf8');
    assert.match(app, /startNotificationScheduler\(getState\)/);
    assert.match(app, /Send test notification/);
    assert.match(app, /NOTIF_DEFS\.map/);
    const sw = fs3.readFileSync('public/sw.js', 'utf8');
    assert.match(sw, /notification\.data/);
    assert.match(sw, /openWindow\(target\)/);
  });
  check('viewport: clamp helper kept, chat sizing is pure dvh', () => {
    assert.equal(viewport.clampVisualViewportHeight(500, 800), 500);
    assert.equal(viewport.clampVisualViewportHeight(120, 800), 800); // garbage tiny -> fallback
    assert.equal(viewport.clampVisualViewportHeight(null, 800), 800);
    assert.equal(viewport.clampVisualViewportHeight(undefined, 800), 800);
    assert.equal(viewport.clampVisualViewportHeight(900, 800), 800); // never above layout
    assert.equal(viewport.clampVisualViewportHeight(300, 800), 300);
    const app = fs2.readFileSync('src/App.tsx', 'utf8');
    assert.doesNotMatch(app, /clampVisualViewportHeight/); // chat no longer uses it
    assert.match(app, /onFocus=\{\(\) => pinLatestAfterSettle/); // re-pin latest after keyboard opens
    const css = fs2.readFileSync('src/index.css', 'utf8');
    assert.doesNotMatch(css, /body\.chat-tab \{[^}]*position: fixed/);
  });


check('cache: SW network-first HTML, deletes old caches, headers no-cache', () => {
  const sw = fs2.readFileSync('public/sw.js', 'utf8');
  assert.match(sw, /studyhall-assets-v8/);
  assert.match(sw, /skipWaiting/);
  assert.match(sw, /clients\.claim/);
  assert.match(sw, /caches\.delete/);
  assert.match(sw, /mode === 'navigate'/);
  assert.match(sw, /cache: 'no-store'/);
  assert.match(sw, /startsWith\('\/assets\/'\)/);
  const html = fs2.readFileSync('index.html', 'utf8');
  assert.match(html, /controllerchange/);
  assert.match(html, /radha-sw-reloaded/);
  assert.match(html, /reg\.update\(\)/);
  const headers = fs2.readFileSync('public/_headers', 'utf8');
  assert.match(headers, /\/sw\.js[\s\S]*no-cache/);
  assert.match(headers, /\/assets\/\*[\s\S]*immutable/);
  const toml = fs2.readFileSync('netlify.toml', 'utf8');
  assert.match(toml, /for = "\/sw\.js"/);
  assert.match(toml, /immutable/);
  const main = fs2.readFileSync('src/main.tsx', 'utf8');
  assert.match(main, /ErrorBoundary/);
  assert.match(main, /Reload app/);
});
check('chat: duplicate bot greetings deduped within 10 minutes', () => {
  const t = Date.now();
  const out = store.normalizeChatMessages([
    { id: 'a', role: 'bot', text: 'Hey Deepthi! I am deepuu.', at: new Date(t).toISOString() },
    { id: 'b', role: 'bot', text: 'Hey Deepthi! I am deepuu.', at: new Date(t + 60000).toISOString() },
    { id: 'c', role: 'user', text: 'hi', at: new Date(t + 120000).toISOString() },
    { id: 'd', role: 'bot', text: 'Hey Deepthi! I am deepuu.', at: new Date(t + 20 * 60000).toISOString() },
  ]);
  assert.equal(out.length, 3);
});

check('chat: clear button + clearChat tombstones, memories/name kept', () => {
  store.__resetStore(); store.getState();
  const now = new Date().toISOString();
  store.update((d) => {
    d.chat.push({ id: 'c1', role: 'user', text: 'hi', at: now });
    d.chat.push({ id: 'c2', role: 'bot', text: 'hello', at: now });
    d.memories.push({ id: 'mem-1', title: 'Rule', content: 'Sunday half day', learnedAt: now });
    d.userName = 'Deepthi';
    d.notices.push({ id: 'n1', date: store.todayStr(), topic: 'T', body: 'B', createdAt: now });
    d.reports.push({ id: 'r1', date: store.todayStr(), body: 'report', sentAt: now });
  });
  const other = JSON.parse(JSON.stringify(store.getState())); // second device pre-clear
  assert.equal(store.clearChat(), 2);
  const s = store.getState();
  assert.equal(s.chat.length, 0);
  assert.equal(s.memories.length, 1);
  assert.equal(s.userName, 'Deepthi');
  assert.equal(s.notices.length, 1);
  assert.equal(s.reports.length, 1);
  assert.ok(s.tombstones.some((t) => t.collection === 'chat' && t.id === 'c1'));
  // merge with the pre-clear device: messages stay cleared
  assert.equal(sync.mergeStates(s, other).chat.length, 0);
  assert.equal(store.clearChat(), 0); // already empty: no-op
  const app = fs2.readFileSync('src/App.tsx', 'utf8');
  assert.match(app, /aria-label="Clear chat"/);
  assert.match(app, /Clear chat\?/); // confirm sheet
  assert.match(app, /clearChat\(\); setConfirmClear\(false\)/);
});

check('chat: daily fresh start (IST), old history pruned on load/merge', () => {
  // IST date boundary: 20:00 UTC is already next day in IST
  assert.equal(store.istDateStr('2026-12-31T20:00:00.000Z'), '2027-01-01');
  assert.equal(store.istDateStr('2026-12-31T18:29:00.000Z'), '2026-12-31');
  const now = Date.now();
  const old = new Date(now - 26 * 3600e3).toISOString(); // definitely yesterday IST or earlier
  const fresh = new Date(now).toISOString();
  const pruned = store.pruneChatToToday([
    { id: 'o1', role: 'user', text: 'old', at: old },
    { id: 'n1', role: 'bot', text: 'today', at: fresh },
  ], new Date(now));
  assert.deepEqual(pruned.map((m) => m.id), ['n1']);
  // normalizeState (load + sync merge path) prunes, but name is learned first
  store.__resetStore();
  const st = store.normalizeState({ ...store.emptyState(), chat: [
    { id: 'o2', role: 'user', text: 'na peru Deepthi', at: old },
    { id: 'n2', role: 'user', text: 'hi', at: fresh },
  ], notices: [{ id: 'n9', date: '2020-01-01', topic: 'T', body: 'B', createdAt: old }],
     reports: [{ id: 'r9', date: '2020-01-01', body: 'old report' }] });
  assert.deepEqual(st.chat.map((m) => m.id), ['n2']);
  assert.equal(st.userName, 'Deepthi'); // learned before pruning
  assert.equal(st.notices.length, 1); // notices/reports untouched
  assert.equal(st.reports.length, 1);
  // rollover while app stays open
  store.__resetStore(); store.getState();
  store.update((d) => { d.chat.push({ id: 'c9', role: 'user', text: 'hi', at: fresh }); });
  assert.equal(store.pruneChatForNewDay(new Date(now)), 0); // same day: keep
  assert.equal(store.pruneChatForNewDay(new Date(now + 2 * 86400e3)), 1); // new day: clear
  assert.equal(store.getState().chat.length, 0);
  assert.ok(store.getState().tombstones.some((t) => t.collection === 'chat' && t.id === 'c9'));
  // bot command also clears
  store.update((d) => { d.chat.push({ id: 'c10', role: 'user', text: 'clear chat', at: fresh }); });
  const r = bot.handleLocally('clear chat');
  assert.match(r.reply, /Chat cleared/);
  assert.equal(store.getState().chat.length, 0);
});


check('insights: pending/overdue rows urgent-first, reminder message + wa.me', () => {
  store.__resetStore(); store.getState();
  const today = store.todayStr();
  store.update((d) => {
    d.settings.upiId = 'radha@okbank';
    const put = (code, st) => { d.seats.find((x) => x.code === code).student = st; };
    put('AC-01', { name: 'Kavya', phone: '9876543210', feeAmount: 1500, feeStatus: 'PENDING', joinedDate: today, expiryDate: store.addDays(today, -2) });
    put('AC-02', { name: 'Ravi', feeAmount: 1500, feeStatus: 'PENDING', joinedDate: today, expiryDate: store.addDays(today, 5) });
    put('NA-01', { name: 'Meena', feeAmount: 1000, feeStatus: 'PAID', joinedDate: today, expiryDate: store.addDays(today, -1) });
    d.seats.find((x) => x.code === 'AC-01').student2 =
      { name: 'Divya', phone: '9123456780', feeAmount: 800, feeStatus: 'PENDING', joinedDate: today, expiryDate: store.addDays(today, 1) };
  });
  const s = store.getState();
  const rows = insights.pendingFeeRows(s);
  // overdue first (Meena paid-but-expired, Kavya), then Divya (shared slot), Ravi
  assert.deepEqual(rows.map((r) => r.student.name), ['Kavya', 'Meena', 'Divya', 'Ravi']);
  assert.equal(rows[0].overdue, true);
  const msg = insights.feeReminderMessage(s, rows[2]); // Divya, slot 2 — own name/amount
  assert.match(msg, /Hello Divya/);
  assert.match(msg, /₹800/);
  assert.match(msg, /radha@okbank/);
  assert.match(msg, /ignore this message if you have already paid/);
  assert.match(insights.feeReminderMessage(s, rows[0]), /was due on/);
  assert.equal(insights.waMeLink('9876543210', 'hi there'), 'https://wa.me/919876543210?text=hi%20there');
  assert.equal(insights.waMeLink(undefined, 'hi'), 'https://wa.me/?text=hi'); // admin picks contact
  // mark reminded stamps + survives sync merge
  store.update((d) => { d.seats.find((x) => x.code === 'AC-01').student.lastRemindedAt = today; });
  const other = JSON.parse(JSON.stringify(store.emptyState()));
  const merged = sync.mergeStates(store.getState(), other);
  assert.equal(merged.seats.find((x) => x.code === 'AC-01').student.lastRemindedAt, today);
});

check('insights: receipt from real fee record, text + printable html', () => {
  const s = store.getState();
  const fee = { id: 'fee-test-1', date: store.todayStr(), studentName: 'Kavya', seatCode: 'AC-01', amount: 1500, expiryDate: store.addDays(store.todayStr(), 30) };
  const r = insights.receiptForFee(s, fee);
  assert.match(r.receiptNo, /^RSH-\d{8}-\d{4}$/);
  assert.equal(insights.receiptNoFor(fee), r.receiptNo); // stable
  const text = insights.receiptText(r);
  assert.match(text, /FEE RECEIPT/);
  assert.match(text, /Received from: Kavya/);
  assert.match(text, /Seat: AC-01/);
  assert.match(text, /Amount paid: ₹1,500/);
  assert.match(text, /Membership valid until:/);
  const html = insights.receiptHtml(r);
  assert.match(html, /Fee Receipt/);
  assert.match(html, /₹1,500/);
  assert.doesNotMatch(html, /<script src/); // self-contained, no external/public link
});

check('insights: smart suggestions from real data + empty state', () => {
  const s = store.getState(); // Kavya/Meena overdue etc from previous check
  store.update((d) => {
    d.waitlist.push({ id: 'wl-1', name: 'Arun', phone: '9000000001', preferredZone: 'AC', preferredShift: 'full', createdAt: store.todayStr() });
    d.repairs.push({ id: 'rep-old', title: 'Fan', detail: 'noise', location: 'AC hall', status: 'OPEN', createdAt: new Date(Date.now() - 5 * 86400e3).toISOString() });
    d.fees.push({ id: 'fee-today', date: store.todayStr(), studentName: 'Ravi', seatCode: 'AC-02', amount: 1500 });
  });
  const list = insights.smartSuggestions(store.getState());
  const ids = list.map((x) => x.id);
  assert.ok(ids.includes('overdue-fees'), ids.join(','));
  assert.ok(ids.includes('waitlist-seat'));
  assert.ok(ids.includes('old-repairs'));
  assert.ok(ids.includes('receipts-today'));
  const wl = list.find((x) => x.id === 'waitlist-seat');
  assert.match(wl.waHref, /^https:\/\/wa\.me\/919000000001\?text=/);
  assert.ok(list.length <= 5);
  // clean hall -> no suggestions (positive empty state in UI)
  store.__resetStore(); store.getState();
  assert.deepEqual(insights.smartSuggestions(store.getState()), []);
  assert.deepEqual(insights.pendingFeeRows(store.getState()), []);
});

check('bot: reminders/receipt/suggestions, never fake-sends WhatsApp', () => {
  store.__resetStore(); store.getState();
  const today = store.todayStr();
  store.update((d) => {
    d.seats.find((x) => x.code === 'AC-03').student =
      { name: 'Kavya', phone: '9876543210', feeAmount: 1500, feeStatus: 'PENDING', joinedDate: today, expiryDate: store.addDays(today, -1) };
  });
  let r = bot.handleLocally('fee reminders evariki pampali');
  assert.match(r.reply, /Kavya \(AC-03\)/);
  assert.match(r.reply, /OVERDUE/);
  assert.match(r.reply, /I never send messages myself/);
  assert.doesNotMatch(r.reply, /sent|pampesanu/i);
  r = bot.handleLocally('suggestions cheppu');
  assert.match(r.reply, /overdue/i);
  r = bot.handleLocally('receipt chupinchu');
  assert.match(r.reply, /No fee payments recorded yet/);
  r = bot.handleLocally('Kavya paid 1500 fee');
  assert.match(r.reply, /receipt is on the Fees page/);
  const fee = store.getState().fees.at(-1);
  assert.equal(fee.expiryDate, store.addDays(today, 30)); // receipt expiry captured
  r = bot.handleLocally('latest receipt');
  assert.match(r.reply, /FEE RECEIPT/);
  assert.match(r.reply, /Kavya/);
  assert.match(r.reply, /cannot send it myself/);
  // UI wiring present, admin-only surfaces only
  const app = fs2.readFileSync('src/App.tsx', 'utf8');
  assert.match(app, /SmartSuggestions s=\{s\} go=\{go\}/);
  assert.match(app, /Pending \/ overdue fees/);
  assert.match(app, /ReceiptSheet/);
  assert.match(app, /markReminded/);
});

console.log(`\nAll ${passed} checks passed.`);
