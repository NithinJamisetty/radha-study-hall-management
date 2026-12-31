import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  AlarmClock, Armchair, ArrowRight, ArrowUpRight, BarChart3, Bell, BookOpen, Box, CalendarCheck,
  CalendarClock, CalendarDays, Check, ChevronRight, CircleCheck, ClipboardList, Clock, CloudDownload,
  CloudSun, CloudUpload, Coins, Copy, Database, Download, Eye, EyeOff, FileSpreadsheet, FileText,
  GraduationCap, History, Home, IndianRupee, KeyRound, LayoutGrid, ListOrdered, Lock,
  Image as ImageIcon, LogOut, Megaphone, MessageCircle, Minus, Moon, MoreHorizontal, Paperclip, Phone, Plus, QrCode, Receipt,
  RotateCcw, Search, Send, Settings as SettingsIcon, Share2, ShieldCheck, Snowflake, Sparkles,
  Sun, Sunrise, Sunset, Trash2, TrendingUp, TriangleAlert, Upload, Users, Wallet, Wrench, X,
} from 'lucide-react';
import {
  FeeCollection, Gender, HallState, Seat, Shift, Student, StudentRow, addDays, allStudents, buildTodayReport, changeCapacity, clearChat,
  deriveStats, findSeat, formatChatTime, getState, logActivity, normalizeState, planCapacityChange, pruneChatForNewDay, resetAllData,
  resetSeating, stripChatMarkdown, subscribe, todayStr, uid, update,
} from './store.ts';
import { chat } from './bot.ts';
import { completeSetup, getAuthStatus, getSetupInfo, login, logout } from './auth.ts';
import {
  cloudPull, cloudPush, download, exportSeatsXlsx, requestNotifications, showNotification,
  inr, qrSvg, seatsCsv, upiLink, waLink,
} from './utils.ts';
import { ImportPlan, applyImportPlan, planSeatFileImport, templateXlsxBlob } from './excel.ts';
import { PreparedAttachment, planSummary, prepareAttachment } from './attach.ts';
import { SyncStatus, startSync } from './sync.ts';
import {
  NOTIF_DEFS, normalizeNotificationPrefs, startNotificationScheduler,
} from './notifications.ts';
import { HallWorld } from './scene.tsx';
import {
  feeReminderMessage, niceDate, pendingFeeRows, receiptForFee, receiptHtml, receiptText,
  smartSuggestions, waMeLink,
} from './insights.ts';

type AuthStatus = Awaited<ReturnType<typeof getAuthStatus>>;
type SetupInfo = Awaited<ReturnType<typeof getSetupInfo>>;

/** Keyboard flag only: while a text field is focused on mobile, hide the
 *  bottom nav / chat chips / app header so the single chat card gets the
 *  space. Sizing is pure CSS (100dvh flex column + interactive-widget=
 *  resizes-content): no viewport height hacks or transforms, which
 *  caused the keyboard jump and bubble ghosting on iOS. (The chat does
 *  listen to viewport resize, but only to re-pin scroll to the latest
 *  message after the keyboard opens/closes.) */
function useKeyboardFlag() {
  useEffect(() => {
    const editable = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      if (el.isContentEditable) return true;
      if (el.tagName === 'TEXTAREA') return true;
      if (el.tagName !== 'INPUT') return false;
      const type = (el as HTMLInputElement).type;
      return !['checkbox', 'radio', 'file', 'hidden', 'button', 'submit', 'reset', 'range', 'color', 'date', 'time', 'month', 'week'].includes(type);
    };
    const mobile = () => window.matchMedia('(max-width: 1023px)').matches;
    const update = () => {
      document.body.classList.toggle('keyboard-open', mobile() && editable(document.activeElement));
    };
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', () => window.setTimeout(update, 60));
    update();
    return () => {
      document.removeEventListener('focusin', update);
      document.body.classList.remove('keyboard-open');
    };
  }, []);
}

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

/** Per-page accent hues for the multi-colour world (nav, heroes, glows). */
const TAB_ACCENT: Record<Tab, { grad: string; soft: string }> = {
  home: { grad: 'linear-gradient(140deg,#14a37c,#0b3d2e)', soft: '#34d399' },
  seating: { grad: 'linear-gradient(140deg,#3b82f6,#1e3a8a)', soft: '#60a5fa' },
  students: { grad: 'linear-gradient(140deg,#8b5cf6,#4c1d95)', soft: '#a78bfa' },
  fees: { grad: 'linear-gradient(140deg,#f59e0b,#92400e)', soft: '#fbbf24' },
  attendance: { grad: 'linear-gradient(140deg,#14b8a6,#134e4a)', soft: '#2dd4bf' },
  chat: { grad: 'linear-gradient(140deg,#f43f5e,#831843)', soft: '#fb7185' },
  reports: { grad: 'linear-gradient(140deg,#6366f1,#312e81)', soft: '#818cf8' },
  repairs: { grad: 'linear-gradient(140deg,#fb7c4c,#9a3412)', soft: '#fb923c' },
  ops: { grad: 'linear-gradient(140deg,#a855f7,#581c87)', soft: '#c084fc' },
  studio: { grad: 'linear-gradient(140deg,#ec4899,#701a3d)', soft: '#f472b6' },
  settings: { grad: 'linear-gradient(140deg,#64748b,#1e293b)', soft: '#94a3b8' },
};

let toastFn: (msg: string) => void = () => {};
const toast = (m: string) => toastFn(m);
async function copyText(t: string, msg = 'Copied') {
  try { await navigator.clipboard.writeText(t); toast(msg); }
  catch { toast('Copy failed'); }
}
const AVATAR_GRADS = [
  'linear-gradient(140deg,#14a37c,#0b3d2e)', 'linear-gradient(140deg,#3b82f6,#1e3a8a)',
  'linear-gradient(140deg,#8b5cf6,#4c1d95)', 'linear-gradient(140deg,#fb7185,#9f1239)',
  'linear-gradient(140deg,#f59e0b,#92400e)', 'linear-gradient(140deg,#14b8a6,#134e4a)',
  'linear-gradient(140deg,#fb7c4c,#9a3412)', 'linear-gradient(140deg,#6366f1,#312e81)',
];
const avatarGrad = (name: string) =>
  AVATAR_GRADS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_GRADS.length];

/* gender colour-coding: male = blue/indigo, female = rose/pink */
const MALE_GRAD = 'linear-gradient(150deg,#5b8def,#3730a3)';
const FEMALE_GRAD = 'linear-gradient(150deg,#fb7185,#be185d)';
const genderGrad = (g?: Gender) => (g === 'MALE' ? MALE_GRAD : g === 'FEMALE' ? FEMALE_GRAD : undefined);
const firstName = (n: string) => n.trim().split(/\s+/)[0] || n;

/* animated count-up */
function useCountUp(value: number, ms = 750): number {
  const [n, setN] = useState(0);
  const prev = useRef(0);
  useEffect(() => {
    const from = prev.current; const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      setN(Math.round(from + (value - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick); else prev.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return n;
}

/* ---------------- shared bits ---------------- */
function LogoMark({ size = 44, orb = false }: { size?: number; orb?: boolean }) {
  return (
    <div className={`icon-badge ${orb ? 'floaty' : ''}`} style={{
      width: size, height: size, borderRadius: size * 0.34,
      background: 'linear-gradient(145deg,#fbbf24,#e11d63 48%,#7c3aed 82%,#2563eb 125%)',
    }}>
      <BookOpen style={{ width: size * 0.52, height: size * 0.52 }} strokeWidth={2.2} />
    </div>
  );
}
function Stat({ label, value, format, sub, icon: Icon, grad, delay = 0 }: {
  label: string; value: number; format?: (n: number) => string; sub?: string;
  icon: any; grad: string; delay?: number;
}) {
  const n = useCountUp(value);
  return (
    <div className="card tilt rise p-3.5 sm:p-5 overflow-hidden min-w-0" style={{ animationDelay: `${delay}ms` }}>
      <div className="flex items-start justify-between gap-2">
        <div className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-[0.1em] text-slate-500 break-words">{label}</div>
        <div className="icon-badge w-8 h-8 sm:w-9 sm:h-9 !rounded-xl" style={{ background: grad }}>
          <Icon className="w-[18px] h-[18px]" />
        </div>
      </div>
      <div className="font-display text-[25px] sm:text-[34px] leading-none font-bold text-pine-800 mt-1">
        {format ? format(n) : n}
      </div>
      {sub && <div className="text-xs text-slate-600 mt-1.5 leading-snug">{sub}</div>}
    </div>
  );
}
function Donut({ pct, label, size = 118, dark = false }: { pct: number; label: string; size?: number; dark?: boolean }) {
  const r = 40, c = 2 * Math.PI * r;
  const shown = useCountUp(pct, 900);
  const gid = useMemo(() => `ring-${Math.random().toString(36).slice(2, 8)}`, []);
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 96 96" className="w-full h-full -rotate-90 ring-glow">
        <circle cx="48" cy="48" r={r} fill="none" stroke={dark ? 'rgba(255,255,255,.16)' : '#e7f4ee'} strokeWidth="10" />
        <circle cx="48" cy="48" r={r} fill="none" stroke={`url(#${gid})`} strokeWidth="10" strokeLinecap="round"
          strokeDasharray={`${(pct / 100) * c} ${c}`} style={{ transition: 'stroke-dasharray .9s cubic-bezier(.16,1,.3,1)' }} />
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#2563eb" /><stop offset="38%" stopColor="#7c3aed" /><stop offset="72%" stopColor="#e11d63" /><stop offset="100%" stopColor="#f59e0b" />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={`font-display font-bold leading-none ${dark ? 'text-white' : 'text-pine-800'}`} style={{ fontSize: size * 0.24 }}>{shown}%</span>
        <span className={`text-[9px] font-bold uppercase tracking-[0.16em] mt-1 ${dark ? 'text-emerald-100/80' : 'text-slate-500'}`}>{label}</span>
      </div>
    </div>
  );
}
function Bars({ data, money = true }: { data: { label: string; value: number }[]; money?: boolean }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="flex items-end gap-2 sm:gap-3 h-32 pt-3">
      {data.map((d, i) => (
        <div key={i} className="flex-1 flex flex-col items-center gap-1.5 min-w-0 h-full justify-end">
          <span className="text-[10px] font-bold text-pine-700 truncate max-w-full">
            {d.value ? (money ? inr(d.value) : d.value) : ''}
          </span>
          <div className="w-full max-w-[44px] rounded-t-[10px] bar-grow"
            style={{
              height: `${Math.max(5, (d.value / max) * 74)}px`, animationDelay: `${i * 70}ms`,
              background: ['linear-gradient(180deg,#14a37c,#0b3d2e)', 'linear-gradient(180deg,#3b82f6,#1e3a8a)',
                'linear-gradient(180deg,#8b5cf6,#4c1d95)', 'linear-gradient(180deg,#fb7185,#9f1239)',
                'linear-gradient(180deg,#14b8a6,#134e4a)', 'linear-gradient(180deg,#6366f1,#312e81)',
                'linear-gradient(180deg,#fbbf24,#d97706)'][i % 7],
              boxShadow: 'inset 0 2px 0 rgba(255,255,255,.45), 0 10px 16px -10px rgba(11,61,46,.6)',
            }} />
          <span className="text-[10px] font-semibold text-slate-500 truncate max-w-full">{d.label}</span>
        </div>
      ))}
    </div>
  );
}
function Empty({ icon: Icon = Sparkles, title, text, action }: {
  icon?: any; title?: string; text: string; action?: React.ReactNode;
}) {
  return (
    <div className="text-center py-10 px-4 rise">
      <div className="mx-auto w-[72px] h-[72px] rounded-[24px] flex items-center justify-center floaty-slow"
        style={{ background: 'linear-gradient(150deg,#e7f4ee,#fdf3e0)', border: '1.5px dashed rgba(14,122,95,.4)' }}>
        <Icon className="w-8 h-8 text-pine-600" strokeWidth={1.6} />
      </div>
      {title && <div className="font-display font-bold text-lg text-pine-800 mt-4">{title}</div>}
      <p className="text-sm text-slate-600 mt-1 max-w-sm mx-auto">{text}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
function Sheet({ title, sub, onClose, children, drawer = false }: {
  title: string; sub?: string; onClose: () => void; children: React.ReactNode; drawer?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    // Hide the mobile bottom nav while any drawer/modal/sheet is open: the
    // sheet lives inside <main> (its own stacking context), so the nav would
    // otherwise paint over the sheet footer and block the Save button.
    const open = Number(document.body.dataset.overlayOpen || 0) + 1;
    document.body.dataset.overlayOpen = String(open);
    document.body.classList.add('overlay-open');
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      const left = Math.max(0, Number(document.body.dataset.overlayOpen || 1) - 1);
      document.body.dataset.overlayOpen = String(left);
      if (left === 0) document.body.classList.remove('overlay-open');
    };
  }, [onClose]);
  return (
    <div className={`fixed inset-0 z-[60] flex ${drawer ? 'items-end sm:items-stretch sm:justify-end' : 'items-end sm:items-center justify-center sm:p-5'}`}>
      <div className="absolute inset-0 bg-pine-950/55 backdrop-blur-[6px] fade-in" onClick={onClose} />
      <div role="dialog" aria-label={title}
        className={`relative bg-paper w-full overflow-y-auto shadow-lift
          ${drawer
            ? 'sheet-up anim-drawer h-[100dvh] sm:h-full sm:max-w-[440px] rounded-none sm:rounded-l-[28px] p-5 sm:p-7 pb-[max(1rem,env(safe-area-inset-bottom))]'
            : 'sheet-up anim-pop max-w-lg max-h-[100dvh] sm:max-h-[94dvh] rounded-t-[28px] sm:rounded-[28px] p-5 sm:p-6 pb-[max(1rem,env(safe-area-inset-bottom))]'}`}>
        <div className="sm:hidden mx-auto w-11 h-1.5 rounded-full bg-pine-800/15 mb-4" />
        <div className="flex items-start justify-between gap-3 mb-5">
          <div className="min-w-0">
            <h3 className="font-display font-bold text-[20px] sm:text-[22px] break-words leading-tight text-pine-900">{title}</h3>
            {sub && <p className="text-xs text-slate-600 mt-0.5">{sub}</p>}
          </div>
          <button onClick={onClose} aria-label="Close"
            className="btn-ghost !min-h-[40px] !p-0 w-10 h-10 !rounded-full shrink-0"><X className="w-[18px] h-[18px]" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
function PageTitle({ eyebrow, title, sub, action }: {
  eyebrow?: string; title: string; sub?: string; action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5 rise">
      <div className="min-w-0">
        {eyebrow && (
          <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.2em] text-cream/80 mb-1">
            <span className="w-2 h-2 rounded-full shrink-0" style={{ background: 'var(--accent)', boxShadow: '0 0 10px var(--accent-soft)' }} />
            {eyebrow}
          </div>
        )}
        <h2 className="font-display text-[24px] sm:text-[38px] leading-none font-bold text-cream">{title}</h2>
        <div className="page-title-bar" aria-hidden />
        {sub && <p className="text-sm text-cream/75 mt-2">{sub}</p>}
      </div>
      {action}
    </div>
  );
}
function CardHead({ icon: Icon, title, sub, right }: { icon: any; title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 mb-4">
      <div className="flex items-center gap-3 min-w-0">
        <div className="icon-badge w-9 h-9 sm:w-10 sm:h-10" style={{ background: 'var(--accent-grad)' }}>
          <Icon className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h3 className="font-display font-bold text-[17px] sm:text-lg leading-tight text-pine-900 break-words">{title}</h3>
          {sub && <p className="text-xs text-slate-600">{sub}</p>}
        </div>
      </div>
      {right}
    </div>
  );
}
function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label}
      className="switch" onClick={() => onChange(!checked)} />
  );
}
function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="search-wrap">
      <Search />
      <input className="input" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

/* ---------------- splash + unlock ---------------- */
function MiniHall({ className = '' }: { className?: string }) {
  const tiles = [
    1, 1, 0, 1, 2, 1, 0, 1, 1, 0,
    1, 0, 1, 1, 1, 0, 2, 1, 0, 1,
    0, 1, 1, 2, 1, 1, 0, 1, 1, 1,
    1, 1, 0, 1, 0, 1, 1, 0, 1, 2,
  ];
  return (
    <div className={`hall-stage ${className}`} aria-hidden>
      <div className="grid grid-cols-10 gap-[5px] p-3 rounded-[22px]"
        style={{
          transform: 'rotateX(38deg) rotateZ(-7deg)', transformStyle: 'preserve-3d',
          background: 'linear-gradient(160deg, rgba(255,255,255,.14), rgba(255,255,255,.04))',
          border: '1px solid rgba(255,255,255,.22)',
          boxShadow: '0 40px 60px -30px rgba(0,0,0,.65), inset 0 1px 0 rgba(255,255,255,.3)',
        }}>
        {tiles.map((t, i) => (
          <div key={i} className="aspect-[4/3] rounded-[5px]"
            style={{
              background: t === 1
                ? ['linear-gradient(145deg,#1db98a,#0b5c46)', 'linear-gradient(145deg,#3b82f6,#1e3a8a)',
                   'linear-gradient(145deg,#8b5cf6,#4c1d95)', 'linear-gradient(145deg,#fb7185,#9f1239)'][i % 4]
                : t === 2 ? 'linear-gradient(145deg,#fbbf24,#d97706)'
                : 'linear-gradient(145deg,rgba(255,255,255,.92),rgba(237,233,255,.8))',
              boxShadow: '0 3px 0 rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.6)',
              transform: `translateZ(${t === 0 ? 0 : 7}px)`,
            }} />
        ))}
      </div>
    </div>
  );
}
/**
 * Layered 3D-world backdrop: soft clouds, floating books, a warm lamp and
 * isometric desks drifting at different depths (transform/opacity only).
 * Decorative; reduced-motion is handled globally in index.css.
 */
function WorldScene({ fixed = false }: { fixed?: boolean }) {
  const book = (x: string, y: string, w: number, grad: string, cls: string, rot: number, delay: string) => (
    <div key={`${x}-${y}`} className={cls} style={{ left: x, top: y, animationDelay: delay }} aria-hidden>
      <div className="iso-desk" style={{ width: w, height: w * 1.32, background: grad, transform: `rotateX(48deg) rotateZ(${rot}deg)` }}>
        <div className="mx-auto mt-[16%] h-[7%] w-[62%] rounded-full bg-white/70" />
        <div className="mx-auto mt-[10%] h-[7%] w-[46%] rounded-full bg-white/45" />
      </div>
    </div>
  );
  return (
    <div className={fixed ? 'world-scene' : 'absolute inset-0 overflow-hidden pointer-events-none'} aria-hidden>
      <div className="scene-cloud scene-float-c" style={{ width: 340, height: 120, left: '-6%', top: '6%', background: 'radial-gradient(closest-side, rgba(96,165,250,.55), transparent)' }} />
      <div className="scene-cloud scene-float-c" style={{ width: 300, height: 110, right: '-4%', top: '16%', background: 'radial-gradient(closest-side, rgba(244,114,182,.45), transparent)', animationDelay: '-6s' }} />
      <div className="scene-cloud scene-float-c hidden sm:block" style={{ width: 380, height: 130, left: '38%', bottom: '-4%', background: 'radial-gradient(closest-side, rgba(167,139,250,.45), transparent)', animationDelay: '-11s' }} />
      {book('4%', '18%', 44, 'linear-gradient(150deg,#3b82f6,#1e3a8a)', 'scene-float-a hidden md:block', -38, '0s')}
      {book('90%', '30%', 38, 'linear-gradient(150deg,#fb7185,#9f1239)', 'scene-float-b hidden md:block', -30, '-4s')}
      {book('84%', '74%', 52, 'linear-gradient(150deg,#8b5cf6,#4c1d95)', 'scene-float-a hidden lg:block', -42, '-7s')}
      {book('7%', '78%', 34, 'linear-gradient(150deg,#14b8a6,#134e4a)', 'scene-float-b hidden lg:block', -34, '-2s')}
      {/* warm lamp, far layer */}
      <div className="scene-float-b hidden sm:block" style={{ right: '12%', top: '4%', animationDelay: '-3s' }} aria-hidden>
        <svg width="54" height="86" viewBox="0 0 54 86">
          <circle cx="27" cy="42" r="24" fill="#f59e0b" opacity=".18" />
          <path d="M27 0 v20" stroke="rgba(255,255,255,.5)" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M10 38 L27 18 L44 38 Z" fill="#1e1b4b" stroke="rgba(255,255,255,.25)" />
          <circle cx="27" cy="42" r="6.5" fill="#fbbf24" />
        </svg>
      </div>
      {/* isometric desk, near layer */}
      <div className="scene-float-a hidden xl:block" style={{ left: '46%', bottom: '3%', animationDelay: '-5s' }} aria-hidden>
        <div className="iso-desk" style={{ width: 92, height: 58, background: 'linear-gradient(150deg,#f59e0b,#92400e)' }}>
          <div className="mx-auto mt-[18%] h-[16%] w-[54%] rounded-md bg-white/85" />
        </div>
      </div>
    </div>
  );
}

function Splash({ hallName }: { hallName: string }) {
  return (
    <div className="min-h-dvh hero-grad hero-anim text-white relative overflow-hidden flex flex-col items-center justify-center px-6 py-12 text-center">
      <WorldScene />
      <div className="orb orb-drift w-72 h-72 -top-24 -right-20 bg-gold-400/30" />
      <div className="orb w-80 h-80 -bottom-32 -left-24 bg-emerald-400/25" />
      <div className="relative rise flex flex-col items-center">
        <LogoMark size={76} orb />
        <h1 className="font-display text-[30px] sm:text-5xl break-words font-bold mt-6">{hallName}</h1>
        <p className="text-emerald-100/90 text-sm mt-2 tracking-wide">Every seat. Every student. One beautiful hall.</p>
        <MiniHall className="w-[min(340px,82vw)] mt-8 opacity-90" />
        <div className="mt-9 w-48 h-[5px] rounded-full bg-white/15 overflow-hidden">
          <div className="h-full w-[38%] rounded-full load-bar" style={{ background: 'linear-gradient(90deg,#14a37c,#fbbf24,#d97706)' }} />
        </div>
        <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-emerald-100/70 mt-4">Securing your hall</p>
      </div>
    </div>
  );
}
function Unlock({ status, hallName, onUnlocked }: {
  status: AuthStatus; hallName: string; onUnlocked: () => void;
}) {
  const setup = status.setupRequired;
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [code, setCode] = useState('');
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [setupInfo, setSetupInfo] = useState<SetupInfo>(null);
  const [setupLoading, setSetupLoading] = useState(setup);
  useEffect(() => {
    if (!setup) return;
    let live = true;
    getSetupInfo()
      .then((info) => { if (live) setSetupInfo(info); })
      .catch((e: any) => { if (live) setError(e?.message || 'Could not load the setup details. Please refresh and try again.'); })
      .finally(() => { if (live) setSetupLoading(false); });
    return () => { live = false; };
  }, [setup]);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('');
    if (setup && password.length < 8) { setError('Choose a password of at least 8 characters.'); return; }
    if (setup && password !== confirm) { setError('The two passwords do not match. Please check and try again.'); return; }
    if (code.length !== 6) { setError('Enter the 6-digit code from Google Authenticator.'); return; }
    setBusy(true);
    try {
      if (setup) await completeSetup(password, code);
      else await login(password, code, remember);
      onUnlocked();
    } catch (err: any) {
      setError(err?.message || 'Unlock failed. Please check your password and code, then try again.');
    } finally { setBusy(false); }
  }
  const pwField = (label: string, value: string, set: (v: string) => void, auto: string, ph: string) => (
    <div>
      <label className="label">{label}</label>
      <div className="relative">
        <input type={showPw ? 'text' : 'password'} required value={value}
          onChange={(e) => set(e.target.value)} placeholder={ph} autoComplete={auto} className="input !pr-12" />
        <button type="button" aria-label={showPw ? 'Hide password' : 'Show password'}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-xl text-slate-500 hover:text-pine-800"
          onClick={() => setShowPw(!showPw)}>
          {showPw ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
        </button>
      </div>
    </div>
  );
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[1.08fr_1fr]">
      {/* brand / 3D hall panel */}
      <section className="hero-grad hero-anim text-white relative overflow-hidden px-5 sm:px-6 pt-8 sm:pt-10 pb-7 sm:pb-8 lg:p-14 flex flex-col justify-center">
        <WorldScene />
        <div className="orb w-80 h-80 -top-28 -right-24 bg-gold-400/30 floaty-slow" />
        <div className="orb w-64 h-64 bottom-[-90px] left-[-70px] bg-emerald-400/25" />
        <div className="relative max-w-xl mx-auto w-full lg:mx-0">
          <div className="flex items-center gap-3.5 rise">
            <LogoMark size={54} orb />
            <div>
              <div className="font-display font-bold text-[22px] leading-none">{hallName}</div>
              <div className="text-xs text-emerald-100/85 mt-1 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-gold-300" /> Admin access · password + authenticator
              </div>
            </div>
          </div>
          <h1 className="font-display text-[28px] sm:text-5xl break-words font-bold leading-[1.05] mt-7 rise" style={{ animationDelay: '80ms' }}>
            Every seat.<br />Every student.<br />
            <span className="text-gold-300">One beautiful hall.</span>
          </h1>
          <p className="text-emerald-50/90 text-sm sm:text-base leading-relaxed mt-4 max-w-md rise" style={{ animationDelay: '160ms' }}>
            Seating, fees, attendance and the daily 9 PM report — managed in one place, with deepuu by your side.
          </p>
          <div className="mt-6 lg:mt-9 rise"><HallWorld compact /></div>
          <div className="flex flex-wrap gap-2 mt-7 rise" style={{ animationDelay: '240ms' }}>
            {[
              { icon: Armchair, t: 'AC + Non-AC seating, live on every device' },
              { icon: CalendarClock, t: 'Daily report at 9 PM' },
              { icon: MessageCircle, t: 'deepuu assistant' },
            ].map((c) => (
              <span key={c.t} className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-full bg-white/10 border border-white/20 backdrop-blur">
                <c.icon className="w-3.5 h-3.5 text-gold-300" /> {c.t}
              </span>
            ))}
          </div>
        </div>
      </section>
      {/* form panel */}
      <section className="relative flex items-center justify-center px-4 py-8 lg:p-12">
        <form onSubmit={submit} className="glass-layer w-full max-w-[440px] min-w-0 rounded-[26px] sm:rounded-[30px] p-5 sm:p-8 space-y-4 rise">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-gold-600">
              {setup ? 'First-time setup' : 'Welcome back'}
            </div>
            <h2 className="font-display text-[24px] sm:text-[28px] font-bold break-words text-pine-900 leading-tight mt-1">
              {setup ? 'Set up your admin access' : 'Unlock your hall'}
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              {setup
                ? 'Set a password and link Google Authenticator. You will do this only once — after that, every browser simply asks you to unlock.'
                : status.offline
                  ? 'You are offline, so this device is using its existing local unlock. Reconnect to use the one server setup everywhere.'
                  : 'Enter your admin password and the 6-digit code from Google Authenticator.'}
            </p>
          </div>
          {setup && (
            <div className="rounded-[22px] border border-pine-600/20 bg-pine-50/80 p-4">
              {setupLoading ? (
                <p className="text-sm text-slate-600 flex items-center gap-2">
                  <span className="typing-dot" /><span className="typing-dot" /><span className="typing-dot" />
                  Preparing your authenticator key…
                </p>
              ) : setupInfo ? (
                <>
                  <ol className="text-[13px] text-slate-700 space-y-1.5 list-none">
                    <li className="flex gap-2"><b className="text-pine-700">1.</b> Tap the big button below — Google Authenticator opens and adds <b>deepu</b> for you. No QR scanning needed on this phone.</li>
                    <li className="flex gap-2"><b className="text-pine-700">2.</b> Come back here and set your password below.</li>
                    <li className="flex gap-2"><b className="text-pine-700">3.</b> Enter the 6-digit code Authenticator shows for <b>deepu</b>, then tap Set up.</li>
                  </ol>
                  <a href={setupInfo.otpauthUri}
                    className="btn-primary w-full !min-h-[56px] !text-[16px] !rounded-2xl mt-3.5 flex items-center justify-center gap-2 no-underline">
                    <KeyRound className="w-5 h-5" /> Add to Google Authenticator
                  </a>
                  <p className="text-xs text-slate-500 text-center mt-2">
                    Button not opening Authenticator? Use the manual key below.
                  </p>
                  <div className="mt-3 rounded-2xl bg-white/70 border border-pine-800/10 p-3.5">
                    <div className="label !mb-1">Manual setup key</div>
                    <div className="font-mono font-bold text-[14px] break-all text-pine-900 select-all">{setupInfo.manualKey}</div>
                    <button type="button" className="chip mt-2.5 !min-h-[40px]" onClick={() => copyText(setupInfo.manualKey, 'Setup key copied')}>
                      <Copy className="w-4 h-4" /> Copy key
                    </button>
                    <ol className="text-[12.5px] text-slate-600 space-y-1 list-none mt-3">
                      <li>1. Open Google Authenticator and tap <b>+</b></li>
                      <li>2. Tap <b>Enter a setup key</b></li>
                      <li>3. Account name: <b>deepu</b> · paste the key above</li>
                      <li>4. Choose <b>Time-based</b>, then tap Add</li>
                    </ol>
                  </div>
                  <div className="flex flex-col items-center gap-2 mt-4">
                    <div className="bg-white rounded-2xl p-3 shadow-soft shrink-0"
                      dangerouslySetInnerHTML={{ __html: qrSvg(setupInfo.otpauthUri, 188) }} />
                    <p className="text-xs text-slate-500 text-center">Using another phone? Scan this QR with Google Authenticator there.</p>
                  </div>
                </>
              ) : (
                <p className="text-sm text-rose-700">The setup key could not be loaded. Please refresh the page and try again.</p>
              )}
            </div>
          )}
          {pwField(setup ? 'Create admin password' : 'Admin password', password, setPassword,
            setup ? 'new-password' : 'current-password', setup ? 'At least 8 characters' : 'Your password')}
          {setup && pwField('Confirm password', confirm, setConfirm, 'new-password', 'Type it once more')}
          <div>
            <label className="label">Google Authenticator code</label>
            <input inputMode="numeric" required value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000" autoComplete="one-time-code"
              className="input text-center !text-xl tracking-[0.45em] font-extrabold !py-3.5" />
          </div>
          {!setup && (
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-white/70 border border-pine-800/10 px-4 py-3">
              <div className="text-sm">
                <div className="font-semibold text-pine-900">Keep me signed in</div>
                <div className="text-xs text-slate-600">On this device, for 30 days</div>
              </div>
              <Switch checked={remember} onChange={setRemember} label="Keep me signed in for 30 days" />
            </div>
          )}
          {error && (
            <p role="alert" className="text-[13px] font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-2xl px-4 py-3 flex gap-2">
              <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" /> {error}
            </p>
          )}
          <button disabled={busy || (setup && setupLoading)} className="btn-primary w-full !min-h-[52px] !text-[15px] !rounded-2xl">
            {busy
              ? <><span className="typing-dot !bg-white" /><span className="typing-dot !bg-white" /><span className="typing-dot !bg-white" /> Checking…</>
              : setup
                ? <><KeyRound className="w-5 h-5" /> Set up &amp; open my hall <ArrowRight className="w-4 h-4" /></>
                : <><Lock className="w-5 h-5" /> Unlock <ArrowRight className="w-4 h-4" /></>}
          </button>
          <p className="text-center text-xs text-slate-500 flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-pine-600" />
            {setup ? 'Setup happens once. After that, it is unlock-only, everywhere.' : 'Protected by your password and authenticator code.'}
          </p>
        </form>
      </section>
    </div>
  );
}


/* ---- fee reminders, receipts, smart suggestions (admin-only) ---- */
/** Stamp the reminder date on the student (sync-safe: seat updatedAt is
 *  stamped by update(), so other admin devices see it within seconds). */
function markReminded(row: StudentRow) {
  update((d) => {
    const seat = findSeat(d, row.seatCode);
    const target = row.slot === 1 ? seat?.student : seat?.student2;
    if (target) target.lastRemindedAt = todayStr();
  });
}

function ReminderButtons({ s, row, compact = false }: { s: HallState; row: StudentRow; compact?: boolean }) {
  const msg = feeReminderMessage(s, row);
  return (
    <span className="flex items-center gap-1.5 shrink-0">
      <a className="chip !min-h-[36px]" target="_blank" rel="noreferrer"
        href={waMeLink(row.student.phone, msg)} onClick={() => markReminded(row)}
        aria-label={`WhatsApp fee reminder to ${row.student.name}`}>
        <MessageCircle className="w-3.5 h-3.5" /> {compact ? 'Remind' : 'WhatsApp reminder'}
      </a>
      <button className="chip !min-h-[36px] !px-2.5" aria-label={`Copy reminder for ${row.student.name}`}
        onClick={() => { void copyText(msg, 'Reminder copied'); markReminded(row); }}>
        <Copy className="w-3.5 h-3.5" />
      </button>
    </span>
  );
}

function ReceiptSheet({ s, fee, onClose }: { s: HallState; fee: FeeCollection; onClose: () => void }) {
  const r = receiptForFee(s, fee);
  const text = receiptText(r);
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) { toast('Popup blocked — use Download instead'); return; }
    w.document.write(receiptHtml(r).replace('</body>', '<script>setTimeout(()=>window.print(),350)<\/script></body>'));
    w.document.close();
  };
  return (
    <Sheet title="Fee receipt" sub="Admin only — send it to the student yourself" onClose={onClose}>
      <div className="rounded-[22px] overflow-hidden border border-pine-800/10 shadow-soft">
        <div className="p-5 text-center text-white" style={{ background: 'linear-gradient(140deg,#14a37c,#0b3d2e)' }}>
          <div className="font-display font-bold text-[22px] leading-tight break-words">{r.hallName}</div>
          <div className="text-[11px] font-extrabold uppercase tracking-[0.22em] text-emerald-100/85 mt-1">Fee receipt</div>
        </div>
        <div className="bg-white p-5 space-y-2.5 text-sm">
          {[
            ['Receipt No', r.receiptNo],
            ['Date', niceDate(r.date)],
            ['Received from', r.studentName],
            ...(r.seatCode ? [['Seat', r.seatCode]] : []),
            ...(r.expiryDate ? [['Valid until', niceDate(r.expiryDate)]] : []),
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3">
              <span className="text-slate-500">{k}</span>
              <b className="text-pine-900 text-right break-words">{v}</b>
            </div>
          ))}
          <div className="border-t-2 border-dashed border-slate-200 pt-3 flex justify-between items-center gap-3">
            <span className="text-slate-500">Amount paid</span>
            <span className="font-display font-bold text-[26px] text-pine-900">{inr(r.amount)}</span>
          </div>
          <p className="text-center text-slate-500 text-xs pt-1">Thank you for your payment. Happy studying! 📚</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5 mt-4">
        <a className="btn-primary !min-h-[48px] justify-center" target="_blank" rel="noreferrer"
          href={waMeLink(r.phone, text)}>
          <MessageCircle className="w-4 h-4" /> WhatsApp receipt
        </a>
        <button className="btn-ghost !min-h-[48px] justify-center" onClick={() => void copyText(text, 'Receipt copied')}>
          <Copy className="w-4 h-4" /> Copy receipt
        </button>
        <button className="btn-ghost !min-h-[48px] justify-center"
          onClick={() => download(`receipt-${r.receiptNo}.html`, receiptHtml(r), 'text/html')}>
          <Download className="w-4 h-4" /> Download
        </button>
        <button className="btn-ghost !min-h-[48px] justify-center" onClick={print}>
          <FileText className="w-4 h-4" /> Print
        </button>
      </div>
      <p className="text-xs text-slate-500 mt-3 text-center">WhatsApp opens with the receipt ready — you tap send. Nothing is sent automatically.</p>
    </Sheet>
  );
}

const SUGGEST_DISMISS_KEY = 'radha_suggestions_dismissed';
function SmartSuggestions({ s, go }: { s: HallState; go: (t: Tab) => void }) {
  const [dismissed, setDismissed] = useState<string[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(SUGGEST_DISMISS_KEY) || '{}');
      return raw.date === todayStr() && Array.isArray(raw.ids) ? raw.ids : [];
    } catch { return []; }
  });
  const all = smartSuggestions(s);
  const shown = all.filter((x) => !dismissed.includes(x.id));
  const dismiss = (id: string) => {
    const next = [...dismissed, id];
    setDismissed(next);
    try { localStorage.setItem(SUGGEST_DISMISS_KEY, JSON.stringify({ date: todayStr(), ids: next })); } catch { /* ignore */ }
  };
  return (
    <div className="card p-4 sm:p-6 min-w-0 rise" style={{ animationDelay: '60ms' }}>
      <CardHead icon={Sparkles} title="deepuu's smart suggestions" sub="From your live hall data — admin only" />
      {shown.length === 0 ? (
        <p className="text-sm text-slate-600 flex items-start gap-2 min-w-0">
          <CircleCheck className="w-4 h-4 text-pine-600 shrink-0 mt-0.5" />
          <span className="min-w-0 break-words">{all.length
            ? 'All suggestions dismissed for today. They will be back tomorrow if still needed.'
            : 'Everything looks good — no pending fees, repairs or empty-seat worries right now. 🎉'}</span>
        </p>
      ) : (
        <div className="space-y-3">
          {shown.map((x) => (
            <div key={x.id} className="flex gap-3 rounded-2xl border border-pine-800/8 bg-pine-50/60 p-3.5 min-w-0">
              <div className="text-[22px] leading-none shrink-0 mt-0.5" aria-hidden>{x.icon}</div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold text-pine-950 break-words">{x.title}</div>
                <p className="text-[13px] text-slate-600 mt-0.5 break-words">{x.body}</p>
                <div className="flex flex-wrap gap-2 mt-2.5">
                  <button className="chip !min-h-[38px]" onClick={() => go(x.tab)}>
                    {x.actionLabel} <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                  {x.waHref && (
                    <a className="chip !min-h-[38px]" target="_blank" rel="noreferrer" href={x.waHref}>
                      <MessageCircle className="w-3.5 h-3.5" /> {x.waLabel || 'WhatsApp'}
                    </a>
                  )}
                </div>
              </div>
              <button aria-label={`Dismiss suggestion: ${x.title}`} onClick={() => dismiss(x.id)}
                className="btn-ghost !min-h-[36px] !p-0 w-9 h-9 !rounded-full shrink-0">
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- Overview ---------------- */
function Overview({ s, go }: { s: HallState; go: (t: Tab) => void }) {
  const st = deriveStats(s);
  const pct = st.totalSeats ? Math.round((st.occupied / st.totalSeats) * 100) : 0;
  const last7 = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(todayStr(), i - 6);
    return {
      label: new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'narrow' }),
      value: s.fees.filter((f) => f.date === d).reduce((a, f) => a + f.amount, 0),
    };
  });
  const att = st.todayAttendance;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const shiftIcon = { morning: Sunrise, afternoon: Sun, evening: Sunset } as const;
  const expiryRows = [
    ...st.overdue.map((e) => ({ ...e, tag: 'OVERDUE' as const })),
    ...st.expiringSoon.map((e) => ({ ...e, tag: 'SOON' as const })),
  ].slice(0, 6);
  return (
    <div className="space-y-4 sm:space-y-5">
      {/* interactive 3D-world room: tap deepuu, laptop, desk, shelf… */}
      <div className="rise">
        <HallWorld go={go} />
      </div>
      {/* hero band */}
      <div className="hero-grad hero-emerald hero-anim rounded-[24px] sm:rounded-[30px] p-4 sm:p-8 text-white relative overflow-hidden depth rise">
        <div className="orb orb-drift w-56 h-56 -right-10 -top-16 bg-gold-400/35" />
        <div className="orb orb-drift-slow w-44 h-44 right-40 -bottom-24 bg-emerald-300/25" />
        <div className="relative flex flex-wrap items-center gap-6 justify-between">
          <div className="min-w-0 flex-1 basis-full sm:basis-auto">
            <div className="text-[11px] font-extrabold uppercase tracking-[0.22em] text-gold-300 flex items-center gap-2">
              <CalendarDays className="w-3.5 h-3.5" />
              {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            </div>
            <h2 className="font-display text-[27px] sm:text-[44px] break-words leading-[1.05] font-bold mt-2">
              {greeting}{s.userName ? `, ${s.userName}` : ''}
            </h2>
            <p className="text-emerald-50/90 text-sm sm:text-[15px] mt-2">
              {st.totalStudents} students learning · {st.empty} seats still empty · {inr(st.todayFees.total)} collected today
            </p>
            <div className="flex flex-wrap gap-2.5 mt-5">
              <button className="btn-gold btn-shine" onClick={() => go('chat')}>
                <MessageCircle className="w-4 h-4" /> Chat with deepuu
              </button>
              <button className="btn-ghost !bg-white/10 !text-white !border-white/30 backdrop-blur hover:!bg-white/20" onClick={() => go('reports')}>
                <Share2 className="w-4 h-4" /> Daily report
              </button>
              <button className="btn-ghost !bg-white/10 !text-white !border-white/30 backdrop-blur hover:!bg-white/20" onClick={() => go('seating')}>
                <Armchair className="w-4 h-4" /> View seating
              </button>
            </div>
          </div>
          <div className="glass-dark rounded-[22px] sm:rounded-[26px] p-3.5 sm:p-5 flex items-center gap-3 sm:gap-4 tilt w-full sm:w-auto min-w-0">
            <Donut pct={pct} label="occupied" size={96} dark />
            <div className="space-y-3 text-sm flex-1 min-w-0">
              {[
                { t: 'AC hall', a: st.acOccupied, b: st.acTotal, icon: Snowflake },
                { t: 'Non-AC hall', a: st.naOccupied, b: st.naTotal, icon: CloudSun },
              ].map((r) => (
                <div key={r.t}>
                  <div className="flex items-center justify-between gap-3 text-xs font-semibold">
                    <span className="flex items-center gap-1.5 text-emerald-50"><r.icon className="w-3.5 h-3.5 text-gold-300" />{r.t}</span>
                    <span>{r.a}/{r.b}</span>
                  </div>
                  <div className="h-2 rounded-full bg-white/15 overflow-hidden mt-1.5">
                    <div className="h-full rounded-full bar-shimmer" style={{ width: `${r.b ? (r.a / r.b) * 100 : 0}%` }} />
                  </div>
                </div>
              ))}
              {[
                { t: 'Male', a: st.maleCount, grad: MALE_GRAD },
                { t: 'Female', a: st.femaleCount, grad: FEMALE_GRAD },
              ].map((r) => (
                <div key={r.t}>
                  <div className="flex items-center justify-between gap-3 text-xs font-semibold">
                    <span className="flex items-center gap-1.5 text-emerald-50">
                      <span className="w-2.5 h-2.5 rounded-[4px] shadow-sm" style={{ background: r.grad }} />{r.t}
                    </span>
                    <span>{r.a}</span>
                  </div>
                  <div className="h-2 rounded-full bg-white/15 overflow-hidden mt-1.5">
                    <div className="h-full rounded-full transition-all duration-700"
                      style={{ width: `${st.totalStudents ? (r.a / st.totalStudents) * 100 : 0}%`, background: r.grad }} />
                  </div>
                </div>
              ))}
              <div className="text-xs text-emerald-100/85 pt-0.5">
                {st.occupied} of {st.totalSeats} seats filled
                {st.genderUnknownCount > 0 && ` · gender not set for ${st.genderUnknownCount}`}
              </div>
            </div>
          </div>
        </div>
      </div>

      <SmartSuggestions s={s} go={go} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 scene">
        <Stat label="Active students" value={st.totalStudents} icon={Users} delay={0}
          grad="linear-gradient(140deg,#14a37c,#0b3d2e)"
          sub={`${st.occupied}/${st.totalSeats} seats · AC ${st.acOccupied}/${st.acTotal} · Non-AC ${st.naOccupied}/${st.naTotal}`} />
        <Stat label="Collected today" value={st.todayFees.total} format={inr} icon={IndianRupee} delay={70}
          grad="linear-gradient(140deg,#fbbf24,#d97706)" sub={`${st.todayFees.count} payment${st.todayFees.count === 1 ? '' : 's'} today`} />
        <Stat label="Fees pending" value={st.pendingFeeAmount} format={inr} icon={Clock} delay={140}
          grad="linear-gradient(140deg,#fb7c4c,#9a3412)" sub={`${st.pendingFeeCount} student${st.pendingFeeCount === 1 ? '' : 's'} still to pay`} />
        <Stat label="This month net" value={st.monthNet} format={inr} icon={TrendingUp} delay={210}
          grad={st.monthNet >= 0 ? 'linear-gradient(140deg,#6366f1,#312e81)' : 'linear-gradient(140deg,#e11d48,#881337)'}
          sub={`Collected ${inr(st.monthFees)} · Expenses ${inr(st.monthExpenses)}`} />
      </div>

      <div className="stagger grid lg:grid-cols-2 gap-4 sm:gap-5">
        <div className="card p-4 sm:p-6 min-w-0 rise" style={{ animationDelay: '120ms' }}>
          <CardHead icon={BarChart3} title="Fee collection" sub="Last 7 days"
            right={<button className="chip" onClick={() => go('fees')}>Fees <ArrowUpRight className="w-3.5 h-3.5" /></button>} />
          <Bars data={last7} />
        </div>
        <div className="card p-4 sm:p-6 min-w-0 rise" style={{ animationDelay: '190ms' }}>
          <CardHead icon={CalendarCheck} title="Attendance today" sub="Present count by shift"
            right={<button className="chip" onClick={() => go('attendance')}>Mark <ArrowUpRight className="w-3.5 h-3.5" /></button>} />
          <div className="space-y-4">
            {(['morning', 'afternoon', 'evening'] as Shift[]).map((sh) => {
              const Icon = shiftIcon[sh];
              return (
                <div key={sh}>
                  <div className="flex justify-between text-[13px] font-semibold capitalize text-pine-900">
                    <span className="flex items-center gap-2"><Icon className="w-4 h-4 text-gold-600" />{sh}</span>
                    <span>{att[sh]} present</span>
                  </div>
                  <div className="h-3 rounded-full bg-pine-50 overflow-hidden mt-1.5 shadow-inner border border-pine-800/5">
                    <div className="h-full rounded-full bar-shimmer"
                      style={{ width: `${Math.min(100, (att[sh] / Math.max(1, st.totalStudents)) * 100)}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="stagger grid lg:grid-cols-3 gap-4 sm:gap-5">
        <div className="card p-4 sm:p-6 min-w-0 rise" style={{ animationDelay: '140ms' }}>
          <CardHead icon={TriangleAlert} title="Expiring / overdue" sub="Fees needing attention" />
          {expiryRows.length === 0
            ? <p className="text-sm text-slate-600 flex items-start gap-2 min-w-0"><CircleCheck className="w-4 h-4 text-pine-600 shrink-0 mt-0.5" /> <span className="min-w-0 break-words">Nobody — all memberships are in good shape.</span></p>
            : expiryRows.map((e, i) => (
              <div key={i} className="flex items-center gap-3 py-2.5 border-b border-pine-800/5 last:border-0">
                <div className="avatar w-9 h-9 text-sm" style={{ background: avatarGrad(e.name) }}>{e.name.charAt(0).toUpperCase()}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold truncate">{e.name}</div>
                  <div className="text-xs text-slate-500">{e.seatCode} · until {e.expiryDate}</div>
                </div>
                <span className={`pill ${e.tag === 'OVERDUE' ? 'pill-rose' : 'pill-amber'}`}>{e.tag}</span>
              </div>
            ))}
        </div>
        <div className="card p-4 sm:p-6 min-w-0 rise" style={{ animationDelay: '210ms' }}>
          <CardHead icon={Wrench} title={`Open repairs · ${st.openRepairs}`} sub="Things to fix in the hall"
            right={<button className="chip" onClick={() => go('repairs')}>View</button>} />
          {s.repairs.filter((r) => r.status === 'OPEN').slice(0, 5).map((r) => (
            <div key={r.id} className="flex gap-3 py-2.5 border-b border-pine-800/5 last:border-0">
              <div className="icon-badge w-8 h-8 sm:w-9 sm:h-9 !rounded-xl" style={{ background: 'linear-gradient(140deg,#f59e0b,#b45309)' }}>
                <Wrench className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold truncate">{r.title} <span className="text-slate-500 font-normal">· {r.location}</span></div>
                <div className="text-xs text-slate-600 truncate">{r.detail}</div>
              </div>
            </div>
          ))}
          {st.openRepairs === 0 && <p className="text-sm text-slate-600 flex items-start gap-2 min-w-0"><CircleCheck className="w-4 h-4 text-pine-600 shrink-0 mt-0.5" /> <span className="min-w-0 break-words">All clear — nothing needs fixing.</span></p>}
        </div>
        <div className="card p-4 sm:p-6 min-w-0 rise" style={{ animationDelay: '280ms' }}>
          <CardHead icon={History} title="Recent activity" sub="Latest changes in your hall" />
          {s.activity.length === 0
            ? <p className="text-sm text-slate-600">No activity yet — tell deepuu something and it will show up here.</p>
            : (
              <div className="relative pl-5">
                <div className="absolute left-[5px] top-2 bottom-2 w-px bg-gradient-to-b from-gold-400 via-pine-200 to-transparent" />
                {s.activity.slice(0, 6).map((a) => (
                  <div key={a.id} className="relative pb-3.5 last:pb-0">
                    <span className="absolute -left-5 top-1.5 w-[11px] h-[11px] rounded-full border-2 border-white shadow"
                      style={{ background: 'linear-gradient(140deg,#fbbf24,#0e7a5f)' }} />
                    <div className="text-sm leading-snug break-words">{a.text}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {new Date(a.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                    </div>
                  </div>
                ))}
              </div>
            )}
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
  const [gender, setGender] = useState<'' | Gender>(cur?.gender || '');
  const [phone, setPhone] = useState(cur?.phone || '');
  const [fee, setFee] = useState(String(cur?.feeAmount ?? (live.zone === 'AC' ? s.settings.defaultFeeAC : s.settings.defaultFeeNonAC)));
  const [shift, setShift] = useState<string>(cur?.shift || 'full');
  const [paid, setPaid] = useState(cur?.feeStatus === 'PAID');
  useEffect(() => {
    const c = slot === 1 ? live.student : live.student2;
    setName(c?.name || ''); setGender(c?.gender || ''); setPhone(c?.phone || '');
    setFee(String(c?.feeAmount ?? (live.zone === 'AC' ? s.settings.defaultFeeAC : s.settings.defaultFeeNonAC)));
    setShift(c?.shift || 'full'); setPaid(c?.feeStatus === 'PAID');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot]);
  function save() {
    if (!name.trim()) { toast('Enter the student name'); return; }
    const rec: Student = {
      name: name.trim(), gender: gender || undefined, phone: phone || undefined, feeAmount: Number(fee) || 0,
      feeStatus: paid ? 'PAID' : 'PENDING',
      joinedDate: cur?.joinedDate || todayStr(),
      expiryDate: cur?.expiryDate || addDays(todayStr(), 30),
      shift: shift as Student['shift'],
      notes: cur?.notes,
      lastRemindedAt: cur?.lastRemindedAt,
    };
    update((d) => {
      const t = findSeat(d, live.code)!;
      if (slot === 1) t.student = rec; else t.student2 = rec;
      logActivity(d, `${cur ? 'Updated' : 'Admission'}: ${rec.name} → ${live.code}${slot === 2 ? ' (shared)' : ''}`);
    });
    toast(`${live.code} saved`); onClose();
  }
  function vacate() {
    update((d) => {
      const t = findSeat(d, live.code)!;
      const who = slot === 1 ? t.student?.name : t.student2?.name;
      if (slot === 1) { t.student = t.student2 || null; t.student2 = null; } else t.student2 = null;
      logActivity(d, `Vacated: ${who || ''} (${live.code})`);
    });
    toast('Seat vacated'); onClose();
  }
  const upi = cur ? upiLink(s, cur.feeAmount, `Radha Study Hall ${live.code}`) : '';
  return (
    <Sheet drawer title={`${live.code} · ${live.zone === 'AC' ? 'AC Hall' : 'Non-AC Hall'}`}
      sub={cur ? `${cur.name}${cur.gender ? ` · ${cur.gender === 'MALE' ? 'Male' : 'Female'}` : ''} · joined ${cur.joinedDate} · valid until ${cur.expiryDate}` : 'This slot is empty — add a student below.'}
      onClose={onClose}>
      <div className="space-y-5">
        <div>
          <label className="label">Who sits here</label>
          <div className="seg w-full">
            <button className={`flex-1 justify-center ${slot === 1 ? 'on' : ''}`} onClick={() => setSlot(1)}>
              Student 1{live.student ? `: ${live.student.name}` : ' (empty)'}
            </button>
            <button className={`flex-1 justify-center ${slot === 2 ? 'on' : ''}`} onClick={() => setSlot(2)}>
              Shared{live.student2 ? `: ${live.student2.name}` : ' (empty)'}
            </button>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="seat-name">Student name</label>
          <input id="seat-name" className="input" placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="label">Gender <span className="normal-case font-medium text-slate-500">(seat colour: blue = male, pink = female)</span></label>
          <div className="seg w-full" role="group" aria-label="Gender">
            <button type="button" className={`flex-1 justify-center ${gender === '' ? 'on' : ''}`} onClick={() => setGender('')}>
              Not set
            </button>
            <button type="button" className={`flex-1 justify-center ${gender === 'MALE' ? 'on' : ''}`} onClick={() => setGender('MALE')}>
              <span className="w-3 h-3 rounded-[4px] shadow-sm" style={{ background: MALE_GRAD }} /> Male
            </button>
            <button type="button" className={`flex-1 justify-center ${gender === 'FEMALE' ? 'on' : ''}`} onClick={() => setGender('FEMALE')}>
              <span className="w-3 h-3 rounded-[4px] shadow-sm" style={{ background: FEMALE_GRAD }} /> Female
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="seat-phone">Phone</label>
            <input id="seat-phone" className="input" placeholder="Mobile number" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="seat-fee">Monthly fee (₹)</label>
            <input id="seat-fee" className="input" placeholder="Amount" inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value.replace(/\D/g, ''))} />
          </div>
        </div>
        <div>
          <label className="label">Shift</label>
          <div className="seg max-w-full">
            {['full', 'morning', 'afternoon', 'evening'].map((sh) => (
              <button key={sh} className={`capitalize ${shift === sh ? 'on' : ''}`} onClick={() => setShift(sh)}>{sh}</button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-pine-800/10 bg-white/70 px-4 py-3">
          <div>
            <div className="text-sm font-semibold text-pine-900">Fee {paid ? 'paid' : 'pending'}</div>
            <div className="text-xs text-slate-600">{paid ? 'This month is settled.' : 'Still to be collected.'}</div>
          </div>
          <div className="flex items-center gap-2.5">
            <span className={`pill ${paid ? 'pill-green' : 'pill-amber'}`}>{paid ? 'PAID' : 'PENDING'}</span>
            <Switch checked={paid} onChange={setPaid} label="Fee paid" />
          </div>
        </div>
        {cur && upi && (
          <div className="rounded-[22px] border border-pine-600/20 bg-pine-50/80 p-4 flex items-center gap-4">
            <div className="bg-white rounded-2xl p-2 shadow-soft shrink-0" dangerouslySetInnerHTML={{ __html: qrSvg(upi, 92) }} />
            <div className="text-[13px] min-w-0">
              <div className="font-bold text-pine-900 flex items-center gap-1.5"><QrCode className="w-4 h-4 text-pine-600" /> UPI fee QR</div>
              <div className="text-slate-600 mt-0.5">{inr(cur.feeAmount)} · <span className="break-all">{s.settings.upiId}</span></div>
              <div className="mt-2.5">
                <ReminderButtons s={s} row={{ seatCode: live.code, zone: live.zone, slot, student: cur }} />
              </div>
            </div>
          </div>
        )}
        <div className="sticky bottom-0 z-10 -mx-5 sm:-mx-7 px-5 sm:px-7 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex gap-2.5 bg-paper/95 backdrop-blur border-t border-pine-800/10">
          <button className="btn-primary flex-1 !min-h-[50px]" onClick={save}>
            <Check className="w-4 h-4" /> Save seat
          </button>
          {cur && (
            <button className="btn-ghost !text-rose-700 !border-rose-200 hover:!bg-rose-50 !min-h-[50px]" onClick={vacate}>
              Vacate
            </button>
          )}
        </div>
      </div>
    </Sheet>
  );
}

function SeatTile({ seat, onEdit }: { seat: Seat; onEdit: (s: Seat) => void }) {
  const occupants = [seat.student, seat.student2].filter(Boolean) as Student[];
  const sig = occupants.map((o) => `${o.name}|${o.gender || ''}|${o.feeStatus}`).join(';');
  const prevSig = useRef(sig);
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    if (prevSig.current !== sig) {
      prevSig.current = sig;
      setChanged(true);
      const t = setTimeout(() => setChanged(false), 2400);
      return () => clearTimeout(t);
    }
  }, [sig]);
  const pending = occupants.some((y) => y.feeStatus === 'PENDING');
  const genders = occupants.map((o) => o.gender).filter(Boolean) as Gender[];
  const mixed = genders.includes('MALE') && genders.includes('FEMALE');
  const bg = !seat.student
    ? 'linear-gradient(150deg,#ffffff,#e9f2ec)'
    : mixed
      ? 'linear-gradient(135deg,#5b8def 0%,#3730a3 49%,#fb7185 51%,#be185d 100%)'
      : genderGrad(genders[0]) || (pending
        ? 'linear-gradient(150deg,#fbbf24,#d97706)'
        : 'linear-gradient(150deg,#17b287,#0b4a38)');
  const describe = (o: Student) =>
    `${o.name}${o.gender ? ` (${o.gender === 'MALE' ? 'male' : 'female'})` : ''}, fee ${o.feeStatus.toLowerCase()}`;
  const title = occupants.length
    ? `${seat.code} — ${occupants.map(describe).join(' + ')}`
    : `${seat.code} — empty`;
  return (
    <button onClick={() => onEdit(seat)} title={title} aria-label={title}
      className={`seat-3d text-left min-h-[70px] sm:min-h-[66px] p-1.5 overflow-hidden ${changed ? 'seat-changed' : ''}`}
      style={{ background: bg, color: seat.student ? '#fff' : 'var(--pine)' }}>
      <span className="flex items-start justify-between gap-0.5">
        <span className="block text-[10px] sm:text-[10px] font-extrabold tracking-tight leading-none"
          style={seat.student ? { textShadow: '0 1px 2px rgba(0,0,0,.35)' } : undefined}>{seat.code}</span>
        {occupants.length > 0 && (
          <span className="flex flex-col gap-[2px] shrink-0" aria-hidden>
            {occupants.map((o, i) => (
              <span key={i} title={o.feeStatus === 'PAID' ? 'Fee paid' : 'Fee pending'}
                className="block w-[7px] h-[7px] sm:w-2 sm:h-2 rounded-full"
                style={o.feeStatus === 'PAID'
                  ? { background: '#22c55e', boxShadow: '0 0 0 1.5px rgba(255,255,255,.95), 0 1px 3px rgba(0,0,0,.4)' }
                  : { background: '#fbbf24', boxShadow: '0 0 0 1.5px #fff, 0 0 0 3px rgba(217,119,6,.9), 0 1px 3px rgba(0,0,0,.4)' }} />
            ))}
          </span>
        )}
      </span>
      {seat.student ? (
        <>
          <span className="seat-name block text-[11.5px] sm:text-[11px] leading-[1.15] font-bold mt-1.5"
            style={{ textShadow: '0 1px 2px rgba(0,0,0,.35)' }}>
            <span className="sm:hidden">{firstName(seat.student.name)}</span>
            <span className="hidden sm:inline">{seat.student.name}</span>
          </span>
          {seat.student2 && (
            <span className="seat-name block text-[10.5px] sm:text-[10px] font-semibold leading-[1.15] opacity-95"
              style={{ textShadow: '0 1px 2px rgba(0,0,0,.35)' }}>
              <span className="sm:hidden">+ {firstName(seat.student2.name)}</span>
              <span className="hidden sm:inline">+ {seat.student2.name}</span>
            </span>
          )}
        </>
      ) : (
        <span className="block text-[11px] sm:text-[10.5px] leading-tight font-semibold mt-1.5 opacity-70">Empty</span>
      )}
    </button>
  );
}

function Seating({ s }: { s: HallState }) {
  const [zone, setZone] = useState<'ALL' | 'AC' | 'NON_AC'>('ALL');
  const [filter, setFilter] = useState<'all' | 'empty' | 'occupied' | 'pending' | 'male' | 'female'>('all');
  const [q, setQ] = useState('');
  const [flat, setFlat] = useState(false);
  const [edit, setEdit] = useState<Seat | null>(null);
  const [drag, setDrag] = useState(false);
  const st = deriveStats(s);
  const seats = s.seats.filter((x) =>
    (zone === 'ALL' || x.zone === zone) &&
    (filter === 'all' || (filter === 'empty' && !x.student) ||
      (filter === 'occupied' && x.student) ||
      (filter === 'pending' && [x.student, x.student2].some((y) => y?.feeStatus === 'PENDING')) ||
      (filter === 'male' && [x.student, x.student2].some((y) => y?.gender === 'MALE')) ||
      (filter === 'female' && [x.student, x.student2].some((y) => y?.gender === 'FEMALE'))) &&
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
      toast(e?.message || 'Could not read the file — please check the template format');
    } finally { setBusy(false); }
  }
  return (
    <div>
      <PageTitle eyebrow="The hall, in 3D" title="Seating"
        sub={`AC ${st.acOccupied}/${st.acTotal} · Non-AC ${st.naOccupied}/${st.naTotal} · ${st.empty} seats empty · Male ${st.maleCount} · Female ${st.femaleCount}`}
        action={(
          <div className="seg seg-dark" role="group" aria-label="Hall view">
            <button className={!flat ? 'on' : ''} onClick={() => setFlat(false)}><Box className="w-4 h-4" /> 3D</button>
            <button className={flat ? 'on' : ''} onClick={() => setFlat(true)}><LayoutGrid className="w-4 h-4" /> Flat</button>
          </div>
        )} />
      <div className="flex flex-col md:flex-row md:flex-wrap md:items-center gap-3 mb-4">
        <div className="seg seg-dark shrink-0">
          {(['ALL', 'AC', 'NON_AC'] as const).map((z) => (
            <button key={z} className={zone === z ? 'on' : ''} onClick={() => setZone(z)}>
              {z === 'ALL' ? 'All halls' : z === 'NON_AC' ? 'Non-AC' : 'AC'}
            </button>
          ))}
        </div>
        <div className="seg seg-dark seg-wrap shrink-0 max-w-full">
          {(['all', 'empty', 'occupied', 'pending', 'male', 'female'] as const).map((f) => (
            <button key={f} className={`capitalize ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}>
              {(f === 'male' || f === 'female') && (
                <span className="w-2.5 h-2.5 rounded-[4px] shadow-sm" style={{ background: f === 'male' ? MALE_GRAD : FEMALE_GRAD }} />
              )}
              {f}
            </button>
          ))}
        </div>
        <div className="flex-1 md:max-w-xs md:ml-auto">
          <SearchBox value={q} onChange={setQ} placeholder="Search seat code or student…" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] font-semibold text-cream/90 mb-3 px-1" aria-label="Seat colour legend">
        <span className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-[5px] shadow-sm" style={{ background: MALE_GRAD }} /> Male · {st.maleCount}</span>
        <span className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-[5px] shadow-sm" style={{ background: FEMALE_GRAD }} /> Female · {st.femaleCount}</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: '#22c55e', boxShadow: '0 0 0 1.5px #fff, 0 0 0 2.5px rgba(11,61,46,.25)' }} /> Paid</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: '#fbbf24', boxShadow: '0 0 0 1.5px #fff, 0 0 0 3px rgba(217,119,6,.9)' }} /> Pending</span>
        <span className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-[5px] border border-pine-800/20 bg-gradient-to-br from-white to-pine-100 shadow-sm" /> Empty</span>
        <span className="text-cream/65 font-medium">+ shared seat · name under every seat code · tap a seat to edit</span>
      </div>
      {seats.length === 0 && (
        <div className="card mb-4">
          <Empty icon={Armchair} title="No seats match"
            text="Try a different search or filter — or clear them to see the whole hall again."
            action={<button className="btn-primary" onClick={() => { setQ(''); setFilter('all'); setZone('ALL'); }}>Show all seats</button>} />
        </div>
      )}
      {(['AC', 'NON_AC'] as const).filter((z) => zone === 'ALL' || zone === z).map((z, zi) => {
        const rows = seats.filter((x) => x.zone === z);
        if (!rows.length) return null;
        const occ = rows.filter((x) => x.student).length;
        const chunks: Seat[][] = [];
        for (let i = 0; i < rows.length; i += 10) chunks.push(rows.slice(i, i + 10));
        return (
          <div key={z} className="card p-2.5 sm:p-6 mb-4 sm:mb-5 overflow-hidden rise" style={{ animationDelay: `${zi * 90}ms` }}>
            <div className="flex items-center justify-between gap-3 mb-3 px-1">
              <div className="flex items-center gap-3">
                <div className="icon-badge w-10 h-10"
                  style={{ background: z === 'AC' ? 'linear-gradient(140deg,#38bdf8,#1e3a8a)' : 'linear-gradient(140deg,#fbbf24,#b45309)' }}>
                  {z === 'AC' ? <Snowflake className="w-5 h-5" /> : <CloudSun className="w-5 h-5" />}
                </div>
                <div>
                  <h3 className="font-display font-bold text-lg leading-tight text-pine-900">{z === 'AC' ? 'AC Hall' : 'Non-AC Hall'}</h3>
                  <p className="text-xs text-slate-600">{occ} of {rows.length} seats occupied</p>
                </div>
              </div>
              <span className="pill pill-green">{rows.length ? Math.round((occ / rows.length) * 100) : 0}% full</span>
            </div>
            <div className="board-bar rounded-xl text-center text-[10px] sm:text-[11px] font-extrabold tracking-[0.34em] py-2 mb-1 mx-1">
              FRONT · BOARD
            </div>
            <div className="hall-stage py-4 sm:py-6">
              <div className={`hall-floor ${flat ? 'flat' : ''} space-y-[7px] sm:space-y-2`}>
                {chunks.map((chunk, ri) => (
                  <div key={ri} className="hall-row grid gap-1.5 sm:gap-2">
                    {chunk.slice(0, 5).map((seat) => <SeatTile key={seat.code} seat={seat} onEdit={setEdit} />)}
                    {Array.from({ length: Math.max(0, 5 - chunk.length) }).map((_, i) => <span key={`p${i}`} className="hidden sm:block" />)}
                    <span aria-hidden className="hidden sm:block rounded-full bg-pine-800/5" />
                    {chunk.slice(5).map((seat) => <SeatTile key={seat.code} seat={seat} onEdit={setEdit} />)}
                  </div>
                ))}
              </div>
            </div>
            <div className="text-[11.5px] font-medium text-slate-500 px-1 pt-1">
              Blue = male, pink = female, green dot = fee paid, amber ring = fee pending.
            </div>
          </div>
        );
      })}
      <div className={`dropzone p-5 sm:p-6 mb-3 rise ${drag ? 'drag' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) void onExcelFile(f); }}>
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="icon-badge w-12 h-12 !rounded-2xl shrink-0" style={{ background: 'linear-gradient(140deg,#14a37c,#0b3d2e)' }}>
            <FileSpreadsheet className="w-6 h-6" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-display font-bold text-lg text-pine-900">Bulk update with Excel</div>
            <p className="text-[13px] text-slate-600 leading-relaxed">
              Download the template, fill in the names and Gender column (Male/Female), and drop the file here or upload it — the whole seating updates at once, with blue seats for male and pink for female.
              Leave a name empty to vacate that seat. You will see a preview before anything changes.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 mt-4">
          <button className="btn-primary" disabled={busy} onClick={() => fileRef.current?.click()}>
            <Upload className="w-4 h-4" /> {busy ? 'Reading file…' : 'Upload Excel'}
          </button>
          <button className="btn-ghost" onClick={() => download('radha-seating-template.xlsx', templateXlsxBlob(s))}>
            <Download className="w-4 h-4" /> Template
          </button>
          <button className="btn-ghost" onClick={() => exportSeatsXlsx(s)}><Download className="w-4 h-4" /> Excel export</button>
          <button className="btn-ghost" onClick={() => download(`radha-seating-${todayStr()}.csv`, seatsCsv(s), 'text/csv')}>
            <Download className="w-4 h-4" /> CSV for Sheets
          </button>
          <input ref={fileRef} type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="hidden" onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (f) await onExcelFile(f);
          }} />
        </div>
      </div>
      <div className="grid lg:grid-cols-2 gap-4 sm:gap-5 mt-4 sm:mt-5 items-start">
        <HallCapacityCard s={s} />
        <ResetSeatingCard s={s} />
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
    toast(`Excel imported — ${r.assign} new, ${r.update} updated, ${r.replace} replaced, ${r.vacate} vacated`);
    onClose();
  }
  const tiles = [
    { label: 'New assign', n: c.assign, cls: 'pill-green' },
    { label: 'Update', n: c.update, cls: 'pill-sky' },
    { label: 'Replace', n: c.replace, cls: 'pill-rose' },
    { label: 'Vacate', n: c.vacate, cls: 'pill-amber' },
    { label: 'Unchanged', n: c.unchanged, cls: 'pill-slate' },
    { label: 'Skipped', n: c.skipped, cls: 'pill-slate' },
  ];
  return (
    <Sheet title="Excel import preview" sub={`${fileName} · ${c.detected} rows found. Nothing changes until you confirm.`} onClose={onClose}>
      <div className="stagger grid grid-cols-3 gap-2 mb-5">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-2xl border border-pine-800/10 bg-white/100 p-3 text-center">
            <div className="font-display font-bold text-[22px] leading-none text-pine-900">{t.n}</div>
            <span className={`pill ${t.cls} mt-1.5`}>{t.label}</span>
          </div>
        ))}
      </div>
      {conflicts.length > 0 && (
        <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50/80 p-4">
          <div className="text-sm font-bold text-rose-800 mb-1.5 flex items-center gap-2">
            <TriangleAlert className="w-4 h-4" /> Occupied seat conflicts ({conflicts.length})
          </div>
          <p className="text-xs text-rose-700 mb-2">If you confirm, these students will be replaced by the names in the sheet.</p>
          <div className="text-[13px] text-slate-700 space-y-1 max-h-32 overflow-y-auto">
            {conflicts.slice(0, 20).map((r) => <div key={r.rowNum}><b>{r.seatCode}</b>: {r.existingName} → {r.student?.name}</div>)}
            {conflicts.length > 20 && <div>… and {conflicts.length - 20} more</div>}
          </div>
        </div>
      )}
      {vacates.length > 0 && (
        <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50/80 p-4">
          <div className="text-sm font-bold text-amber-800 mb-1">Seats that will be vacated ({vacates.length})</div>
          <div className="text-[13px] text-slate-700">{vacates.slice(0, 20).map((r) => `${r.seatCode} (${r.existingName})`).join(', ')}{vacates.length > 20 ? '…' : ''}</div>
        </div>
      )}
      {skipped.length > 0 && (
        <div className="mb-4">
          <div className="text-sm font-bold text-pine-900 mb-1">Skipped rows ({skipped.length})</div>
          <div className="text-[13px] text-slate-600 space-y-1 max-h-32 overflow-y-auto">
            {skipped.slice(0, 20).map((r) => <div key={r.rowNum}>Row {r.rowNum} ({r.seatCode}): {r.reason}</div>)}
            {skipped.length > 20 && <div>… and {skipped.length - 20} more</div>}
          </div>
        </div>
      )}
      {changes === 0 && (
        <p className="text-sm text-slate-600 mb-4 flex items-center gap-2">
          <CircleCheck className="w-4 h-4 text-pine-600" /> No changes — the sheet already matches the current seating.
        </p>
      )}
      <div className="flex gap-2.5 pt-1">
        <button className="btn-primary flex-1 !min-h-[50px]" disabled={changes === 0} onClick={confirm}>
          <Check className="w-4 h-4" /> Confirm — apply {changes} change{changes === 1 ? '' : 's'}
        </button>
        <button className="btn-ghost !min-h-[50px]" onClick={onClose}>Cancel</button>
      </div>
    </Sheet>
  );
}


/* ---------------- hall capacity + reset ---------------- */
function HallCapacityCard({ s }: { s: HallState }) {
  const [ac, setAc] = useState(String(s.settings.acSeats));
  const [nonAc, setNonAc] = useState(String(s.settings.nonAcSeats));
  useEffect(() => { setAc(String(s.settings.acSeats)); setNonAc(String(s.settings.nonAcSeats)); },
    [s.settings.acSeats, s.settings.nonAcSeats]);
  const acN = Number(ac), nonAcN = Number(nonAc);
  const valid = Number.isInteger(acN) && Number.isInteger(nonAcN) && acN >= 0 && nonAcN >= 0 && acN + nonAcN > 0;
  const plan = valid ? planCapacityChange(s, acN, nonAcN) : null;
  const unchanged = acN === s.settings.acSeats && nonAcN === s.settings.nonAcSeats;
  function apply() {
    if (!plan || !plan.ok || unchanged) return;
    changeCapacity(acN, nonAcN);
    toast(`Hall capacity updated — AC ${acN}, Non-AC ${nonAcN} (total ${acN + nonAcN})`);
  }
  return (
    <div className="card p-4 sm:p-6 min-w-0 rise">
      <CardHead icon={Armchair} title="Hall capacity"
        sub={`Currently AC ${s.settings.acSeats} + Non-AC ${s.settings.nonAcSeats} = ${s.settings.acSeats + s.settings.nonAcSeats} chairs`} />
      <div className="grid grid-cols-2 gap-3.5">
        <div>
          <label className="label" htmlFor="cap-ac">AC seats</label>
          <input id="cap-ac" className="input" inputMode="numeric" placeholder="55" value={ac}
            onChange={(e) => setAc(e.target.value.replace(/\D/g, '').slice(0, 3))} />
        </div>
        <div>
          <label className="label" htmlFor="cap-na">Non-AC seats</label>
          <input id="cap-na" className="input" inputMode="numeric" placeholder="45" value={nonAc}
            onChange={(e) => setNonAc(e.target.value.replace(/\D/g, '').slice(0, 3))} />
        </div>
      </div>
      {plan && !unchanged && plan.ok && (
        <p className="text-[13px] text-slate-600 leading-relaxed mt-3">
          {plan.added.length > 0 && <>New seats <b>{plan.added[0]}–{plan.added[plan.added.length - 1]}</b> will be added. </>}
          {plan.removed.length > 0 && <>Empty seats <b>{plan.removed.join(', ')}</b> will be removed. </>}
          The layout, Excel template, reports and counts update everywhere, on all devices.
        </p>
      )}
      {plan && plan.blocked.length > 0 && (
        <div className="mt-3 rounded-2xl border border-rose-200 bg-rose-50/80 p-3.5 text-[13px] text-rose-800">
          <b>Cannot reduce:</b> these seats are occupied — {plan.blocked.map((b) => `${b.code} (${b.names.join(', ')})`).join('; ')}.
          Vacate or move them first. Only empty seats from the end can be removed.
        </div>
      )}
      {!valid && <p className="text-[13px] text-rose-700 mt-3">Enter seat counts — the hall needs at least 1 seat.</p>}
      <button className="btn-primary mt-4" disabled={!plan || !plan.ok || unchanged} onClick={apply}>
        <Check className="w-4 h-4" /> Apply capacity
      </button>
    </div>
  );
}

function ResetSeatingCard({ s }: { s: HallState }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'seating' | 'full'>('seating');
  const [typed, setTyped] = useState('');
  const st = deriveStats(s);
  const phrase = mode === 'seating' ? 'RESET' : 'RESET ALL';
  function close() { setOpen(false); setTyped(''); setMode('seating'); }
  function confirm() {
    if (typed.trim().toUpperCase() !== phrase) return;
    const removed = mode === 'seating' ? resetSeating() : resetAllData();
    toast(mode === 'seating'
      ? `Seating reset — ${removed} students removed, all seats empty`
      : `Full data reset done — ${removed} students and all records cleared`);
    close();
  }
  return (
    <div className="card p-4 sm:p-6 min-w-0 rise !border-rose-200/70">
      <div className="flex flex-wrap items-center gap-4">
        <div className="icon-badge w-11 h-11 shrink-0" style={{ background: 'linear-gradient(140deg,#e11d48,#881337)' }}>
          <TriangleAlert className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-display font-bold text-lg text-pine-950">Reset seating</div>
          <p className="text-[13px] text-slate-600">
            Vacate all {st.occupied} occupied seats ({st.totalStudents} students) in one go — or clear all data.
            The reset syncs to every device.
          </p>
        </div>
        <button className="btn-ghost !text-rose-700 !border-rose-300 hover:!bg-rose-50 !min-h-[48px] !px-5" onClick={() => setOpen(true)}>
          <RotateCcw className="w-4 h-4" /> Reset…
        </button>
      </div>
      {open && (
        <Sheet title="Reset — are you sure?"
          sub={`${st.totalStudents} students on ${st.occupied} occupied seats will be removed, on this and every synced device. This cannot be undone.`}
          onClose={close}>
          <div className="space-y-4">
            <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4">
              <div className="text-sm font-bold text-amber-900 mb-1">Take a backup first</div>
              <p className="text-[13px] text-amber-800 mb-3">Download the current seating as Excel before resetting — you can re-upload it later to restore students.</p>
              <button className="btn-ghost !min-h-[44px]" onClick={() => exportSeatsXlsx(s)}>
                <Download className="w-4 h-4" /> Download Excel backup
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Reset type">
              <button type="button" role="radio" aria-checked={mode === 'seating'} onClick={() => { setMode('seating'); setTyped(''); }}
                className={`text-left rounded-2xl border p-4 transition ${mode === 'seating' ? 'border-rose-400 bg-rose-50/70 ring-2 ring-rose-200' : 'border-pine-800/10 bg-white/70 hover:border-pine-800/25'}`}>
                <div className="font-bold text-pine-950 text-sm">Reset seating only</div>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">Vacate all seats. Fees history, reports, settings and capacity are kept.</p>
              </button>
              <button type="button" role="radio" aria-checked={mode === 'full'} onClick={() => { setMode('full'); setTyped(''); }}
                className={`text-left rounded-2xl border p-4 transition ${mode === 'full' ? 'border-rose-500 bg-rose-100/70 ring-2 ring-rose-300' : 'border-pine-800/10 bg-white/70 hover:border-pine-800/25'}`}>
                <div className="font-bold text-rose-900 text-sm">Full data reset</div>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">Clear everything: seating, fees, attendance, repairs, notices, waitlist, expenses, reports and chat. Settings and capacity are kept.</p>
              </button>
            </div>
            <div>
              <label className="label" htmlFor="reset-confirm">Type <b>{phrase}</b> to confirm</label>
              <input id="reset-confirm" className="input" placeholder={phrase} autoComplete="off"
                value={typed} onChange={(e) => setTyped(e.target.value)} />
            </div>
            <div className="flex gap-2.5 pt-1">
              <button className="btn-ghost flex-1 !min-h-[50px]" onClick={close}>Cancel</button>
              <button disabled={typed.trim().toUpperCase() !== phrase} onClick={confirm}
                className="flex-1 !min-h-[50px] inline-flex items-center justify-center gap-2 rounded-full font-bold text-white transition disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ background: 'linear-gradient(140deg,#e11d48,#881337)', boxShadow: '0 14px 28px -14px rgba(136,19,55,.8)' }}>
                <Trash2 className="w-4 h-4" /> {mode === 'seating' ? 'Reset seating' : 'Reset all data'}
              </button>
            </div>
          </div>
        </Sheet>
      )}
    </div>
  );
}

/* ---------------- Students / Fees / Attendance ---------------- */
function daysLeft(expiry: string): number {
  return Math.round((new Date(expiry + 'T00:00:00').getTime() - new Date(todayStr() + 'T00:00:00').getTime()) / 86400000);
}
function Students({ s, go }: { s: HallState; go: (t: Tab) => void }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'PAID' | 'PENDING' | 'expiring'>('all');
  const rows = allStudents(s).filter((r) =>
    (!q || r.student.name.toLowerCase().includes(q.toLowerCase()) || r.seatCode.toLowerCase().includes(q.toLowerCase())) &&
    (filter === 'all' || r.student.feeStatus === filter ||
      (filter === 'expiring' && r.student.expiryDate <= addDays(todayStr(), 3))));
  return (
    <div>
      <PageTitle eyebrow="Your learners" title="Students" sub={`${rows.length} student${rows.length === 1 ? '' : 's'} shown`} />
      <div className="flex flex-col md:flex-row md:items-center gap-3 mb-4">
        <div className="seg seg-dark shrink-0">
          {([['all', 'All'], ['PAID', 'Paid'], ['PENDING', 'Pending'], ['expiring', 'Expiring soon']] as const).map(([f, label]) => (
            <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{label}</button>
          ))}
        </div>
        <div className="flex-1 md:max-w-xs md:ml-auto">
          <SearchBox value={q} onChange={setQ} placeholder="Search name or seat…" />
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="card">
          <Empty icon={GraduationCap} title="No students here yet"
            text="Add students from the Seating hall, upload an Excel sheet, or simply tell deepuu who joined."
            action={<button className="btn-primary" onClick={() => go('seating')}><Armchair className="w-4 h-4" /> Open seating</button>} />
        </div>
      ) : (
        <div className="stagger grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5 scene">
          {rows.map((r, i) => {
            const left = daysLeft(r.student.expiryDate);
            const pctLeft = Math.max(0, Math.min(100, (left / 30) * 100));
            return (
              <div key={r.seatCode + r.slot} className="card tilt rise p-5 overflow-hidden" style={{ animationDelay: `${Math.min(i, 9) * 55}ms` }}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="avatar w-12 h-12 text-lg" style={{ background: genderGrad(r.student.gender) || avatarGrad(r.student.name) }}>
                      {r.student.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-pine-950 truncate">{r.student.name}</div>
                      <div className="text-xs text-slate-600">
                        {r.seatCode} · {r.zone === 'AC' ? 'AC' : 'Non-AC'}{r.slot === 2 ? ' · shared' : ''} · <span className="capitalize">{r.student.shift || 'full'}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <span className={`pill ${r.student.feeStatus === 'PAID' ? 'pill-green' : 'pill-amber'}`}>{r.student.feeStatus}</span>
                    {r.student.gender && (
                      <span className={`pill ${r.student.gender === 'MALE' ? 'pill-sky' : 'pill-rose'}`}>
                        {r.student.gender === 'MALE' ? 'Male' : 'Female'}
                      </span>
                    )}
                  </div>
                </div>
                <div className="mt-4">
                  <div className="flex justify-between text-[11.5px] font-semibold">
                    <span className="text-slate-600">Fee {inr(r.student.feeAmount)} · until {r.student.expiryDate}</span>
                    <span className={left < 0 ? 'text-rose-700' : left <= 3 ? 'text-amber-700' : 'text-pine-700'}>
                      {left < 0 ? `${-left}d overdue` : left === 0 ? 'Expires today' : `${left}d left`}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-pine-50 border border-pine-800/5 overflow-hidden mt-1.5 shadow-inner">
                    <div className="h-full rounded-full transition-all duration-700"
                      style={{
                        width: `${pctLeft}%`,
                        background: left < 0 ? 'linear-gradient(90deg,#e11d48,#9f1239)'
                          : left <= 3 ? 'linear-gradient(90deg,#f59e0b,#d97706)'
                          : 'linear-gradient(90deg,#14a37c,#0e7a5f)',
                      }} />
                  </div>
                </div>
                <div className="flex items-center gap-2 mt-3.5">
                  {r.student.phone && (
                    <span className="text-xs text-slate-600 flex items-center gap-1.5"><Phone className="w-3.5 h-3.5 text-pine-600" />{r.student.phone}</span>
                  )}
                  {(r.student.feeStatus === 'PENDING' || left < 0) && (
                    <span className="ml-auto"><ReminderButtons s={s} row={r} /></span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Fees({ s }: { s: HallState }) {
  const st = deriveStats(s);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const pending = pendingFeeRows(s);
  const [receiptFee, setReceiptFee] = useState<FeeCollection | null>(null);
  function record() {
    const amt = Number(amount);
    if (!amt) { toast('Enter an amount'); return; }
    const row = allStudents(s).find((r) => r.student.name.toLowerCase() === name.trim().toLowerCase());
    const fee: FeeCollection = {
      id: uid('fee'), date: todayStr(),
      studentName: row?.student.name || name.trim() || 'Collection',
      seatCode: row?.seatCode, amount: amt,
      expiryDate: row ? addDays(todayStr(), 30) : undefined,
    };
    update((d) => {
      d.fees.push(fee);
      if (row) {
        const seat = findSeat(d, row.seatCode)!;
        const target = row.slot === 1 ? seat.student : seat.student2;
        if (target) { target.feeStatus = 'PAID'; target.expiryDate = addDays(todayStr(), 30); }
      }
      logActivity(d, `Fee: ${fee.studentName} ${inr(amt)}`);
    });
    setName(''); setAmount(''); toast('Fee recorded');
    setReceiptFee(fee); // receipt ready to WhatsApp / download / print
  }
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageTitle eyebrow="Collections" title="Fees"
        sub={`Today ${inr(st.todayFees.total)} · This month ${inr(st.monthFees)} · Pending ${inr(st.pendingFeeAmount)}`} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 scene">
        <Stat label="Today" value={st.todayFees.total} format={inr} icon={IndianRupee}
          grad="linear-gradient(140deg,#14a37c,#0b3d2e)" sub={`${st.todayFees.count} payments`} />
        <Stat label="This month" value={st.monthFees} format={inr} icon={CalendarDays} delay={70}
          grad="linear-gradient(140deg,#fbbf24,#d97706)" sub="Total collected" />
        <Stat label="Pending" value={st.pendingFeeAmount} format={inr} icon={Clock} delay={140}
          grad="linear-gradient(140deg,#fb7c4c,#9a3412)" sub={`${st.pendingFeeCount} students to pay`} />
        <Stat label="Month net" value={st.monthNet} format={inr} icon={TrendingUp} delay={210}
          grad="linear-gradient(140deg,#0ea5a4,#0e5540)" sub={`Expenses ${inr(st.monthExpenses)}`} />
      </div>
      <div className="card p-4 sm:p-6 min-w-0 rise">
        <CardHead icon={Receipt} title="Record a payment" sub="Matching a student name marks them PAID and renews 30 days." />
        <div className="grid sm:grid-cols-[1fr_180px_auto] gap-3 items-end">
          <div>
            <label className="label" htmlFor="fee-name">Student name</label>
            <input id="fee-name" className="input" placeholder="Start typing a name…" value={name}
              onChange={(e) => setName(e.target.value)} list="student-names" />
            <datalist id="student-names">{allStudents(s).map((r) => <option key={r.seatCode + r.slot} value={r.student.name} />)}</datalist>
          </div>
          <div>
            <label className="label" htmlFor="fee-amount">Amount (₹)</label>
            <input id="fee-amount" className="input" placeholder="1500" inputMode="numeric" value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} />
          </div>
          <button className="btn-primary !min-h-[48px]" onClick={record}><Check className="w-4 h-4" /> Record payment</button>
        </div>
      </div>
      <div className="stagger grid lg:grid-cols-2 gap-4 sm:gap-5">
        <div className="card p-4 sm:p-6 min-w-0 rise">
          <CardHead icon={Clock} title={`Pending / overdue fees (${pending.length})`} sub="Most urgent first — WhatsApp opens for you to send" />
          {pending.length === 0
            ? <p className="text-sm text-slate-600 flex items-center gap-2"><CircleCheck className="w-4 h-4 text-pine-600" /> Everyone has paid. Lovely.</p>
            : pending.map((r) => (
              <div key={r.seatCode + r.slot} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 border-b border-pine-800/5 last:border-0">
                <div className="avatar w-9 h-9 text-sm shrink-0" style={{ background: avatarGrad(r.student.name) }}>{r.student.name.charAt(0).toUpperCase()}</div>
                <div className="flex-1 min-w-[130px]">
                  <div className="text-sm font-semibold truncate">{r.student.name}
                    {r.overdue && <span className="pill pill-rose ml-2">OVERDUE</span>}
                  </div>
                  <div className="text-xs text-slate-500 break-words">
                    {r.seatCode} · {r.overdue ? `expired ${niceDate(r.student.expiryDate)}` : `due ${niceDate(r.student.expiryDate)}`}
                    {!r.student.phone && ' · no phone saved'}
                    {r.student.lastRemindedAt && ` · reminded ${niceDate(r.student.lastRemindedAt)}`}
                  </div>
                </div>
                <b className="text-pine-900">{inr(r.student.feeAmount)}</b>
                <ReminderButtons s={s} row={r} compact />
              </div>
            ))}
        </div>
        <div className="card p-4 sm:p-6 min-w-0 rise" style={{ animationDelay: '80ms' }}>
          <CardHead icon={History} title="Collection history" sub="Most recent payments first" />
          {s.fees.length === 0
            ? <p className="text-sm text-slate-600">No collections yet. Record the first payment above.</p>
            : [...s.fees].reverse().slice(0, 15).map((f) => (
              <div key={f.id} className="flex items-center gap-3 py-2.5 border-b border-pine-800/5 last:border-0 text-sm">
                <div className="icon-badge w-8 h-8 !rounded-[10px]" style={{ background: 'linear-gradient(140deg,#14a37c,#0b3d2e)' }}>
                  <IndianRupee className="w-4 h-4" />
                </div>
                <span className="flex-1 min-w-0 truncate font-medium">{f.studentName}
                  {f.seatCode && <span className="text-slate-500"> · {f.seatCode}</span>}</span>
                <span className="text-right shrink-0"><b className="text-pine-900">{inr(f.amount)}</b>
                  <span className="block text-[11px] text-slate-500">{niceDate(f.date)}</span></span>
                <button className="chip !min-h-[36px] shrink-0" onClick={() => setReceiptFee(f)}
                  aria-label={`Receipt for ${f.studentName}`}>
                  <Receipt className="w-3.5 h-3.5" /> Receipt
                </button>
              </div>
            ))}
        </div>
      </div>
      {receiptFee && <ReceiptSheet s={s} fee={receiptFee} onClose={() => setReceiptFee(null)} />}
    </div>
  );
}

function Attendance({ s }: { s: HallState }) {
  const [date, setDate] = useState(todayStr());
  const row = s.attendance.find((a) => a.date === date) || { date, morning: 0, afternoon: 0, evening: 0 };
  const st = deriveStats(s);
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
  const meta = {
    morning: { icon: Sunrise, grad: 'linear-gradient(140deg,#fbbf24,#d97706)', hint: 'Early risers' },
    afternoon: { icon: Sun, grad: 'linear-gradient(140deg,#f59e0b,#b45309)', hint: 'Midday focus' },
    evening: { icon: Moon, grad: 'linear-gradient(140deg,#2c5f4d,#06231a)', hint: 'Night owls' },
  } as const;
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageTitle eyebrow="Who showed up" title="Attendance" sub="Present count for each shift"
        action={(
          <div>
            <label className="label" htmlFor="att-date">Date</label>
            <input id="att-date" type="date" className="input !w-auto" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        )} />
      <div className="stagger grid sm:grid-cols-3 gap-3.5 sm:gap-4 scene">
        {(['morning', 'afternoon', 'evening'] as Shift[]).map((sh, i) => {
          const M = meta[sh];
          const pctOf = Math.min(100, (row[sh] / Math.max(1, st.totalStudents)) * 100);
          return (
            <div key={sh} className="card tilt rise p-5 sm:p-6 text-center overflow-hidden" style={{ animationDelay: `${i * 80}ms` }}>
              <div className="icon-badge w-14 h-14 !rounded-[20px] mx-auto floaty" style={{ background: M.grad, animationDelay: `${i * 0.7}s` }}>
                <M.icon className="w-7 h-7" />
              </div>
              <div className="font-display font-bold text-xl capitalize text-pine-900 mt-3">{sh}</div>
              <div className="text-xs text-slate-500">{M.hint}</div>
              <div className="flex items-center justify-center gap-3 mt-4">
                <button aria-label={`One less in ${sh}`} onClick={() => set(sh, row[sh] - 1)}
                  className="btn-ghost !p-0 w-12 h-12 !min-h-[48px] !rounded-full"><Minus className="w-5 h-5" /></button>
                <input aria-label={`${sh} present count`}
                  className="input !w-[86px] !min-h-[56px] text-center font-display font-bold !text-[26px] !rounded-2xl" inputMode="numeric"
                  value={row[sh]} onChange={(e) => set(sh, Number(e.target.value.replace(/\D/g, '')) || 0)} />
                <button aria-label={`One more in ${sh}`} onClick={() => set(sh, row[sh] + 1)}
                  className="btn-primary !p-0 w-12 h-12 !min-h-[48px] !rounded-full"><Plus className="w-5 h-5" /></button>
              </div>
              <div className="text-xs font-semibold text-slate-600 mt-3">present{st.totalStudents ? ` of ${st.totalStudents} students` : ''}</div>
              <div className="h-2.5 rounded-full bg-pine-50 border border-pine-800/5 overflow-hidden mt-2 shadow-inner">
                <div className="h-full rounded-full bar-shimmer" style={{ width: `${pctOf}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="card p-4 sm:p-6 min-w-0 rise">
        <CardHead icon={BarChart3} title="Last 7 days" sub="Total present across all shifts" />
        <Bars data={last7} money={false} />
      </div>
    </div>
  );
}

/* ---------------- deepuu chat ---------------- */
type DeepuuMood = 'idle' | 'thinking' | 'happy' | 'wave';
const DEEPUU_TAP_LINES = ['Hehe!', 'Hi hi!', 'You found me!', 'Let us study!'];

/**
 * deepuu — original animated character: warm gradient orb, leaf sprout,
 * open book. Idle float + blink + sparkles; thinking (eyes up, thought
 * dots, tilt); happy bounce with heart/sparkle burst; wave; tap to jump.
 * Pure CSS/SVG; reduced-motion is handled globally in index.css.
 */
function DeepuuAvatar({ size = 40, bob = false, mood = 'idle', interactive = false, subtle = false }: {
  size?: number; bob?: boolean; mood?: DeepuuMood; interactive?: boolean; subtle?: boolean;
}) {
  const gid = useMemo(() => `deepuu-${Math.random().toString(36).slice(2, 8)}`, []);
  const [taps, setTaps] = useState(0);
  const [reacting, setReacting] = useState(false);
  const reactTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(reactTimer.current), []);
  const effectiveMood: DeepuuMood = reacting ? 'happy' : mood;
  const wrapClass = reacting
    ? 'avatar-jump'
    : effectiveMood === 'thinking'
      ? 'avatar-think'
      : effectiveMood === 'happy'
        ? 'avatar-happy'
        : bob && !subtle
          ? 'avatar-bob'
          : '';
  function tap() {
    setTaps((n) => n + 1);
    setReacting(true);
    window.clearTimeout(reactTimer.current);
    reactTimer.current = window.setTimeout(() => setReacting(false), 1100);
  }
  const heart = (x: number, y: number, scale: number, delay: string, fill: string) => (
    <g key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${scale})`}>
      <path className="heart-burst" style={{ animationDelay: delay }}
        d="M0 3 C -6 -4 -14 1 -7 8 L0 14 L7 8 C 14 1 6 -4 0 3 Z" fill={fill} />
    </g>
  );
  const art = (
    <span className={`relative block ${wrapClass}`} style={{ width: size, height: size }}>
      <svg viewBox="-12 -22 124 132" className="w-full h-full overflow-visible"
        style={{ filter: 'drop-shadow(0 8px 16px rgba(11,61,46,.35))' }} aria-hidden>
        <defs>
          <radialGradient id={`${gid}-face`} cx="35%" cy="28%" r="85%">
            <stop offset="0%" stopColor="#ffe9c4" />
            <stop offset="45%" stopColor="#fbbf24" />
            <stop offset="78%" stopColor="#e07856" />
            <stop offset="100%" stopColor="#c2410c" />
          </radialGradient>
          <linearGradient id={`${gid}-book`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#14a37c" />
            <stop offset="100%" stopColor="#0b3d2e" />
          </linearGradient>
        </defs>
        {/* thought dots while thinking */}
        {effectiveMood === 'thinking' && (
          <g fill="#fdf3e0">
            <circle className="thought-dot" cx="78" cy="-2" r="3.4" />
            <circle className="thought-dot" style={{ animationDelay: '.25s' }} cx="88" cy="-10" r="4.6" />
            <circle className="thought-dot" style={{ animationDelay: '.5s' }} cx="99" cy="-19" r="6" />
          </g>
        )}
        {/* arms (behind body) */}
        <path d="M14 62 Q 2 58 0 46" fill="none" stroke="#c2410c" strokeWidth="6" strokeLinecap="round" />
        <g className={effectiveMood === 'wave' || reacting ? 'avatar-arm-wave' : undefined}
          style={{ transformOrigin: '86px 62px' }}>
          <path d="M86 62 Q 99 56 101 42" fill="none" stroke="#c2410c" strokeWidth="6" strokeLinecap="round" />
          <circle cx="101" cy="40" r="4.6" fill="#e07856" />
        </g>
        <circle cx="50" cy="46" r="40" fill={`url(#${gid}-face)`} />
        <ellipse cx="36" cy="30" rx="15" ry="9" fill="#fff" opacity=".38" transform="rotate(-24 36 30)" />
        {/* leaf sprout */}
        <g className={subtle ? undefined : 'sprout-wiggle'} style={{ transformOrigin: '50px 10px' }}>
          <path d="M50 8 C 44 0, 34 0, 30 3 C 35 10, 44 12, 50 8 Z" fill="#14a37c" />
          <path d="M52 8 C 56 -1, 66 -2, 70 1 C 66 9, 57 12, 52 8 Z" fill="#0e7a5f" />
        </g>
        {/* eyes by mood */}
        {effectiveMood === 'happy' ? (
          <g fill="none" stroke="#26201c" strokeWidth="3.6" strokeLinecap="round">
            <path d="M29 46 Q 36 38 43 46" />
            <path d="M57 46 Q 64 38 71 46" />
          </g>
        ) : (
          <g className={effectiveMood === 'thinking' ? 'avatar-eyes-think' : undefined}>
            <g className="avatar-eye">
              <circle cx="36" cy="44" r="5.2" fill="#26201c" />
              <circle cx="37.8" cy="42.2" r="1.7" fill="#fff" />
            </g>
            <g className="avatar-eye">
              <circle cx="64" cy="44" r="5.2" fill="#26201c" />
              <circle cx="65.8" cy="42.2" r="1.7" fill="#fff" />
            </g>
          </g>
        )}
        {effectiveMood === 'thinking' && (
          <g fill="none" stroke="#7c2d12" strokeWidth="2.6" strokeLinecap="round">
            <path d="M30 34 Q 36 31 42 34" />
            <path d="M58 34 Q 64 31 70 34" />
          </g>
        )}
        {/* blush + mouth by mood */}
        <ellipse cx="27" cy="57" rx="6" ry="3.6" fill="#f472b6" opacity={effectiveMood === 'happy' ? '.85' : '.55'} />
        <ellipse cx="73" cy="57" rx="6" ry="3.6" fill="#f472b6" opacity={effectiveMood === 'happy' ? '.85' : '.55'} />
        {effectiveMood === 'happy' ? (
          <g>
            <path d="M40 54 Q 50 68 60 54 Q 50 59 40 54 Z" fill="#7c2d12" />
            <path d="M45 60 Q 50 64 55 60 Q 50 62 45 60 Z" fill="#f472b6" />
          </g>
        ) : effectiveMood === 'thinking' ? (
          <circle cx="50" cy="59" r="3" fill="none" stroke="#7c2d12" strokeWidth="2.6" />
        ) : (
          <path d="M41 56 Q 50 64 59 56" fill="none" stroke="#7c2d12" strokeWidth="3.4" strokeLinecap="round" />
        )}
        {/* open book */}
        <g className={subtle ? undefined : 'avatar-book'}>
          <path d="M22 78 Q 36 70 50 78 Q 64 70 78 78 L 78 92 Q 64 84 50 92 Q 36 84 22 92 Z" fill={`url(#${gid}-book)`} />
          <path d="M50 78 L 50 92" stroke="#fdf3e0" strokeWidth="2.4" />
          <path d="M28 81 Q 38 76 45 80 M55 80 Q 62 76 72 81" fill="none" stroke="#fdf3e0" strokeWidth="2" strokeLinecap="round" opacity=".85" />
        </g>
        {/* sparkles */}
        {!subtle && (
          <>
            <path className="sparkle-pop" d="M86 22 l1.8 4.6 4.6 1.8 -4.6 1.8 L86 35 l-1.8 -4.6 -4.6 -1.8 4.6 -1.8 Z" fill="#f59e0b" />
            <path className="sparkle-pop" style={{ animationDelay: '1.2s' }} d="M13 34 l1.3 3.3 3.3 1.3 -3.3 1.3 L13 43 l-1.3 -3.3 -3.3 -1.3 3.3 -1.3 Z" fill="#14a37c" />
          </>
        )}
        {/* heart burst on happy / tap */}
        {(effectiveMood === 'happy') && (
          <g>
            {heart(8, 8, 0.8, '0s', '#f472b6')}
            {heart(88, 2, 0.65, '.12s', '#fb7185')}
            {heart(96, 30, 0.5, '.24s', '#f59e0b')}
            {heart(-2, 34, 0.5, '.18s', '#14a37c')}
          </g>
        )}
      </svg>
      {reacting && (
        <span className="avatar-speech" role="status">
          {DEEPUU_TAP_LINES[(taps - 1 + DEEPUU_TAP_LINES.length) % DEEPUU_TAP_LINES.length]}
        </span>
      )}
    </span>
  );
  if (!interactive) {
    return <div className="shrink-0" style={{ width: size, height: size }} aria-hidden>{art}</div>;
  }
  return (
    <button type="button" onClick={tap} aria-label="Tap deepuu"
      className="shrink-0 rounded-full cursor-pointer transition-transform active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-400"
      style={{ width: size, height: size }}>
      {art}
    </button>
  );
}

/** Empty-state illustration: little hall of desks under a warm lamp. */
function ChatIllustration() {
  return (
    <svg viewBox="0 0 320 170" className="w-full max-w-[140px] lg:max-w-[330px] mx-auto" aria-hidden>
      <defs>
        <linearGradient id="chat-illu-floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#e7f4ee" /><stop offset="100%" stopColor="#cfe7da" />
        </linearGradient>
        <radialGradient id="chat-illu-lamp" cx="50%" cy="40%" r="60%">
          <stop offset="0%" stopColor="#fde68a" /><stop offset="100%" stopColor="#f59e0b" />
        </radialGradient>
      </defs>
      <ellipse cx="160" cy="148" rx="128" ry="16" fill="url(#chat-illu-floor)" />
      <circle cx="160" cy="52" r="46" fill="#f59e0b" opacity=".14" className="sparkle-pop" />
      <path d="M160 8 v18" stroke="#0b3d2e" strokeWidth="3" strokeLinecap="round" />
      <path d="M136 46 L160 24 L184 46 Z" fill="#0b3d2e" />
      <circle cx="160" cy="50" r="9" fill="url(#chat-illu-lamp)" />
      {/* board */}
      <rect x="118" y="66" width="84" height="34" rx="7" fill="#0b3d2e" />
      <path d="M130 78 h44 M130 88 h30" stroke="#bfe6d4" strokeWidth="3.4" strokeLinecap="round" opacity=".85" />
      {/* desks */}
      {[52, 112, 172, 232].map((x, i) => (
        <g key={x}>
          <rect x={x} y={118 + (i % 2) * 8} width="40" height="9" rx="4" fill={i % 2 ? '#d97706' : '#0e7a5f'} />
          <rect x={x + 5} y={127 + (i % 2) * 8} width="5" height="15" rx="2" fill="#8a6a4a" />
          <rect x={x + 30} y={127 + (i % 2) * 8} width="5" height="15" rx="2" fill="#8a6a4a" />
          <rect x={x + 11} y={108 + (i % 2) * 8} width="18" height="12" rx="2.5" fill="#fffdf8" stroke="#d9c9a8" transform={`rotate(${i % 2 ? 5 : -5} ${x + 20} ${114 + (i % 2) * 8})`} />
        </g>
      ))}
      {/* floating books */}
      <g className="floaty">
        <rect x="34" y="52" width="26" height="34" rx="4" fill="#e07856" transform="rotate(-12 47 69)" />
        <rect x="40" y="58" width="14" height="3" rx="1.5" fill="#fff" opacity=".8" transform="rotate(-12 47 69)" />
      </g>
      <g className="floaty-slow">
        <rect x="262" y="46" width="26" height="34" rx="4" fill="#14a37c" transform="rotate(11 275 63)" />
        <rect x="268" y="52" width="14" height="3" rx="1.5" fill="#fff" opacity=".8" transform="rotate(11 275 63)" />
      </g>
      <path className="sparkle-pop" d="M96 34 l1.8 4.6 4.6 1.8 -4.6 1.8 L96 47 l-1.8 -4.6 -4.6 -1.8 4.6 -1.8 Z" fill="#f59e0b" />
      <path className="sparkle-pop" style={{ animationDelay: '.9s' }} d="M228 26 l1.5 3.8 3.8 1.5 -3.8 1.5 L228 37 l-1.5 -3.8 -3.8 -1.5 3.8 -1.5 Z" fill="#14a37c" />
    </svg>
  );
}

function Chat({ s }: { s: HallState }) {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [waving, setWaving] = useState(true);
  const [celebrating, setCelebrating] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaving(false), 2200);
    return () => clearTimeout(t);
  }, []);
  const [attachment, setAttachment] = useState<PreparedAttachment | null>(null);
  const [reading, setReading] = useState(false);
  const [drag, setDrag] = useState(false);
  const [importOffer, setImportOffer] = useState<{ plan: ImportPlan; fileName: string } | null>(null);
  const [preview, setPreview] = useState<{ plan: ImportPlan; fileName: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  // Daily fresh start even if the app stays open past IST midnight.
  useEffect(() => {
    const t = window.setInterval(() => { pruneChatForNewDay(); }, 30000);
    return () => window.clearInterval(t);
  }, []);
  const endRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const st = deriveStats(s);
  // Keep the latest message fully visible without manual scrolling: scroll to
  // the very bottom, unless the newest message is taller than the viewport —
  // then show its start so it can be read top-down.
  const scrollToLatest = (behavior: ScrollBehavior = 'auto') => {
    const el = messagesRef.current;
    if (!el) return;
    const last = el.querySelector<HTMLElement>('[data-chat-last="true"]');
    if (last && !busy && !importOffer && last.offsetHeight > el.clientHeight - 16) {
      const top = el.scrollTop + (last.getBoundingClientRect().top - el.getBoundingClientRect().top) - 10;
      el.scrollTo({ top: Math.max(0, top), behavior });
    } else {
      el.scrollTo({ top: el.scrollHeight, behavior });
    }
  };
  // On open: one instant jump to the latest message.
  useEffect(() => {
    const raf = requestAnimationFrame(() => scrollToLatest('auto'));
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // On send / typing / reply: ONE smooth scroll per change. The typing
  // bubble occupies the reply's place in flow, so when the reply swaps
  // in, previous bubbles do not re-layout and no settle re-pins are
  // needed (those repeated jumps were the visible layout shift).
  const nearBottomRef = useRef(true);
  const pinTimerRef = useRef<number | undefined>(undefined);
  const scrollLatestRef = useRef(scrollToLatest);
  useEffect(() => { scrollLatestRef.current = scrollToLatest; });
  const firstChatRender = useRef(true);
  useEffect(() => {
    if (firstChatRender.current) { firstChatRender.current = false; return; }
    nearBottomRef.current = true;
    const raf = requestAnimationFrame(() => scrollToLatest('smooth'));
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.chat.length, busy, importOffer]);

  // Keyboard open/close resizes the messages area (nav + header hide and
  // return, dvh changes). The browser keeps scrollTop, so after closing
  // the keyboard the last message ends up cut off below the composer and
  // needs a manual scroll. Pin it back — but ONLY if the user was already
  // near the bottom; never yank someone reading history. Listeners are
  // for scroll pinning only: no height hacks, no transforms.
  const pinLatestAfterSettle = (behavior: ScrollBehavior = 'auto') => {
    if (!nearBottomRef.current) return;
    window.clearTimeout(pinTimerRef.current);
    pinTimerRef.current = window.setTimeout(() => {
      if (nearBottomRef.current) scrollLatestRef.current(behavior);
    }, 350);
  };
  useEffect(() => {
    const el = messagesRef.current;
    if (!el) return;
    let lastHeight = el.clientHeight;
    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          const h = el.clientHeight;
          if (h !== lastHeight) { lastHeight = h; pinLatestAfterSettle(); }
        })
      : null;
    ro?.observe(el);
    const vv = window.visualViewport;
    const onVvResize = () => pinLatestAfterSettle();
    vv?.addEventListener('resize', onVvResize);
    return () => {
      ro?.disconnect();
      vv?.removeEventListener('resize', onVvResize);
      window.clearTimeout(pinTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onFile(f: File) {
    setReading(true);
    try {
      const prepared = await prepareAttachment(f);
      setAttachment(prepared);
      toast(prepared.kind === 'image' ? 'Picture attached — ask me anything about it' : `Attached ${prepared.name}`);
    } catch (e: any) {
      toast(e?.message || 'Could not read that file');
    } finally { setReading(false); }
  }

  async function send(text?: string) {
    const att = text === undefined ? attachment : null;
    const msg = (text ?? input).trim();
    if ((!msg && !att) || busy) return;
    setInput(''); if (editorRef.current) editorRef.current.textContent = ''; setAttachment(null); setBusy(true);
    const displayText = msg || (att?.kind === 'image' ? 'Please read this picture' : `Please read ${att?.name}`);
    update((d) => {
      d.chat.push({
        id: uid('m'), role: 'user', text: displayText, at: new Date().toISOString(),
        ...(att ? {
          attachment: {
            name: att.name, kind: att.kind,
            ...(att.image ? { thumb: att.image.thumb } : {}),
            ...(att.data ? { summary: att.data.summary } : {}),
          },
        } : {}),
      });
      d.chat = d.chat.slice(-120);
    });
    try {
      const r = await chat(msg, att ? {
        fileName: att.name,
        ...(att.image ? { image: { base64: att.image.base64, mime: att.image.mime } } : {}),
        ...(att.data ? { dataContext: att.data.context } : {}),
      } : undefined);
      update((d) => { d.chat.push({ id: uid('m'), role: 'bot', text: r.reply, at: new Date().toISOString() }); d.chat = d.chat.slice(-120); });
      setCelebrating(true);
      setTimeout(() => setCelebrating(false), 2000);
      if (att?.data?.plan) setImportOffer({ plan: att.data.plan, fileName: att.name });
    } finally { setBusy(false); }
  }

  const chips: { label: string; icon: any }[] = [
    { label: 'How many students are there?', icon: Users },
    { label: 'How many Non-AC seats?', icon: Armchair },
    { label: 'How much fee was collected today?', icon: IndianRupee },
    { label: 'Who has pending fees?', icon: Clock },
    { label: 'Send the report', icon: ClipboardList },
    { label: 'Draft a notice for tomorrow morning shift about maintaining silence', icon: Megaphone },
  ];
  return (
    <div className="chat-shell flex flex-col min-h-0"
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) void onFile(f); }}>
      {/* deepuu animation hero: desktop only — on mobile it eats the
          messages space, so it is removed entirely below lg */}
      <div className="chat-hero hero-grad hero-rose hero-anim rounded-[26px] px-5 py-4 text-white hidden lg:flex items-center gap-3 depth mb-3 relative overflow-hidden shrink-0">
        <div className="orb orb-drift w-36 h-36 -right-8 -top-16 bg-gold-400/35" />
        <div className="orb orb-drift-slow w-28 h-28 right-32 -bottom-16 bg-violet-400/30" />
        <div className="relative shrink-0">
          <DeepuuAvatar size={34} bob interactive
            mood={busy ? 'thinking' : celebrating ? 'happy' : waving ? 'wave' : 'idle'} />
        </div>
        <div className="relative flex-1 min-w-0">
          <div className="font-display font-bold text-[16px] sm:text-[22px] leading-none">deepuu</div>
          <div className="text-[11px] sm:text-xs text-emerald-100 flex items-center gap-1.5 mt-0.5 sm:mt-1 leading-snug">
            <span className="w-2 h-2 rounded-full bg-emerald-300 online-dot shrink-0 mt-1 sm:mt-0" />
            <span>{busy ? 'Thinking…' : celebrating ? 'Done! Anything else?' : 'Online · reads pictures & files'}</span>
          </div>
        </div>
        <span className="relative hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-full bg-white/10 border border-white/20">
          <Users className="w-3.5 h-3.5 text-gold-300" /> {st.totalStudents} students · {st.empty} empty
        </span>
      </div>
      {/* ONE chat card: messages + typing live in the same box — composer
          is the card footer below a divider, never a separate floating box */}
      <div className={`chat-card chat-bg flex flex-col flex-1 min-h-0 overflow-hidden rounded-[20px] lg:rounded-[26px] border border-white/70 shadow-soft transition-shadow ${drag ? 'ring-2 ring-gold-400 ring-inset' : ''}`}>
      <div ref={messagesRef} className="chat-messages relative flex-1 overflow-y-auto overscroll-contain space-y-2 lg:space-y-3.5 pb-3 min-h-0 px-2 lg:px-4 pt-3 scroll-pt-3 scroll-pb-3"
        onScroll={(e) => {
          const el = e.currentTarget;
          nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 120;
        }}>
        {s.chat.length === 0 && (
          <div className="card p-4 sm:p-6 rise max-w-xl mx-auto text-center overflow-hidden relative">
            <div className="orb orb-drift w-32 h-32 -right-10 -top-14 bg-gold-400/25" />
            <div className="relative">
              <div className="flex justify-center -mb-2">
                <DeepuuAvatar size={84} bob interactive mood="wave" />
              </div>
              <div className="font-display font-bold text-lg sm:text-xl text-pine-900">
                Hey{s.userName ? ` ${s.userName}` : ''}, I am deepuu
              </div>
              <p className="text-xs text-slate-500 mt-0.5">Tap me — I like it.</p>
              <ChatIllustration />
              <p className="text-[13px] sm:text-sm text-slate-700 leading-relaxed mt-2">
                Ask me about students, fees or attendance — or tell me an admission, fee, repair, waitlist
                or expense and I will record it for you. I can draft notices too.
              </p>
              <p className="text-[13px] sm:text-sm text-slate-700 leading-relaxed mt-2">
                You can also <b>attach a picture or file</b> with the paperclip below — a fee receipt,
                seating photo, Excel sheet or list — and I will read it for you.
              </p>
            </div>
          </div>
        )}
        {s.chat.map((m, i) => (
          <div key={m.id} data-chat-last={i === s.chat.length - 1 ? 'true' : undefined}
            className={`flex items-end gap-1.5 sm:gap-2 ${m.role === 'user' ? 'justify-end msg-in-r' : 'justify-start msg-in-l'}`}>
            {m.role === 'bot' && <span className="shrink-0 self-end"><DeepuuAvatar size={26} subtle /></span>}
            <div className={`max-w-[78%] lg:max-w-[68%] min-w-0 px-2.5 py-1.5 lg:px-4 lg:py-3 text-[14px] lg:text-[15px] whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-[1.4] lg:leading-relaxed ${
              m.role === 'user'
                ? 'text-white rounded-[22px] rounded-br-md depth'
                : 'glass-layer rounded-[22px] rounded-bl-md text-slate-800'}`}
              style={m.role === 'user' ? { background: 'linear-gradient(140deg,#12936f,#0b3d2e)' } : undefined}>
              {m.attachment?.thumb && (
                <img src={m.attachment.thumb} alt={m.attachment.name}
                  className="rounded-2xl mb-2 max-h-52 w-auto border border-white/30 shadow-soft" />
              )}
              {m.attachment && !m.attachment.thumb && (
                <div className={`flex items-center gap-2.5 rounded-2xl px-3 py-2.5 mb-2 ${m.role === 'user' ? 'bg-white/15' : 'bg-pine-50'}`}>
                  <FileSpreadsheet className="w-5 h-5 shrink-0 text-gold-300" />
                  <span className="min-w-0">
                    <span className="block font-bold truncate">{m.attachment.name}</span>
                    {m.attachment.summary && <span className="block text-[11px] opacity-85">{m.attachment.summary}</span>}
                  </span>
                </div>
              )}
              {stripChatMarkdown(m.text)}
              <div className={`text-[9.5px] leading-none mt-1 ${m.role === 'user' ? 'text-emerald-100/75 text-right' : 'text-slate-400'}`}>
                {formatChatTime(m.at)}
              </div>
              {m.role === 'bot' && m.text.length > 180 && (
                <button className="chip mt-1.5 !min-h-[28px] !py-1 !px-2.5 !text-[11px]" onClick={() => copyText(stripChatMarkdown(m.text))}>
                  <Copy className="w-3 h-3" /> Copy
                </button>
              )}
            </div>
            {m.role === 'user' && (
              <div className="avatar w-[26px] h-[26px] lg:w-[34px] lg:h-[34px] !rounded-full text-[11px] lg:text-[13px] shrink-0 self-end"
                style={{ background: avatarGrad(s.userName || 'You') }} aria-hidden>
                {(s.userName || 'Y').charAt(0).toUpperCase()}
              </div>
            )}
          </div>
        ))}
        {importOffer && (
          <div className="flex items-end gap-2 msg-in-l">
            <DeepuuAvatar size={38} mood="happy" />
            <div className="glass-layer rounded-[22px] rounded-bl-md px-3.5 py-3 sm:px-4 sm:py-3.5 max-w-[82%] sm:max-w-[68%] min-w-0 break-words">
              <div className="flex items-center gap-2 font-bold text-pine-900 text-sm">
                <FileSpreadsheet className="w-[18px] h-[18px] text-pine-600" />
                This looks like seating data
              </div>
              <p className="text-[13px] text-slate-700 mt-1">
                {importOffer.fileName} — {planSummary(importOffer.plan)}. Nothing changes until you review and confirm.
              </p>
              <div className="flex flex-wrap gap-2 mt-3">
                <button className="btn-primary btn-shine !min-h-[42px]" onClick={() => { setPreview(importOffer); setImportOffer(null); }}>
                  <Upload className="w-4 h-4" /> Import these seats
                </button>
                <button className="btn-ghost !min-h-[42px]" onClick={() => setImportOffer(null)}>Not now</button>
              </div>
            </div>
          </div>
        )}
        {busy && (
          <div className="flex items-end gap-1.5 sm:gap-2 msg-in-l" aria-label="deepuu is typing">
            <span className="shrink-0 self-end"><DeepuuAvatar size={26} subtle mood="thinking" /></span>
            <span className="glass-layer rounded-[22px] rounded-bl-md px-2.5 py-1.5 lg:px-4 lg:py-3 flex items-center gap-1.5"
              style={{ minHeight: 52, minWidth: 72 }}>
              <span className="typing-dot" /><span className="typing-dot" /><span className="typing-dot" />
            </span>
          </div>
        )}
        <div ref={endRef} />
      </div>
      {s.chat.length === 0 && (
      <div className="chat-chips flex gap-2 overflow-x-auto no-scrollbar py-1.5 sm:py-2 shrink-0 px-2 lg:px-4">
        {chips.map((c, i) => (
          <button key={c.label} className="chip chip-in !min-h-[34px] sm:!min-h-[40px] !text-xs sm:!text-[13px] shadow-soft shrink-0" style={{ animationDelay: `${i * 60}ms` }}
            onClick={() => send(c.label)}>
            <c.icon className="w-3.5 h-3.5 text-gold-600 shrink-0" /> {c.label}
          </button>
        ))}
      </div>
      )}
      {attachment && (
        <div className="attach-pop shrink-0 mx-2 lg:mx-4 mb-2 glass-layer rounded-[16px] p-2.5 flex items-center gap-3">
          {attachment.image ? (
            <img src={attachment.image.thumb} alt={attachment.name} className="w-14 h-14 rounded-2xl object-cover border border-pine-800/10" />
          ) : (
            <div className="icon-badge w-14 h-14 !rounded-2xl" style={{ background: 'linear-gradient(140deg,#14a37c,#0b3d2e)' }}>
              <FileSpreadsheet className="w-6 h-6" />
            </div>
          )}
          <div className="flex-1 min-w-0">
            <div className="font-bold text-sm text-pine-900 truncate flex items-center gap-1.5">
              {attachment.kind === 'image' ? <ImageIcon className="w-4 h-4 text-pine-600 shrink-0" /> : <FileText className="w-4 h-4 text-pine-600 shrink-0" />}
              {attachment.name}
            </div>
            <div className="text-xs text-slate-600">
              {attachment.kind === 'image'
                ? 'deepuu will read this picture'
                : attachment.data?.summary}
              {attachment.data?.plan ? ' · import preview will be offered' : ''}
            </div>
          </div>
          <button className="btn-ghost !min-h-[40px] !p-0 w-10 h-10 !rounded-full shrink-0" aria-label="Remove attachment"
            onClick={() => setAttachment(null)}>
            <X className="w-[18px] h-[18px]" />
          </button>
        </div>
      )}
      <div className="chat-composer flex items-center gap-2 sm:gap-2.5 shrink-0 border-t border-pine-900/10 bg-white/55 px-2 py-2 lg:px-4 lg:py-3">
        {s.chat.length > 0 && (
          <button type="button" aria-label="Clear chat" title="Clear chat"
            className="btn-ghost !rounded-full !p-0 w-[44px] h-[44px] sm:w-[54px] sm:h-[54px] !min-h-[44px] sm:!min-h-[54px] shrink-0 shadow-soft hover-lift"
            disabled={busy} onClick={() => setConfirmClear(true)}>
            <Trash2 className="w-5 h-5" />
          </button>
        )}
        <button type="button" aria-label="Attach a picture or file"
          className="btn-ghost !rounded-full !p-0 w-[44px] h-[44px] sm:w-[54px] sm:h-[54px] !min-h-[44px] sm:!min-h-[54px] shrink-0 shadow-soft hover-lift"
          disabled={busy || reading} onClick={() => fileRef.current?.click()}>
          <Paperclip className={`w-5 h-5 ${reading ? 'animate-pulse' : ''}`} />
        </button>
        {/* contenteditable, not <input>: WKWebView shows the green
            prev/next/done form-accessory bar above the keyboard for
            form fields, but not for contenteditable. */}
        <div ref={editorRef} contentEditable={!busy && !reading} suppressContentEditableWarning
          role="textbox" aria-multiline="true" aria-label="Message deepuu"
          data-placeholder={attachment ? 'Ask about this file… (or just send)' : 'Message deepuu…'}
          autoCapitalize="sentences" autoCorrect="on" spellCheck enterKeyHint="send"
          className="input chat-editor !rounded-[24px] !min-h-[44px] sm:!min-h-[54px] !px-4 sm:!px-5 shadow-soft min-w-0 flex-1 overflow-y-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere]"
          onInput={(e) => {
            const el = e.currentTarget;
            const text = el.innerText.replace(/\u00a0/g, ' ');
            if (!text.trim()) { el.innerHTML = ''; setInput(''); }
            else setInput(text);
          }}
          onPaste={(e) => {
            e.preventDefault();
            const text = e.clipboardData.getData('text/plain');
            document.execCommand('insertText', false, text);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault(); void send();
            }
          }}
          onFocus={() => pinLatestAfterSettle('smooth')}
          onBlur={() => pinLatestAfterSettle()} />
        <button type="button" onClick={() => void send()} className="btn-primary btn-shine !rounded-full !p-0 w-[44px] h-[44px] sm:w-[54px] sm:h-[54px] !min-h-[44px] sm:!min-h-[54px] shrink-0 shadow-orb"
          disabled={busy || reading || (!input.trim() && !attachment)} aria-label="Send message">
          <Send className="w-5 h-5" />
        </button>
      </div>
      </div>
      {/* hidden file picker lives OUTSIDE the chat card/composer container
          so iOS never treats typing as a multi-field form (accessory bar) */}
      <input ref={fileRef} type="file" className="hidden" aria-hidden tabIndex={-1}
        accept="image/*,.xlsx,.csv,.txt,.md,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/plain"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void onFile(f); }} />
      {preview && <ImportPreview plan={preview.plan} fileName={preview.fileName} onClose={() => setPreview(null)} />}
      {confirmClear && (
        <Sheet title="Clear chat?" sub="All messages will be removed on every device. Your name, memories, notices and reports are kept."
          onClose={() => setConfirmClear(false)}>
          <div className="flex gap-2.5">
            <button className="btn-ghost flex-1 !min-h-[50px]" onClick={() => setConfirmClear(false)}>Cancel</button>
            <button className="btn-primary flex-1 !min-h-[50px]" onClick={() => {
              clearChat(); setConfirmClear(false); toast('Chat cleared 🧹');
            }}>
              <Trash2 className="w-4 h-4" /> Clear chat
            </button>
          </div>
        </Sheet>
      )}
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
    <div className="space-y-4 sm:space-y-5">
      <PageTitle eyebrow="End of day" title="Reports" sub={`Your daily report is ready at ${s.settings.reportTime}`}
        action={(
          <div>
            <label className="label" htmlFor="report-date">Date</label>
            <input id="report-date" type="date" className="input !w-auto" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        )} />
      {due && date === todayStr() && (
        <div className="rounded-[26px] p-5 sm:p-6 text-white hero-grad hero-indigo hero-anim depth rise relative overflow-hidden">
          <div className="orb w-44 h-44 -right-10 -top-20 bg-gold-400/40 floaty-slow" />
          <div className="relative flex items-center gap-4">
            <div className="icon-badge w-12 h-12 !rounded-2xl shrink-0" style={{ background: 'linear-gradient(140deg,#fbbf24,#d97706)' }}>
              <AlarmClock className="w-6 h-6" />
            </div>
            <div>
              <div className="font-display font-bold text-xl">It is time for today's report</div>
              <p className="text-sm text-emerald-50/90">The report below is ready. Send it on WhatsApp or copy it — it will be marked as sent.</p>
            </div>
          </div>
        </div>
      )}
      <div className="card rise overflow-hidden">
        <div className="gold-line" />
        <div className="p-5 sm:p-7">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-3">
              <LogoMark size={40} />
              <div>
                <div className="font-display font-bold text-lg leading-tight text-pine-900">Daily report</div>
                <div className="text-xs text-slate-600">{new Date(date + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
              </div>
            </div>
            {saved?.sentAt && (
              <span className="pill pill-green"><Check className="w-3 h-3" /> Sent {new Date(saved.sentAt).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' })}</span>
            )}
          </div>
          <pre className="whitespace-pre-wrap text-sm leading-[1.75] font-sans text-slate-800 rounded-2xl bg-cream/80 border border-pine-800/10 p-4 sm:p-5">{report}</pre>
          <div className="flex flex-wrap gap-2.5 mt-5">
            <a className="btn-wa !min-h-[50px] !px-5" target="_blank" rel="noreferrer"
              href={waLink(undefined, report)} onClick={() => { markReportSent(report); toast('Report marked as sent'); }}>
              <MessageCircle className="w-[18px] h-[18px]" /> Send on WhatsApp
            </a>
            <button className="btn-ghost !min-h-[50px]" onClick={() => { copyText(report); markReportSent(report); }}>
              <Copy className="w-4 h-4" /> Copy
            </button>
            <button className="btn-ghost !min-h-[50px]" onClick={() => download(`radha-report-${date}.txt`, report)}>
              <Download className="w-4 h-4" /> Download
            </button>
          </div>
        </div>
      </div>
      <div className="stagger grid lg:grid-cols-2 gap-4 sm:gap-5">
        <div className="card p-4 sm:p-6 min-w-0 rise">
          <CardHead icon={History} title="Report history" sub="Every day, on record" />
          {s.reports.length === 0
            ? <p className="text-sm text-slate-600">No reports yet. The first report will be ready at {s.settings.reportTime}.</p>
            : (
              <div className="relative pl-5">
                <div className="absolute left-[5px] top-2 bottom-2 w-px bg-gradient-to-b from-gold-400 via-pine-200 to-transparent" />
                {s.reports.map((r) => (
                  <div key={r.id} className="relative flex items-center gap-3 py-2.5">
                    <span className="absolute -left-5 top-1/2 -translate-y-1/2 w-[11px] h-[11px] rounded-full border-2 border-white shadow"
                      style={{ background: r.sentAt ? 'linear-gradient(140deg,#14a37c,#0b3d2e)' : 'linear-gradient(140deg,#fbbf24,#d97706)' }} />
                    <span className="flex-1 text-sm font-semibold">{r.date}</span>
                    <span className={`pill ${r.sentAt ? 'pill-green' : 'pill-amber'}`}>{r.sentAt ? 'SENT' : 'NOT SENT'}</span>
                    <button className="chip !min-h-[36px]" onClick={() => copyText(r.body)}><Copy className="w-3.5 h-3.5" /> Copy</button>
                  </div>
                ))}
              </div>
            )}
        </div>
        <div className="card p-4 sm:p-6 min-w-0 rise" style={{ animationDelay: '80ms' }}>
          <CardHead icon={Megaphone} title="Saved notices" sub="Drafted with deepuu, ready to share" />
          {s.notices.length === 0
            ? <p className="text-sm text-slate-600">No notices yet — ask deepuu to draft a notice for your students.</p>
            : s.notices.map((n) => (
              <div key={n.id} className="py-3 border-b border-pine-800/5 last:border-0">
                <div className="flex justify-between gap-3">
                  <b className="text-sm text-pine-950">{n.topic}</b>
                  <span className="text-xs text-slate-500 shrink-0">{n.date}{n.shift ? ` · ${n.shift}` : ''}</span>
                </div>
                <p className="text-[13px] text-slate-600 leading-relaxed mt-1 line-clamp-2">{n.body}</p>
                <div className="flex gap-2 mt-2.5">
                  <button className="chip !min-h-[36px]" onClick={() => copyText(n.body)}><Copy className="w-3.5 h-3.5" /> Copy</button>
                  <a className="chip !min-h-[36px]" target="_blank" rel="noreferrer" href={waLink(undefined, n.body)}>
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                  </a>
                </div>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}

/* ---------------- Repairs ---------------- */
function Repairs({ s }: { s: HallState }) {
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [location, setLocation] = useState('Study Hall');
  const open = s.repairs.filter((r) => r.status === 'OPEN').length;
  function add() {
    if (!title.trim() && !detail.trim()) { toast('Enter the repair detail'); return; }
    update((d) => {
      d.repairs.unshift({ id: uid('repair'), title: title.trim() || 'Repair', detail: detail.trim(), location, status: 'OPEN', createdAt: new Date().toISOString() });
      logActivity(d, `Repair logged: ${title.trim() || detail.trim()}`);
    });
    setTitle(''); setDetail(''); toast('Repair logged');
  }
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageTitle eyebrow="Keep the hall perfect" title="Repairs"
        sub={open ? `${open} open repair${open === 1 ? '' : 's'} to take care of` : 'Everything is working beautifully'} />
      <div className="card p-4 sm:p-6 min-w-0 rise">
        <CardHead icon={Wrench} title="Log a repair" sub="Or just tell deepuu, for example: “AC repair needed”." />
        <div className="grid sm:grid-cols-3 gap-3 items-end">
          <div>
            <label className="label" htmlFor="rep-item">Item</label>
            <input id="rep-item" className="input" placeholder="AC, lights, fan…" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="rep-loc">Location / seat</label>
            <input id="rep-loc" className="input" placeholder="Where is it?" value={location} onChange={(e) => setLocation(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="rep-detail">Problem detail</label>
            <input id="rep-detail" className="input" placeholder="What is wrong?" value={detail} onChange={(e) => setDetail(e.target.value)} />
          </div>
        </div>
        <button className="btn-primary mt-4" onClick={add}><Plus className="w-4 h-4" /> Log repair</button>
      </div>
      {s.repairs.length === 0 ? (
        <div className="card">
          <Empty icon={Wrench} title="No repairs yet"
            text="When something needs fixing, log it here or tell deepuu — it will stay on this list until you resolve it." />
        </div>
      ) : (
        <div className="stagger grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5 scene">
          {s.repairs.map((r, i) => (
            <div key={r.id} className={`card tilt rise p-5 overflow-hidden ${r.status === 'RESOLVED' ? 'opacity-65' : ''}`}
              style={{ animationDelay: `${Math.min(i, 9) * 55}ms` }}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="icon-badge w-11 h-11"
                    style={{ background: r.status === 'OPEN' ? 'linear-gradient(140deg,#f59e0b,#b45309)' : 'linear-gradient(140deg,#14a37c,#0b3d2e)' }}>
                    <Wrench className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-pine-950 truncate">{r.title}</div>
                    <div className="text-xs text-slate-600">{r.location}</div>
                  </div>
                </div>
                <span className={`pill ${r.status === 'OPEN' ? 'pill-rose' : 'pill-green'}`}>{r.status}</span>
              </div>
              {r.detail && <p className="text-sm text-slate-700 leading-relaxed mt-3">{r.detail}</p>}
              <p className="text-[11px] text-slate-500 mt-2 flex items-center gap-1.5">
                <Clock className="w-3 h-3" />
                {new Date(r.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
              </p>
              <div className="flex gap-2 mt-4">
                {r.status === 'OPEN' && (
                  <button className="btn-primary !min-h-[40px] !py-2 flex-1" onClick={() => update((d) => {
                    const t = d.repairs.find((x) => x.id === r.id)!;
                    t.status = 'RESOLVED'; t.resolvedAt = new Date().toISOString();
                    logActivity(d, `Repair resolved: ${r.title}`);
                  })}><Check className="w-4 h-4" /> Resolve</button>
                )}
                <button className="btn-ghost !min-h-[40px] !py-2 !text-rose-700 !border-rose-200 hover:!bg-rose-50"
                  onClick={() => update((d) => { d.repairs = d.repairs.filter((x) => x.id !== r.id); })}>
                  <Trash2 className="w-4 h-4" /> Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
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
  const net = useCountUp(st.monthNet, 900);
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageTitle eyebrow="Queue & costs" title="Waitlist & Expenses"
        sub={`${st.waitlistCount} waiting · this month net ${inr(st.monthNet)}`} />
      {/* P&L hero */}
      <div className="hero-grad hero-violet hero-anim rounded-[28px] p-5 sm:p-7 text-white relative overflow-hidden depth rise">
        <div className="orb w-52 h-52 -right-12 -top-20 bg-gold-400/35 floaty-slow" />
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-[0.22em] text-gold-300 flex items-center gap-2">
              <Wallet className="w-3.5 h-3.5" /> This month · profit &amp; loss
            </div>
            <div className="font-display text-[34px] sm:text-[56px] break-words leading-none font-bold mt-2">{inr(net)}</div>
            <div className="text-sm text-emerald-50/90 mt-2">
              Collected {inr(st.monthFees)} − Expenses {inr(st.monthExpenses)}
            </div>
          </div>
          <div className="flex gap-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-full bg-white/10 border border-white/20">
              <IndianRupee className="w-3.5 h-3.5 text-gold-300" /> In · {inr(st.monthFees)}
            </span>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-full bg-white/10 border border-white/20">
              <Receipt className="w-3.5 h-3.5 text-gold-300" /> Out · {inr(st.monthExpenses)}
            </span>
          </div>
        </div>
      </div>
      <div className="grid lg:grid-cols-2 gap-4 sm:gap-5 items-start">
        <div className="card p-4 sm:p-6 min-w-0 rise">
          <CardHead icon={ListOrdered} title="Waitlist" sub="Next in line when a seat opens" />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="wl-name">Name</label>
              <input id="wl-name" className="input" placeholder="Student name" value={wlName} onChange={(e) => setWlName(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="wl-phone">Phone</label>
              <input id="wl-phone" className="input" placeholder="Mobile number" inputMode="tel" value={wlPhone} onChange={(e) => setWlPhone(e.target.value)} />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 mt-3.5">
            <div className="seg">
              {(['ANY', 'AC', 'NON_AC'] as const).map((z) => (
                <button key={z} className={wlZone === z ? 'on' : ''} onClick={() => setWlZone(z)}>
                  {z === 'ANY' ? 'Any hall' : z === 'NON_AC' ? 'Non-AC' : 'AC'}
                </button>
              ))}
            </div>
            <button className="btn-primary ml-auto" onClick={() => {
              if (!wlName.trim()) { toast('Enter a name'); return; }
              update((d) => { d.waitlist.push({ id: uid('wl'), name: wlName.trim(), phone: wlPhone || undefined, preferredZone: wlZone, preferredShift: 'full', createdAt: todayStr() }); logActivity(d, `Waitlist: ${wlName.trim()} added`); });
              setWlName(''); setWlPhone(''); toast('Added to the waitlist');
            }}><Plus className="w-4 h-4" /> Add</button>
          </div>
          <div className="mt-4">
            {s.waitlist.length === 0
              ? <p className="text-sm text-slate-600">The waitlist is empty. When the hall fills up, names queue here.</p>
              : s.waitlist.map((w, i) => (
                <div key={w.id} className="flex items-center gap-3 py-2.5 border-b border-pine-800/5 last:border-0">
                  <div className="avatar w-9 h-9 !rounded-full text-[13px]" style={{ background: avatarGrad(w.name) }}>{i + 1}</div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold truncate">{w.name}</div>
                    <div className="text-xs text-slate-500">
                      Prefers {w.preferredZone === 'NON_AC' ? 'Non-AC' : w.preferredZone === 'ANY' ? 'any hall' : 'AC'}
                      {w.phone ? ` · ${w.phone}` : ''}
                    </div>
                  </div>
                  {w.phone && (
                    <a className="chip !min-h-[36px]" target="_blank" rel="noreferrer"
                      href={waLink(w.phone, `Hello ${w.name}, a seat is now available at ${s.settings.hallName}. Please reply if you are interested.`)}>
                      <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                    </a>
                  )}
                  <button className="chip !min-h-[36px] !text-rose-700 !border-rose-200"
                    onClick={() => update((d) => { d.waitlist = d.waitlist.filter((x) => x.id !== w.id); })}>Remove</button>
                </div>
              ))}
          </div>
        </div>
        <div className="card p-4 sm:p-6 min-w-0 rise" style={{ animationDelay: '80ms' }}>
          <CardHead icon={Receipt} title="Expenses" sub={`This month so far: ${inr(st.monthExpenses)}`} />
          <div>
            <label className="label" htmlFor="exp-desc">Description</label>
            <input id="exp-desc" className="input" placeholder="Electricity bill, water cans…" value={expDesc} onChange={(e) => setExpDesc(e.target.value)} />
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-3 mt-3">
            <div>
              <label className="label" htmlFor="exp-cat">Category</label>
              <select id="exp-cat" className="input" value={expCat} onChange={(e) => setExpCat(e.target.value)}>
                {cats.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="exp-amt">Amount (₹)</label>
              <input id="exp-amt" className="input" placeholder="0" inputMode="numeric" value={expAmt}
                onChange={(e) => setExpAmt(e.target.value.replace(/\D/g, ''))} />
            </div>
          </div>
          <button className="btn-primary mt-4" onClick={() => {
            const amt = Number(expAmt); if (!amt) { toast('Enter an amount'); return; }
            update((d) => { d.expenses.unshift({ id: uid('exp'), date: todayStr(), category: expCat, description: expDesc, amount: amt, paidVia: 'Cash' }); logActivity(d, `Expense: ${expCat} ${inr(amt)}`); });
            setExpDesc(''); setExpAmt(''); toast('Expense recorded');
          }}><Plus className="w-4 h-4" /> Add expense</button>
          {byCat.length > 0 && (
            <div className="mt-5">
              <div className="label">This month by category</div>
              <Bars data={byCat} />
            </div>
          )}
          <div className="mt-3">
            {s.expenses.length === 0
              ? <p className="text-sm text-slate-600">No expenses yet.</p>
              : s.expenses.slice(0, 10).map((e) => (
                <div key={e.id} className="flex items-center gap-3 py-2.5 border-b border-pine-800/5 last:border-0 text-sm">
                  <div className="icon-badge w-8 h-8 !rounded-[10px]" style={{ background: 'linear-gradient(140deg,#f59e0b,#b45309)' }}>
                    <Coins className="w-4 h-4" />
                  </div>
                  <span className="flex-1 min-w-0 truncate font-medium">{e.category}
                    {e.description && <span className="text-slate-500 font-normal"> · {e.description}</span>}</span>
                  <span className="text-right shrink-0"><b className="text-pine-900">{inr(e.amount)}</b>
                    <span className="block text-[11px] text-slate-500">{e.date}</span></span>
                  <button aria-label="Delete expense" className="w-9 h-9 flex items-center justify-center rounded-xl text-rose-600 hover:bg-rose-50 shrink-0"
                    onClick={() => update((d) => { d.expenses = d.expenses.filter((x) => x.id !== e.id); })}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Studio ---------------- */
function Studio({ s, go }: { s: HallState; go: (t: Tab) => void }) {
  const [rule, setRule] = useState('');
  const [nameInput, setNameInput] = useState(s.userName || '');
  const examples = [
    '“Kavya joined seat AC-12, fee 1500” — admission',
    '“Kavya paid 1500 fee” — payment + PAID',
    '“Evening attendance 64” — attendance',
    '“Seat AC-12 light is flickering, log a repair”',
    '“Add Ravi to the waitlist, AC preferred”',
    '“Add electricity bill expense 4200”',
    '“Send the report” / “Draft a notice for tomorrow…”',
    '“Remember: …” — deepuu learns the rule',
  ];
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageTitle eyebrow="Teach your assistant" title="Studio" sub="Rules, your name, and everything deepuu remembers" />
      <div className="grid lg:grid-cols-2 gap-4 sm:gap-5 items-start">
        <div className="card p-4 sm:p-6 min-w-0 rise">
          <div className="flex items-center gap-3.5 mb-5">
            <div className="floaty"><DeepuuAvatar size={48} /></div>
            <div>
              <h3 className="font-display font-bold text-lg leading-tight text-pine-900">deepuu memory</h3>
              <p className="text-xs text-slate-600">{s.memories.length} rule{s.memories.length === 1 ? '' : 's'} learned so far</p>
            </div>
          </div>
          <label className="label" htmlFor="studio-name">Your name — deepuu will call you this</label>
          <div className="flex gap-2.5 mb-5">
            <input id="studio-name" className="input" placeholder="Your name" value={nameInput} onChange={(e) => setNameInput(e.target.value)} />
            <button className="btn-primary shrink-0" onClick={() => {
              update((d) => { d.userName = nameInput.trim() || null; });
              toast('Name saved');
            }}>Save</button>
          </div>
          <label className="label" htmlFor="studio-rule">Teach a new rule</label>
          <div className="flex gap-2.5">
            <input id="studio-rule" className="input" placeholder="e.g. On Sundays the hall closes at 2 PM"
              value={rule} onChange={(e) => setRule(e.target.value)} />
            <button className="btn-gold shrink-0" onClick={() => {
              if (!rule.trim()) return;
              update((d) => { d.memories.unshift({ id: uid('mem'), title: rule.trim().slice(0, 40), content: rule.trim(), learnedAt: new Date().toISOString() }); });
              setRule(''); toast('deepuu learned that');
            }}><Sparkles className="w-4 h-4" /> Teach</button>
          </div>
          <div className="mt-5 space-y-2.5">
            {s.memories.length === 0
              ? <p className="text-sm text-slate-600">No memories yet. Teach deepuu your hall rules and she will remember them.</p>
              : s.memories.map((m, i) => (
                <div key={m.id} className="flex items-start gap-3 rounded-2xl border border-pine-600/15 bg-pine-50/70 px-4 py-3 text-sm rise"
                  style={{ animationDelay: `${Math.min(i, 8) * 50}ms` }}>
                  <Sparkles className="w-4 h-4 text-gold-600 shrink-0 mt-0.5" />
                  <span className="flex-1 leading-relaxed">{m.content}</span>
                  <button aria-label="Forget this rule" className="text-rose-600 shrink-0 w-8 h-8 -m-1 flex items-center justify-center rounded-lg hover:bg-rose-50"
                    onClick={() => update((d) => { d.memories = d.memories.filter((x) => x.id !== m.id); })}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
          </div>
        </div>
        <div className="card p-4 sm:p-6 min-w-0 rise" style={{ animationDelay: '80ms' }}>
          <CardHead icon={MessageCircle} title="What can deepuu do?" sub="Just say it in chat, in your own words" />
          <ul className="space-y-2.5">
            {examples.map((t) => (
              <li key={t} className="flex items-start gap-3 text-sm text-slate-700 rounded-2xl bg-cream/80 border border-pine-800/5 px-4 py-3">
                <span className="icon-badge w-6 h-6 !rounded-lg shrink-0 mt-px" style={{ background: 'linear-gradient(140deg,#14a37c,#0b3d2e)' }}>
                  <Check className="w-3.5 h-3.5" />
                </span>
                <span className="leading-relaxed">{t}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-600 leading-relaxed mt-4">
            All numbers come from your real data only. deepuu never claims to have done something she has not.
          </p>
          <button className="btn-primary mt-4" onClick={() => go('chat')}>
            <MessageCircle className="w-4 h-4" /> Chat with deepuu <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Settings ---------------- */
function SettingRow({ icon: Icon, title, sub, right }: {
  icon: any; title: string; sub?: string; right: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3.5 py-3.5 border-b border-pine-800/5 last:border-0">
      <div className="icon-badge w-10 h-10 !rounded-[14px]" style={{ background: 'linear-gradient(140deg,#14a37c,#0b3d2e)' }}>
        <Icon className="w-5 h-5" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-bold text-pine-950">{title}</div>
        {sub && <div className="text-xs text-slate-600 leading-snug mt-0.5">{sub}</div>}
      </div>
      <div className="ml-auto shrink-0">{right}</div>
    </div>
  );
}
function Settings({ s, onLock }: { s: HallState; onLock: () => void }) {
  const [cfg, setCfg] = useState(s.settings);
  const [locking, setLocking] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const save = () => { update((d) => { d.settings = { ...cfg, acSeats: d.settings.acSeats, nonAcSeats: d.settings.nonAcSeats }; }); toast('Settings saved'); };
  const run = async (fn: () => Promise<string>) => {
    try { toast(await fn()); } catch (e: any) { toast(e?.message || 'Something failed'); }
  };
  async function lock() {
    setLocking(true);
    try { await logout(); onLock(); }
    catch (e: any) { toast(e?.message || 'Could not lock the app. Please try again.'); }
    finally { setLocking(false); }
  }
  const [, setPermTick] = useState(0);
  const permission = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
  const notifPrefs = normalizeNotificationPrefs(cfg.notifications);
  const setNotifPrefs = (prefs: typeof notifPrefs) => setCfg({ ...cfg, notifications: prefs });
  const setSlot = (id: string, patch: Partial<{ enabled: boolean; time: string }>) =>
    setNotifPrefs({
      ...notifPrefs,
      slots: { ...notifPrefs.slots, [id]: { ...notifPrefs.slots[id], ...patch } },
    });
  const sendTestNotification = async (): Promise<string> => {
    if (typeof Notification === 'undefined') throw new Error('Notifications are not supported in this browser');
    if (Notification.permission !== 'granted') {
      await requestNotifications();
      setPermTick((n) => n + 1);
    }
    await showNotification('Radha Study Hall',
      'Test notification — your study hall reminders are working.');
    // Also verify the closed-app push path (best effort).
    try {
      const res = await fetch('/.netlify/functions/push/test', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Radha Study Hall' }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.sent > 0) return 'Test sent — check your notifications';
      }
    } catch { /* local test already shown */ }
    return 'Test shown on this device. Tap Turn on above for closed-app alerts.';
  };
  return (
    <div className="space-y-4 sm:space-y-5 max-w-3xl">
      <PageTitle eyebrow="Make it yours" title="Settings" sub="Hall details, the daily report, notifications and your data" />
      <div className="card p-4 sm:p-6 min-w-0 rise">
        <CardHead icon={BookOpen} title="Hall" sub="Name, UPI and default monthly fees" />
        <div className="space-y-3.5">
          <div>
            <label className="label" htmlFor="set-hall">Hall name</label>
            <input id="set-hall" className="input" placeholder="Hall name" value={cfg.hallName}
              onChange={(e) => setCfg({ ...cfg, hallName: e.target.value })} />
          </div>
          <div className="grid sm:grid-cols-2 gap-3.5">
            <div>
              <label className="label" htmlFor="set-upi">UPI ID</label>
              <input id="set-upi" className="input" placeholder="name@bank" value={cfg.upiId}
                onChange={(e) => setCfg({ ...cfg, upiId: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="set-payee">UPI payee name</label>
              <input id="set-payee" className="input" placeholder="Name shown in UPI apps" value={cfg.upiPayeeName}
                onChange={(e) => setCfg({ ...cfg, upiPayeeName: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="set-fee-ac">Default AC fee (₹)</label>
              <input id="set-fee-ac" className="input" placeholder="0" inputMode="numeric" value={cfg.defaultFeeAC}
                onChange={(e) => setCfg({ ...cfg, defaultFeeAC: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
            </div>
            <div>
              <label className="label" htmlFor="set-fee-na">Default Non-AC fee (₹)</label>
              <input id="set-fee-na" className="input" placeholder="0" inputMode="numeric" value={cfg.defaultFeeNonAC}
                onChange={(e) => setCfg({ ...cfg, defaultFeeNonAC: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
            </div>
          </div>
          {cfg.upiId && (
            <div className="flex items-center gap-4 rounded-[22px] border border-pine-600/20 bg-pine-50/80 p-4">
              <div className="bg-white rounded-2xl p-2 shadow-soft shrink-0"
                dangerouslySetInnerHTML={{ __html: qrSvg(upiLink({ ...s, settings: cfg }, cfg.defaultFeeAC, cfg.hallName), 104) }} />
              <div className="text-[13px] min-w-0">
                <div className="font-bold text-pine-900 flex items-center gap-1.5"><QrCode className="w-4 h-4 text-pine-600" /> UPI QR preview</div>
                <div className="text-slate-600 mt-0.5">{inr(cfg.defaultFeeAC)} · <span className="break-all">{cfg.upiId}</span></div>
                <div className="text-xs text-slate-500 mt-1">Students see this QR on their seat when a fee is due.</div>
              </div>
            </div>
          )}
          <button className="btn-primary" onClick={save}><Check className="w-4 h-4" /> Save settings</button>
        </div>
      </div>

      <div className="card p-4 sm:p-6 min-w-0 rise" style={{ animationDelay: '70ms' }}>
        <CardHead icon={Bell} title="Notifications" sub="Study hall reminders through the day, in English" />
        <SettingRow icon={Bell} title="All notifications"
          sub="Good morning briefing, attendance, water breaks, fees, repairs and the daily report. Quiet hours 10 PM to 7 AM."
          right={<Switch checked={notifPrefs.enabled} label="All notifications"
            onChange={(v) => setNotifPrefs({ ...notifPrefs, enabled: v })} />} />
        <SettingRow icon={ShieldCheck} title="Phone notifications"
          sub={permission === 'granted'
            ? 'Allowed on this device. Reminders arrive even when the app is closed.'
            : permission === 'denied'
              ? 'Blocked in this browser. Allow notifications in the browser site settings, then tap Turn on.'
              : permission === 'unsupported'
                ? 'This browser does not support notifications. On iPhone, add the app to your Home Screen first.'
                : 'Allow notifications so reminders reach your phone like a real app.'}
          right={(
            <span className="flex items-center gap-2 shrink-0">
              <span className={`pill ${permission === 'granted' ? 'pill-green' : permission === 'denied' ? 'pill-rose' : 'pill-slate'}`}>
                {permission === 'granted' ? 'ON' : permission === 'denied' ? 'BLOCKED' : permission === 'unsupported' ? 'UNSUPPORTED' : 'OFF'}
              </span>
              {permission !== 'unsupported' && (
                <button className="btn-primary !min-h-[42px]" onClick={() => run(async () => {
                  const msg = await requestNotifications();
                  setPermTick((n) => n + 1);
                  return msg;
                })}>
                  <Bell className="w-4 h-4" /> {permission === 'granted' ? 'Reconnect' : 'Turn on'}
                </button>
              )}
            </span>
          )} />
        <div className="flex flex-wrap gap-2.5 py-3.5 border-b border-pine-800/5">
          <button className="btn-ghost !min-h-[44px]" onClick={() => run(sendTestNotification)}>
            <Send className="w-4 h-4 text-pine-600" /> Send test notification
          </button>
          <p className="text-xs text-slate-600 leading-relaxed flex-1 min-w-0">
            A test arrives on this device right away. Scheduled reminders use live counts
            from your hall and open the right page when tapped.
          </p>
        </div>
        {NOTIF_DEFS.map((def) => {
          const slot = notifPrefs.slots[def.id];
          const isReport = def.id === 'dailyReport';
          return (
            <SettingRow key={def.id} icon={Clock} title={def.label} sub={def.sub}
              right={(
                <span className="flex items-center gap-2.5 shrink-0">
                  <input type="time" aria-label={`${def.label} time`} className="input !w-auto shrink-0 !min-h-[42px]"
                    value={isReport ? cfg.reportTime : slot.time}
                    onChange={(e) => {
                      const time = e.target.value || def.defaultTime;
                      if (isReport) setCfg({ ...cfg, reportTime: time });
                      setSlot(def.id, { time });
                    }} />
                  <Switch checked={slot.enabled && (!isReport || cfg.reportEnabled)}
                    label={def.label}
                    onChange={(v) => {
                      setSlot(def.id, { enabled: v });
                      if (isReport) setCfg({ ...cfg, reportEnabled: v });
                    }} />
                </span>
              )} />
          );
        })}
        <p className="text-xs text-slate-600 leading-relaxed mt-3">
          Times are India time. At report time you also get a banner here, with one-tap
          WhatsApp sending — WhatsApp cannot be sent automatically while the app is closed.
        </p>
        <button className="btn-primary mt-4" onClick={save}><Check className="w-4 h-4" /> Save notification settings</button>
      </div>

      <div className="card p-4 sm:p-6 min-w-0 rise" style={{ animationDelay: '140ms' }}>
        <CardHead icon={Database} title="Data & sync" sub="Cloud backup, files and exports — your data stays yours" />
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5">
          <button className="btn-ghost !justify-start" onClick={() => run(cloudPush)}><CloudUpload className="w-4 h-4 text-pine-600" /> Save to cloud</button>
          <button className="btn-ghost !justify-start" onClick={() => run(cloudPull)}><CloudDownload className="w-4 h-4 text-pine-600" /> Load from cloud</button>
          <button className="btn-ghost !justify-start"
            onClick={() => download(`radha-backup-${todayStr()}.json`, JSON.stringify(getState(), null, 2), 'application/json')}>
            <Download className="w-4 h-4 text-pine-600" /> Backup JSON
          </button>
          <button className="btn-ghost !justify-start" onClick={() => fileRef.current?.click()}>
            <RotateCcw className="w-4 h-4 text-pine-600" /> Restore JSON
          </button>
          <button className="btn-ghost !justify-start"
            onClick={() => download(`radha-seating-${todayStr()}.csv`, seatsCsv(s), 'text/csv')}>
            <ClipboardList className="w-4 h-4 text-pine-600" /> Sheets CSV export
          </button>
          <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return;
            try {
              const parsed = JSON.parse(await f.text());
              if (!Array.isArray(parsed.seats) || parsed.seats.length === 0) throw new Error('bad');
              update((d) => { Object.assign(d, parsed); normalizeState(d); });
              toast('Backup restored');
            } catch { toast('That backup file is not valid'); }
            e.target.value = '';
          }} />
        </div>
        <p className="text-xs text-slate-600 leading-relaxed mt-3.5">
          You can import the CSV into Google Sheets (File → Import). Cloud sync is saved on Netlify.
        </p>
      </div>

      <HallCapacityCard s={s} />
      <ResetSeatingCard s={s} />

      <div className="card p-4 sm:p-6 min-w-0 rise !border-rose-200/70" style={{ animationDelay: '210ms' }}>
        <div className="flex flex-wrap items-center gap-4">
          <div className="icon-badge w-11 h-11" style={{ background: 'linear-gradient(140deg,#e11d48,#881337)' }}>
            <Lock className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-display font-bold text-lg text-pine-950">Lock the app</div>
            <p className="text-[13px] text-slate-600">Sign out on this device. You will need your password and authenticator code to come back in.</p>
          </div>
          <button className="btn-ghost !text-rose-700 !border-rose-300 hover:!bg-rose-50 !min-h-[48px] !px-5"
            disabled={locking} onClick={lock}>
            <LogOut className="w-4 h-4" /> {locking ? 'Locking…' : 'Lock app'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- shell ---------------- */
export default function App() {
  useKeyboardFlag();
  const s = useStore();
  const [phase, setPhase] = useState<'loading' | 'locked' | 'unlocked'>('loading');
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [tab, setTab] = useState<Tab>(() => {
    try {
      const t = new URLSearchParams(window.location.search).get('tab');
      return NAV.some((n) => n.id === t) ? (t as Tab) : 'home';
    } catch { return 'home'; }
  });
  const [more, setMore] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [reportBanner, setReportBanner] = useState(false);
  const [sync, setSync] = useState<SyncStatus>({ state: 'syncing', at: null, version: 0 });
  const notifiedRef = useRef('');
  const toastTimer = useRef<number | undefined>(undefined);
  toastFn = (m: string) => {
    setToastMsg(m);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(''), 3400);
  };
  const unlocked = phase === 'unlocked';
  // Chat tab: lock body scroll so iOS cannot shove the whole page up when
  // the keyboard opens; only the messages area scrolls.
  useEffect(() => {
    document.body.classList.toggle('chat-tab', unlocked && tab === 'chat');
    return () => document.body.classList.remove('chat-tab');
  }, [unlocked, tab]);

  // Resolve auth on mount: splash -> app, setup, or unlock.
  useEffect(() => {
    let live = true;
    getAuthStatus()
      .then((st) => {
        if (!live) return;
        setAuthStatus(st);
        setPhase(st.authenticated ? 'unlocked' : 'locked');
      })
      .catch(() => {
        if (!live) return;
        setAuthStatus({ authenticated: false, setupRequired: false, username: '', totpEnabled: true, source: 'local', offline: true });
        setPhase('locked');
      });
    return () => { live = false; };
  }, []);

  // Multi-device live sync while unlocked (5s poll + push on change)
  useEffect(() => {
    if (!unlocked) return;
    return startSync(setSync);
  }, [unlocked]);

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
          void showNotification('Radha Study Hall', "Today's report is ready. Open the app to send it on WhatsApp.");
        }
      } else setReportBanner(false);
    };
    check();
    const id = setInterval(check, 30000);
    return () => clearInterval(id);
  }, [unlocked, s.reports, s.settings]);

  // Rich English notifications while the app is alive (push cron covers closed app)
  useEffect(() => {
    if (!unlocked) return;
    return startNotificationScheduler(getState);
  }, [unlocked]);

  if (phase === 'loading') return <Splash hallName={s.settings.hallName} />;
  if (!unlocked || !authStatus) {
    return (
      <Unlock
        status={authStatus ?? { authenticated: false, setupRequired: false, username: '', totpEnabled: true, source: 'local', offline: true }}
        hallName={s.settings.hallName}
        onUnlocked={() => {
          setAuthStatus((prev) => prev ? { ...prev, authenticated: true, setupRequired: false } : prev);
          setPhase('unlocked');
        }}
      />
    );
  }
  const st = deriveStats(s);
  const pct = st.totalSeats ? Math.round((st.occupied / st.totalSeats) * 100) : 0;
  const go = (t: Tab) => { setTab(t); setMore(false); window.scrollTo({ top: 0 }); };
  const badge = (id: Tab) => id === 'repairs' && st.openRepairs > 0 ? st.openRepairs : 0;

  return (
    <div className="min-h-dvh lg:flex relative">
      <WorldScene fixed />
      {/* desktop sidebar */}
      <aside className="hidden lg:block w-[278px] shrink-0 sticky top-0 h-dvh p-3.5 pr-0 relative z-10">
        <div className="hero-grad hero-anim h-full rounded-[30px] text-white flex flex-col p-5 relative overflow-hidden depth">
          <div className="orb orb-drift w-52 h-52 -right-20 -top-20 bg-gold-400/30" />
          <div className="orb orb-drift-slow w-44 h-44 -left-20 bottom-24 bg-emerald-300/20" />
          <div className="relative flex items-center gap-3">
            <LogoMark size={48} orb />
            <div className="min-w-0">
              <div className="font-display font-bold text-[19px] leading-tight truncate">{s.settings.hallName}</div>
              <div className="text-[11.5px] text-emerald-100/85">{st.totalStudents} students · {st.empty} seats empty</div>
            </div>
          </div>
          <nav className="relative mt-6 space-y-1 overflow-y-auto no-scrollbar flex-1 -mx-1 px-1" aria-label="Main">
            {NAV.map((n) => {
              const active = tab === n.id;
              return (
                <button key={n.id} onClick={() => go(n.id)} aria-current={active ? 'page' : undefined}
                  className={`relative w-full flex items-center gap-3 pl-4 pr-3 py-[11px] rounded-2xl text-sm font-semibold text-left transition-all duration-200
                    ${active ? 'bg-white/15 text-white shadow-[inset_0_1px_0_rgba(255,255,255,.25)]' : 'text-emerald-50/75 hover:bg-white/10 hover:text-white hover:translate-x-0.5'}`}>
                  {active && <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[4px] h-6 rounded-full shadow-glow nav-indicator"
                    style={{ background: TAB_ACCENT[n.id].grad }} />}
                  <n.icon className="w-[18px] h-[18px] shrink-0" style={{ color: TAB_ACCENT[n.id].soft, opacity: active ? 1 : .75 }} />
                  <span className="flex-1 truncate">{n.label}</span>
                  {badge(n.id) > 0 && (
                    <span className="bg-rose-500 text-white text-[10px] font-extrabold rounded-full min-w-[20px] h-5 px-1.5 flex items-center justify-center">{badge(n.id)}</span>
                  )}
                  {n.id === 'reports' && reportBanner && <span className="w-2.5 h-2.5 rounded-full bg-gold-300 animate-pulse shrink-0" />}
                </button>
              );
            })}
          </nav>
          <div className="relative mt-4 flex items-center gap-2 text-[11.5px] font-semibold text-emerald-100/85 px-1" role="status" aria-label="Sync status">
            <span className={`w-2 h-2 rounded-full shrink-0 ${sync.state === 'synced' ? 'bg-emerald-300 online-dot' : sync.state === 'syncing' ? 'bg-gold-300 animate-pulse' : 'bg-rose-400'}`} />
            {sync.state === 'synced'
              ? `Synced${sync.at ? ` · ${new Date(sync.at).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', second: '2-digit' })}` : ''}`
              : sync.state === 'syncing' ? 'Syncing…' : sync.state === 'offline' ? 'Offline — will sync when back' : 'Sync retrying…'}
          </div>
          <button onClick={() => go('seating')} className="relative mt-3 glass-dark rounded-[22px] p-4 flex items-center gap-3.5 text-left tilt">
            <Donut pct={pct} label="full" size={64} dark />
            <span>
              <span className="block font-display font-bold text-[15px] leading-tight">Hall occupancy</span>
              <span className="block text-xs text-emerald-100/85 mt-0.5">{st.occupied} of {st.totalSeats} seats · AC {st.acOccupied}/{st.acTotal}</span>
              <span className="block text-[11px] font-bold text-sky-300 mt-1">Open seating →</span>
            </span>
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 relative z-10">
        {/* mobile sticky glass header */}
        <header className="mobile-app-header lg:hidden sticky top-0 z-40 backdrop-blur-xl bg-[#171442]/85 border-b border-white/10"
          style={{ paddingTop: 'env(safe-area-inset-top)' }}>
          <div className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1.5 px-4 max-w-7xl mx-auto w-full min-w-0 ${tab === 'chat' ? 'py-1' : 'py-2'}`}>
            <LogoMark size={tab === 'chat' ? 28 : 36} />
            <div className="font-display font-bold text-[16px] leading-tight text-cream truncate min-w-0">{s.settings.hallName}</div>
              {tab !== 'chat' && (
              <div className="col-span-3 order-last flex gap-1.5 overflow-x-auto no-scrollbar min-w-0 max-w-full">
                <span className="pill pill-green !normal-case !tracking-normal !text-[10px]">{st.totalStudents} students</span>
                <span className="pill pill-slate !normal-case !tracking-normal !text-[10px]">{st.empty} empty</span>
                <span className="pill pill-amber !normal-case !tracking-normal !text-[10px]">{inr(st.todayFees.total)} today</span>
                <span className="pill pill-slate !normal-case !tracking-normal !text-[10px] flex items-center gap-1" role="status" aria-label="Sync status">
                  <span className={`w-1.5 h-1.5 rounded-full ${sync.state === 'synced' ? 'bg-emerald-500 online-dot' : sync.state === 'syncing' ? 'bg-gold-500 animate-pulse' : 'bg-rose-500'}`} />
                  {sync.state === 'synced' ? 'Synced' : sync.state === 'syncing' ? 'Syncing' : 'Offline'}
                </span>
              </div>
              )}
            <button aria-label={reportBanner ? 'Daily report is ready' : 'Reports'} onClick={() => go('reports')}
              className={`relative ${tab === 'chat' ? 'w-9 h-9' : 'w-10 h-10'} rounded-2xl bg-white/10 border border-white/15 shadow-soft flex items-center justify-center text-cream shrink-0`}>
              <Bell className="w-[18px] h-[18px]" />
              {reportBanner && <span className="absolute top-2 right-2.5 w-2.5 h-2.5 rounded-full bg-gold-500 ring-2 ring-cream animate-pulse" />}
            </button>
          </div>
        </header>

        <div className={`max-w-7xl mx-auto w-full ${tab === 'chat' ? 'chat-page px-3 pt-2 sm:px-6 sm:pt-4 lg:px-8 lg:pt-6' : 'px-4 sm:px-6 lg:px-8 pt-4 sm:pt-6 lg:pt-8 pb-28 lg:pb-10'}`}>
          {reportBanner && tab !== 'reports' && tab !== 'chat' && (
            <button onClick={() => go('reports')}
              className="w-full text-left rounded-[24px] p-4 sm:p-5 mb-4 sm:mb-5 text-white hero-grad hero-gold hero-anim depth rise flex items-center gap-3.5 relative overflow-hidden">
              <span className="orb w-36 h-36 -right-8 -top-16 bg-gold-400/40" />
              <span className="relative icon-badge w-11 h-11 !rounded-2xl shrink-0" style={{ background: 'linear-gradient(140deg,#fbbf24,#d97706)' }}>
                <AlarmClock className="w-[22px] h-[22px]" />
              </span>
              <span className="relative flex-1 min-w-0">
                <b className="font-display text-[17px]">It is time for today's report</b>
                <span className="block text-xs text-emerald-50/90 mt-0.5">Your report is ready — tap to send it on WhatsApp</span>
              </span>
              <ChevronRight className="relative w-5 h-5 shrink-0" />
            </button>
          )}

          <div key={tab} className={`page-enter accent-${tab}`}>
            {tab === 'home' && <Overview s={s} go={go} />}
            {tab === 'seating' && <Seating s={s} />}
            {tab === 'students' && <Students s={s} go={go} />}
            {tab === 'fees' && <Fees s={s} />}
            {tab === 'attendance' && <Attendance s={s} />}
            {tab === 'chat' && <Chat s={s} />}
            {tab === 'reports' && <Reports s={s} />}
            {tab === 'repairs' && <Repairs s={s} />}
            {tab === 'ops' && <Ops s={s} />}
            {tab === 'studio' && <Studio s={s} go={go} />}
            {tab === 'settings' && (
              <Settings s={s} onLock={() => {
                setAuthStatus((prev) => prev ? { ...prev, authenticated: false, setupRequired: false } : prev);
                setPhase('locked');
              }} />
            )}
          </div>
        </div>
      </main>

      {/* mobile bottom nav with raised deepuu orb */}
      <nav className="mobile-bottom-nav lg:hidden fixed bottom-0 inset-x-0 z-40 px-2" aria-label="Main">
        <div className="rounded-t-[20px] rounded-b-none grid grid-cols-5 items-end px-1 pt-1 pb-[max(0.3rem,env(safe-area-inset-bottom))] max-w-md mx-auto border border-b-0 border-white/15 backdrop-blur-xl shadow-lift" style={{ background: 'linear-gradient(160deg, rgba(30,27,75,.92), rgba(11,61,46,.92))' }}>
          {(['home', 'seating'] as Tab[]).map((id) => {
            const n = NAV.find((x) => x.id === id)!;
            return (
              <button key={id} onClick={() => go(id)} aria-current={tab === id ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-[14px] text-[10px] font-bold transition-all
                  ${tab === id ? 'text-white depth' : 'text-cream/70'}`}
                style={tab === id ? { background: TAB_ACCENT[id].grad } : undefined}>
                <n.icon className="w-[18px] h-[18px]" />{n.label}
              </button>
            );
          })}
          <button onClick={() => go('chat')} aria-label="Chat with deepuu" aria-current={tab === 'chat' ? 'page' : undefined}
            className="flex flex-col items-center justify-end gap-0 min-h-[44px] text-[10px] font-extrabold text-cream">
            <span className={`nav-orb -mt-3 w-[44px] h-[44px] rounded-full flex items-center justify-center text-white ring-[3px] ring-cream shadow-orb transition-transform active:scale-95
              ${tab === 'chat' ? 'scale-105' : 'orb-pulse'}`}
              style={{ background: 'linear-gradient(145deg,#fbbf24,#e11d63 48%,#7c3aed 82%,#2563eb 125%)' }}>
              <DeepuuAvatar size={30} bob mood={tab === 'chat' ? 'happy' : 'idle'} />
            </span>
            deepuu
          </button>
          <button onClick={() => go('reports')} aria-current={tab === 'reports' ? 'page' : undefined}
            className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-[14px] text-[10px] font-bold transition-all
              ${tab === 'reports' ? 'text-white depth' : 'text-cream/70'}`}
            style={tab === 'reports' ? { background: TAB_ACCENT.reports.grad } : undefined}>
            <BarChart3 className="w-[18px] h-[18px]" />Reports
            {reportBanner && <span className="absolute top-2 right-3 w-2 h-2 rounded-full bg-gold-500 animate-pulse" />}
          </button>
          <button onClick={() => setMore(true)} aria-label="More sections"
            className="flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-[14px] text-[10px] font-bold text-cream/70">
            <MoreHorizontal className="w-[18px] h-[18px]" />More
          </button>
        </div>
      </nav>
      {more && (
        <Sheet title="All sections" sub="Everything in your hall, one tap away." onClose={() => setMore(false)}>
          <div className="stagger grid grid-cols-3 gap-2.5">
            {NAV.map((n) => (
              <button key={n.id} onClick={() => go(n.id)}
                className={`relative rounded-[20px] p-3.5 min-h-[84px] flex flex-col items-center justify-center gap-2 text-[11px] font-bold text-center border transition-all
                  ${tab === n.id
                    ? 'text-white border-transparent depth'
                    : 'bg-white text-pine-900 border-pine-800/10 shadow-soft'}`}
                style={tab === n.id ? { background: TAB_ACCENT[n.id].grad } : undefined}>
                <n.icon className={`w-[22px] h-[22px] ${tab === n.id ? 'text-gold-300' : 'text-pine-600'}`} />
                {n.label}
                {badge(n.id) > 0 && (
                  <span className="absolute top-2 right-2 bg-rose-500 text-white text-[10px] font-extrabold rounded-full min-w-[20px] h-5 px-1.5 flex items-center justify-center">{badge(n.id)}</span>
                )}
                {n.id === 'reports' && reportBanner && <span className="absolute top-2.5 right-2.5 w-2.5 h-2.5 rounded-full bg-gold-500 animate-pulse" />}
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {toastMsg && (
        <div className="fixed left-1/2 bottom-[calc(76px+env(safe-area-inset-bottom))] lg:bottom-8 z-[70] toast-in w-max max-w-[92vw]" role="status">
          <div className="glass-dark text-white text-sm font-semibold pl-4 pr-5 py-3.5 rounded-full flex items-center gap-2.5">
            <span className="icon-badge check-pop w-6 h-6 !rounded-full shrink-0" style={{ background: 'linear-gradient(140deg,#fbbf24,#d97706)' }}>
              <Check className="w-3.5 h-3.5" />
            </span>
            <span className="leading-snug">{toastMsg}</span>
          </div>
        </div>
      )}
    </div>
  );
}
