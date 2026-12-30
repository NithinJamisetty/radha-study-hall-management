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

const { store, bot } = await import('./.bundle/entry.mjs');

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
  assert.match(r.reply, /cheppaledu/);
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
  assert.match(r.reply, /already Kavya/);
});

// 4. data answers match the store exactly
check('student count answer is derived, not invented', () => {
  const r = bot.handleLocally('students entha mandi unnaru?');
  assert.match(r.reply, /Active students 1 mandi/);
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

console.log(`\nAll ${passed} checks passed.`);
