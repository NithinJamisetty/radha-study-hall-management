import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Armchair, BarChart3, Bell, BookOpen, CalendarCheck, Check, ChevronRight, ClipboardList,
  CloudDownload, CloudUpload, Copy, Download, GraduationCap, Home, IndianRupee, ListOrdered,
  Lock, LogOut, Megaphone, MessageCircle, MoreHorizontal, Plus, QrCode, Receipt,
  Search, Send, Settings as SettingsIcon, Share2, Sparkles, Trash2, Upload, Users, Wallet,
  Wrench, X,
} from 'lucide-react';
import {
  HallState, Seat, Shift, Student, addDays, allStudents, buildTodayReport, deriveStats,
  findSeat, getState, logActivity, subscribe, todayStr, uid, update,
} from './store.ts';
import { chat } from './bot.ts';
import {
  completeStandaloneSetup, getStandaloneAuthStatus, getStandaloneSetupInfo,
  loginStandalone, logoutStandalone,
} from './auth.ts';
import {
  cloudPull, cloudPush, download, enablePush, exportSeatsXlsx, feeReminderText, requestNotifications, showNotification,
  inr, qrSvg, seatsCsv, upiLink, waLink,
} from './utils.ts';
import { ImportPlan, applyImportPlan, planSeatFileImport, templateXlsxBlob } from './excel.ts';

function useStore(): HallState {
  return useSyncExternalStore(subscribe, getState, getState);
}
type Tab = 'home' | 'seating' | 'students' | 'fees' | 'attendance' | 'chat' | 'reports' |
  'repairs' | 'ops' | 'studio' | 'settings';
const NAV: { id: Tab; label: string; icon: any }[] = [
  { id: 'home', label: 'Overview', icon: Home },
  { id: 'seating', label: 'Seating', icon: Armchair },
  { id: 'students', label: 'Students', icon: GraduationCap },
  { id: 'fees', label: 'Fees', icon: IndianRupee },
  { id: 'attendance', label: 'Attendance', icon: CalendarCheck },
  { id: 'chat', label: 'deepuu', icon: MessageCircle },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'repairs', label: 'Repairs', icon: Wrench },
  { id: 'ops', label: 'Waitlist & Expenses', icon: ListOrdered },
  { id: 'studio', label: 'Studio', icon: Sparkles },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
];

let toastFn: (msg: string) => void = () => {};
const toast = (m: string) => toastFn(m);
async function copyText(t: string, msg = 'Copied ✓') {
  try { await navigator.clipboard.writeText(t); toast(msg); }
  catch { toast('Copy fail ayindi'); }
}

/* ---------------- unlock ---------------- */
function Unlock({ onUnlocked }: { onUnlocked: () => void }) {
  const [status] = useState(() => getStandaloneAuthStatus());
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const setupInfo = useMemo(() => {
    try { return status.setupRequired ? getStandaloneSetupInfo() : null; } catch { return null; }
  }, [status.setupRequired]);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      if (status.setupRequired) await completeStandaloneSetup(password, code);
      else await loginStandalone(password, code, remember);
      onUnlocked();
    } catch (err: any) { setError(err?.message || 'Unlock failed. Check password and code.'); }
    finally { setBusy(false); }
  }
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <form onSubmit={submit} className="card w-full max-w-sm p-7 space-y-4 rise">
        <div className="text-center space-y-2">
          <div className="mx-auto w-16 h-16 rounded-[22px] flex items-center justify-center text-white shadow-lg"
            style={{ background: 'linear-gradient(135deg,#0e7a5f,#0b3d2e)' }}>
            <BookOpen className="w-8 h-8" />
          </div>
          <h1 className="font-display text-2xl font-bold">Radha Study Hall</h1>
          <p className="text-xs text-slate-500">
            {status.setupRequired ? 'First-time setup: set a password and link Google Authenticator.' : 'Admin unlock — password + Google Authenticator code.'}
          </p>
        </div>
        {setupInfo && (
          <div className="text-xs bg-emerald-50 border border-emerald-200 rounded-2xl p-3 break-all text-center">
            Authenticator manual key<br /><span className="font-mono font-bold text-sm">{setupInfo.manualKey}</span>
            <div className="mt-2 flex justify-center" dangerouslySetInnerHTML={{ __html: qrSvg((setupInfo as any).otpauthUri || setupInfo.manualKey, 140) }} />
          </div>
        )}
        <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)}
          placeholder="Admin password" autoComplete="current-password" className="input" />
        <input inputMode="numeric" required value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="6-digit code" autoComplete="one-time-code"
          className="input text-center tracking-[0.4em] font-bold" />
        {!status.setupRequired && (
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Keep this device signed in for 30 days
          </label>
        )}
        {error && <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{error}</p>}
        <button disabled={busy} className="btn-primary w-full flex items-center justify-center gap-2">
          <Lock className="w-4 h-4" /> {busy ? 'Checking…' : status.setupRequired ? 'Set up & unlock' : 'Unlock'}
        </button>
      </form>
    </div>
  );
}

/* ---------------- shared bits ---------------- */
function Stat({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: string }) {
  return (
    <div className="card p-4 rise">
      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="font-display text-[26px] leading-tight font-bold" style={{ color: accent || 'var(--pine)' }}>{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  );
}
function Donut({ pct, label }: { pct: number; label: string }) {
  const r = 34, c = 2 * Math.PI * r;
  return (
    <div className="relative w-[92px] h-[92px] shrink-0">
      <svg viewBox="0 0 84 84" className="w-full h-full -rotate-90">
        <circle cx="42" cy="42" r={r} fill="none" stroke="#e7f4ee" strokeWidth="10" />
        <circle cx="42" cy="42" r={r} fill="none" stroke="url(#g1)" strokeWidth="10" strokeLinecap="round"
          strokeDasharray={`${(pct / 100) * c} ${c}`} style={{ transition: 'stroke-dasharray .8s cubic-bezier(.16,1,.3,1)' }} />
        <defs><linearGradient id="g1"><stop offset="0%" stopColor="#0e7a5f" /><stop offset="100%" stopColor="#d97706" /></linearGradient></defs>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display font-bold text-lg">{pct}%</span>
        <span className="text-[9px] uppercase tracking-wider text-slate-500">{label}</span>
      </div>
    </div>
  );
}
function Bars({ data }: { data: { label: string; value: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="flex items-end gap-2 h-28 pt-2">
      {data.map((d, i) => (
        <div key={i} className="flex-1 flex flex-col items-center gap-1 min-w-0">
          <span className="text-[10px] font-bold text-emerald-800">{d.value ? inr(d.value) : ''}</span>
          <div className="w-full rounded-t-xl transition-all duration-700"
            style={{ height: `${Math.max(4, (d.value / max) * 72)}px`, background: 'linear-gradient(180deg,#14a37c,#0b3d2e)' }} />
          <span className="text-[10px] text-slate-500">{d.label}</span>
        </div>
      ))}
    </div>
  );
}
function Empty({ text }: { text: string }) {
  return <div className="text-center py-10 text-sm text-slate-500">{text}</div>;
}
function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-sm sm:p-4" onClick={onClose}>
      <div className="bg-[#fffdf8] w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-t-[26px] sm:rounded-[26px] p-5 pop"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-display font-bold text-lg">{title}</h3>
          <button onClick={onClose} className="btn-ghost !p-2 !rounded-full"><X className="w-4 h-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
function PageTitle({ title, sub, action }: { title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3 mb-4 rise">
      <div>
        <h2 className="font-display text-[28px] leading-none font-bold" style={{ color: 'var(--pine)' }}>{title}</h2>
        {sub && <p className="text-sm text-slate-500 mt-1">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

/* ---------------- Overview ---------------- */
function Overview({ s, go }: { s: HallState; go: (t: Tab) => void }) {
  const st = deriveStats(s);
  const pct = Math.round((st.occupied / st.totalSeats) * 100);
  const last7 = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(todayStr(), i - 6);
    return {
      label: new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'narrow' }),
      value: s.fees.filter((f) => f.date === d).reduce((a, f) => a + f.amount, 0),
    };
  });
  const att = st.todayAttendance;
  return (
    <div className="space-y-4">
      <div className="hero-grad rounded-[28px] p-5 sm:p-7 text-white relative overflow-hidden depth rise">
        <div className="absolute -right-8 -top-10 w-44 h-44 rounded-full bg-white/10 floaty" />
        <div className="absolute right-24 bottom-[-70px] w-36 h-36 rounded-full bg-amber-400/20" />
        <div className="relative flex flex-wrap items-center gap-5 justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-emerald-200">
              {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
            </div>
            <h2 className="font-display text-3xl sm:text-4xl font-bold mt-1">
              {s.userName ? `Namaste, ${s.userName}` : s.settings.hallName}
            </h2>
            <p className="text-emerald-100 text-sm mt-1">
              {st.totalStudents} students · {st.empty} seats empty · ivala collection {inr(st.todayFees.total)}
            </p>
            <div className="flex gap-2 mt-4">
              <button className="chip !bg-white !text-emerald-900 font-bold" onClick={() => go('chat')}>
                <MessageCircle className="w-3.5 h-3.5" /> deepuu tho matladu
              </button>
              <button className="chip !bg-white/15 !text-white !border-white/30" onClick={() => go('reports')}>
                <Share2 className="w-3.5 h-3.5" /> Daily report
              </button>
            </div>
          </div>
          <div className="glass-layer rounded-[24px] p-3 tilt">
            <Donut pct={pct} label="occupied" />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 scene">
        <div className="tilt"><Stat label="Active students" value={String(st.totalStudents)} sub={`${st.occupied}/${st.totalSeats} seats · AC ${st.acOccupied}/${st.acTotal} · Non-AC ${st.naOccupied}/${st.naTotal}`} /></div>
        <div className="tilt"><Stat label="Collected today" value={inr(st.todayFees.total)} sub={`${st.todayFees.count} payments`} accent="#0e7a5f" /></div>
        <div className="tilt"><Stat label="Fees pending" value={inr(st.pendingFeeAmount)} sub={`${st.pendingFeeCount} students`} accent="#d97706" /></div>
        <div className="tilt"><Stat label="This month net" value={inr(st.monthNet)} sub={`Collected ${inr(st.monthFees)} · Expenses ${inr(st.monthExpenses)}`} accent={st.monthNet >= 0 ? '#0e7a5f' : '#be123c'} /></div>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <div className="card p-5 rise">
          <h3 className="font-display font-bold">Fee collection — last 7 days</h3>
          <Bars data={last7} />
        </div>
        <div className="card p-5 rise">
          <h3 className="font-display font-bold mb-3">Attendance today</h3>
          {(['morning', 'afternoon', 'evening'] as Shift[]).map((sh) => (
            <div key={sh} className="mb-3">
              <div className="flex justify-between text-xs font-semibold capitalize">
                <span>{sh}</span><span>{att[sh]} present</span>
              </div>
              <div className="h-3 rounded-full bg-emerald-50 overflow-hidden mt-1 shadow-inner">
                <div className="h-full rounded-full transition-all duration-700"
                  style={{ width: `${Math.min(100, (att[sh] / Math.max(1, st.totalStudents)) * 100)}%`, background: 'linear-gradient(90deg,#d97706,#f59e0b)' }} />
              </div>
            </div>
          ))}
          <button className="btn-ghost mt-1" onClick={() => go('attendance')}>Attendance mark chey</button>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <div className="card p-5 rise">
          <h3 className="font-display font-bold mb-2">⚠️ Expiring / overdue</h3>
          {st.overdue.length + st.expiringSoon.length === 0 && <p className="text-sm text-slate-500">Evaru leru 🎉</p>}
          {[...st.overdue.map((e) => ({ ...e, tag: 'OVERDUE' })), ...st.expiringSoon.map((e) => ({ ...e, tag: 'SOON' }))].slice(0, 6).map((e, i) => (
            <div key={i} className="flex justify-between text-sm py-1.5 border-b border-slate-100 last:border-0">
              <span>{e.name} <span className="text-slate-400">({e.seatCode})</span></span>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${e.tag === 'OVERDUE' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'}`}>{e.expiryDate}</span>
            </div>
          ))}
        </div>
        <div className="card p-5 rise">
          <h3 className="font-display font-bold mb-2">🛠️ Open repairs · {st.openRepairs}</h3>
          {s.repairs.filter((r) => r.status === 'OPEN').slice(0, 5).map((r) => (
            <div key={r.id} className="text-sm py-1.5 border-b border-slate-100 last:border-0">
              <b>{r.title}</b> <span className="text-slate-400">({r.location})</span>
              <div className="text-xs text-slate-500 truncate">{r.detail}</div>
            </div>
          ))}
          {st.openRepairs === 0 && <p className="text-sm text-slate-500">Anni bagunnayi ✓</p>}
          <button className="btn-ghost mt-2" onClick={() => go('repairs')}>Repairs chudu</button>
        </div>
        <div className="card p-5 rise">
          <h3 className="font-display font-bold mb-2">Recent activity</h3>
          {s.activity.slice(0, 6).map((a) => (
            <div key={a.id} className="text-sm py-1.5 border-b border-slate-100 last:border-0">
              {a.text}
              <div className="text-[11px] text-slate-400">{new Date(a.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</div>
            </div>
          ))}
          {s.activity.length === 0 && <p className="text-sm text-slate-500">Inka activity ledu — deepuu ki edaina cheppu.</p>}
        </div>
      </div>
    </div>
  );
}

/* ---------------- Seating (3D hall) ---------------- */
function SeatEditor({ seat, onClose }: { seat: Seat; onClose: () => void }) {
  const s = useStore();
  const live = findSeat(s, seat.code) || seat;
  const [slot, setSlot] = useState<1 | 2>(live.student && !live.student2 ? 2 : 1);
  const cur = slot === 1 ? live.student : live.student2;
  const [name, setName] = useState(cur?.name || '');
  const [phone, setPhone] = useState(cur?.phone || '');
  const [fee, setFee] = useState(String(cur?.feeAmount ?? (live.zone === 'AC' ? s.settings.defaultFeeAC : s.settings.defaultFeeNonAC)));
  const [shift, setShift] = useState<string>(cur?.shift || 'full');
  const [paid, setPaid] = useState(cur?.feeStatus === 'PAID');
  useEffect(() => {
    const c = slot === 1 ? live.student : live.student2;
    setName(c?.name || ''); setPhone(c?.phone || '');
    setFee(String(c?.feeAmount ?? (live.zone === 'AC' ? s.settings.defaultFeeAC : s.settings.defaultFeeNonAC)));
    setShift(c?.shift || 'full'); setPaid(c?.feeStatus === 'PAID');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot]);
  function save() {
    if (!name.trim()) { toast('Student peru ivvu'); return; }
    const rec: Student = {
      name: name.trim(), phone: phone || undefined, feeAmount: Number(fee) || 0,
      feeStatus: paid ? 'PAID' : 'PENDING',
      joinedDate: cur?.joinedDate || todayStr(),
      expiryDate: cur?.expiryDate || addDays(todayStr(), 30),
      shift: shift as Student['shift'],
    };
    update((d) => {
      const t = findSeat(d, live.code)!;
      if (slot === 1) t.student = rec; else t.student2 = rec;
      logActivity(d, `${cur ? 'Updated' : 'Admission'}: ${rec.name} → ${live.code}${slot === 2 ? ' (shared)' : ''}`);
    });
    toast(`${live.code} save ayindi ✓`); onClose();
  }
  function vacate() {
    update((d) => {
      const t = findSeat(d, live.code)!;
      const who = slot === 1 ? t.student?.name : t.student2?.name;
      if (slot === 1) { t.student = t.student2 || null; t.student2 = null; } else t.student2 = null;
      logActivity(d, `Vacated: ${who || ''} (${live.code})`);
    });
    toast('Seat vacate ayindi'); onClose();
  }
  const upi = cur ? upiLink(s, cur.feeAmount, `Radha Study Hall ${live.code}`) : '';
  return (
    <Sheet title={`${live.code} · ${live.zone === 'AC' ? 'AC Hall' : 'Non-AC Hall'}`} onClose={onClose}>
      <div className="flex gap-2 mb-4">
        <button className={`chip ${slot === 1 ? 'on' : ''}`} onClick={() => setSlot(1)}>
          Student 1{live.student ? `: ${live.student.name}` : ' (empty)'}
        </button>
        <button className={`chip ${slot === 2 ? 'on' : ''}`} onClick={() => setSlot(2)}>
          Shared{live.student2 ? `: ${live.student2.name}` : ' (empty)'}
        </button>
      </div>
      <div className="space-y-3">
        <input className="input" placeholder="Student name" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <input className="input" placeholder="Phone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <input className="input" placeholder="Monthly fee ₹" inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value.replace(/\D/g, ''))} />
        </div>
        <div className="flex flex-wrap gap-2">
          {['full', 'morning', 'afternoon', 'evening'].map((sh) => (
            <button key={sh} className={`chip capitalize ${shift === sh ? 'on' : ''}`} onClick={() => setShift(sh)}>{sh}</button>
          ))}
          <button className={`chip ${paid ? 'on' : ''}`} onClick={() => setPaid(!paid)}>{paid ? '✓ PAID' : 'PENDING'}</button>
        </div>
        {cur && <p className="text-xs text-slate-500">Joined {cur.joinedDate} · Valid until {cur.expiryDate}</p>}
        {cur && upi && (
          <div className="flex items-center gap-4 bg-emerald-50 border border-emerald-200 rounded-2xl p-3">
            <div dangerouslySetInnerHTML={{ __html: qrSvg(upi, 96) }} />
            <div className="text-xs">
              <b>UPI fee QR</b><br />{inr(cur.feeAmount)} · {s.settings.upiId}
              <div className="mt-2 flex gap-2">
                <a className="chip" href={waLink(cur.phone, feeReminderText(s, live))} target="_blank" rel="noreferrer">WhatsApp reminder</a>
              </div>
            </div>
          </div>
        )}
        <div className="flex gap-2 pt-1">
          <button className="btn-primary flex-1" onClick={save}>Save</button>
          {cur && <button className="btn-ghost !text-rose-700" onClick={vacate}>Vacate</button>}
        </div>
      </div>
    </Sheet>
  );
}

function Seating({ s }: { s: HallState }) {
  const [zone, setZone] = useState<'ALL' | 'AC' | 'NON_AC'>('ALL');
  const [filter, setFilter] = useState<'all' | 'empty' | 'occupied' | 'pending'>('all');
  const [q, setQ] = useState('');
  const [flat, setFlat] = useState(false);
  const [edit, setEdit] = useState<Seat | null>(null);
  const st = deriveStats(s);
  const seats = s.seats.filter((x) =>
    (zone === 'ALL' || x.zone === zone) &&
    (filter === 'all' || (filter === 'empty' && !x.student) ||
      (filter === 'occupied' && x.student) ||
      (filter === 'pending' && [x.student, x.student2].some((y) => y?.feeStatus === 'PENDING'))) &&
    (!q || x.code.toLowerCase().includes(q.toLowerCase()) ||
      [x.student, x.student2].some((y) => y?.name.toLowerCase().includes(q.toLowerCase()))));
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{ plan: ImportPlan; fileName: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function onExcelFile(f: File) {
    setBusy(true);
    try {
      const plan = await planSeatFileImport(f);
      setPreview({ plan, fileName: f.name });
    } catch (e: any) {
      toast(e?.message || 'File chadavaledu — template format check chey');
    } finally { setBusy(false); }
  }
  return (
    <div>
      <PageTitle title="Seating" sub={`AC ${st.acOccupied}/${st.acTotal} · Non-AC ${st.naOccupied}/${st.naTotal} · Empty ${st.empty}`}
        action={<button className="btn-ghost" onClick={() => setFlat(!flat)}>{flat ? '3D view' : 'Flat view'}</button>} />
      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-2">
        {(['ALL', 'AC', 'NON_AC'] as const).map((z) => (
          <button key={z} className={`chip ${zone === z ? 'on' : ''}`} onClick={() => setZone(z)}>{z === 'NON_AC' ? 'Non-AC' : z}</button>
        ))}
        {(['all', 'empty', 'occupied', 'pending'] as const).map((f) => (
          <button key={f} className={`chip capitalize ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}>{f}</button>
        ))}
      </div>
      <div className="relative mb-3">
        <Search className="w-4 h-4 absolute left-3 top-3.5 text-slate-400" />
        <input className="input !pl-9" placeholder="Seat code leda student peru search…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {(['AC', 'NON_AC'] as const).filter((z) => zone === 'ALL' || zone === z).map((z) => {
        const rows = seats.filter((x) => x.zone === z);
        if (!rows.length) return null;
        return (
          <div key={z} className="card p-4 mb-4 overflow-hidden">
            <div className="flex items-center justify-between mb-1">
              <h3 className="font-display font-bold">{z === 'AC' ? '❄️ AC Hall' : '🌤️ Non-AC Hall'}</h3>
              <span className="text-xs text-slate-500">{rows.filter((x) => x.student).length}/{rows.length} occupied</span>
            </div>
            <div className="text-center text-[10px] font-bold tracking-[0.3em] text-slate-400 mb-2">— FRONT / BOARD —</div>
            <div className="scene overflow-x-auto no-scrollbar py-3">
              <div className={`hall-floor ${flat ? 'flat' : ''} grid gap-2 min-w-[520px]`}
                style={{ gridTemplateColumns: 'repeat(10, minmax(0,1fr))' }}>
                {rows.map((seat) => {
                  const pending = [seat.student, seat.student2].some((y) => y?.feeStatus === 'PENDING');
                  const bg = !seat.student
                    ? 'linear-gradient(145deg,#ffffff,#eef6f1)'
                    : pending
                      ? 'linear-gradient(145deg,#f59e0b,#d97706)'
                      : 'linear-gradient(145deg,#14a37c,#0b3d2e)';
                  return (
                    <button key={seat.code} onClick={() => setEdit(seat)}
                      className="seat-3d rounded-2xl p-1.5 text-left min-h-[54px]"
                      style={{ background: bg, color: seat.student ? '#fff' : 'var(--pine)' }}>
                      <div className="text-[10px] font-extrabold">{seat.code}</div>
                      <div className="text-[10px] leading-tight truncate font-semibold">
                        {seat.student ? seat.student.name : 'Empty'}
                      </div>
                      {seat.student2 && <div className="text-[9px] truncate opacity-90">+ {seat.student2.name}</div>}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex gap-4 text-[11px] text-slate-500 mt-1">
              <span>⬜ Empty</span><span>🟩 Paid</span><span>🟧 Fee pending</span><span>+ Shared seat</span>
            </div>
          </div>
        );
      })}
      <div className="card p-4 mb-3">
        <div className="font-display font-bold mb-1">📊 Excel tho bulk update</div>
        <p className="text-xs text-slate-500 mb-3">Template download chesi, peru lu fill chesi, malli upload chey — seating motham okesari update avuthundi. Name empty unte aa seat vacate avuthundi.</p>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary flex items-center gap-1.5" disabled={busy} onClick={() => fileRef.current?.click()}>
            <Upload className="w-4 h-4" /> {busy ? 'Chaduvuthunna…' : 'Excel upload'}
          </button>
          <button className="btn-ghost flex items-center gap-1.5" onClick={() => download('radha-seating-template.xlsx', templateXlsxBlob(s))}>
            <Download className="w-4 h-4" /> Template download
          </button>
          <button className="btn-ghost flex items-center gap-1.5" onClick={() => exportSeatsXlsx(s)}><Download className="w-4 h-4" /> Excel export</button>
          <button className="btn-ghost flex items-center gap-1.5" onClick={() => download(`radha-seating-${todayStr()}.csv`, seatsCsv(s), 'text/csv')}><Download className="w-4 h-4" /> CSV (Sheets ki)</button>
          <input ref={fileRef} type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="hidden" onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (f) await onExcelFile(f);
          }} />
        </div>
      </div>
      {preview && <ImportPreview plan={preview.plan} fileName={preview.fileName} onClose={() => setPreview(null)} />}
      {edit && <SeatEditor seat={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ImportPreview({ plan, fileName, onClose }: { plan: ImportPlan; fileName: string; onClose: () => void }) {
  const c = plan.counts;
  const conflicts = plan.rows.filter((r) => r.action === 'replace');
  const vacates = plan.rows.filter((r) => r.action === 'vacate');
  const skipped = plan.rows.filter((r) => r.action === 'skip');
  const changes = c.assign + c.update + c.replace + c.vacate;
  function confirm() {
    const r = applyImportPlan(plan);
    toast(`Excel import ayindi ✓ ${r.assign} new, ${r.update} updated, ${r.replace} replaced, ${r.vacate} vacated`);
    onClose();
  }
  const chip = (label: string, n: number, cls: string) => (
    <span className={`text-[11px] font-bold px-2 py-1 rounded-full ${cls}`}>{label}: {n}</span>
  );
  return (
    <Sheet title="Excel import preview" onClose={onClose}>
      <p className="text-xs text-slate-500 mb-3">{fileName} — {c.detected} rows kanipinchayi. Confirm cheste matrame seating change avuthundi.</p>
      <div className="flex flex-wrap gap-1.5 mb-3">
        {chip('New assign', c.assign, 'bg-emerald-100 text-emerald-700')}
        {chip('Update', c.update, 'bg-sky-100 text-sky-700')}
        {chip('Replace ⚠️', c.replace, 'bg-rose-100 text-rose-700')}
        {chip('Vacate', c.vacate, 'bg-amber-100 text-amber-700')}
        {chip('Unchanged', c.unchanged, 'bg-slate-100 text-slate-600')}
        {chip('Skipped', c.skipped, 'bg-slate-100 text-slate-600')}
      </div>
      {conflicts.length > 0 && (
        <div className="mb-3">
          <div className="text-sm font-bold text-rose-700 mb-1">⚠️ Occupied seat conflicts ({conflicts.length}) — confirm cheste replace avutharu</div>
          <div className="text-xs text-slate-600 space-y-0.5 max-h-32 overflow-y-auto">
            {conflicts.slice(0, 20).map((r) => <div key={r.rowNum}>{r.seatCode}: {r.existingName} → {r.student?.name}</div>)}
            {conflicts.length > 20 && <div>… inka {conflicts.length - 20}</div>}
          </div>
        </div>
      )}
      {vacates.length > 0 && (
        <div className="mb-3">
          <div className="text-sm font-bold text-amber-700 mb-1">Vacate avutharu ({vacates.length})</div>
          <div className="text-xs text-slate-600">{vacates.slice(0, 20).map((r) => `${r.seatCode} (${r.existingName})`).join(', ')}{vacates.length > 20 ? '…' : ''}</div>
        </div>
      )}
      {skipped.length > 0 && (
        <div className="mb-3">
          <div className="text-sm font-bold mb-1">Skipped rows ({skipped.length})</div>
          <div className="text-xs text-slate-600 space-y-0.5 max-h-32 overflow-y-auto">
            {skipped.slice(0, 20).map((r) => <div key={r.rowNum}>Row {r.rowNum} ({r.seatCode}): {r.reason}</div>)}
            {skipped.length > 20 && <div>… inka {skipped.length - 20}</div>}
          </div>
        </div>
      )}
      {changes === 0 && <p className="text-sm text-slate-500 mb-3">Changes em levu — sheet ippudu unna seating tho same undi.</p>}
      <div className="flex gap-2 pt-1">
        <button className="btn-primary flex-1" disabled={changes === 0} onClick={confirm}>
          Confirm — {changes} changes apply chey
        </button>
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
      </div>
    </Sheet>
  );
}

/* ---------------- Students / Fees / Attendance ---------------- */
function Students({ s }: { s: HallState }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'PAID' | 'PENDING' | 'expiring'>('all');
  const rows = allStudents(s).filter((r) =>
    (!q || r.student.name.toLowerCase().includes(q.toLowerCase()) || r.seatCode.toLowerCase().includes(q.toLowerCase())) &&
    (filter === 'all' || r.student.feeStatus === filter ||
      (filter === 'expiring' && r.student.expiryDate <= addDays(todayStr(), 3))));
  return (
    <div>
      <PageTitle title="Students" sub={`${rows.length} students`} />
      <div className="relative mb-3">
        <Search className="w-4 h-4 absolute left-3 top-3.5 text-slate-400" />
        <input className="input !pl-9" placeholder="Peru leda seat search…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="flex gap-2 mb-3 overflow-x-auto no-scrollbar">
        {(['all', 'PAID', 'PENDING', 'expiring'] as const).map((f) => (
          <button key={f} className={`chip capitalize ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}>{f}</button>
        ))}
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 scene">
        {rows.map((r) => (
          <div key={r.seatCode + r.slot} className="card p-4 tilt rise">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl flex items-center justify-center text-white font-display font-bold text-lg depth"
                  style={{ background: 'linear-gradient(135deg,#14a37c,#0b3d2e)' }}>
                  {r.student.name.charAt(0).toUpperCase()}
                </div>
                <div>
                  <div className="font-bold">{r.student.name}</div>
                  <div className="text-xs text-slate-500">{r.seatCode} · {r.zone === 'AC' ? 'AC' : 'Non-AC'}{r.slot === 2 ? ' · shared' : ''} · {r.student.shift || 'full'}</div>
                </div>
              </div>
              <span className={`text-[10px] font-bold px-2 py-1 rounded-full ${r.student.feeStatus === 'PAID' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                {r.student.feeStatus}
              </span>
            </div>
            <div className="text-xs text-slate-500 mt-3 space-y-0.5">
              <div>Fee {inr(r.student.feeAmount)} · Valid until {r.student.expiryDate}</div>
              {r.student.phone && <div>📞 {r.student.phone}</div>}
            </div>
            {r.student.feeStatus === 'PENDING' && (
              <a className="chip mt-3" target="_blank" rel="noreferrer"
                href={waLink(r.student.phone, feeReminderText(s, findSeat(s, r.seatCode)!))}>
                WhatsApp fee reminder
              </a>
            )}
          </div>
        ))}
      </div>
      {rows.length === 0 && <Empty text="Students evaru leru. Seating lo add chey leda deepuu ki cheppu." />}
    </div>
  );
}

function Fees({ s }: { s: HallState }) {
  const st = deriveStats(s);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const pending = allStudents(s).filter((r) => r.student.feeStatus === 'PENDING');
  function record() {
    const amt = Number(amount);
    if (!amt) { toast('Amount ivvu'); return; }
    const row = allStudents(s).find((r) => r.student.name.toLowerCase() === name.trim().toLowerCase());
    update((d) => {
      d.fees.push({ id: uid('fee'), date: todayStr(), studentName: name.trim() || 'Collection', seatCode: row?.seatCode, amount: amt });
      if (row) {
        const seat = findSeat(d, row.seatCode)!;
        const target = row.slot === 1 ? seat.student : seat.student2;
        if (target) { target.feeStatus = 'PAID'; target.expiryDate = addDays(todayStr(), 30); }
      }
      logActivity(d, `Fee: ${name.trim() || 'Collection'} ${inr(amt)}`);
    });
    setName(''); setAmount(''); toast('Fee record ayindi ✓');
  }
  return (
    <div className="space-y-4">
      <PageTitle title="Fees" sub={`Ivala ${inr(st.todayFees.total)} · Ee month ${inr(st.monthFees)} · Pending ${inr(st.pendingFeeAmount)}`} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 scene">
        <div className="tilt"><Stat label="Today" value={inr(st.todayFees.total)} sub={`${st.todayFees.count} payments`} /></div>
        <div className="tilt"><Stat label="This month" value={inr(st.monthFees)} /></div>
        <div className="tilt"><Stat label="Pending" value={inr(st.pendingFeeAmount)} sub={`${st.pendingFeeCount} students`} accent="#d97706" /></div>
        <div className="tilt"><Stat label="Month net" value={inr(st.monthNet)} sub={`Expenses ${inr(st.monthExpenses)}`} /></div>
      </div>
      <div className="card p-5">
        <h3 className="font-display font-bold mb-3">Record payment</h3>
        <div className="flex flex-col sm:flex-row gap-2">
          <input className="input" placeholder="Student peru" value={name} onChange={(e) => setName(e.target.value)} list="student-names" />
          <datalist id="student-names">{allStudents(s).map((r) => <option key={r.seatCode + r.slot} value={r.student.name} />)}</datalist>
          <input className="input sm:w-40" placeholder="Amount ₹" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} />
          <button className="btn-primary" onClick={record}>Record</button>
        </div>
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="card p-5">
          <h3 className="font-display font-bold mb-2">Pending fees ({pending.length})</h3>
          {pending.map((r) => (
            <div key={r.seatCode + r.slot} className="flex items-center justify-between py-2 border-b border-slate-100 last:border-0 text-sm">
              <span>{r.student.name} <span className="text-slate-400">({r.seatCode})</span></span>
              <span className="flex items-center gap-2">
                <b>{inr(r.student.feeAmount)}</b>
                <a className="chip" target="_blank" rel="noreferrer" href={waLink(r.student.phone, feeReminderText(s, findSeat(s, r.seatCode)!))}>Remind</a>
              </span>
            </div>
          ))}
          {pending.length === 0 && <p className="text-sm text-slate-500">Andaru paid 🎉</p>}
        </div>
        <div className="card p-5">
          <h3 className="font-display font-bold mb-2">Collection history</h3>
          {[...s.fees].reverse().slice(0, 15).map((f) => (
            <div key={f.id} className="flex justify-between py-2 border-b border-slate-100 last:border-0 text-sm">
              <span>{f.studentName} {f.seatCode && <span className="text-slate-400">({f.seatCode})</span>}</span>
              <span><b>{inr(f.amount)}</b> <span className="text-slate-400 text-xs">{f.date}</span></span>
            </div>
          ))}
          {s.fees.length === 0 && <p className="text-sm text-slate-500">Inka collections levu.</p>}
        </div>
      </div>
    </div>
  );
}

function Attendance({ s }: { s: HallState }) {
  const [date, setDate] = useState(todayStr());
  const row = s.attendance.find((a) => a.date === date) || { date, morning: 0, afternoon: 0, evening: 0 };
  const set = (shift: Shift, v: number) => update((d) => {
    let r = d.attendance.find((a) => a.date === date);
    if (!r) { r = { date, morning: 0, afternoon: 0, evening: 0 }; d.attendance.push(r); }
    r[shift] = Math.max(0, v);
  });
  const last7 = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(todayStr(), i - 6);
    const r = s.attendance.find((a) => a.date === d);
    return { label: new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'narrow' }), value: r ? r.morning + r.afternoon + r.evening : 0 };
  });
  return (
    <div className="space-y-4">
      <PageTitle title="Attendance" sub="Shift wise present count"
        action={<input type="date" className="input !w-auto" value={date} onChange={(e) => setDate(e.target.value)} />} />
      <div className="grid sm:grid-cols-3 gap-3 scene">
        {(['morning', 'afternoon', 'evening'] as Shift[]).map((sh) => (
          <div key={sh} className="card p-5 tilt text-center">
            <div className="text-2xl">{sh === 'morning' ? '🌅' : sh === 'afternoon' ? '☀️' : '🌙'}</div>
            <div className="font-display font-bold capitalize mt-1">{sh}</div>
            <div className="flex items-center justify-center gap-3 mt-3">
              <button className="btn-ghost !rounded-full !px-3" onClick={() => set(sh, row[sh] - 1)}>−</button>
              <input className="input !w-20 text-center font-display font-bold text-xl" inputMode="numeric"
                value={row[sh]} onChange={(e) => set(sh, Number(e.target.value.replace(/\D/g, '')) || 0)} />
              <button className="btn-ghost !rounded-full !px-3" onClick={() => set(sh, row[sh] + 1)}>+</button>
            </div>
            <div className="text-xs text-slate-500 mt-2">present</div>
          </div>
        ))}
      </div>
      <div className="card p-5">
        <h3 className="font-display font-bold">Last 7 days (total present)</h3>
        <Bars data={last7} />
      </div>
    </div>
  );
}

/* ---------------- deepuu chat ---------------- */
function Chat({ s }: { s: HallState }) {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [s.chat.length, busy]);
  async function send(text?: string) {
    const msg = (text ?? input).trim();
    if (!msg || busy) return;
    setInput(''); setBusy(true);
    update((d) => { d.chat.push({ id: uid('m'), role: 'user', text: msg, at: new Date().toISOString() }); d.chat = d.chat.slice(-120); });
    try {
      const r = await chat(msg);
      update((d) => { d.chat.push({ id: uid('m'), role: 'bot', text: r.reply, at: new Date().toISOString() }); d.chat = d.chat.slice(-120); });
    } finally { setBusy(false); }
  }
  const chips = ['students entha mandi unnaru?', 'Non-AC eni?', 'ivala fees entha collect ayindi?',
    'fee pending evaru?', 'report pampu', 'repu morning shift ki notice draft chey, silence maintain cheyamani'];
  return (
    <div className="flex flex-col" style={{ height: 'calc(100dvh - 190px)', minHeight: 420 }}>
      <div className="hero-grad rounded-[24px] px-5 py-4 text-white flex items-center gap-3 depth mb-3">
        <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur flex items-center justify-center text-2xl floaty">🌸</div>
        <div>
          <div className="font-display font-bold text-lg leading-none">deepuu</div>
          <div className="text-xs text-emerald-100">nee study hall assistant · online</div>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto space-y-3 pr-1 pb-2">
        {s.chat.length === 0 && (
          <div className="card p-5 text-sm rise">
            Heyy{s.userName ? ` ${s.userName}` : ''} 👋 Nenu deepuu. Students, fees, attendance adugu —
            admission, fee, repair, waitlist, expense cheppu record chestha. Notice draft kuda chestha.
          </div>
        )}
        {s.chat.map((m) => (
          <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'} rise`}>
            {m.role === 'bot' && <div className="w-8 h-8 rounded-xl bg-emerald-100 flex items-center justify-center mr-2 shrink-0 depth">🌸</div>}
            <div className={`max-w-[85%] sm:max-w-[70%] px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed ${
              m.role === 'user'
                ? 'text-white rounded-[20px] rounded-br-md depth'
                : 'glass-layer rounded-[20px] rounded-bl-md'}`}
              style={m.role === 'user' ? { background: 'linear-gradient(135deg,#0e7a5f,#0b3d2e)' } : undefined}>
              {m.text}
              {m.role === 'bot' && m.text.length > 180 && (
                <button className="chip mt-2 !text-[11px]" onClick={() => copyText(m.text)}><Copy className="w-3 h-3" /> Copy</button>
              )}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <div className="w-8 h-8 rounded-xl bg-emerald-100 flex items-center justify-center">🌸</div>
            <span className="glass-layer rounded-full px-4 py-2 flex gap-1">
              <span className="typing-dot">●</span><span className="typing-dot">●</span><span className="typing-dot">●</span>
            </span>
          </div>
        )}
        <div ref={endRef} />
      </div>
      <div className="flex gap-2 overflow-x-auto no-scrollbar py-2">
        {chips.map((c) => <button key={c} className="chip" onClick={() => send(c)}>{c}</button>)}
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input className="input !rounded-full !py-3" placeholder="deepuu ki cheppu…" value={input}
          onChange={(e) => setInput(e.target.value)} />
        <button className="btn-primary !rounded-full !px-4 flex items-center" disabled={busy} aria-label="Send">
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}

/* ---------------- Reports + daily 9 PM ---------------- */
export function reportDue(s: HallState, now = new Date()): boolean {
  if (!s.settings.reportEnabled) return false;
  const [h, m] = (s.settings.reportTime || '21:00').split(':').map(Number);
  const due = new Date(now); due.setHours(h || 21, m || 0, 0, 0);
  if (now < due) return false;
  const today = todayStr(now);
  return !s.reports.some((r) => r.date === today && r.sentAt);
}
function markReportSent(body: string) {
  update((d) => {
    const today = todayStr();
    const existing = d.reports.find((r) => r.date === today);
    if (existing) { existing.body = body; existing.sentAt = new Date().toISOString(); }
    else d.reports.unshift({ id: uid('rep'), date: today, body, sentAt: new Date().toISOString() });
    logActivity(d, 'Daily report sent');
  });
}
function Reports({ s }: { s: HallState }) {
  const [date, setDate] = useState(todayStr());
  const report = buildTodayReport(s, date);
  const due = reportDue(s);
  const saved = s.reports.find((r) => r.date === date);
  return (
    <div className="space-y-4">
      <PageTitle title="Reports" sub={`Daily report ${s.settings.reportTime} ki ready avuthundi`}
        action={<input type="date" className="input !w-auto" value={date} onChange={(e) => setDate(e.target.value)} />} />
      {due && date === todayStr() && (
        <div className="rounded-[24px] p-5 text-white hero-grad depth rise">
          <div className="font-display font-bold text-lg">🕘 Ivala report time ayindi!</div>
          <p className="text-sm text-emerald-100">Report ready. WhatsApp ki pampu leda copy chey — pampaka sent ga mark avuthundi.</p>
        </div>
      )}
      <div className="card p-5 rise">
        <pre className="whitespace-pre-wrap text-sm leading-relaxed font-sans">{report}</pre>
        <div className="flex flex-wrap gap-2 mt-4">
          <a className="btn-primary inline-flex items-center gap-2" target="_blank" rel="noreferrer"
            href={waLink(undefined, report)} onClick={() => { markReportSent(report); toast('Report sent ga mark chesa ✓'); }}>
            <Share2 className="w-4 h-4" /> WhatsApp ki pampu
          </a>
          <button className="btn-ghost flex items-center gap-1.5" onClick={() => { copyText(report); markReportSent(report); }}>
            <Copy className="w-4 h-4" /> Copy
          </button>
          <button className="btn-ghost flex items-center gap-1.5"
            onClick={() => download(`radha-report-${date}.txt`, report)}>
            <Download className="w-4 h-4" /> Download
          </button>
          {saved?.sentAt && <span className="chip !bg-emerald-100 !text-emerald-800">✓ Sent {new Date(saved.sentAt).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' })}</span>}
        </div>
      </div>
      <div className="card p-5">
        <h3 className="font-display font-bold mb-2">Report history</h3>
        {s.reports.map((r) => (
          <div key={r.id} className="flex items-center justify-between py-2 border-b border-slate-100 last:border-0 text-sm">
            <span>{r.date}</span>
            <span className="flex items-center gap-2">
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${r.sentAt ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                {r.sentAt ? 'SENT' : 'NOT SENT'}
              </span>
              <button className="chip" onClick={() => copyText(r.body)}>Copy</button>
            </span>
          </div>
        ))}
        {s.reports.length === 0 && <p className="text-sm text-slate-500">Inka reports levu. Modati report {s.settings.reportTime} ki ready avuthundi.</p>}
      </div>
      <div className="card p-5">
        <h3 className="font-display font-bold mb-2">📢 Saved notices</h3>
        {s.notices.map((n) => (
          <div key={n.id} className="py-2 border-b border-slate-100 last:border-0 text-sm">
            <div className="flex justify-between"><b>{n.topic}</b><span className="text-xs text-slate-400">{n.date}{n.shift ? ` · ${n.shift}` : ''}</span></div>
            <div className="flex gap-2 mt-1">
              <button className="chip" onClick={() => copyText(n.body)}>Copy</button>
              <a className="chip" target="_blank" rel="noreferrer" href={waLink(undefined, n.body)}>WhatsApp</a>
            </div>
          </div>
        ))}
        {s.notices.length === 0 && <p className="text-sm text-slate-500">Notices levu — deepuu ki "notice draft chey" ani cheppu.</p>}
      </div>
    </div>
  );
}

/* ---------------- Repairs ---------------- */
function Repairs({ s }: { s: HallState }) {
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [location, setLocation] = useState('Study Hall');
  function add() {
    if (!title.trim() && !detail.trim()) { toast('Repair detail ivvu'); return; }
    update((d) => {
      d.repairs.unshift({ id: uid('repair'), title: title.trim() || 'Repair', detail: detail.trim(), location, status: 'OPEN', createdAt: new Date().toISOString() });
      logActivity(d, `Repair logged: ${title.trim() || detail.trim()}`);
    });
    setTitle(''); setDetail(''); toast('Repair log ayindi ✓');
  }
  return (
    <div className="space-y-4">
      <PageTitle title="Repairs" sub={`${s.repairs.filter((r) => r.status === 'OPEN').length} open`} />
      <div className="card p-5 space-y-2">
        <div className="grid sm:grid-cols-3 gap-2">
          <input className="input" placeholder="Item (AC, Lights, Fan…)" value={title} onChange={(e) => setTitle(e.target.value)} />
          <input className="input" placeholder="Location / seat" value={location} onChange={(e) => setLocation(e.target.value)} />
          <input className="input" placeholder="Problem detail" value={detail} onChange={(e) => setDetail(e.target.value)} />
        </div>
        <button className="btn-primary flex items-center gap-1.5" onClick={add}><Plus className="w-4 h-4" /> Log repair</button>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 scene">
        {s.repairs.map((r) => (
          <div key={r.id} className={`card p-4 tilt rise ${r.status === 'RESOLVED' ? 'opacity-60' : ''}`}>
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2">
                <span className="w-10 h-10 rounded-2xl bg-amber-100 flex items-center justify-center depth">🛠️</span>
                <div>
                  <div className="font-bold">{r.title}</div>
                  <div className="text-xs text-slate-500">{r.location}</div>
                </div>
              </div>
              <span className={`text-[10px] font-bold px-2 py-1 rounded-full ${r.status === 'OPEN' ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}`}>{r.status}</span>
            </div>
            <p className="text-sm mt-2">{r.detail}</p>
            <p className="text-[11px] text-slate-400 mt-1">{new Date(r.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</p>
            <div className="flex gap-2 mt-3">
              {r.status === 'OPEN' && (
                <button className="chip" onClick={() => update((d) => {
                  const t = d.repairs.find((x) => x.id === r.id)!;
                  t.status = 'RESOLVED'; t.resolvedAt = new Date().toISOString();
                  logActivity(d, `Repair resolved: ${r.title}`);
                })}><Check className="w-3 h-3" /> Resolve</button>
              )}
              <button className="chip !text-rose-700" onClick={() => update((d) => { d.repairs = d.repairs.filter((x) => x.id !== r.id); })}>
                <Trash2 className="w-3 h-3" /> Delete
              </button>
            </div>
          </div>
        ))}
      </div>
      {s.repairs.length === 0 && <Empty text="Repairs levu — deepuu ki cheppu, e.g. 'AC repair kavali'." />}
    </div>
  );
}

/* ---------------- Waitlist & Expenses ---------------- */
function Ops({ s }: { s: HallState }) {
  const st = deriveStats(s);
  const [wlName, setWlName] = useState(''); const [wlPhone, setWlPhone] = useState('');
  const [wlZone, setWlZone] = useState<'AC' | 'NON_AC' | 'ANY'>('ANY');
  const [expDesc, setExpDesc] = useState(''); const [expAmt, setExpAmt] = useState('');
  const [expCat, setExpCat] = useState('Other');
  const cats = ['Electricity / AC', 'Hall Rent', 'Wi-Fi / Internet', 'Water & Cleaning', 'Staff Salary', 'Maintenance', 'Other'];
  const byCat = cats.map((c) => ({
    label: c.split(' ')[0],
    value: s.expenses.filter((e) => e.category === c && e.date.startsWith(todayStr().slice(0, 7))).reduce((a, e) => a + e.amount, 0),
  })).filter((x) => x.value > 0);
  return (
    <div className="space-y-4">
      <PageTitle title="Waitlist & Expenses" sub={`Waitlist ${st.waitlistCount} · Ee month net ${inr(st.monthNet)}`} />
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="card p-5">
          <h3 className="font-display font-bold mb-3">📋 Waitlist</h3>
          <div className="flex flex-col gap-2 mb-3">
            <div className="flex gap-2">
              <input className="input" placeholder="Peru" value={wlName} onChange={(e) => setWlName(e.target.value)} />
              <input className="input" placeholder="Phone" value={wlPhone} onChange={(e) => setWlPhone(e.target.value)} />
            </div>
            <div className="flex gap-2">
              {(['ANY', 'AC', 'NON_AC'] as const).map((z) => (
                <button key={z} className={`chip ${wlZone === z ? 'on' : ''}`} onClick={() => setWlZone(z)}>{z === 'NON_AC' ? 'Non-AC' : z}</button>
              ))}
              <button className="btn-primary ml-auto" onClick={() => {
                if (!wlName.trim()) { toast('Peru ivvu'); return; }
                update((d) => { d.waitlist.push({ id: uid('wl'), name: wlName.trim(), phone: wlPhone || undefined, preferredZone: wlZone, preferredShift: 'full', createdAt: todayStr() }); logActivity(d, `Waitlist: ${wlName.trim()} added`); });
                setWlName(''); setWlPhone(''); toast('Waitlist lo add ayindi ✓');
              }}>Add</button>
            </div>
          </div>
          {s.waitlist.map((w, i) => (
            <div key={w.id} className="flex items-center justify-between py-2 border-b border-slate-100 last:border-0 text-sm">
              <span><b className="text-emerald-800">{i + 1}.</b> {w.name} <span className="text-slate-400">({w.preferredZone === 'NON_AC' ? 'Non-AC' : w.preferredZone}){w.phone ? ` · ${w.phone}` : ''}</span></span>
              <span className="flex gap-1">
                {w.phone && <a className="chip" target="_blank" rel="noreferrer" href={waLink(w.phone, `Hello ${w.name}, ${s.settings.hallName} lo seat available ayindi. Interest unte reply cheyandi.`)}>WhatsApp</a>}
                <button className="chip !text-rose-700" onClick={() => update((d) => { d.waitlist = d.waitlist.filter((x) => x.id !== w.id); })}>Remove</button>
              </span>
            </div>
          ))}
          {s.waitlist.length === 0 && <p className="text-sm text-slate-500">Waitlist empty.</p>}
        </div>
        <div className="space-y-4">
          <div className="card p-5">
            <h3 className="font-display font-bold mb-3">🧾 Expenses — ee month {inr(st.monthExpenses)}</h3>
            <div className="flex flex-col gap-2 mb-3">
              <input className="input" placeholder="Description (electricity bill…)" value={expDesc} onChange={(e) => setExpDesc(e.target.value)} />
              <div className="flex gap-2">
                <select className="input" value={expCat} onChange={(e) => setExpCat(e.target.value)}>
                  {cats.map((c) => <option key={c}>{c}</option>)}
                </select>
                <input className="input !w-32" placeholder="₹" inputMode="numeric" value={expAmt} onChange={(e) => setExpAmt(e.target.value.replace(/\D/g, ''))} />
                <button className="btn-primary" onClick={() => {
                  const amt = Number(expAmt); if (!amt) { toast('Amount ivvu'); return; }
                  update((d) => { d.expenses.unshift({ id: uid('exp'), date: todayStr(), category: expCat, description: expDesc, amount: amt, paidVia: 'Cash' }); logActivity(d, `Expense: ${expCat} ${inr(amt)}`); });
                  setExpDesc(''); setExpAmt(''); toast('Expense record ayindi ✓');
                }}>Add</button>
              </div>
            </div>
            {byCat.length > 0 && <Bars data={byCat} />}
            {s.expenses.slice(0, 10).map((e) => (
              <div key={e.id} className="flex justify-between py-2 border-b border-slate-100 last:border-0 text-sm">
                <span>{e.category} <span className="text-slate-400">{e.description}</span></span>
                <span className="flex items-center gap-2"><b>{inr(e.amount)}</b><span className="text-xs text-slate-400">{e.date}</span>
                  <button className="text-rose-600" onClick={() => update((d) => { d.expenses = d.expenses.filter((x) => x.id !== e.id); })}><Trash2 className="w-3.5 h-3.5" /></button>
                </span>
              </div>
            ))}
            {s.expenses.length === 0 && <p className="text-sm text-slate-500">Expenses levu.</p>}
          </div>
          <div className="card p-5 hero-grad !border-0 text-white">
            <div className="text-xs uppercase tracking-wider text-emerald-200 font-bold">This month P&L</div>
            <div className="font-display text-3xl font-bold mt-1">{inr(st.monthNet)}</div>
            <div className="text-sm text-emerald-100">Collected {inr(st.monthFees)} − Expenses {inr(st.monthExpenses)}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Studio ---------------- */
function Studio({ s }: { s: HallState }) {
  const [rule, setRule] = useState('');
  const [nameInput, setNameInput] = useState(s.userName || '');
  return (
    <div className="space-y-4">
      <PageTitle title="Studio" sub="deepuu ki nerpinchu — rules, peru, memories" />
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="card p-5">
          <h3 className="font-display font-bold mb-3">🌸 deepuu memory</h3>
          <label className="text-xs font-bold text-slate-500">NEE PERU (deepuu ila pilusthundi)</label>
          <div className="flex gap-2 mt-1 mb-4">
            <input className="input" placeholder="Peru" value={nameInput} onChange={(e) => setNameInput(e.target.value)} />
            <button className="btn-primary" onClick={() => {
              update((d) => { d.userName = nameInput.trim() || null; });
              toast('Peru save ayindi ✓');
            }}>Save</button>
          </div>
          <label className="text-xs font-bold text-slate-500">KOTTA RULE NERPINCHU</label>
          <div className="flex gap-2 mt-1">
            <input className="input" placeholder="e.g. Sunday hall 2pm varake" value={rule} onChange={(e) => setRule(e.target.value)} />
            <button className="btn-primary" onClick={() => {
              if (!rule.trim()) return;
              update((d) => { d.memories.unshift({ id: uid('mem'), title: rule.trim().slice(0, 40), content: rule.trim(), learnedAt: new Date().toISOString() }); });
              setRule(''); toast('deepuu nerchukundi ✓');
            }}>Teach</button>
          </div>
          <div className="mt-4 space-y-2">
            {s.memories.map((m) => (
              <div key={m.id} className="flex items-start justify-between gap-2 bg-emerald-50/70 border border-emerald-100 rounded-2xl px-3 py-2 text-sm">
                <span>{m.content}</span>
                <button className="text-rose-600 shrink-0" onClick={() => update((d) => { d.memories = d.memories.filter((x) => x.id !== m.id); })}>
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
            {s.memories.length === 0 && <p className="text-sm text-slate-500">Inka memories levu.</p>}
          </div>
        </div>
        <div className="card p-5">
          <h3 className="font-display font-bold mb-2">deepuu em cheyagalthundi?</h3>
          <ul className="text-sm space-y-2 text-slate-700">
            <li>✅ "Kavya AC-12 seat ki join ayindi, fee 1500" — admission</li>
            <li>✅ "Kavya 1500 fee kattindi" — payment + PAID</li>
            <li>✅ "evening attendance 64" — attendance</li>
            <li>✅ "seat AC-12 light flicker, repair log chey"</li>
            <li>✅ "Ravi ni waitlist lo add chey, AC kavali"</li>
            <li>✅ "electricity bill 4200 expense add chey"</li>
            <li>✅ "report pampu" / "repu notice draft chey…"</li>
            <li>✅ "gurthu pettuko: …" — rule nerchukuntundi</li>
          </ul>
          <p className="text-xs text-slate-500 mt-3">Numbers anni real data nunchi matrame. Cheyani pani chesanu ani deepuu eppudu cheppadu.</p>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Settings ---------------- */
function Settings({ s, onLock }: { s: HallState; onLock: () => void }) {
  const [cfg, setCfg] = useState(s.settings);
  const fileRef = useRef<HTMLInputElement>(null);
  const save = () => { update((d) => { d.settings = cfg; }); toast('Settings save ayyayi ✓'); };
  const run = async (fn: () => Promise<string>) => {
    try { toast(await fn()); } catch (e: any) { toast(e?.message || 'Fail ayindi'); }
  };
  return (
    <div className="space-y-4 max-w-2xl">
      <PageTitle title="Settings" />
      <div className="card p-5 space-y-3">
        <h3 className="font-display font-bold">Hall</h3>
        <input className="input" placeholder="Hall name" value={cfg.hallName} onChange={(e) => setCfg({ ...cfg, hallName: e.target.value })} />
        <div className="grid grid-cols-2 gap-2">
          <input className="input" placeholder="UPI ID" value={cfg.upiId} onChange={(e) => setCfg({ ...cfg, upiId: e.target.value })} />
          <input className="input" placeholder="UPI payee name" value={cfg.upiPayeeName} onChange={(e) => setCfg({ ...cfg, upiPayeeName: e.target.value })} />
          <input className="input" placeholder="Default AC fee" inputMode="numeric" value={cfg.defaultFeeAC}
            onChange={(e) => setCfg({ ...cfg, defaultFeeAC: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
          <input className="input" placeholder="Default Non-AC fee" inputMode="numeric" value={cfg.defaultFeeNonAC}
            onChange={(e) => setCfg({ ...cfg, defaultFeeNonAC: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
        </div>
        {cfg.upiId && (
          <div className="flex items-center gap-4">
            <div dangerouslySetInnerHTML={{ __html: qrSvg(upiLink({ ...s, settings: cfg }, cfg.defaultFeeAC, cfg.hallName), 110) }} />
            <span className="text-xs text-slate-500">UPI QR preview ({inr(cfg.defaultFeeAC)})</span>
          </div>
        )}
        <button className="btn-primary" onClick={save}>Save settings</button>
      </div>

      <div className="card p-5 space-y-3">
        <h3 className="font-display font-bold">🕘 Daily report</h3>
        <label className="flex items-center justify-between text-sm font-semibold">
          Roju report reminder
          <input type="checkbox" className="w-5 h-5 accent-emerald-700" checked={cfg.reportEnabled}
            onChange={(e) => setCfg({ ...cfg, reportEnabled: e.target.checked })} />
        </label>
        <label className="flex items-center justify-between text-sm font-semibold">
          Report time
          <input type="time" className="input !w-auto" value={cfg.reportTime}
            onChange={(e) => setCfg({ ...cfg, reportTime: e.target.value || '21:00' })} />
        </label>
        <button className="btn-primary" onClick={save}>Save report settings</button>
        <button className="btn-primary flex items-center gap-2" onClick={() => run(requestNotifications)}>
          <Bell className="w-4 h-4" /> Notifications on chey
        </button>
        <p className="text-xs text-slate-500">
          Permission: {typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'}.
          On chesthe roju {cfg.reportTime} report, fee expiry, pending fee reminders vastayi.
        </p>
        <p className="text-xs text-slate-500">
          Report time ki app open unte banner + notification vastundi, one tap tho WhatsApp ki pampachu.
          App close unte WhatsApp automatic ga pampaledu — notification nunchi open chesi pampali.
        </p>
      </div>

      <div className="card p-5 space-y-3">
        <h3 className="font-display font-bold">Data & sync</h3>
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost flex items-center gap-1.5" onClick={() => run(cloudPush)}><CloudUpload className="w-4 h-4" /> Cloud ki save</button>
          <button className="btn-ghost flex items-center gap-1.5" onClick={() => run(cloudPull)}><CloudDownload className="w-4 h-4" /> Cloud nunchi techuko</button>
          <button className="btn-ghost flex items-center gap-1.5" onClick={() => download(`radha-backup-${todayStr()}.json`, JSON.stringify(getState(), null, 2), 'application/json')}>
            <Download className="w-4 h-4" /> Backup JSON
          </button>
          <button className="btn-ghost flex items-center gap-1.5" onClick={() => fileRef.current?.click()}><Upload className="w-4 h-4" /> Restore JSON</button>
          <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return;
            try {
              const parsed = JSON.parse(await f.text());
              if (!Array.isArray(parsed.seats) || parsed.seats.length !== 100) throw new Error('bad');
              update((d) => { Object.assign(d, parsed); });
              toast('Backup restore ayindi ✓');
            } catch { toast('Backup file correct ga ledu'); }
            e.target.value = '';
          }} />
          <button className="btn-ghost flex items-center gap-1.5" onClick={() => download(`radha-seating-${todayStr()}.csv`, seatsCsv(s), 'text/csv')}>
            <ClipboardList className="w-4 h-4" /> Sheets CSV export
          </button>
        </div>
        <p className="text-xs text-slate-500">Google Sheets ki CSV import cheyachu (File → Import). Cloud sync Netlify lo save avuthundi.</p>
      </div>

      <button className="btn-ghost !text-rose-700 flex items-center gap-2" onClick={() => { logoutStandalone(); onLock(); }}>
        <LogOut className="w-4 h-4" /> Lock app
      </button>
    </div>
  );
}

/* ---------------- shell ---------------- */
export default function App() {
  const s = useStore();
  const [unlocked, setUnlocked] = useState(() => {
    try { return getStandaloneAuthStatus().authenticated; } catch { return false; }
  });
  const [tab, setTab] = useState<Tab>('home');
  const [more, setMore] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [reportBanner, setReportBanner] = useState(false);
  const notifiedRef = useRef('');
  toastFn = (m: string) => { setToastMsg(m); setTimeout(() => setToastMsg(''), 3200); };

  // Daily report reminder: check every 30s + on open
  useEffect(() => {
    if (!unlocked) return;
    const check = () => {
      const state = getState();
      if (reportDue(state)) {
        setReportBanner(true);
        const key = todayStr();
        if (notifiedRef.current !== key) {
          notifiedRef.current = key;
          void showNotification('Radha Study Hall', '🕘 Ivala report ready. WhatsApp ki pampadaniki app open chey.');
        }
      } else setReportBanner(false);
    };
    check();
    // once-a-day reminders: expiry + pending fees
    try {
      const state = getState();
      const key = 'radha_reminded_' + todayStr();
      if (!localStorage.getItem(key) && 'Notification' in window && Notification.permission === 'granted') {
        const st = deriveStats(state);
        if (st.overdue.length) void showNotification('Radha Study Hall', `⚠️ ${st.overdue.length} students fee overdue: ${st.overdue.slice(0,3).map(e=>e.name).join(', ')}`);
        else if (st.expiringSoon.length) void showNotification('Radha Study Hall', `⏳ ${st.expiringSoon.length} students expiry daggara: ${st.expiringSoon.slice(0,3).map(e=>e.name).join(', ')}`);
        if (st.pendingFeeCount) void showNotification('Radha Study Hall', `💰 Fee pending: ${st.pendingFeeCount} students, ${inr(st.pendingFeeAmount)}`);
        localStorage.setItem(key, '1');
      }
    } catch { /* noop */ }
    const id = setInterval(check, 30000);
    return () => clearInterval(id);
  }, [unlocked, s.reports, s.settings]);

  if (!unlocked) return <Unlock onUnlocked={() => setUnlocked(true)} />;
  const st = deriveStats(s);
  const mobileMain: Tab[] = ['home', 'seating', 'chat', 'reports'];
  const go = (t: Tab) => { setTab(t); setMore(false); window.scrollTo({ top: 0 }); };

  return (
    <div className="min-h-screen lg:flex">
      {/* desktop sidebar */}
      <aside className="hidden lg:flex flex-col w-64 shrink-0 p-4 sticky top-0 h-screen">
        <div className="hero-grad rounded-[26px] p-5 text-white depth mb-4">
          <div className="text-3xl floaty inline-block">📚</div>
          <div className="font-display font-bold text-xl mt-1">{s.settings.hallName}</div>
          <div className="text-xs text-emerald-100">{st.totalStudents} students · {st.empty} seats empty</div>
        </div>
        <nav className="space-y-1 overflow-y-auto">
          {NAV.map((n) => (
            <button key={n.id} onClick={() => go(n.id)}
              className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-2xl text-sm font-semibold transition-all ${
                tab === n.id ? 'text-white depth' : 'text-emerald-950 hover:bg-white/70'}`}
              style={tab === n.id ? { background: 'linear-gradient(135deg,#0e7a5f,#0b3d2e)' } : undefined}>
              <n.icon className="w-4.5 h-4.5 w-[18px] h-[18px]" /> {n.label}
              {n.id === 'repairs' && st.openRepairs > 0 && (
                <span className="ml-auto bg-rose-500 text-white text-[10px] font-bold rounded-full px-2 py-0.5">{st.openRepairs}</span>
              )}
              {n.id === 'reports' && reportBanner && <span className="ml-auto w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse" />}
            </button>
          ))}
        </nav>
      </aside>

      <main className="flex-1 min-w-0 px-4 pt-4 pb-28 lg:pb-8 lg:px-8 max-w-6xl mx-auto w-full">
        {/* mobile header */}
        <header className="lg:hidden flex items-center justify-between mb-4">
          <div>
            <div className="font-display font-bold text-xl" style={{ color: 'var(--pine)' }}>{s.settings.hallName}</div>
            <div className="text-xs text-slate-500">{st.totalStudents} students · {st.empty} empty · {inr(st.todayFees.total)} today</div>
          </div>
          <div className="w-11 h-11 rounded-2xl hero-grad text-white flex items-center justify-center text-xl depth floaty">📚</div>
        </header>

        {reportBanner && tab !== 'reports' && (
          <button onClick={() => go('reports')}
            className="w-full text-left rounded-[22px] p-4 mb-4 text-white hero-grad depth rise flex items-center gap-3">
            <span className="text-2xl">🕘</span>
            <span className="flex-1">
              <b className="font-display">Ivala report time ayindi!</b>
              <span className="block text-xs text-emerald-100">Report ready — WhatsApp ki pampadaniki tap chey</span>
            </span>
            <ChevronRight className="w-5 h-5" />
          </button>
        )}

        {tab === 'home' && <Overview s={s} go={go} />}
        {tab === 'seating' && <Seating s={s} />}
        {tab === 'students' && <Students s={s} />}
        {tab === 'fees' && <Fees s={s} />}
        {tab === 'attendance' && <Attendance s={s} />}
        {tab === 'chat' && <Chat s={s} />}
        {tab === 'reports' && <Reports s={s} />}
        {tab === 'repairs' && <Repairs s={s} />}
        {tab === 'ops' && <Ops s={s} />}
        {tab === 'studio' && <Studio s={s} />}
        {tab === 'settings' && <Settings s={s} onLock={() => setUnlocked(false)} />}
      </main>

      {/* mobile bottom nav */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 px-3 safe-bottom">
        <div className="glass-layer rounded-[26px] flex justify-around py-2 px-1 depth">
          {mobileMain.map((id) => {
            const n = NAV.find((x) => x.id === id)!;
            return (
              <button key={id} onClick={() => go(id)}
                className={`flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-2xl text-[10px] font-bold relative ${
                  tab === id ? 'text-white' : 'text-emerald-950'}`}
                style={tab === id ? { background: 'linear-gradient(135deg,#0e7a5f,#0b3d2e)' } : undefined}>
                <n.icon className="w-5 h-5" />{n.label}
                {id === 'reports' && reportBanner && <span className="absolute top-1 right-2 w-2 h-2 rounded-full bg-amber-400 animate-pulse" />}
              </button>
            );
          })}
          <button onClick={() => setMore(true)}
            className="flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-2xl text-[10px] font-bold text-emerald-950">
            <MoreHorizontal className="w-5 h-5" />More
          </button>
        </div>
      </nav>
      {more && (
        <Sheet title="Menu" onClose={() => setMore(false)}>
          <div className="grid grid-cols-3 gap-2">
            {NAV.map((n) => (
              <button key={n.id} onClick={() => go(n.id)}
                className={`card !rounded-2xl p-3 flex flex-col items-center gap-1.5 text-[11px] font-bold ${tab === n.id ? '!bg-emerald-100' : ''}`}>
                <n.icon className="w-5 h-5 text-emerald-800" />{n.label}
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {toastMsg && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-24 lg:bottom-8 z-[60] pop">
          <div className="hero-grad text-white text-sm font-semibold px-5 py-3 rounded-full depth flex items-center gap-2">
            <Check className="w-4 h-4" /> {toastMsg}
          </div>
        </div>
      )}
    </div>
  );
}
