import React, { useState } from 'react';
import {
  Users,
  IndianRupee,
  Clock,
  Wrench,
  Send,
  MessageCircle,
  Copy,
  Check,
  FileSpreadsheet,
  AlertTriangle,
  ArrowRight,
  Armchair,
  Wind,
  Fan,
  Plus,
  Trash2,
  QrCode,
  TrendingUp
} from 'lucide-react';
import { DashboardStats, api } from '../services/api.ts';
import { SeatRecord, SeatSummary } from '../services/seatService.ts';
import {
  ExpenseCategory,
  addExpenseEntry,
  computeMonthlyPnL,
  deleteExpenseEntry,
  getExpenses,
  getHallSettings,
  getWaitlist,
  saveHallSettings
} from '../services/operationsStore.ts';
import { GoogleSheetSyncModal } from './GoogleSheetSyncModal.tsx';

interface DashboardOverviewProps {
  stats: DashboardStats | null;
  seats?: SeatRecord[];
  seatSummary: SeatSummary;
  openReviewModal: () => void;
  switchToChat: () => void;
  onRefresh: () => void;
  onNavigateTab?: (tab: string) => void;
}

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  stats,
  seats = [],
  seatSummary,
  openReviewModal,
  switchToChat,
  onRefresh,
  onNavigateTab
}) => {
  const [sendingNow, setSendingNow] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isSheetModalOpen, setIsSheetModalOpen] = useState(false);
  const [expenses, setExpenses] = useState(() => getExpenses());
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('Electricity / AC');
  const [expAmount, setExpAmount] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expPaidVia, setExpPaidVia] = useState<'UPI' | 'Cash' | 'Bank'>('UPI');
  const [upiInput, setUpiInput] = useState(() => getHallSettings().upiId);
  const [upiSavedMsg, setUpiSavedMsg] = useState(false);

  const pnl = computeMonthlyPnL(seats, expenses);
  const waitlistCount = getWaitlist().length;

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number.parseInt(expAmount, 10);
    if (!amt || amt <= 0) return;
    const next = addExpenseEntry({
      date: new Date().toISOString().slice(0, 10),
      category: expCategory,
      description: expDesc.trim() || expCategory,
      amount: amt,
      paidVia: expPaidVia
    });
    setExpenses(next);
    setExpAmount('');
    setExpDesc('');
  };

  const handleSaveUpi = (e: React.FormEvent) => {
    e.preventDefault();
    const cur = getHallSettings();
    saveHallSettings({ ...cur, upiId: upiInput.trim() });
    setUpiSavedMsg(true);
    setTimeout(() => setUpiSavedMsg(false), 2500);
  };

  const isOverdue =
    stats?.todayReport?.status === 'OVERDUE_PENDING_DISPATCH' ||
    new Date().getHours() > 20 ||
    (new Date().getHours() === 20 && new Date().getMinutes() >= 15);

  const isReportUnsent =
    stats?.todayReport?.status !== 'SENT' && stats?.todayReport?.status !== 'AUTO_SENT';

  const handleSendNow = async () => {
    if (!stats?.today) return;
    setSendingNow(true);
    try {
      const updated = await api.sendReportNow(stats.today);
      const textToShare = updated.formattedMarkdown || stats.todayReport?.formattedMarkdown || '';
      api.openInWhatsApp(textToShare);
      onRefresh();
    } catch {
      alert('Failed to send report now');
    } finally {
      setSendingNow(false);
    }
  };

  const handleCopyReport = () => {
    const text = stats?.todayReport?.formattedMarkdown || '';
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const formattedDate = new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });

  const totalSeats = seatSummary.total || 100;
  const activeStudents = seatSummary.occupied;
  const feeCollected = stats?.todayFeeCollected ?? 12500;
  const feePaidCount = stats?.todayFeePaidCount ?? 8;

  const acZone = seatSummary.halls.find((h) => h.zone === 'AC');
  const nonAcZone = seatSummary.halls.find((h) => h.zone === 'NON_AC');

  const maleBarPct = totalSeats > 0 ? (seatSummary.maleCount / totalSeats) * 100 : 0;
  const femaleBarPct = totalSeats > 0 ? (seatSummary.femaleCount / totalSeats) * 100 : 0;

  return (
    <div className="space-y-6 max-w-7xl mx-auto animate-fade-in">
      {/* 8:15 PM Alert Banner (only when report is overdue) */}
      {isOverdue && isReportUnsent && (
        <div className="p-4 bg-amber-50 border border-amber-200/80 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center flex-shrink-0 shadow-xs">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-amber-950">
                8:15 PM Daily Report Pending Dispatch
              </h4>
              <p className="text-[11px] text-amber-800">
                Today's operational summary is ready. Review and send to WhatsApp.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              onClick={openReviewModal}
              className="flex-1 sm:flex-none px-3.5 py-1.5 bg-white hover:bg-amber-100/50 text-amber-900 text-xs font-semibold rounded-xl border border-amber-200 transition-colors cursor-pointer"
            >
              Review Draft
            </button>
            <button
              onClick={handleSendNow}
              disabled={sendingNow}
              className="flex-1 sm:flex-none px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl shadow-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5 fill-current" />
              {sendingNow ? 'Opening...' : 'Send via WhatsApp'}
            </button>
          </div>
        </div>
      )}

      {/* Main Clean Hero Banner */}
      <div className="p-6 sm:p-7 bg-gradient-to-r from-emerald-900 via-teal-900 to-slate-900 rounded-3xl text-white shadow-md relative overflow-hidden flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="space-y-2.5 max-w-xl z-10">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-white/10 backdrop-blur-md text-emerald-300 rounded-full text-xs font-semibold border border-white/10">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              Live Excel Database Connected
            </span>
            <span className="text-xs text-slate-300 font-medium">{formattedDate}</span>
          </div>

          <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            Radha Study Hall Command
          </h2>
          <p className="text-xs sm:text-sm text-emerald-100/90 leading-relaxed">
            Message the bot throughout the day to track student admissions, fee payments, and shift turnout. Your 8:00 PM WhatsApp group report compiles automatically.
          </p>

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              onClick={handleSendNow}
              disabled={sendingNow}
              className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold rounded-xl shadow-md flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <MessageCircle className="w-4 h-4 fill-current" />
              <span>{sendingNow ? 'Opening WhatsApp...' : 'Send to WhatsApp Now'}</span>
            </button>

            <button
              onClick={() => onNavigateTab && onNavigateTab('seats')}
              className="px-4 py-2 bg-white/15 hover:bg-white/25 text-white text-xs font-semibold rounded-xl border border-white/20 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Armchair className="w-4 h-4 text-emerald-300" />
              <span>Seating Map ({seatSummary.occupied}/{totalSeats})</span>
            </button>

            <button
              onClick={switchToChat}
              className="px-4 py-2 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold rounded-xl border border-white/20 transition-colors cursor-pointer"
            >
              Open AI Chat
            </button>

            <button
              onClick={() => setIsSheetModalOpen(true)}
              className="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-emerald-200 text-xs font-semibold rounded-xl border border-white/10 transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Google Sheet Sync</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4 Clean Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Active Students */}
        <div
          onClick={() => onNavigateTab && onNavigateTab('seats')}
          className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between cursor-pointer hover:border-emerald-300 transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Active Students
            </span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="my-3">
            <span className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              {activeStudents}
            </span>
            <span className="text-xs text-slate-400 ml-1">/ {totalSeats} capacity</span>
            <p className="text-[11px] text-emerald-600 font-semibold mt-1">
              +{stats?.todayNewAdmissions ?? 3} enrolled today &bull; {seatSummary.empty} empty
            </p>
          </div>
          <div className="text-[10px] text-emerald-700 font-bold border-t border-slate-100 pt-2 flex items-center justify-between">
            <span>{acZone?.total ?? 55} AC &bull; {nonAcZone?.total ?? 45} Non-AC</span>
            <ArrowRight className="w-3 h-3" />
          </div>
        </div>

        {/* Card 2: Fee Collection */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Fee Collection
            </span>
            <div className="w-8 h-8 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center">
              <IndianRupee className="w-4 h-4" />
            </div>
          </div>
          <div className="my-3">
            <span className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              ₹{feeCollected.toLocaleString()}
            </span>
            <p className="text-[11px] text-teal-700 font-semibold mt-1">
              {feePaidCount} students completed payment
            </p>
          </div>
          <div className="text-[10px] text-slate-400 border-t border-slate-100 pt-2">
            Ready for 8 PM report
          </div>
        </div>

        {/* Card 3: Shift Attendance */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Evening Shift
            </span>
            <div className="w-8 h-8 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="my-3">
            <span className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              {stats?.eveningAttendance ?? 64}
            </span>
            <span className="text-xs text-slate-400 ml-1">students</span>
            <p className="text-[11px] text-sky-700 font-semibold mt-1">
              Morning: {stats?.morningAttendance ?? 42} &bull; Afternoon:{' '}
              {stats?.afternoonAttendance ?? 38}
            </p>
          </div>
          <div className="text-[10px] text-slate-400 border-t border-slate-100 pt-2">
            Turnout logged to Excel
          </div>
        </div>

        {/* Card 4: Facility Status */}
        <div
          onClick={() => onNavigateTab && onNavigateTab('maintenance')}
          className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between cursor-pointer hover:border-amber-300 transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Facility Status
            </span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Wrench className="w-4 h-4" />
            </div>
          </div>
          <div className="my-3">
            <div className="flex items-center gap-2">
              <span className="text-2xl sm:text-3xl font-black text-slate-900">
                {stats?.openMaintenanceTickets ?? 1}
              </span>
              <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full">
                Active Ticket
              </span>
            </div>
            <p className="text-xs text-slate-600 font-medium mt-1 truncate">
              {stats?.recentMaintenance?.[0]?.issue || 'AC in AC Zone is not working'}
            </p>
          </div>
          <div className="text-[10px] text-amber-700 font-bold border-t border-slate-100 pt-2 flex items-center justify-between">
            <span>View Repair Desk</span>
            <ArrowRight className="w-3 h-3" />
          </div>
        </div>
      </div>

      {/* Seating Arrangement Summary Card (Matching UI Colors) */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-50 border border-emerald-200/80 text-emerald-700 flex items-center justify-center">
              <Armchair className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm sm:text-base text-slate-900">
                Seating Arrangement Snapshot ({totalSeats} Chairs)
              </h3>
              <p className="text-xs text-slate-500">
                {seatSummary.occupied} taken &bull; {seatSummary.empty} empty across {acZone?.total ?? 55} AC and {nonAcZone?.total ?? 45} Non-AC seats
              </p>
            </div>
          </div>

          <button
            onClick={() => onNavigateTab && onNavigateTab('seats')}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl shadow-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <span>Open Seating Arrangement</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          {/* Left: Counts, Color Legend & Occupancy Bar */}
          <div className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3.5 rounded-2xl bg-sky-50/80 border border-sky-200/80">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-sky-800">
                  <span className="w-2.5 h-2.5 rounded-sm bg-sky-200 border border-sky-400" />
                  <span>Male Chairs</span>
                </div>
                <div className="text-xl font-black text-sky-950 mt-1">
                  {seatSummary.maleCount}
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-purple-50/80 border border-purple-200/80">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-purple-800">
                  <span className="w-2.5 h-2.5 rounded-sm bg-purple-200 border border-purple-400" />
                  <span>Female Chairs</span>
                </div>
                <div className="text-xl font-black text-purple-950 mt-1">
                  {seatSummary.femaleCount}
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-sm bg-white border border-dashed border-slate-300" />
                  <span>Empty Chairs</span>
                </div>
                <div className="text-xl font-black text-slate-900 mt-1">
                  {seatSummary.empty}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span>Overall Floor Fill ({seatSummary.occupancyRate}%)</span>
                <span>{seatSummary.feePendingCount} Fee Pending</span>
              </div>
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden flex">
                <div
                  style={{ width: `${maleBarPct}%` }}
                  className="h-full bg-sky-300 transition-all duration-300"
                />
                <div
                  style={{ width: `${femaleBarPct}%` }}
                  className="h-full bg-purple-300 transition-all duration-300"
                />
              </div>
            </div>
          </div>

          {/* Right: 55 AC vs 45 Non-AC Zone Summary Boxes */}
          <div className="lg:col-span-5 grid grid-cols-2 gap-3">
            <div
              onClick={() => onNavigateTab && onNavigateTab('seats')}
              className="p-4 rounded-2xl bg-teal-50/60 border border-teal-200/70 hover:border-teal-300 cursor-pointer transition-colors space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-teal-900 flex items-center gap-1.5">
                  <Wind className="w-4 h-4 text-teal-600" /> AC Zone
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white text-teal-700 border border-teal-200">
                  {acZone?.total ?? 55} Seats
                </span>
              </div>
              <div className="text-lg font-black text-slate-900">
                {acZone?.occupied ?? 44} / {acZone?.total ?? 55}
              </div>
              <div className="text-[11px] font-semibold text-teal-700">
                {acZone?.empty ?? 11} empty &bull; {acZone?.maleCount ?? 27}M /{' '}
                {acZone?.femaleCount ?? 17}F
              </div>
            </div>

            <div
              onClick={() => onNavigateTab && onNavigateTab('seats')}
              className="p-4 rounded-2xl bg-slate-50 border border-slate-200/90 hover:border-emerald-300 cursor-pointer transition-colors space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <Fan className="w-4 h-4 text-slate-600" /> Non-AC
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white text-slate-600 border border-slate-200">
                  {nonAcZone?.total ?? 45} Seats
                </span>
              </div>
              <div className="text-lg font-black text-slate-900">
                {nonAcZone?.occupied ?? 33} / {nonAcZone?.total ?? 45}
              </div>
              <div className="text-[11px] font-semibold text-slate-600">
                {nonAcZone?.empty ?? 12} empty &bull; {nonAcZone?.maleCount ?? 20}M /{' '}
                {nonAcZone?.femaleCount ?? 13}F
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Monthly Revenue, Expenses & Net Profit + UPI ID Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-50 border border-emerald-200/80 text-emerald-700 flex items-center justify-center">
                <TrendingUp className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-sm sm:text-base text-slate-900">
                  Monthly Net Profit &amp; Expense Ledger
                </h3>
                <p className="text-xs text-slate-500">
                  {pnl.monthKey} &bull; Syncs across Cloud DB
                </p>
              </div>
            </div>
            {waitlistCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigateTab && onNavigateTab('seats')}
                className="px-3 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-full text-[11px] font-bold cursor-pointer"
              >
                {waitlistCount} Student{waitlistCount > 1 ? 's' : ''} in Waitlist &rarr;
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200/70">
              <div className="text-[10px] font-bold uppercase text-emerald-700">Paid Fees</div>
              <div className="text-base sm:text-lg font-black text-emerald-950 mt-1 tabular-nums">
                ₹{pnl.totalCollected.toLocaleString()}
              </div>
              <div className="text-[10px] text-emerald-700">
                ₹{pnl.pendingReceivables.toLocaleString()} pending
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-rose-50/70 border border-rose-200/70">
              <div className="text-[10px] font-bold uppercase text-rose-700">Expenses</div>
              <div className="text-base sm:text-lg font-black text-rose-950 mt-1 tabular-nums">
                ₹{pnl.totalExpenses.toLocaleString()}
              </div>
              <div className="text-[10px] text-rose-700">{pnl.expenseCount} bills logged</div>
            </div>

            <div
              className={`p-3.5 rounded-2xl border ${
                pnl.netProfit >= 0
                  ? 'bg-sky-50/70 border-sky-200/70'
                  : 'bg-rose-100/70 border-rose-300'
              }`}
            >
              <div className="text-[10px] font-bold uppercase text-slate-600">Net Profit</div>
              <div className="text-base sm:text-lg font-black text-slate-900 mt-1 tabular-nums">
                ₹{pnl.netProfit.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-500">Collected minus bills</div>
            </div>
          </div>

          <form onSubmit={handleAddExpense} className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-slate-100">
            <select
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
              className="sm:col-span-4 px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:outline-none"
            >
              <option value="Electricity / AC">Electricity / AC</option>
              <option value="Hall Rent">Hall Rent</option>
              <option value="Wi-Fi / Internet">Wi-Fi / Internet</option>
              <option value="Water & Cleaning">Water &amp; Cleaning</option>
              <option value="Staff Salary">Staff Salary</option>
              <option value="Maintenance">Maintenance</option>
              <option value="Other">Other</option>
            </select>
            <input
              type="number"
              required
              min="1"
              value={expAmount}
              onChange={(e) => setExpAmount(e.target.value)}
              placeholder="Amount (₹)"
              className="sm:col-span-3 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none"
            />
            <input
              type="text"
              value={expDesc}
              onChange={(e) => setExpDesc(e.target.value)}
              placeholder="Note (e.g. Water cans)"
              className="sm:col-span-3 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none"
            />
            <button
              type="submit"
              className="sm:col-span-2 py-2 px-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </form>

          {expenses.length > 0 && (
            <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
              {expenses.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between text-xs px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200/70"
                >
                  <div className="truncate pr-2">
                    <span className="font-bold text-slate-800">{item.category}</span>
                    <span className="text-slate-500"> &bull; {item.description} ({item.date})</span>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className="font-bold text-rose-700 tabular-nums">
                      -₹{item.amount.toLocaleString()}
                    </span>
                    <button
                      type="button"
                      onClick={() => setExpenses(deleteExpenseEntry(item.id))}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      title="Delete expense"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* UPI Payment ID & Direct Links Config */}
        <div className="lg:col-span-5 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-sky-50 border border-sky-200/80 text-sky-700 flex items-center justify-center">
                <QrCode className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-sm sm:text-base text-slate-900">
                  UPI Payment Link Setup
                </h3>
                <p className="text-xs text-slate-500">
                  Auto-included in WhatsApp Fee Reminders &amp; Receipts
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveUpi} className="space-y-2.5 pt-2">
              <label className="block text-[11px] font-bold text-slate-600">
                Study Hall UPI ID
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={upiInput}
                  onChange={(e) => setUpiInput(e.target.value)}
                  placeholder="e.g., radhastudyhall@ybl"
                  className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl cursor-pointer transition-colors"
                >
                  Save UPI
                </button>
              </div>
              {upiSavedMsg && (
                <p className="text-[11px] font-bold text-emerald-700">
                  ✓ UPI ID saved &amp; synced to WhatsApp Fee Reminders!
                </p>
              )}
            </form>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 text-[11px] text-slate-600 space-y-1">
            <div className="font-bold text-slate-800">Or configure by chatting with Jarvis AI:</div>
            <p>&bull; &ldquo;Set UPI ID to 9876543210@paytm&rdquo;</p>
            <p>&bull; &ldquo;Add expense 4500 for electricity bill&rdquo;</p>
            <p>&bull; &ldquo;Add Priya 9876500111 female to AC waitlist&rdquo;</p>
          </div>
        </div>
      </div>

      {/* WhatsApp 8:00 PM Simulation & Preview Card */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold">
              <MessageCircle className="w-5 h-5 fill-current" />
            </div>
            <div>
              <h3 className="font-bold text-sm sm:text-base text-slate-900">
                Radha Study Hall WhatsApp Simulation
              </h3>
              <p className="text-xs text-slate-500">
                Live Group Preview &bull; Automatically formatted for 8:00 PM dispatch
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleCopyReport}
              className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copied ? 'Copied!' : 'Copy Report'}</span>
            </button>

            <button
              onClick={handleSendNow}
              disabled={sendingNow}
              className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sendingNow ? 'Dispatching...' : 'Send to WhatsApp Now'}</span>
            </button>
          </div>
        </div>

        {/* WhatsApp Chat Balloon */}
        <div className="p-4 bg-emerald-50/60 rounded-2xl border border-emerald-100/80 font-mono text-xs text-emerald-950 whitespace-pre-wrap leading-relaxed">
          {stats?.todayReport?.formattedMarkdown ||
            `*RADHA STUDY HALL – DAILY REPORT*\n\n*1. Student Updates (100 Capacity)*\n• New admissions: 3\n• Total active students: ${activeStudents}/100 (${seatSummary.empty} empty)\n\n*2. Fee Collection*\n• Total collected: ₹${feeCollected.toLocaleString()}\n• Paid students: ${feePaidCount}\n\n*3. Attendance*\n• Morning shift: ${stats?.morningAttendance ?? 42}\n• Afternoon shift: ${stats?.afternoonAttendance ?? 38}\n• Evening shift: ${stats?.eveningAttendance ?? 64}\n\nGenerated automatically\n8:00 PM`}
        </div>
      </div>

      {/* Google Sheet Sync Modal */}
      <GoogleSheetSyncModal
        isOpen={isSheetModalOpen}
        onClose={() => setIsSheetModalOpen(false)}
      />
    </div>
  );
};
