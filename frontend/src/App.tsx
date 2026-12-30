import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Armchair, BarChart3, Home, Lock, MessageCircle, Send, Wrench, Copy, Check,
  Search, Trash2, Plus, LogOut,
} from 'lucide-react';
import {
  HallState, Seat, addDays, buildTodayReport, deriveStats, findSeat, getState,
  subscribe, todayStr, uid, update,
} from './store.ts';
import { chat } from './bot.ts';
import {
  completeStandaloneSetup, getStandaloneAuthStatus, getStandaloneSetupInfo,
  loginStandalone, logoutStandalone,
} from './auth.ts';

function useStore(): HallState {
  return useSyncExternalStore(subscribe, getState, getState);
}

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/* ---------------- unlock (same vault keys as v1) ---------------- */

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
    e.preventDefault();
    setBusy(true); setError('');
    try {
      if (status.setupRequired) await completeStandaloneSetup(password, code);
      else await loginStandalone(password, code, remember);
      onUnlocked();
    } catch (err: any) {
      setError(err?.message || 'Unlock failed. Check password and code.');
    } finally { setBusy(false); }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-b from-emerald-50 to-slate-50">
      <form onSubmit={submit} className="w-full max-w-sm bg-white rounded-3xl shadow-lg border border-slate-200 p-6 space-y-4">
        <div className="text-center space-y-1">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-100 flex items-center justify-center">
            <Lock className="w-6 h-6 text-emerald-700" />
          </div>
          <h1 className="text-lg font-bold">Radha Study Hall</h1>
          <p className="text-xs text-slate-500">
            {status.setupRequired ? 'First-time setup: set a password and link Google Authenticator.' : 'Admin unlock — password + Google Authenticator code.'}
          </p>
        </div>
        {setupInfo && (
          <div className="text-xs bg-slate-50 border border-slate-200 rounded-xl p-3 break-all">
            Authenticator manual key:<br /><span className="font-mono font-bold">{setupInfo.manualKey}</span>
          </div>
        )}
        <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)}
          placeholder="Admin password" autoComplete="current-password"
          className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-emerald-500" />
        <input inputMode="numeric" required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="6-digit code" autoComplete="one-time-code"
          className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm tracking-[0.3em] outline-none focus:border-emerald-500" />
        {!status.setupRequired && (
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Keep this device signed in for 30 days
          </label>
        )}
        {error && <p className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{error}</p>}
        <button disabled={busy} className="w-full bg-emerald-600 text-white font-semibold rounded-xl py-2.5 text-sm disabled:opacity-50">
          {busy ? 'Checking…' : status.setupRequired ? 'Set up & unlock' : 'Unlock'}
        </button>
      </form>
    </div>
  );
}

/* ---------------- pages ---------------- */

function Card({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4">
      <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">{label}</p>
      <p className="text-2xl font-bold mt-1">{value}</p>
      {sub && <p className="text-xs text-slate-500 mt-0.5">{sub}</p>}
    </div>
  );
}

function Overview({ s }: { s: HallState }) {
  const st = deriveStats(s);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Card label="Active students" value={`${st.occupied}/${st.totalSeats}`} sub={`AC ${st.acOccupied}/${st.acTotal} · Non-AC ${st.naOccupied}/${st.naTotal}`} />
        <Card label="Empty seats" value={String(st.empty)} sub={`${st.todayAdmissions} new admissions today`} />
        <Card label="Fees today" value={inr(st.todayFees.total)} sub={`${st.todayFees.count} payments`} />
        <Card label="Fees pending" value={String(st.pendingFeeCount)} sub={inr(st.pendingFeeAmount)} />
        <Card label="Attendance today" value={String(st.todayAttendance.morning + st.todayAttendance.afternoon + st.todayAttendance.evening)}
          sub={`M ${st.todayAttendance.morning} · A ${st.todayAttendance.afternoon} · E ${st.todayAttendance.evening}`} />
        <Card label="Open repairs" value={String(st.openRepairs)} />
      </div>
      {st.expiringSoon.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-sm">
          <p className="font-semibold text-amber-800">Expiring in 3 days</p>
          {st.expiringSoon.map((e) => (
            <p key={e.seatCode} className="text-amber-700 text-xs mt-1">{e.name} ({e.seatCode}) — {e.expiryDate}</p>
          ))}
        </div>
      )}
      {st.occupied === 0 && (
        <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-2xl p-4">
          Inka students evaru leru. Seating page lo seat tap chesi student add chey, leda deepuu ki cheppu: "Kavya AC-12 seat ki join ayindi, fee 1500".
        </p>
      )}
    </div>
  );
}

function SeatEditor({ seat, onClose }: { seat: Seat; onClose: () => void }) {
  const [nameV, setNameV] = useState(seat.student?.name ?? '');
  const [phone, setPhone] = useState(seat.student?.phone ?? '');
  const [fee, setFee] = useState(String(seat.student?.feeAmount ?? ''));
  const [status, setStatus] = useState<'PAID' | 'PENDING'>(seat.student?.feeStatus ?? 'PENDING');
  const [expiry, setExpiry] = useState(seat.student?.expiryDate ?? addDays(todayStr(), 30));

  function save() {
    if (!nameV.trim()) return;
    update((d) => {
      findSeat(d, seat.code)!.student = {
        name: nameV.trim(), phone: phone.trim() || undefined,
        feeAmount: Number(fee) || 0, feeStatus: status,
        joinedDate: seat.student?.joinedDate ?? todayStr(), expiryDate: expiry,
      };
    });
    onClose();
  }
  function vacate() {
    update((d) => { findSeat(d, seat.code)!.student = null; });
    onClose();
  }
  const input = 'w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-emerald-500';
  return (
    <div className="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center z-20" onClick={onClose}>
      <div className="bg-white w-full max-w-sm rounded-t-3xl sm:rounded-3xl p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-bold">Seat {seat.code} <span className="text-xs text-slate-500 font-normal">({seat.zone === 'AC' ? 'AC' : 'Non-AC'})</span></h2>
        <input className={input} placeholder="Student name" value={nameV} onChange={(e) => setNameV(e.target.value)} />
        <input className={input} placeholder="Phone (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <div className="grid grid-cols-2 gap-2">
          <input className={input} placeholder="Fee ₹" inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value.replace(/\D/g, ''))} />
          <select className={input} value={status} onChange={(e) => setStatus(e.target.value as any)}>
            <option value="PENDING">Fee pending</option>
            <option value="PAID">Fee paid</option>
          </select>
        </div>
        <label className="text-xs text-slate-500">Expiry date
          <input type="date" className={input} value={expiry} onChange={(e) => setExpiry(e.target.value)} />
        </label>
        <div className="flex gap-2 pt-1">
          <button onClick={save} className="flex-1 bg-emerald-600 text-white font-semibold rounded-xl py-2.5 text-sm">Save</button>
          {seat.student && (
            <button onClick={vacate} className="px-4 bg-rose-50 text-rose-600 border border-rose-200 font-semibold rounded-xl py-2.5 text-sm">Vacate</button>
          )}
          <button onClick={onClose} className="px-4 bg-slate-100 font-semibold rounded-xl py-2.5 text-sm">Close</button>
        </div>
      </div>
    </div>
  );
}

function Seating({ s }: { s: HallState }) {
  const [query, setQuery] = useState('');
  const [zone, setZone] = useState<'ALL' | 'AC' | 'NON_AC'>('ALL');
  const [selected, setSelected] = useState<string | null>(null);
  const seats = s.seats.filter((x) =>
    (zone === 'ALL' || x.zone === zone) &&
    (!query || x.code.toLowerCase().includes(query.toLowerCase()) ||
      x.student?.name.toLowerCase().includes(query.toLowerCase())));
  const selectedSeat = selected ? findSeat(s, selected) : undefined;
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search seat or student"
            className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-2.5 text-sm outline-none focus:border-emerald-500" />
        </div>
        {(['ALL', 'AC', 'NON_AC'] as const).map((z) => (
          <button key={z} onClick={() => setZone(z)}
            className={`px-3 rounded-xl text-xs font-semibold border ${zone === z ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white border-slate-300'}`}>
            {z === 'NON_AC' ? 'Non-AC' : z}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-5 gap-2">
        {seats.map((seat) => (
          <button key={seat.code} onClick={() => setSelected(seat.code)}
            className={`rounded-xl border p-2 text-left min-h-[64px] ${
              seat.student
                ? seat.student.feeStatus === 'PENDING'
                  ? 'bg-amber-50 border-amber-300'
                  : 'bg-emerald-50 border-emerald-300'
                : 'bg-white border-slate-200'}`}>
            <span className="block text-[11px] font-bold">{seat.code}</span>
            <span className="block text-[10px] text-slate-600 truncate">
              {seat.student ? seat.student.name : 'Empty'}
            </span>
            {seat.student && (
              <span className={`block text-[9px] font-semibold ${seat.student.feeStatus === 'PAID' ? 'text-emerald-600' : 'text-amber-600'}`}>
                {seat.student.feeStatus}
              </span>
            )}
          </button>
        ))}
      </div>
      {seats.length === 0 && <p className="text-sm text-slate-500 text-center py-8">No seats match your search.</p>}
      {selectedSeat && <SeatEditor seat={selectedSeat} onClose={() => setSelected(null)} />}
    </div>
  );
}

function Chat({ s }: { s: HallState }) {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [s.chat.length, busy]);

  async function send(textRaw?: string) {
    const text = (textRaw ?? input).trim();
    if (!text || busy) return;
    setInput(''); setBusy(true);
    update((d) => { d.chat.push({ id: uid('msg'), role: 'user', text, at: new Date().toISOString() }); });
    try {
      const { reply } = await chat(text);
      update((d) => { d.chat.push({ id: uid('msg'), role: 'bot', text: reply, at: new Date().toISOString() }); });
    } finally { setBusy(false); }
  }

  const suggestions = ['students entha mandi unnaru?', 'ivala fees entha collect ayindi?', 'fee pending evaru?', 'repu morning shift ki notice draft chey, silence maintain cheyamani'];
  return (
    <div className="flex flex-col" style={{ height: 'calc(100dvh - 190px)' }}>
      <div className="flex-1 overflow-y-auto space-y-2 pb-2">
        {s.chat.length === 0 && (
          <div className="bg-white border border-slate-200 rounded-2xl p-4 text-sm">
            Heyy 👋 Nenu deepuu. Students, fees, attendance adugu — leda admission/fee/repair update cheppu, record chestha.
          </div>
        )}
        {s.chat.map((m) => (
          <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm ${
              m.role === 'user' ? 'bg-emerald-600 text-white rounded-br-md' : 'bg-white border border-slate-200 rounded-bl-md'}`}>
              {m.text}
            </div>
          </div>
        ))}
        {busy && <p className="text-xs text-slate-400">deepuu alochistundi…</p>}
        <div ref={endRef} />
      </div>
      <div className="flex gap-2 overflow-x-auto no-scrollbar py-2">
        {suggestions.map((q) => (
          <button key={q} onClick={() => send(q)} className="shrink-0 text-xs bg-white border border-slate-300 rounded-full px-3 py-1.5">{q}</button>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex gap-2">
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="deepuu ki cheppu…"
          className="flex-1 bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-emerald-500" />
        <button disabled={busy} className="bg-emerald-600 text-white rounded-xl px-4 disabled:opacity-50" aria-label="Send">
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}

function Reports({ s }: { s: HallState }) {
  const [copied, setCopied] = useState(false);
  const report = buildTodayReport(s);
  async function copy() {
    try { await navigator.clipboard.writeText(report); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* noop */ }
  }
  return (
    <div className="space-y-3">
      <div className="bg-white border border-slate-200 rounded-2xl p-4">
        <pre className="whitespace-pre-wrap text-sm font-sans">{report}</pre>
      </div>
      <button onClick={copy} className="w-full bg-emerald-600 text-white font-semibold rounded-xl py-2.5 text-sm flex items-center justify-center gap-2">
        {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
        {copied ? 'Copied!' : 'Copy for WhatsApp'}
      </button>
      {s.notices.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-bold">Recent notices</h3>
          {s.notices.slice(0, 5).map((n) => (
            <div key={n.id} className="bg-white border border-slate-200 rounded-2xl p-4">
              <p className="text-xs font-semibold">{n.topic} · {n.date}{n.shift ? ` · ${n.shift} shift` : ''}</p>
              <pre className="whitespace-pre-wrap text-xs font-sans text-slate-600 mt-1">{n.body}</pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Repairs({ s }: { s: HallState }) {
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [location, setLocation] = useState('');
  function add() {
    if (!title.trim() && !detail.trim()) return;
    update((d) => {
      d.repairs.unshift({
        id: uid('repair'), title: title.trim() || 'Repair', detail: detail.trim(),
        location: location.trim() || 'Study Hall', status: 'OPEN', createdAt: new Date().toISOString(),
      });
    });
    setTitle(''); setDetail(''); setLocation('');
  }
  const input = 'w-full bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-emerald-500';
  return (
    <div className="space-y-3">
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
        <p className="text-sm font-bold">Log a repair</p>
        <input className={input} placeholder="Item (e.g. Lights, AC, Fan)" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input className={input} placeholder="Location (e.g. Seat AC-12)" value={location} onChange={(e) => setLocation(e.target.value)} />
        <input className={input} placeholder="What is the problem?" value={detail} onChange={(e) => setDetail(e.target.value)} />
        <button onClick={add} className="w-full bg-emerald-600 text-white font-semibold rounded-xl py-2.5 text-sm flex items-center justify-center gap-1">
          <Plus className="w-4 h-4" /> Add repair
        </button>
      </div>
      {s.repairs.length === 0 && <p className="text-sm text-slate-500 text-center py-6">Repairs em levu ✓</p>}
      {s.repairs.map((r) => (
        <div key={r.id} className={`bg-white border rounded-2xl p-4 ${r.status === 'RESOLVED' ? 'border-slate-200 opacity-60' : 'border-amber-300'}`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-bold text-sm">{r.title} <span className="text-xs font-normal text-slate-500">· {r.location}</span></p>
              <p className="text-sm text-slate-600 mt-0.5">{r.detail}</p>
              <p className="text-[11px] text-slate-400 mt-1">
                {new Date(r.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                {r.resolvedAt ? ` · resolved ${new Date(r.resolvedAt).toLocaleDateString('en-GB')}` : ''}
              </p>
            </div>
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${r.status === 'OPEN' ? 'bg-rose-50 text-rose-600 border border-rose-200' : 'bg-emerald-50 text-emerald-600 border border-emerald-200'}`}>
              {r.status}
            </span>
          </div>
          <div className="flex gap-2 mt-3">
            {r.status === 'OPEN' && (
              <button onClick={() => update((d) => { const t = d.repairs.find((x) => x.id === r.id)!; t.status = 'RESOLVED'; t.resolvedAt = new Date().toISOString(); })}
                className="flex-1 bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold rounded-xl py-2 text-xs">Mark resolved</button>
            )}
            <button onClick={() => update((d) => { d.repairs = d.repairs.filter((x) => x.id !== r.id); })}
              className="px-3 bg-rose-50 text-rose-600 border border-rose-200 rounded-xl py-2" aria-label="Delete repair">
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------------- shell ---------------- */

type Tab = 'overview' | 'seating' | 'chat' | 'reports' | 'repairs';
const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: 'overview', label: 'Overview', icon: <Home className="w-5 h-5" /> },
  { id: 'seating', label: 'Seating', icon: <Armchair className="w-5 h-5" /> },
  { id: 'chat', label: 'deepuu', icon: <MessageCircle className="w-5 h-5" /> },
  { id: 'reports', label: 'Reports', icon: <BarChart3 className="w-5 h-5" /> },
  { id: 'repairs', label: 'Repairs', icon: <Wrench className="w-5 h-5" /> },
];

export default function App() {
  const [unlocked, setUnlocked] = useState(() => {
    try { return getStandaloneAuthStatus().authenticated; } catch { return false; }
  });
  const [tab, setTab] = useState<Tab>('overview');
  const s = useStore();

  if (!unlocked) return <Unlock onUnlocked={() => setUnlocked(true)} />;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 bg-white/90 backdrop-blur border-b border-slate-200 px-4 py-3 flex items-center justify-between z-10">
        <div>
          <h1 className="font-bold leading-tight">Radha Study Hall</h1>
          <p className="text-[11px] text-slate-500">{s.userName ? `Heyy ${s.userName} 👋` : 'Operations & daily reports'}</p>
        </div>
        <button onClick={() => { logoutStandalone(); setUnlocked(false); }}
          className="text-slate-500 p-2" aria-label="Lock app"><LogOut className="w-5 h-5" /></button>
      </header>
      <main className="max-w-3xl mx-auto px-4 py-4 pb-24">
        {tab === 'overview' && <Overview s={s} />}
        {tab === 'seating' && <Seating s={s} />}
        {tab === 'chat' && <Chat s={s} />}
        {tab === 'reports' && <Reports s={s} />}
        {tab === 'repairs' && <Repairs s={s} />}
      </main>
      <nav className="fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 z-10" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="max-w-3xl mx-auto grid grid-cols-5">
          {TABS.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-semibold ${tab === t.id ? 'text-emerald-600' : 'text-slate-500'}`}>
              {t.icon}{t.label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
