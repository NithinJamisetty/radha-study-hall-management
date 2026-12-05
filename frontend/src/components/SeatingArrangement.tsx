import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Search,
  UserPlus,
  UserCheck,
  X,
  Phone,
  Clock,
  IndianRupee,
  Calendar,
  KeyRound,
  GraduationCap,
  CheckCircle2,
  AlertCircle,
  Wind,
  Fan,
  Zap,
  LayoutGrid,
  List,
  Edit3,
  Trash2,
  MessageCircle,
  Sparkles,
  RotateCcw,
  DoorOpen,
  Compass,
  Box,
  Download,
  FileText,
  Undo2,
  ClipboardList,
  Plus,
  Upload,
  Eraser
} from 'lucide-react';
import {
  SeatRecord,
  SeatOccupant,
  Gender,
  ShiftType,
  ZoneType,
  fetchSeats,
  assignSeat,
  vacateSeat,
  addChairs,
  clearAllSeats,
  bulkImportSeats,
  importSeatsExcelFile,
  resetSeatsToDefault,
  undoLastSeatChange,
  getSeatExpiryStatus,
  getSeatSummary
} from '../services/seatService.ts';
import { parseSeatSpreadsheetFile } from '../utils/excelSeatParser.ts';
import {
  buildWhatsAppAdmissionReceiptText,
  buildWhatsAppFeeReminderText,
  exportSeatsToXlsx
} from '../utils/excelSeatExporter.ts';
import {
  WaitlistEntry,
  addWaitlistEntry,
  getWaitlist,
  removeWaitlistEntry
} from '../services/operationsStore.ts';
import { api } from '../services/api.ts';

interface SeatingArrangementProps {
  seats?: SeatRecord[];
  onSeatsChanged?: (updatedSeats?: SeatRecord[]) => void;
}

type StatusFilter = 'ALL' | 'MALE' | 'FEMALE' | 'EMPTY' | 'FEE_PENDING' | 'EXPIRING';

function formatChairShortName(fullName: string): string {
  const cleaned = fullName
    .replace(/^(?:(?:mr|mrs|ms|miss|dr|prof|sri|smt|shri|kumari|mx)\.?\s+)+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'Student';
  const words = cleaned.split(' ').filter(Boolean);
  if (
    words.length > 1 &&
    words[0].replace(/[^a-zA-Z]/g, '').length <= 2 &&
    /[a-zA-Z]{2,}/.test(words[1])
  ) {
    return words[1].replace(/[.,]+$/, '');
  }
  return words[0].replace(/[.,]+$/, '') || cleaned;
}

/**
 * Light Blue & Light Purple 3D Study Chair + Desk Visual.
 * Male = Light Blue (#E0F2FE / #7DD3FC), Female = Light Purple (#F3E8FF / #D8B4FE), Empty = Crisp White Outline.
 */
const ChairVisual: React.FC<{
  status: 'OCCUPIED' | 'EMPTY';
  gender?: Gender;
  seatCode: string;
  isSelected?: boolean;
  size?: 'sm' | 'md' | 'lg';
}> = ({ status, gender, seatCode, isSelected = false, size = 'md' }) => {
  const isMale = status === 'OCCUPIED' && gender === 'male';
  const isFemale = status === 'OCCUPIED' && gender === 'female';

  const dimensions =
    size === 'lg' ? 'w-14 h-14' : size === 'sm' ? 'w-9 h-9' : 'w-12 h-12 sm:w-[52px] sm:h-[52px]';

  const deskTop = isMale ? '#BAE6FD' : isFemale ? '#E9D5FF' : '#E2E8F0';
  const deskDepth = isMale ? '#7DD3FC' : isFemale ? '#D8B4FE' : '#CBD5E1';
  const seatTop = isMale ? '#F0F9FF' : isFemale ? '#FAF5FF' : '#FFFFFF';
  const seatLip = isMale ? '#BAE6FD' : isFemale ? '#E9D5FF' : '#E2E8F0';
  const backTop = isMale ? '#E0F2FE' : isFemale ? '#F3E8FF' : '#F8FAFC';
  const backBase = isMale ? '#7DD3FC' : isFemale ? '#D8B4FE' : '#CBD5E1';
  const armrestFill = isMale ? '#E0F2FE' : isFemale ? '#F3E8FF' : '#F1F5F9';
  const strokeCol = isMale ? '#38BDF8' : isFemale ? '#C084FC' : '#CBD5E1';

  return (
    <div
      className={`relative flex flex-col items-center justify-center ${dimensions} select-none transition-transform duration-200 ${
        isSelected ? '-translate-y-1.5 scale-110' : 'group-hover:-translate-y-1'
      }`}
    >
      <svg
        viewBox="0 0 64 64"
        className={`w-full h-full ${
          isMale
            ? 'drop-shadow-[0_4px_7px_rgba(56,189,248,0.18)]'
            : isFemale
            ? 'drop-shadow-[0_4px_7px_rgba(192,132,252,0.18)]'
            : 'drop-shadow-[0_3px_5px_rgba(15,23,42,0.05)]'
        }`}
        aria-hidden="true"
      >
        <ellipse cx="32" cy="56" rx="20" ry="4" fill="#0f172a" opacity="0.06" />

        {/* 3D Desk Top */}
        <rect x="8" y="6" width="48" height="6" rx="2.5" fill={deskDepth} />
        <rect x="8" y="3" width="48" height="6.5" rx="3" fill={deskTop} stroke={strokeCol} strokeWidth="0.9" />

        {/* Armrests */}
        <rect x="8.5" y="21" width="7.5" height="23" rx="3.5" fill={seatLip} />
        <rect
          x="8.5"
          y="19"
          width="7.5"
          height="21"
          rx="3.5"
          fill={armrestFill}
          stroke={strokeCol}
          strokeWidth="1"
        />

        <rect x="48" y="21" width="7.5" height="23" rx="3.5" fill={seatLip} />
        <rect
          x="48"
          y="19"
          width="7.5"
          height="21"
          rx="3.5"
          fill={armrestFill}
          stroke={strokeCol}
          strokeWidth="1"
        />

        {/* Seat Cushion */}
        <rect x="15" y="21" width="34" height="23" rx="7" fill={seatLip} />
        <rect
          x="15"
          y="16"
          width="34"
          height="23"
          rx="7"
          fill={seatTop}
          stroke={strokeCol}
          strokeWidth="1.2"
          strokeDasharray={status === 'EMPTY' ? '3 2' : undefined}
        />

        {/* Backrest */}
        <rect x="13.5" y="39" width="37" height="15" rx="6.5" fill={backBase} />
        <rect
          x="13.5"
          y="36"
          width="37"
          height="14.5"
          rx="6.5"
          fill={backTop}
          stroke={strokeCol}
          strokeWidth="1.2"
        />

        {status === 'OCCUPIED' && (
          <>
            <path
              d="M21 21.5 H43"
              stroke="#ffffff"
              strokeOpacity="0.85"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <path
              d="M20 40.5 H44"
              stroke="#ffffff"
              strokeOpacity="0.7"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </>
        )}
      </svg>

      <span
        className={`-mt-1.5 px-1.5 py-0.2 rounded-md font-mono text-[9px] font-bold tracking-tight leading-tight border ${
          isMale
            ? 'bg-sky-50 text-sky-800 border-sky-200'
            : isFemale
            ? 'bg-purple-50 text-purple-800 border-purple-200'
            : 'bg-white text-slate-500 border-slate-200'
        }`}
      >
        {seatCode}
      </span>
    </div>
  );
};

export const SeatingArrangement: React.FC<SeatingArrangementProps> = ({
  seats: initialSeats,
  onSeatsChanged
}) => {
  const [seats, setSeats] = useState<SeatRecord[]>(() => initialSeats || []);
  const [savingSeat, setSavingSeat] = useState(false);

  useEffect(() => {
    if (initialSeats && initialSeats.length > 0) {
      setSeats(initialSeats);
    } else {
      fetchSeats()
        .then((loaded) => setSeats(loaded))
        .catch(() => {});
    }
  }, [initialSeats]);
  const [selectedZone, setSelectedZone] = useState<'ALL' | ZoneType>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [shiftFilter, setShiftFilter] = useState<'ALL' | ShiftType>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'floor' | 'list'>('floor');
  const [is3DStage, setIs3DStage] = useState<boolean>(true);
  const [selectedSeatNumber, setSelectedSeatNumber] = useState<number | null>(1);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);

  const handleSelectSeat = (seatNumber: number) => {
    setSelectedSeatNumber(seatNumber);
    setMobileInspectorOpen(true);
  };

  const [isEditing, setIsEditing] = useState(false);
  const [formName, setFormName] = useState('');
  const [formGender, setFormGender] = useState<Gender>('male');
  const [formPhone, setFormPhone] = useState('');
  const [formShift, setFormShift] = useState<ShiftType>('Full Day');
  const [formFee, setFormFee] = useState('2200');
  const [formFeeStatus, setFormFeeStatus] = useState<'PAID' | 'PENDING'>('PAID');
  const [formLocker, setFormLocker] = useState('');
  const [formExam, setFormExam] = useState('UPSC CSE');
  const [formNotes, setFormNotes] = useState('');
  const [secEnabled, setSecEnabled] = useState(false);
  const [secName, setSecName] = useState('');
  const [secGender, setSecGender] = useState<Gender>('female');
  const [secPhone, setSecPhone] = useState('+91 ');
  const [secShift, setSecShift] = useState<ShiftType>('Evening');
  const [secFee, setSecFee] = useState('1400');
  const [secFeeStatus, setSecFeeStatus] = useState<'PAID' | 'PENDING'>('PAID');
  const [showWaitlist, setShowWaitlist] = useState(false);
  const [waitlist, setWaitlist] = useState<WaitlistEntry[]>(() => getWaitlist());
  const [wlName, setWlName] = useState('');
  const [wlPhone, setWlPhone] = useState('+91 ');
  const [wlGender, setWlGender] = useState<Gender>('male');
  const [wlZone, setWlZone] = useState<ZoneType | 'ANY'>('AC');
  const [wlShift, setWlShift] = useState<ShiftType>('Full Day');
  const [wlExam, setWlExam] = useState('Competitive Exams');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [showAddChairs, setShowAddChairs] = useState(false);
  const [addChairZone, setAddChairZone] = useState<ZoneType | 'BOTH'>('NON_AC');
  const [addChairCount, setAddChairCount] = useState('5');
  const [replaceOnUpload, setReplaceOnUpload] = useState(false);
  const seatFileInputRef = useRef<HTMLInputElement>(null);

  const summary = useMemo(() => getSeatSummary(seats), [seats]);

  const selectedSeat = useMemo(
    () => seats.find((s) => s.seatNumber === selectedSeatNumber) || null,
    [seats, selectedSeatNumber]
  );

  useEffect(() => {
    if (!selectedSeat) return;
    setIsEditing(false);
    if (selectedSeat.status === 'OCCUPIED' && selectedSeat.occupant) {
      const o = selectedSeat.occupant;
      setFormName(o.name);
      setFormGender(o.gender);
      setFormPhone(o.phone);
      setFormShift(o.shift);
      setFormFee(String(o.monthlyFee));
      setFormFeeStatus(o.feeStatus);
      setFormLocker(o.lockerNumber || '');
      setFormExam(o.examTarget || 'UPSC CSE');
      setFormNotes(o.notes || '');
      if (selectedSeat.secondaryOccupant?.name) {
        const sec = selectedSeat.secondaryOccupant;
        setSecEnabled(true);
        setSecName(sec.name);
        setSecGender(sec.gender);
        setSecPhone(sec.phone);
        setSecShift(sec.shift);
        setSecFee(String(sec.monthlyFee));
        setSecFeeStatus(sec.feeStatus);
      } else {
        setSecEnabled(false);
        setSecName('');
        setSecGender('female');
        setSecPhone('+91 ');
        setSecShift('Evening');
        setSecFee(selectedSeat.isAcZone ? '1400' : '950');
        setSecFeeStatus('PAID');
      }
    } else {
      setFormName('');
      setFormGender('male');
      setFormPhone('+91 ');
      setFormShift('Full Day');
      setFormFee(selectedSeat.isAcZone ? '2200' : '1500');
      setFormFeeStatus('PAID');
      setFormLocker('');
      setFormExam('UPSC CSE');
      setFormNotes('');
      setSecEnabled(false);
      setSecName('');
    }
  }, [selectedSeat]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const matchesFilter = (seat: SeatRecord): boolean => {
    if (selectedZone !== 'ALL' && seat.zone !== selectedZone) return false;
    if (statusFilter === 'EMPTY' && seat.status !== 'EMPTY') return false;
    if (statusFilter === 'MALE' && (seat.status !== 'OCCUPIED' || seat.occupant?.gender !== 'male'))
      return false;
    if (
      statusFilter === 'FEMALE' &&
      (seat.status !== 'OCCUPIED' || seat.occupant?.gender !== 'female')
    )
      return false;
    if (
      statusFilter === 'FEE_PENDING' &&
      (seat.status !== 'OCCUPIED' || seat.occupant?.feeStatus !== 'PENDING')
    )
      return false;
    if (statusFilter === 'EXPIRING') {
      if (seat.status !== 'OCCUPIED' || !seat.occupant) return false;
      const exp = getSeatExpiryStatus(seat.occupant);
      if (exp !== 'OVERDUE' && exp !== 'EXPIRING_SOON') return false;
    }

    if (shiftFilter !== 'ALL') {
      const primaryMatches = seat.occupant?.shift === shiftFilter;
      const secMatches = seat.secondaryOccupant?.shift === shiftFilter;
      if (seat.status !== 'OCCUPIED' || (!primaryMatches && !secMatches)) return false;
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const seatStr = `${seat.seatCode} ${seat.seatNumber} ${seat.hall}`.toLowerCase();
      const occStr = seat.occupant
        ? `${seat.occupant.name} ${seat.occupant.phone} ${seat.occupant.examTarget} ${seat.occupant.lockerNumber || ''} ${seat.secondaryOccupant?.name || ''}`.toLowerCase()
        : 'empty available vacant';
      if (!seatStr.includes(q) && !occStr.includes(q)) return false;
    }

    return true;
  };

  const filteredSeats = useMemo(
    () => seats.filter(matchesFilter),
    [seats, selectedZone, statusFilter, shiftFilter, searchQuery]
  );

  const zoneSections = useMemo(() => {
    const zonesToShow: ZoneType[] =
      selectedZone === 'ALL' ? ['AC', 'NON_AC'] : [selectedZone];

    return zonesToShow.map((zone) => {
      const zoneSeats = seats.filter((s) => s.zone === zone);
      const rowMap = new Map<string, SeatRecord[]>();
      for (const s of zoneSeats) {
        const list = rowMap.get(s.rowLabel) || [];
        list.push(s);
        rowMap.set(s.rowLabel, list);
      }
      const meta = summary.halls.find((h) => h.zone === zone)!;
      return {
        zone,
        meta,
        isAc: zone === 'AC',
        rows: Array.from(rowMap.entries())
      };
    });
  }, [seats, selectedZone, summary]);

  const handleFindNextEmpty = () => {
    const candidate = seats.find(
      (s) => s.status === 'EMPTY' && (selectedZone === 'ALL' || s.zone === selectedZone)
    );
    if (candidate) {
      handleSelectSeat(candidate.seatNumber);
      showToast(`Selected empty chair: ${candidate.seatCode} (${candidate.hall})`);
    } else {
      showToast('No empty seats available in this zone!');
    }
  };

  const handleAssignOrUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSeat || !formName.trim() || savingSeat) return;

    const today = new Date().toISOString().split('T')[0];
    const nextMonth = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const occupant: SeatOccupant = {
      name: formName.trim(),
      gender: formGender,
      phone: formPhone.trim() || '+91 9800000000',
      shift: formShift,
      monthlyFee: parseInt(formFee, 10) || (selectedSeat.isAcZone ? 2200 : 1500),
      feeStatus: formFeeStatus,
      lockerNumber: formLocker.trim() || undefined,
      admissionDate: selectedSeat.occupant?.admissionDate || today,
      validUntil: selectedSeat.occupant?.validUntil || nextMonth,
      examTarget: formExam.trim() || 'Competitive Exams',
      notes: formNotes.trim() || undefined
    };

    const secondaryOccupant: SeatOccupant | null =
      secEnabled && secName.trim()
        ? {
            name: secName.trim(),
            gender: secGender,
            phone: secPhone.trim() || '+91 9800000000',
            shift: secShift,
            monthlyFee: parseInt(secFee, 10) || (selectedSeat.isAcZone ? 1400 : 950),
            feeStatus: secFeeStatus,
            admissionDate: selectedSeat.secondaryOccupant?.admissionDate || today,
            validUntil: selectedSeat.secondaryOccupant?.validUntil || nextMonth,
            examTarget: selectedSeat.secondaryOccupant?.examTarget || 'Competitive Exams'
          }
        : null;

    setSavingSeat(true);
    try {
      const updated = await assignSeat(selectedSeat.seatNumber, occupant, secondaryOccupant);
      setSeats(updated);
      setIsEditing(false);
      onSeatsChanged?.(updated);
      showToast(
        `${selectedSeat.seatCode} assigned to ${occupant.name}${
          secondaryOccupant ? ` + ${secondaryOccupant.name} (2 Shifts)` : ''
        } (${occupant.gender === 'male' ? 'Male • Light Blue' : 'Female • Light Purple'})`
      );
    } catch {
      showToast('Failed to save chair assignment. Check login session.');
    } finally {
      setSavingSeat(false);
    }
  };

  const handleVacateSeat = async () => {
    if (!selectedSeat || selectedSeat.status !== 'OCCUPIED' || savingSeat) return;
    const prevName = selectedSeat.occupant?.name || 'student';
    const vacatedZone = selectedSeat.zone;
    const vacatedCode = selectedSeat.seatCode;
    setSavingSeat(true);
    try {
      const updated = await vacateSeat(selectedSeat.seatNumber);
      setSeats(updated);
      setIsEditing(false);
      onSeatsChanged?.(updated);
      const latestWaitlist = getWaitlist();
      setWaitlist(latestWaitlist);
      const waitingMatches = latestWaitlist.filter(
        (w) => w.preferredZone === 'ANY' || w.preferredZone === vacatedZone
      );
      if (waitingMatches.length > 0) {
        setShowWaitlist(true);
        showToast(
          `Chair ${vacatedCode} vacated (${prevName} removed) • ${waitingMatches.length} student waiting for ${vacatedZone} seat!`
        );
      } else {
        showToast(`Chair ${vacatedCode} vacated (${prevName} removed)`);
      }
    } catch {
      showToast('Failed to vacate chair.');
    } finally {
      setSavingSeat(false);
    }
  };

  const handleAddToWaitlist = (e: React.FormEvent) => {
    e.preventDefault();
    if (!wlName.trim()) return;
    const updated = addWaitlistEntry({
      name: wlName.trim(),
      gender: wlGender,
      phone: wlPhone.trim() || '+91 9800000000',
      preferredZone: wlZone,
      preferredShift: wlShift,
      examTarget: wlExam.trim() || 'Competitive Exams'
    });
    setWaitlist(updated);
    setWlName('');
    setWlPhone('+91 ');
    showToast('Added enquiry to Waiting List');
  };

  const handleAssignFromWaitlist = async (entry: WaitlistEntry) => {
    if (savingSeat) return;
    const target = seats.find(
      (s) => s.status === 'EMPTY' && (entry.preferredZone === 'ANY' || s.zone === entry.preferredZone)
    );
    if (!target) {
      showToast(`No empty ${entry.preferredZone === 'ANY' ? '' : entry.preferredZone + ' '}seat available yet.`);
      return;
    }
    const today = new Date().toISOString().split('T')[0];
    const nextMonth = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
    const defaultFee = target.isAcZone
      ? entry.preferredShift === 'Full Day'
        ? 2200
        : 1400
      : entry.preferredShift === 'Full Day'
      ? 1500
      : 950;

    setSavingSeat(true);
    try {
      const updated = await assignSeat(target.seatNumber, {
        name: entry.name,
        gender: entry.gender,
        phone: entry.phone,
        shift: entry.preferredShift,
        monthlyFee: defaultFee,
        feeStatus: 'PAID',
        admissionDate: today,
        validUntil: nextMonth,
        examTarget: entry.examTarget
      });
      setSeats(updated);
      setWaitlist(removeWaitlistEntry(entry.id));
      onSeatsChanged?.(updated);
      setSelectedSeatNumber(target.seatNumber);
      showToast(`Assigned ${entry.name} from Waitlist to ${target.seatCode}`);
    } catch {
      showToast('Failed to assign waitlist student.');
    } finally {
      setSavingSeat(false);
    }
  };

  const handleToggleFeeStatus = async () => {
    if (!selectedSeat || !selectedSeat.occupant || savingSeat) return;
    const nextStatus: 'PAID' | 'PENDING' =
      selectedSeat.occupant.feeStatus === 'PAID' ? 'PENDING' : 'PAID';
    const today = new Date().toISOString().split('T')[0];
    const nextMonth = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
    const nextValidUntil =
      nextStatus === 'PAID' && (!selectedSeat.occupant.validUntil || selectedSeat.occupant.validUntil < today)
        ? nextMonth
        : selectedSeat.occupant.validUntil;
    setSavingSeat(true);
    try {
      const updated = await assignSeat(selectedSeat.seatNumber, {
        ...selectedSeat.occupant,
        feeStatus: nextStatus,
        validUntil: nextValidUntil
      });
      setSeats(updated);
      onSeatsChanged?.(updated);
      showToast(`Chair ${selectedSeat.seatCode} fee marked as ${nextStatus}`);
    } catch {
      showToast('Failed to update fee status.');
    } finally {
      setSavingSeat(false);
    }
  };

  const handleClearAllSeats = async () => {
    if (savingSeat) return;
    if (!window.confirm(`Reset all ${seats.length} chairs to blank (empty)? You can restore them with Undo.`)) {
      return;
    }
    setSavingSeat(true);
    try {
      const cleared = await clearAllSeats();
      setSeats(cleared);
      onSeatsChanged?.(cleared);
      showToast(`Cleared all ${cleared.length} seats to blank (White/Empty)`);
    } catch {
      showToast('Failed to clear seating.');
    } finally {
      setSavingSeat(false);
    }
  };

  const handleResetDemoSeats = async () => {
    if (savingSeat) return;
    setSavingSeat(true);
    try {
      const reset = await resetSeatsToDefault();
      setSeats(reset);
      onSeatsChanged?.(reset);
      showToast('Restored 100-seat layout (55 AC • 45 Non-AC)');
    } catch {
      showToast('Failed to reset layout.');
    } finally {
      setSavingSeat(false);
    }
  };

  const handleAddChairsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const count = Number.parseInt(addChairCount, 10);
    if (!Number.isFinite(count) || count < 1 || savingSeat) return;
    setSavingSeat(true);
    try {
      const res = await addChairs(addChairZone, count);
      setSeats(res.seats);
      onSeatsChanged?.(res.seats);
      setShowAddChairs(false);
      const parts: string[] = [];
      if (res.addedAc > 0) parts.push(`+${res.addedAc} AC`);
      if (res.addedNonAc > 0) parts.push(`+${res.addedNonAc} Non-AC`);
      showToast(`Added ${res.addedAc + res.addedNonAc} chairs (${parts.join(', ')}) — now ${res.seats.length} total`);
    } catch {
      showToast('Failed to add chairs.');
    } finally {
      setSavingSeat(false);
    }
  };

  const handleQuickExcelUpload = async (file: File) => {
    if (savingSeat) return;
    setSavingSeat(true);
    try {
      const lower = file.name.toLowerCase();
      let res;
      if (lower.endsWith('.xls') && api.isBackendAvailable()) {
        res = await importSeatsExcelFile(file, [], replaceOnUpload);
      } else {
        const parsed = await parseSeatSpreadsheetFile(file);
        if (parsed.rows.length === 0) {
          showToast(parsed.warnings[0] || `No valid student rows found in ${file.name}`);
          return;
        }
        res = await bulkImportSeats(parsed.rows, replaceOnUpload);
      }
      setSeats(res.seats);
      onSeatsChanged?.(res.seats);
      const addedTxt = res.addedChairsCount && res.addedChairsCount > 0 ? ` (+${res.addedChairsCount} chairs added)` : '';
      showToast(`Updated ${res.updatedCount} seats from ${file.name}${addedTxt}`);
    } catch (err: any) {
      showToast(err?.message || `Failed to import ${file.name}`);
    } finally {
      setSavingSeat(false);
    }
  };

  const handleUndoSeatChange = async () => {
    if (savingSeat) return;
    setSavingSeat(true);
    try {
      const restored = await undoLastSeatChange();
      setSeats(restored);
      onSeatsChanged?.(restored);
      showToast(`Reverted last seat change across all ${restored.length} seats`);
    } catch (err: any) {
      showToast(err?.message || 'No previous seat change available to undo');
    } finally {
      setSavingSeat(false);
    }
  };

  const handleExportExcel = () => {
    const outName = exportSeatsToXlsx(seats);
    showToast(`Exported ${outName}`);
  };

  const acZone = summary.halls.find((h) => h.zone === 'AC');
  const nonAcZone = summary.halls.find((h) => h.zone === 'NON_AC');
  const malePct = summary.total > 0 ? (summary.maleCount / summary.total) * 100 : 0;
  const femalePct = summary.total > 0 ? (summary.femaleCount / summary.total) * 100 : 0;

  return (
    <div className="space-y-5 max-w-7xl mx-auto animate-fade-in">
      {toastMsg && (
        <div className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 px-4 py-3 bg-slate-900 text-white text-xs font-bold rounded-2xl shadow-xl border border-emerald-500/40 flex items-center gap-2.5 animate-fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* 1. HEADER & LIVE CAPACITY STRIP */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/70 text-[11px] font-bold">
              <Sparkles className="w-3.5 h-3.5" />
              {summary.total} Seats Total &bull; {acZone?.total ?? 55} AC + {nonAcZone?.total ?? 45} Non-AC
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Interactive Seating Arrangement
            </h2>
            <p className="text-xs text-slate-500">
              Click any chair to inspect assigned student details or assign an empty seat.{' '}
              <span className="font-bold text-sky-700">Light Blue = Male</span> &bull;{' '}
              <span className="font-bold text-purple-700">Light Purple = Female</span> &bull;{' '}
              <span className="font-semibold text-slate-500">White = Empty</span>
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div className="px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200/80">
              <div className="text-[10px] font-bold uppercase text-slate-500">Taken / Total</div>
              <div className="text-lg font-black text-slate-900 mt-0.5 tabular-nums">
                {summary.occupied}
                <span className="text-xs font-semibold text-slate-400 ml-1">/ {summary.total}</span>
              </div>
            </div>

            <div className="px-3.5 py-2.5 rounded-2xl bg-sky-50/80 border border-sky-200/80">
              <div className="text-[10px] font-bold uppercase text-sky-700 flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-sky-300 border border-sky-400" />
                Male
              </div>
              <div className="text-lg font-black text-sky-900 mt-0.5 tabular-nums">
                {summary.maleCount}
              </div>
            </div>

            <div className="px-3.5 py-2.5 rounded-2xl bg-purple-50/80 border border-purple-200/80">
              <div className="text-[10px] font-bold uppercase text-purple-700 flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-purple-300 border border-purple-400" />
                Female
              </div>
              <div className="text-lg font-black text-purple-900 mt-0.5 tabular-nums">
                {summary.femaleCount}
              </div>
            </div>

            <div className="px-3.5 py-2.5 rounded-2xl bg-emerald-50/70 border border-emerald-200/70">
              <div className="text-[10px] font-bold uppercase text-emerald-700">Empty Free</div>
              <div className="text-lg font-black text-emerald-900 mt-0.5 tabular-nums">
                {summary.empty}
              </div>
            </div>

            <div className="col-span-2 sm:col-span-1 px-3.5 py-2.5 rounded-2xl bg-teal-50/80 border border-teal-200/80">
              <div className="text-[10px] font-bold uppercase text-teal-700">AC / Non-AC</div>
              <div className="text-xs font-bold text-slate-900 mt-1 tabular-nums">
                {acZone?.occupied ?? 0}/{acZone?.total ?? 55} AC &bull; {nonAcZone?.occupied ?? 0}/{nonAcZone?.total ?? 45} Non-AC
              </div>
            </div>
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-slate-100 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                <span className="w-3 h-3 rounded-sm bg-sky-100 border border-sky-400" />
                Male ({summary.maleCount})
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                <span className="w-3 h-3 rounded-sm bg-purple-100 border border-purple-400" />
                Female ({summary.femaleCount})
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-500">
                <span className="w-3 h-3 rounded-sm bg-white border border-dashed border-slate-300" />
                Empty ({summary.empty})
              </span>
            </div>
            <span className="font-mono text-[11px] font-bold text-slate-600">
              {summary.occupancyRate}% Occupied &bull; {summary.feePendingCount} Fee Pending
            </span>
          </div>

          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden flex">
            <div
              style={{ width: `${malePct}%` }}
              className="h-full bg-sky-300 transition-all duration-300"
            />
            <div
              style={{ width: `${femalePct}%` }}
              className="h-full bg-purple-300 transition-all duration-300"
            />
          </div>
        </div>
      </div>

      {/* 2. FILTER BAR */}
      <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs space-y-3.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 md:pb-0">
            <button
              onClick={() => setSelectedZone('ALL')}
              className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                selectedZone === 'ALL'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              All {summary.total} Seats
            </button>
            <button
              onClick={() => setSelectedZone('AC')}
              className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 ${
                selectedZone === 'AC'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <Wind className="w-3.5 h-3.5" />
              <span>AC Wing ({acZone?.total ?? 55})</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                  selectedZone === 'AC'
                    ? 'bg-white/20 text-white'
                    : 'bg-emerald-100 text-emerald-700'
                }`}
              >
                {acZone?.empty ?? 0} free
              </span>
            </button>
            <button
              onClick={() => setSelectedZone('NON_AC')}
              className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 ${
                selectedZone === 'NON_AC'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <Fan className="w-3.5 h-3.5" />
              <span>Non-AC Wing ({nonAcZone?.total ?? 45})</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                  selectedZone === 'NON_AC'
                    ? 'bg-white/20 text-white'
                    : 'bg-teal-100 text-teal-700'
                }`}
              >
                {nonAcZone?.empty ?? 0} free
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px] md:w-52">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search student or AC-04..."
                className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 rounded-xl focus:outline-none focus:border-emerald-500"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleFindNextEmpty}
              className="px-3.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Find Empty</span>
            </button>

            {viewMode === 'floor' && (
              <button
                type="button"
                onClick={() => setIs3DStage((v) => !v)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer border ${
                  is3DStage
                    ? 'bg-slate-900 text-emerald-400 border-slate-900'
                    : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                }`}
                title="Toggle 3D Perspective Stage"
              >
                <Box className="w-3.5 h-3.5" />
                <span>3D Chairs</span>
              </button>
            )}

            <div className="flex items-center bg-slate-100 p-1 rounded-xl">
              <button
                onClick={() => setViewMode('floor')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer transition-all ${
                  viewMode === 'floor' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Chairs</span>
              </button>
              <button
                onClick={() => setViewMode('list')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer transition-all ${
                  viewMode === 'list' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">List</span>
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                {
                  id: 'ALL',
                  label: `All (${summary.total})`,
                  activeClass: 'bg-emerald-600 text-white border-emerald-600'
                },
                {
                  id: 'MALE',
                  label: `Male • Light Blue (${summary.maleCount})`,
                  activeClass: 'bg-sky-100 text-sky-900 border-sky-300'
                },
                {
                  id: 'FEMALE',
                  label: `Female • Light Purple (${summary.femaleCount})`,
                  activeClass: 'bg-purple-100 text-purple-900 border-purple-300'
                },
                {
                  id: 'EMPTY',
                  label: `Empty (${summary.empty})`,
                  activeClass: 'bg-slate-200 text-slate-900 border-slate-300'
                },
                {
                  id: 'FEE_PENDING',
                  label: `Fee Pending (${summary.feePendingCount})`,
                  activeClass: 'bg-amber-100 text-amber-900 border-amber-300'
                },
                {
                  id: 'EXPIRING',
                  label: `Due / Expiring (${summary.overdueCount + summary.expiringSoonCount})`,
                  activeClass: 'bg-rose-100 text-rose-900 border-rose-300'
                }
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-1 rounded-xl text-[11px] font-bold transition-all cursor-pointer border ${
                  statusFilter === f.id
                    ? f.activeClass
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={shiftFilter}
              onChange={(e) => setShiftFilter(e.target.value as 'ALL' | ShiftType)}
              className="px-3 py-1 text-[11px] font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:outline-none"
            >
              <option value="ALL">All Shifts</option>
              <option value="Full Day">Full Day</option>
              <option value="Morning">Morning (6AM–12PM)</option>
              <option value="Afternoon">Afternoon (12PM–5PM)</option>
              <option value="Evening">Evening (5PM–11PM)</option>
            </select>

            <button
              type="button"
              onClick={() => {
                setWaitlist(getWaitlist());
                setShowWaitlist((v) => !v);
              }}
              title="View or manage student Waiting List"
              className={`px-2.5 py-1 rounded-xl text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer border ${
                showWaitlist
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-sky-50 hover:bg-sky-100 text-sky-800 border-sky-200'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>Waitlist ({waitlist.length})</span>
            </button>

            <input
              ref={seatFileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.tsv"
              className="hidden"
              onChange={(e) => {
                const picked = e.target.files?.[0];
                e.target.value = '';
                if (picked) void handleQuickExcelUpload(picked);
              }}
            />

            <button
              type="button"
              onClick={() => setShowAddChairs((v) => !v)}
              title="Increase AC or Non-AC chairs"
              className={`px-2.5 py-1 rounded-xl text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer border ${
                showAddChairs
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-teal-50 hover:bg-teal-100 text-teal-800 border-teal-200'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Chairs</span>
            </button>

            <button
              type="button"
              onClick={() => seatFileInputRef.current?.click()}
              disabled={savingSeat}
              title="Upload Excel / CSV to update seating names (auto-expands chairs if needed)"
              className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-xl text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5 text-indigo-600" />
              <span>Upload Excel</span>
            </button>

            <button
              type="button"
              onClick={() => setReplaceOnUpload((v) => !v)}
              title="Toggle whether Excel Upload merges rows or replaces all seats"
              className={`px-2 py-1 rounded-xl text-[10px] font-bold border transition-colors cursor-pointer ${
                replaceOnUpload
                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                  : 'bg-slate-50 text-slate-600 border-slate-200'
              }`}
            >
              {replaceOnUpload ? 'Replace All' : 'Merge'}
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              title={`Export all ${summary.total} seats to Excel (.xlsx)`}
              className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              <span>Export Excel</span>
            </button>

            <button
              type="button"
              onClick={handleUndoSeatChange}
              title="Undo last seat change"
              className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Undo</span>
            </button>

            <button
              type="button"
              onClick={handleClearAllSeats}
              disabled={savingSeat}
              title="Reset all seating to blank (empty)"
              className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Eraser className="w-3.5 h-3.5" />
              <span>Reset Blank</span>
            </button>

            <button
              onClick={handleResetDemoSeats}
              title="Restore 100-seat demo layout"
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* ADD CHAIRS PANEL */}
      {showAddChairs && (
        <div className="bg-white rounded-3xl p-4 sm:p-5 border border-teal-200/80 shadow-xs animate-fade-in">
          <form onSubmit={handleAddChairsSubmit} className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Increase Hall Seating Capacity</h3>
              <p className="text-[11px] text-slate-500">
                Add extra chairs anytime to AC or Non-AC wing (currently {acZone?.total ?? 55} AC + {nonAcZone?.total ?? 45} Non-AC = {summary.total} seats).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={addChairZone}
                onChange={(e) => setAddChairZone(e.target.value as ZoneType | 'BOTH')}
                className="px-3 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:outline-none"
              >
                <option value="NON_AC">Non-AC Wing</option>
                <option value="AC">AC Wing</option>
                <option value="BOTH">Both (Split Evenly)</option>
              </select>
              <input
                type="number"
                min={1}
                max={200}
                value={addChairCount}
                onChange={(e) => setAddChairCount(e.target.value)}
                className="w-20 px-3 py-1.5 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none"
                aria-label="Number of chairs to add"
              />
              <button
                type="submit"
                disabled={savingSeat}
                className="px-4 py-1.5 bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold rounded-xl flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Chairs</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAddChairs(false)}
                className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* WAITING LIST DRAWER PANEL */}
      {showWaitlist && (
        <div className="bg-white rounded-3xl p-5 border border-sky-200/80 shadow-xs space-y-4 animate-fade-in">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center">
                <ClipboardList className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Study Hall Waiting List ({waitlist.length})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Track walk-in enquiries &amp; assign immediately when an AC or Non-AC chair frees up
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowWaitlist(false)}
              className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleAddToWaitlist} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              type="text"
              required
              value={wlName}
              onChange={(e) => setWlName(e.target.value)}
              placeholder="Student Name"
              className="sm:col-span-3 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none"
            />
            <input
              type="tel"
              value={wlPhone}
              onChange={(e) => setWlPhone(e.target.value)}
              placeholder="+91 98..."
              className="sm:col-span-2 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none"
            />
            <select
              value={wlGender}
              onChange={(e) => setWlGender(e.target.value as Gender)}
              className="sm:col-span-2 px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none"
            >
              <option value="male">Male</option>
              <option value="female">Female</option>
            </select>
            <select
              value={wlZone}
              onChange={(e) => setWlZone(e.target.value as ZoneType | 'ANY')}
              className="sm:col-span-2 px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none"
            >
              <option value="AC">AC Wing</option>
              <option value="NON_AC">Non-AC Wing</option>
              <option value="ANY">Any Wing</option>
            </select>
            <select
              value={wlShift}
              onChange={(e) => setWlShift(e.target.value as ShiftType)}
              className="sm:col-span-1 px-2 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none"
            >
              <option value="Full Day">Full</option>
              <option value="Morning">Morn</option>
              <option value="Afternoon">Aft</option>
              <option value="Evening">Eve</option>
            </select>
            <button
              type="submit"
              className="sm:col-span-2 py-2 px-3 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Lead</span>
            </button>
          </form>

          {waitlist.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">
              No students currently waiting. Add walk-in enquiries above or via AI chat.
            </p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {waitlist.map((w, idx) => (
                <div
                  key={w.id}
                  className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 h-6 rounded-lg bg-slate-900 text-white text-[10px] font-bold flex items-center justify-center">
                      #{idx + 1}
                    </span>
                    <div>
                      <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <span>{w.name}</span>
                        <span
                          className={`px-1.5 py-0.2 rounded-full text-[9px] font-bold ${
                            w.gender === 'female' ? 'bg-purple-100 text-purple-800' : 'bg-sky-100 text-sky-800'
                          }`}
                        >
                          {w.gender === 'female' ? 'Female' : 'Male'}
                        </span>
                        <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-teal-100 text-teal-800">
                          {w.preferredZone}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {w.phone} &bull; {w.preferredShift} &bull; Added {w.createdAt}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleAssignFromWaitlist(w)}
                      className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-[11px] font-bold cursor-pointer"
                    >
                      Assign Free Seat
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        api.openWhatsAppToPhone(
                          w.phone,
                          `Hello ${w.name}, a ${w.preferredZone === 'ANY' ? '' : w.preferredZone + ' '}study seat just became available at Radha Study Hall! Reply YES to confirm your ${w.preferredShift} slot.`
                        )
                      }
                      className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <MessageCircle className="w-3 h-3" />
                      <span>Offer</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setWaitlist(removeWaitlistEntry(w.id))}
                      className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                      title="Remove from waitlist"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. CHAIR FLOOR PLAN + PERSON DETAILS INSPECTOR */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 space-y-6">
          {viewMode === 'floor' ? (
            zoneSections.map((section) => (
              <div
                key={section.zone}
                className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden"
              >
                <div
                  className={`px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 ${
                    section.isAc ? 'bg-teal-50/50' : 'bg-slate-50/70'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-white border border-slate-200/80 flex items-center justify-center shadow-xs">
                      {section.isAc ? (
                        <Wind className="w-5 h-5 text-teal-600" />
                      ) : (
                        <Fan className="w-5 h-5 text-slate-700" />
                      )}
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        {section.meta.hall}
                      </h3>
                      <p className="text-[11px] text-slate-500 font-medium">
                        {section.isAc
                          ? `Air-Conditioned Quiet Study Cabins • ${section.meta.total} Chairs`
                          : `Naturally Ventilated Study Wing • ${section.meta.total} Chairs`}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 text-[11px] font-bold">
                    <span className="px-2.5 py-1 rounded-full bg-sky-50 text-sky-700 border border-sky-200/80">
                      {section.meta.maleCount} Male
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-purple-50 text-purple-700 border border-purple-200/80">
                      {section.meta.femaleCount} Female
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-white text-slate-600 border border-slate-200">
                      {section.meta.empty} Empty
                    </span>
                  </div>
                </div>

                <div className="px-5 pt-4">
                  <div className="py-1.5 px-3 bg-slate-50 border border-slate-200/70 rounded-xl text-center text-[10px] font-bold uppercase tracking-widest text-slate-500 flex items-center justify-center gap-2">
                    <DoorOpen className="w-3.5 h-3.5 text-emerald-600" />
                    <span>
                      {section.isAc
                        ? 'AC Hall Entrance • Quiet Desk Direction'
                        : 'Non-AC Hall Entrance • Window & Fan Row Direction'}
                    </span>
                  </div>
                </div>

                <div className="p-4 sm:p-6 overflow-x-auto">
                  <div
                    className={`min-w-[590px] space-y-2.5 p-3 rounded-2xl bg-slate-50/70 border border-slate-200/60 ${
                      is3DStage ? 'stage-3d-floor hover:stage-3d-flat' : 'stage-3d-flat'
                    }`}
                  >
                    {section.rows.map(([rowLabel, rowSeats]) => {
                      const leftWing = rowSeats.slice(0, 5);
                      const rightWing = rowSeats.slice(5, 10);

                      const renderChairButton = (seat: SeatRecord) => {
                        const isMatch = matchesFilter(seat);
                        const isSelected = selectedSeatNumber === seat.seatNumber;
                        const isMale = seat.status === 'OCCUPIED' && seat.occupant?.gender === 'male';
                        const isFemale =
                          seat.status === 'OCCUPIED' && seat.occupant?.gender === 'female';

                        return (
                          <button
                            key={seat.seatNumber}
                            type="button"
                            onClick={() => handleSelectSeat(seat.seatNumber)}
                            title={
                              seat.status === 'OCCUPIED' && seat.occupant
                                ? `${seat.seatCode} • ${seat.occupant.name} (${
                                    seat.occupant.gender === 'male' ? 'Male' : 'Female'
                                  }) • ${seat.occupant.shift}`
                                : `${seat.seatCode} • Empty Chair (Click to assign)`
                            }
                            className={`group relative flex flex-col items-center p-1.5 rounded-2xl transition-all duration-150 cursor-pointer ${
                              !isMatch ? 'opacity-20 grayscale' : 'opacity-100'
                            } ${
                              isSelected
                                ? 'ring-2 ring-sky-400 bg-sky-50/70 shadow-sm z-10'
                                : isMale
                                ? 'hover:bg-sky-50/60'
                                : isFemale
                                ? 'hover:bg-purple-50/60'
                                : 'hover:bg-slate-100'
                            }`}
                          >
                            <ChairVisual
                              status={seat.status}
                              gender={seat.occupant?.gender}
                              seatCode={seat.seatCode}
                              isSelected={isSelected}
                            />
                            <span className="mt-1 text-[9px] font-bold text-slate-700 max-w-[52px] truncate leading-none">
                              {seat.status === 'OCCUPIED' && seat.occupant
                                ? formatChairShortName(seat.occupant.name)
                                : 'Empty'}
                            </span>

                            {seat.status === 'OCCUPIED' && seat.occupant && (getSeatExpiryStatus(seat.occupant) === 'OVERDUE' || getSeatExpiryStatus(seat.occupant) === 'EXPIRING_SOON') && (
                              <span
                                className={`absolute top-1 right-1 w-2 h-2 rounded-full ring-2 ring-white ${
                                  getSeatExpiryStatus(seat.occupant) === 'OVERDUE' ? 'bg-rose-500' : 'bg-amber-500'
                                }`}
                                title={
                                  getSeatExpiryStatus(seat.occupant) === 'OVERDUE'
                                    ? 'Fee Pending / Overdue'
                                    : 'Fee Expiring Soon (<= 3 days)'
                                }
                              />
                            )}
                            {seat.status === 'OCCUPIED' && seat.secondaryOccupant?.name && (
                              <span
                                className="absolute top-0.5 left-0.5 px-1 py-0.2 rounded bg-teal-600 text-white text-[8px] font-extrabold leading-tight shadow-2xs"
                                title={`Shared 2nd Shift: ${seat.secondaryOccupant.name} (${seat.secondaryOccupant.shift})`}
                              >
                                2x
                              </span>
                            )}
                          </button>
                        );
                      };

                      return (
                        <div key={rowLabel} className="flex items-center justify-between gap-2">
                          <span className="w-5 text-center font-mono text-[11px] font-bold text-slate-400">
                            {rowLabel}
                          </span>

                          <div className="grid grid-cols-5 gap-1.5 flex-1">
                            {leftWing.map(renderChairButton)}
                          </div>

                          <div className="w-7 flex flex-col items-center justify-center self-stretch">
                            <div className="w-px h-full border-l border-dashed border-slate-300" />
                          </div>

                          <div className="grid grid-cols-5 gap-1.5 flex-1">
                            {rightWing.map(renderChairButton)}
                          </div>

                          <span className="w-5 text-center font-mono text-[11px] font-bold text-slate-400">
                            {rowLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900">
                  Showing {filteredSeats.length} of {seats.length} chairs
                </span>
              </div>
              <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
                {filteredSeats.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    No chairs match your current search or filter.
                  </div>
                ) : (
                  filteredSeats.map((seat) => {
                    const isMale = seat.status === 'OCCUPIED' && seat.occupant?.gender === 'male';
                    const isFemale =
                      seat.status === 'OCCUPIED' && seat.occupant?.gender === 'female';
                    const isSelected = selectedSeatNumber === seat.seatNumber;

                    return (
                      <button
                        key={seat.seatNumber}
                        type="button"
                        onClick={() => handleSelectSeat(seat.seatNumber)}
                        className={`w-full px-5 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                          isSelected ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <ChairVisual
                            status={seat.status}
                            gender={seat.occupant?.gender}
                            seatCode={seat.seatCode}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-900 truncate">
                                {seat.status === 'OCCUPIED' && seat.occupant
                                  ? seat.occupant.name
                                  : `Chair ${seat.seatCode} (Empty)`}
                              </span>
                              {isMale && (
                                <span className="px-2 py-0.2 rounded-full text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200/70">
                                  Male
                                </span>
                              )}
                              {isFemale && (
                                <span className="px-2 py-0.2 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200/70">
                                  Female
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 truncate">
                              {seat.hall} &bull;{' '}
                              {seat.status === 'OCCUPIED' && seat.occupant
                                ? `${seat.occupant.shift} • ${seat.occupant.examTarget}`
                                : 'Available for immediate admission'}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-shrink-0">
                          {seat.status === 'OCCUPIED' && seat.occupant ? (
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                seat.occupant.feeStatus === 'PAID'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-amber-50 text-amber-800 border border-amber-200'
                              }`}
                            >
                              ₹{seat.occupant.monthlyFee} &bull; {seat.occupant.feeStatus}
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                              Empty
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT: PERSON DETAILS INSPECTOR */}
        <div
          className={`${
            mobileInspectorOpen
              ? 'fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-3 sm:p-4'
              : 'hidden'
          } xl:block xl:static xl:inset-auto xl:z-auto xl:bg-transparent xl:backdrop-blur-none xl:p-0 xl:col-span-4 xl:sticky xl:top-6`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileInspectorOpen(false);
          }}
        >
          <div className="w-full max-w-md xl:max-w-none max-h-[88vh] xl:max-h-none overflow-y-auto rounded-3xl">
            {selectedSeat ? (
              <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
                <div
                  className={`p-5 border-b border-slate-200/70 flex items-center justify-between ${
                    selectedSeat.status === 'EMPTY'
                      ? 'bg-slate-50'
                      : selectedSeat.occupant?.gender === 'male'
                      ? 'bg-sky-50/80'
                      : 'bg-purple-50/80'
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    <div className="p-1.5 rounded-2xl bg-white border border-slate-200/60 shadow-xs">
                      <ChairVisual
                        status={selectedSeat.status}
                        gender={selectedSeat.occupant?.gender}
                        seatCode={selectedSeat.seatCode}
                        size="sm"
                      />
                    </div>
                    <div>
                      <h3 className="text-base font-bold tracking-tight text-slate-900">
                        Chair #{selectedSeat.seatNumber} ({selectedSeat.seatCode})
                      </h3>
                      <p className="text-[11px] font-medium text-slate-500">
                        {selectedSeat.hall} &bull; Row {selectedSeat.rowLabel}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 bg-white text-slate-700 border border-slate-200">
                      {selectedSeat.isAcZone ? (
                        <>
                          <Wind className="w-3 h-3 text-teal-600" /> AC
                        </>
                      ) : (
                        <>
                          <Fan className="w-3 h-3 text-slate-500" /> Non-AC
                        </>
                      )}
                    </span>

                    {selectedSeat.hasPowerSocket && (
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 bg-white text-emerald-700 border border-emerald-200"
                        title="Power Outlet"
                      >
                        <Zap className="w-3 h-3" />
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => setMobileInspectorOpen(false)}
                      className="xl:hidden w-7 h-7 rounded-full flex items-center justify-center bg-white text-slate-600 border border-slate-200"
                      aria-label="Close seat details"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {selectedSeat.status === 'OCCUPIED' && selectedSeat.occupant && !isEditing ? (
                  <div className="p-5 space-y-4">
                    <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70">
                      <div
                        className={`w-14 h-14 rounded-2xl overflow-hidden border-2 p-0.5 flex-shrink-0 bg-white ${
                          selectedSeat.occupant.gender === 'male'
                            ? 'border-sky-300'
                            : 'border-purple-300'
                        }`}
                      >
                        <img
                          src={
                            selectedSeat.occupant.gender === 'male'
                              ? '/images/avatar_boy_3d.png'
                              : '/images/avatar_girl_3d.png'
                          }
                          alt={selectedSeat.occupant.name}
                          className="w-full h-full object-cover rounded-xl"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-sm font-bold text-slate-900 truncate">
                            {selectedSeat.occupant.name}
                          </h4>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                              selectedSeat.occupant.gender === 'male'
                                ? 'bg-sky-50 text-sky-700 border border-sky-200'
                                : 'bg-purple-50 text-purple-700 border border-purple-200'
                            }`}
                          >
                            {selectedSeat.occupant.gender === 'male' ? 'Male' : 'Female'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 font-semibold">
                          <GraduationCap className="w-3.5 h-3.5 text-emerald-600" />
                          <span>{selectedSeat.occupant.examTarget}</span>
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/60">
                        <div className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                          <Phone className="w-3 h-3" /> Phone
                        </div>
                        <div className="font-bold text-slate-900 mt-1 truncate">
                          {selectedSeat.occupant.phone}
                        </div>
                      </div>

                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/60">
                        <div className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                          <Clock className="w-3 h-3" /> Shift
                        </div>
                        <div className="font-bold text-slate-900 mt-1">
                          {selectedSeat.occupant.shift}
                        </div>
                      </div>

                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/60">
                        <div className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                          <IndianRupee className="w-3 h-3" /> Monthly Fee
                        </div>
                        <div className="flex items-center justify-between mt-1">
                          <span className="font-black text-slate-900">
                            ₹{selectedSeat.occupant.monthlyFee.toLocaleString()}
                          </span>
                          <button
                            type="button"
                            onClick={handleToggleFeeStatus}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer transition-colors ${
                              selectedSeat.occupant.feeStatus === 'PAID'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                            title="Click to toggle Paid / Pending"
                          >
                            {selectedSeat.occupant.feeStatus}
                          </button>
                        </div>
                      </div>

                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/60">
                        <div className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                          <KeyRound className="w-3 h-3" /> Locker
                        </div>
                        <div className="font-bold text-slate-900 mt-1">
                          {selectedSeat.occupant.lockerNumber || 'None'}
                        </div>
                      </div>

                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/60">
                        <div className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                          <Calendar className="w-3 h-3" /> Joined
                        </div>
                        <div className="font-bold text-slate-900 mt-1">
                          {selectedSeat.occupant.admissionDate}
                        </div>
                      </div>

                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/60">
                        <div className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                          <Calendar className="w-3 h-3" /> Valid Until
                        </div>
                        <div className="font-bold text-slate-900 mt-1">
                          {selectedSeat.occupant.validUntil}
                        </div>
                      </div>
                    </div>

                    {selectedSeat.occupant.notes && (
                      <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200/70 text-xs text-emerald-950">
                        <span className="font-bold block text-[10px] uppercase tracking-wider text-emerald-700 mb-0.5">
                          Admin Note
                        </span>
                        {selectedSeat.occupant.notes}
                      </div>
                    )}

                    {selectedSeat.secondaryOccupant?.name && (
                      <div className="p-3 rounded-2xl bg-teal-50/80 border border-teal-200/80 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-[10px] uppercase tracking-wider text-teal-800">
                            Shared 2nd Shift Occupant
                          </span>
                          <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-white text-teal-800 border border-teal-200">
                            {selectedSeat.secondaryOccupant.shift}
                          </span>
                        </div>
                        <div className="font-bold text-slate-900">{selectedSeat.secondaryOccupant.name}</div>
                        <div className="text-[11px] text-slate-600">
                          {selectedSeat.secondaryOccupant.phone} &bull; ₹{selectedSeat.secondaryOccupant.monthlyFee.toLocaleString()} ({selectedSeat.secondaryOccupant.feeStatus})
                        </div>
                      </div>
                    )}

                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            api.openWhatsAppToPhone(
                              selectedSeat.occupant!.phone,
                              buildWhatsAppFeeReminderText(selectedSeat)
                            )
                          }
                          className="py-2 px-3 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                          Fee Reminder
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            api.openWhatsAppToPhone(
                              selectedSeat.occupant!.phone,
                              buildWhatsAppAdmissionReceiptText(selectedSeat)
                            )
                          }
                          className="py-2 px-3 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5 text-sky-600" />
                          Share Receipt
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setIsEditing(true)}
                          className="py-2 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-emerald-400" />
                          Edit / Add 2nd Shift
                        </button>

                        <button
                          type="button"
                          onClick={handleVacateSeat}
                          className="py-2 px-3 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Vacate Chair
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleAssignOrUpdate} className="p-5 space-y-3.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {selectedSeat.status === 'EMPTY' ? (
                          <UserPlus className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <UserCheck className="w-4 h-4 text-slate-900" />
                        )}
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                          {selectedSeat.status === 'EMPTY'
                            ? `Assign Student to ${selectedSeat.seatCode}`
                            : `Edit ${selectedSeat.seatCode} Occupant`}
                        </h4>
                      </div>
                      {isEditing && (
                        <button
                          type="button"
                          onClick={() => setIsEditing(false)}
                          className="text-xs text-slate-500 hover:text-slate-900 font-bold"
                        >
                          Cancel
                        </button>
                      )}
                    </div>

                    {selectedSeat.status === 'EMPTY' && (
                      <div className="p-2.5 rounded-2xl bg-emerald-50 border border-emerald-200/70 text-[11px] text-emerald-900 flex items-center gap-2 font-semibold">
                        <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 text-emerald-600" />
                        <span>
                          This {selectedSeat.isAcZone ? 'AC' : 'Non-AC'} chair is empty and ready.
                        </span>
                      </div>
                    )}

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1.5">
                        Gender (Sets Chair Color) *
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setFormGender('male')}
                          className={`py-2 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-2 transition-all cursor-pointer ${
                            formGender === 'male'
                              ? 'bg-sky-100 text-sky-900 border-sky-400 shadow-xs'
                              : 'bg-slate-50 text-slate-600 border-slate-200'
                          }`}
                        >
                          <span className="w-2.5 h-2.5 rounded-full bg-sky-300 border border-sky-400" />
                          Male (Light Blue)
                        </button>

                        <button
                          type="button"
                          onClick={() => setFormGender('female')}
                          className={`py-2 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-2 transition-all cursor-pointer ${
                            formGender === 'female'
                              ? 'bg-purple-100 text-purple-900 border-purple-400 shadow-xs'
                              : 'bg-slate-50 text-slate-600 border-slate-200'
                          }`}
                        >
                          <span className="w-2.5 h-2.5 rounded-full bg-purple-300 border border-purple-400" />
                          Female (Light Purple)
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Student Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={formName}
                        onChange={(e) => setFormName(e.target.value)}
                        placeholder="e.g., Karthik Reddy or Ananya Sharma"
                        className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 text-slate-900 rounded-xl focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Phone Number
                        </label>
                        <input
                          type="text"
                          value={formPhone}
                          onChange={(e) => setFormPhone(e.target.value)}
                          placeholder="+91 98..."
                          className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 text-slate-900 rounded-xl focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Shift
                        </label>
                        <select
                          value={formShift}
                          onChange={(e) => setFormShift(e.target.value as ShiftType)}
                          className="w-full px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 text-slate-900 rounded-xl focus:outline-none"
                        >
                          <option value="Full Day">Full Day</option>
                          <option value="Morning">Morning</option>
                          <option value="Afternoon">Afternoon</option>
                          <option value="Evening">Evening</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Monthly Fee (₹)
                        </label>
                        <input
                          type="number"
                          value={formFee}
                          onChange={(e) => setFormFee(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 text-slate-900 rounded-xl focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Fee Status
                        </label>
                        <select
                          value={formFeeStatus}
                          onChange={(e) => setFormFeeStatus(e.target.value as 'PAID' | 'PENDING')}
                          className="w-full px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 text-slate-900 rounded-xl focus:outline-none"
                        >
                          <option value="PAID">Paid</option>
                          <option value="PENDING">Pending</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Exam / Course
                        </label>
                        <input
                          type="text"
                          value={formExam}
                          onChange={(e) => setFormExam(e.target.value)}
                          placeholder="UPSC / NEET / CA"
                          className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 text-slate-900 rounded-xl focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Locker # (Optional)
                        </label>
                        <input
                          type="text"
                          value={formLocker}
                          onChange={(e) => setFormLocker(e.target.value)}
                          placeholder="e.g., L-014"
                          className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 text-slate-900 rounded-xl focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Notes (Optional)
                      </label>
                      <input
                        type="text"
                        value={formNotes}
                        onChange={(e) => setFormNotes(e.target.value)}
                        placeholder="Any cabin preference or reminder..."
                        className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 text-slate-900 rounded-xl focus:outline-none"
                      />
                    </div>

                    {/* Optional Shared 2nd Shift Student */}
                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-800">
                          Share Seat (2nd Half-Day Shift)
                        </span>
                        <button
                          type="button"
                          onClick={() => setSecEnabled((v) => !v)}
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-bold cursor-pointer ${
                            secEnabled ? 'bg-teal-600 text-white' : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {secEnabled ? 'Enabled' : '+ Add 2nd Student'}
                        </button>
                      </div>

                      {secEnabled && (
                        <div className="space-y-2 pt-1 border-t border-slate-200/70">
                          <input
                            type="text"
                            value={secName}
                            onChange={(e) => setSecName(e.target.value)}
                            placeholder="2nd Shift Student Name"
                            className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <select
                              value={secGender}
                              onChange={(e) => setSecGender(e.target.value as Gender)}
                              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none"
                            >
                              <option value="male">Male</option>
                              <option value="female">Female</option>
                            </select>
                            <select
                              value={secShift}
                              onChange={(e) => setSecShift(e.target.value as ShiftType)}
                              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none"
                            >
                              <option value="Morning">Morning</option>
                              <option value="Afternoon">Afternoon</option>
                              <option value="Evening">Evening</option>
                            </select>
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <input
                              type="tel"
                              value={secPhone}
                              onChange={(e) => setSecPhone(e.target.value)}
                              placeholder="+91 98..."
                              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none"
                            />
                            <input
                              type="number"
                              value={secFee}
                              onChange={(e) => setSecFee(e.target.value)}
                              placeholder="Fee"
                              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none"
                            />
                            <select
                              value={secFeeStatus}
                              onChange={(e) => setSecFeeStatus(e.target.value as 'PAID' | 'PENDING')}
                              className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none"
                            >
                              <option value="PAID">Paid</option>
                              <option value="PENDING">Pending</option>
                            </select>
                          </div>
                        </div>
                      )}
                    </div>

                    <button
                      type="submit"
                      className={`w-full py-2.5 font-bold text-xs rounded-xl shadow-xs flex items-center justify-center gap-2 transition-all cursor-pointer border ${
                        formGender === 'male'
                          ? 'bg-sky-100 hover:bg-sky-200 text-sky-950 border-sky-300'
                          : 'bg-purple-100 hover:bg-purple-200 text-purple-950 border-purple-300'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>
                        {selectedSeat.status === 'EMPTY'
                          ? `Assign to ${selectedSeat.seatCode}`
                          : 'Save Changes'}
                      </span>
                    </button>
                  </form>
                )}
              </div>
            ) : (
              <div className="bg-white rounded-3xl p-8 border border-slate-200/80 text-center text-xs text-slate-500">
                Click any chair on the floor plan to view or edit person details.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
