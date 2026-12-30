import React, { useState, useRef, useEffect } from 'react';
import { 
  Send, 
  Sparkles, 
  Clock, 
  CheckCircle2, 
  Users, 
  IndianRupee, 
  Wrench, 
  RotateCcw,
  Brain,
  Trash2,
  Plus,
  X,
  Copy,
  Check,
  Lightbulb,
  FileText,
  FileSpreadsheet,
  Upload,
  Download,
  Armchair,
  Mic,
  MicOff,
  Undo2
} from 'lucide-react';
import { api, ChatResponse } from '../services/api.ts';
import { 
  getJarvisMemories, 
  addJarvisMemory, 
  deleteJarvisMemory, 
  clearJarvisMemories, 
  JarvisMemory,
  processJarvisMessage 
} from '../services/jarvisEngine.ts';
import {
  SeatRecord,
  importSeatsExcelFile,
  bulkImportSeats,
  undoLastSeatChange,
  BulkSeatImportResult
} from '../services/seatService.ts';
import {
  ParsedSeatRow,
  ParsedSeatSheetResult,
  parseSeatSpreadsheetFile,
  parseSeatSpreadsheetText,
  looksLikeSpreadsheetText,
  buildSampleSeatingCsv
} from '../utils/excelSeatParser.ts';
import type {
  PendingSeatAction,
  SeatActionCardSummary
} from '../utils/seatCommandAgent.ts';

interface ChatWidgetProps {
  onUpdateEvent: () => void;
  onSeatsUpdated?: (seats: SeatRecord[]) => void;
  onOpenSeating?: () => void;
}

interface SeatImportSummary {
  sourceName: string;
  sheetName?: string;
  totalRowsParsed: number;
  updatedCount: number;
  vacatedCount: number;
  skippedCount: number;
  occupiedTotal: number;
  totalSeats: number;
  maleCount: number;
  femaleCount: number;
  acOccupied: number;
  acTotal: number;
  nonAcOccupied: number;
  nonAcTotal: number;
  addedChairsCount: number;
  acAddedCount: number;
  nonAcAddedCount: number;
  detectedColumns: string[];
  replaceAll: boolean;
  parsedRows: ParsedSeatRow[];
  errors: string[];
}

interface Message {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  timestamp: string;
  extracted?: ChatResponse['extracted'];
  isCorrection?: boolean;
  intent?: string;
  seatImportSummary?: SeatImportSummary;
  seatActionCard?: SeatActionCardSummary;
}

const CHAT_STORAGE_KEY = 'radha_jarvis_chat_history_v1';
const CHAT_RETENTION_MS = 36 * 60 * 60 * 1000; // Kept at least 1 full day (36 hours)

function createWelcomeMessage(): Message {
  return {
    id: 'init-1',
    sender: 'bot',
    text: "👋 Welcome to Radha Study Hall Assistant! Powered by Open AI Models, I work just like ChatGPT / Gemini as your own personal agent — ask questions, update any seat by typing (e.g. \"Update person name in seat 44 in AC to Rahul Sharma\"), log daily operations, or upload student Excel sheets.",
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  };
}

function loadPersistedChatState(): {
  messages: Message[];
  pendingSeatAction: PendingSeatAction | null;
} {
  if (typeof localStorage === 'undefined') {
    return { messages: [createWelcomeMessage()], pendingSeatAction: null };
  }
  try {
    const raw = localStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return { messages: [createWelcomeMessage()], pendingSeatAction: null };
    const parsed = JSON.parse(raw) as {
      savedAt?: number;
      messages?: Message[];
      pendingSeatAction?: PendingSeatAction | null;
    };
    if (!parsed.savedAt || Date.now() - parsed.savedAt > CHAT_RETENTION_MS) {
      localStorage.removeItem(CHAT_STORAGE_KEY);
      return { messages: [createWelcomeMessage()], pendingSeatAction: null };
    }
    if (!Array.isArray(parsed.messages) || parsed.messages.length === 0) {
      return { messages: [createWelcomeMessage()], pendingSeatAction: null };
    }
    return {
      messages: parsed.messages.slice(-80),
      pendingSeatAction: parsed.pendingSeatAction ?? null
    };
  } catch {
    return { messages: [createWelcomeMessage()], pendingSeatAction: null };
  }
}

export const ChatWidget: React.FC<ChatWidgetProps> = ({
  onUpdateEvent,
  onSeatsUpdated,
  onOpenSeating
}) => {
  const initialStateRef = useRef<{
    messages: Message[];
    pendingSeatAction: PendingSeatAction | null;
  } | null>(null);
  if (!initialStateRef.current) {
    initialStateRef.current = loadPersistedChatState();
  }

  const [messages, setMessages] = useState<Message[]>(initialStateRef.current.messages);
  const [pendingSeatAction, setPendingSeatAction] = useState<PendingSeatAction | null>(
    initialStateRef.current.pendingSeatAction
  );
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showMemoryModal, setShowMemoryModal] = useState(false);
  const [memories, setMemories] = useState<JarvisMemory[]>([]);
  const [newMemoryText, setNewMemoryText] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [replaceAllOnImport, setReplaceAllOnImport] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isListeningVoice, setIsListeningVoice] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    setMemories(getJarvisMemories());
  }, []);

  useEffect(() => {
    if (typeof localStorage === 'undefined') return;
    try {
      const compactMessages = messages.slice(-80).map((m) =>
        m.seatImportSummary
          ? {
              ...m,
              seatImportSummary: {
                ...m.seatImportSummary,
                parsedRows: []
              }
            }
          : m
      );
      const payload = {
        savedAt: Date.now(),
        messages: compactMessages,
        pendingSeatAction
      };
      localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(payload));
      if (api.isCloudDbActive() && compactMessages.length > 1) {
        void api.cloudSaveAppState({ chatHistory: payload, memories });
      }
    } catch {
      // ignore storage quota errors
    }
  }, [messages, pendingSeatAction, memories]);

  const handleToggleVoice = () => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setMessages((prev) => [
        ...prev,
        {
          id: 'bot-mic-' + Date.now(),
          sender: 'bot',
          text: '🎙️ Voice dictation requires Chrome, Edge, or Safari with Microphone permission.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
      return;
    }

    if (isListeningVoice && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListeningVoice(false);
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event: any) => {
        const transcript = event?.results?.[0]?.[0]?.transcript || '';
        if (transcript.trim()) {
          setInputText((prev) => (prev ? `${prev} ${transcript}` : transcript).trim());
        }
      };
      rec.onerror = () => setIsListeningVoice(false);
      rec.onend = () => setIsListeningVoice(false);
      recognitionRef.current = rec;
      rec.start();
      setIsListeningVoice(true);
    } catch {
      setIsListeningVoice(false);
    }
  };

  const handleUndoSeatChange = async () => {
    if (isLoading) return;
    setIsLoading(true);
    try {
      const restored = await undoLastSeatChange();
      setMessages((prev) => [
        ...prev,
        {
          id: 'bot-undo-' + Date.now(),
          sender: 'bot',
          text: `↩️ Undid last seating change and restored previous ${restored.length}-seat state!`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
      if (onSeatsUpdated) onSeatsUpdated(restored);
      else onUpdateEvent();
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: 'bot-undo-err-' + Date.now(),
          sender: 'bot',
          text: `⚠️ ${err?.message || 'Nothing to undo yet.'}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleClearChat = () => {
    const fresh = [createWelcomeMessage()];
    setMessages(fresh);
    setPendingSeatAction(null);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        CHAT_STORAGE_KEY,
        JSON.stringify({ savedAt: Date.now(), messages: fresh, pendingSeatAction: null })
      );
    }
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isLoading]);

  const refreshMemories = () => {
    setMemories(getJarvisMemories());
  };

  const buildSeatSummaryFromResult = (
    result: BulkSeatImportResult,
    sourceName: string,
    totalRowsParsed: number,
    detectedColumns: string[],
    replaceAll: boolean,
    parsedRows: ParsedSeatRow[],
    sheetName?: string
  ): SeatImportSummary => {
    const occupied = result.seats.filter((s) => s.status === 'OCCUPIED');
    const acSeats = result.seats.filter((s) => s.zone === 'AC');
    const nonAcSeats = result.seats.filter((s) => s.zone === 'NON_AC');
    return {
      sourceName,
      sheetName,
      totalRowsParsed,
      updatedCount: result.updatedCount,
      vacatedCount: result.vacatedCount,
      skippedCount: result.skippedCount,
      occupiedTotal: occupied.length,
      totalSeats: result.seats.length,
      maleCount: occupied.filter((s) => s.occupant?.gender === 'male').length,
      femaleCount: occupied.filter((s) => s.occupant?.gender === 'female').length,
      acOccupied: occupied.filter((s) => s.zone === 'AC').length,
      acTotal: acSeats.length,
      nonAcOccupied: occupied.filter((s) => s.zone === 'NON_AC').length,
      nonAcTotal: nonAcSeats.length,
      addedChairsCount: result.addedChairsCount || 0,
      acAddedCount: result.acAddedCount || 0,
      nonAcAddedCount: result.nonAcAddedCount || 0,
      detectedColumns,
      replaceAll,
      parsedRows,
      errors: result.errors || []
    };
  };

  const pushSeatImportResultMessage = (summary: SeatImportSummary, modeLabel: string) => {
    const warningLine = summary.errors.length > 0
      ? `\n• Notes: ${summary.errors.slice(0, 3).join('; ')}${summary.errors.length > 3 ? ` (+${summary.errors.length - 3} more)` : ''}`
      : '';
    const addedLine = summary.addedChairsCount > 0
      ? `\n• Chairs Auto-Added: +${summary.addedChairsCount} new chairs (${summary.acAddedCount > 0 ? `+${summary.acAddedCount} AC` : ''}${summary.acAddedCount > 0 && summary.nonAcAddedCount > 0 ? ', ' : ''}${summary.nonAcAddedCount > 0 ? `+${summary.nonAcAddedCount} Non-AC` : ''})`
      : '';
    const reply =
      `📊 Seating arrangement updated from **${summary.sourceName}** (${modeLabel})!\n` +
      `• Assigned / Updated: ${summary.updatedCount} seats` +
      (summary.vacatedCount > 0 ? ` • Vacated: ${summary.vacatedCount}` : '') +
      addedLine +
      `\n• Hall Occupancy: ${summary.occupiedTotal}/${summary.totalSeats} (AC ${summary.acOccupied}/${summary.acTotal}, Non-AC ${summary.nonAcOccupied}/${summary.nonAcTotal})\n` +
      `• Chairs Color-Coded: ${summary.maleCount} Male (Light Blue) • ${summary.femaleCount} Female (Light Purple)` +
      warningLine;

    const botMsg: Message = {
      id: 'bot-seat-' + Date.now(),
      sender: 'bot',
      text: reply,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      intent: 'SEAT_EXCEL_IMPORT',
      seatImportSummary: summary
    };
    setMessages((prev) => [...prev, botMsg]);
  };

  const applyParsedSheet = async (
    parsed: ParsedSeatSheetResult,
    replaceAllOverride?: boolean
  ) => {
    const replaceAll = replaceAllOverride ?? replaceAllOnImport;
    if (parsed.rows.length === 0) {
      setMessages((prev) => [
        ...prev,
        {
          id: 'bot-seat-empty-' + Date.now(),
          sender: 'bot',
          text:
            `⚠️ No valid student seat rows found in **${parsed.sourceName}**.` +
            (parsed.warnings.length > 0 ? `\n• ${parsed.warnings.join('\n• ')}` : '') +
            `\n\nTip: Include column headers like \`Seat Code, Student Name, Gender, Phone, Shift, Monthly Fee, Fee Status, Exam Target\`, or click **Sample CSV** below.`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
      return;
    }

    const result = await bulkImportSeats(parsed.rows, replaceAll);
    const summary = buildSeatSummaryFromResult(
      result,
      parsed.sourceName,
      parsed.rows.length,
      parsed.detectedColumns,
      replaceAll,
      parsed.rows,
      parsed.sheetName
    );
    pushSeatImportResultMessage(summary, replaceAll ? 'Full Hall Sync' : 'Merge / Update');
    if (onSeatsUpdated) {
      onSeatsUpdated(result.seats);
    } else {
      onUpdateEvent();
    }
  };

  const handleExcelFile = async (file: File) => {
    if (isLoading) return;
    const modeLabel = replaceAllOnImport ? 'Full Hall Sync' : 'Merge / Update';
    setMessages((prev) => [
      ...prev,
      {
        id: 'usr-excel-' + Date.now(),
        sender: 'user',
        text: `📊 Uploaded Excel Roster: ${file.name} (${modeLabel})`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }
    ]);
    setIsLoading(true);
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.xls') && api.isBackendAvailable()) {
        const result = await importSeatsExcelFile(file, [], replaceAllOnImport);
        const summary = buildSeatSummaryFromResult(
          result,
          file.name,
          result.updatedCount + result.vacatedCount + result.skippedCount,
          ['Parsed by Server Apache POI'],
          replaceAllOnImport,
          []
        );
        pushSeatImportResultMessage(summary, modeLabel);
        if (onSeatsUpdated) {
          onSeatsUpdated(result.seats);
        } else {
          onUpdateEvent();
        }
      } else {
        const parsed = await parseSeatSpreadsheetFile(file);
        await applyParsedSheet(parsed, replaceAllOnImport);
      }
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: 'bot-excel-err-' + Date.now(),
          sender: 'bot',
          text: `❌ Could not import "${file.name}": ${err?.message || 'Unexpected spreadsheet format.'}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleFullSyncFromCard = async (summary: SeatImportSummary) => {
    if (isLoading || summary.parsedRows.length === 0) return;
    setIsLoading(true);
    try {
      const result = await bulkImportSeats(summary.parsedRows, true);
      const nextSummary = buildSeatSummaryFromResult(
        result,
        summary.sourceName,
        summary.totalRowsParsed,
        summary.detectedColumns,
        true,
        summary.parsedRows,
        summary.sheetName
      );
      pushSeatImportResultMessage(nextSummary, 'Full Hall Sync • Unlisted Vacated');
      if (onSeatsUpdated) {
        onSeatsUpdated(result.seats);
      } else {
        onUpdateEvent();
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleDownloadSampleSheet = () => {
    const csv = buildSampleSeatingCsv();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'radha_study_hall_seating_template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleSend = async (textToSend?: string) => {
    const text = textToSend || inputText;
    if (!text.trim() || isLoading) return;

    const userMsg: Message = {
      id: 'usr-' + Date.now(),
      sender: 'user',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages(prev => [...prev, userMsg]);
    if (!textToSend) setInputText('');
    setIsLoading(true);

    if (looksLikeSpreadsheetText(text)) {
      try {
        const parsed = parseSeatSpreadsheetText(text, 'Pasted Excel Rows');
        await applyParsedSheet(parsed, replaceAllOnImport);
      } catch (err: any) {
        setMessages((prev) => [
          ...prev,
          {
            id: 'bot-paste-err-' + Date.now(),
            sender: 'bot',
            text: `❌ Could not import pasted table: ${err?.message || 'Check column headers.'}`,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          }
        ]);
      } finally {
        setIsLoading(false);
      }
      return;
    }

    // Provide previous chat history to Open Models for continuous ChatGPT conversation
    const history = messages.map(m => ({
      role: m.sender === 'user' ? ('user' as const) : ('assistant' as const),
      text: m.text
    }));

    try {
      const response = await api.sendMessage(text, 'admin', history, pendingSeatAction);
      const botMsg: Message = {
        id: 'bot-' + Date.now(),
        sender: 'bot',
        text: response.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        extracted: response.extracted,
        isCorrection: response.isCorrection,
        intent: response.intent,
        seatActionCard: response.seatActionCard
      };
      setMessages(prev => [...prev, botMsg]);
      setPendingSeatAction(response.pendingSeatAction ?? null);
      refreshMemories();
      if (response.updatedSeats && onSeatsUpdated) {
        onSeatsUpdated(response.updatedSeats);
      } else {
        onUpdateEvent();
      }
    } catch (err) {
      const fallback = processJarvisMessage(text);
      setMessages(prev => [
        ...prev,
        {
          id: 'bot-' + Date.now(),
          sender: 'bot',
          text: fallback.reply,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          extracted: fallback.extracted,
          isCorrection: fallback.isCorrection,
          intent: fallback.intent
        }
      ]);
      refreshMemories();
      onUpdateEvent();
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddManualMemory = () => {
    if (!newMemoryText.trim()) return;
    addJarvisMemory('Custom Operational Rule', newMemoryText.trim(), 'custom', newMemoryText.trim());
    setNewMemoryText('');
    refreshMemories();
  };

  const handleDeleteMemory = (id: string) => {
    const updated = deleteJarvisMemory(id);
    setMemories(updated);
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  const sampleActionCards = [
    {
      title: "Self-Learning Memory",
      desc: "Teach: 'Remember wifi is radha123'",
      prompt: "Remember that Wi-Fi password is radha@2026 and morning cleaner name is Suresh.",
      icon: Brain,
      color: "from-purple-50 to-indigo-50 border-purple-200/80 text-purple-800",
      iconColor: "bg-purple-100 text-purple-700"
    },
    {
      title: "Revenue Suggestions",
      desc: "Strategic occupancy blueprint",
      prompt: "Give me suggestions to increase occupancy and revenue.",
      icon: Lightbulb,
      color: "from-amber-50 to-orange-50 border-amber-200/80 text-amber-800",
      iconColor: "bg-amber-100 text-amber-700"
    },
    {
      title: "Draft Notice",
      desc: "WhatsApp announcement creator",
      prompt: "Draft a notice for quiet hours after 9 PM and no phone calls in study cabins.",
      icon: FileText,
      color: "from-sky-50 to-blue-50 border-sky-200/80 text-sky-800",
      iconColor: "bg-sky-100 text-sky-700"
    },
    {
      title: "Log Daily Report",
      desc: "Admissions, fees & evening shift",
      prompt: "Today 5 new students joined, collected fees from 12 students with ₹12,500, and evening shift was 85.",
      icon: Users,
      color: "from-emerald-50 to-teal-50 border-emerald-200/80 text-emerald-800",
      iconColor: "bg-emerald-100 text-emerald-700"
    }
  ];

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDraggingFile) setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        const dropped = e.dataTransfer.files?.[0];
        if (dropped) {
          void handleExcelFile(dropped);
        }
      }}
      className="flex flex-col h-[calc(100vh-140px)] sm:h-[calc(100vh-160px)] max-w-4xl mx-auto bg-white rounded-3xl shadow-xs border border-slate-200/80 overflow-hidden animate-fade-in relative"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv,.tsv"
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          e.target.value = '';
          if (picked) {
            void handleExcelFile(picked);
          }
        }}
      />

      {isDraggingFile && (
        <div className="absolute inset-0 z-40 bg-emerald-50/90 backdrop-blur-xs border-2 border-dashed border-emerald-500 rounded-3xl flex flex-col items-center justify-center p-6 pointer-events-none">
          <div className="w-14 h-14 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-md mb-3">
            <FileSpreadsheet className="w-7 h-7" />
          </div>
          <p className="text-sm font-bold text-emerald-950">Drop Student Excel / CSV Sheet Here</p>
          <p className="text-xs text-emerald-700 mt-1">
            Auto-updates AC &amp; Non-AC seats and expands chairs automatically if needed
          </p>
        </div>
      )}
      
      {/* 1. Header with Open AI Model Badge */}
      <div className="px-4 sm:px-5 py-3 border-b border-slate-100 flex items-center justify-between bg-white flex-shrink-0">
        <div className="flex items-center gap-3">
          <div className="relative">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-gradient-to-tr from-emerald-600 via-teal-600 to-indigo-700 p-0.5 flex items-center justify-center overflow-hidden shadow-xs">
              <img 
                src="/images/avatar_girl_3d.png" 
                alt="Radha Jarvis AI"
                className="w-full h-full object-cover rounded-xl"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            </div>
            <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white animate-pulse" />
          </div>

          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xs sm:text-sm font-bold text-slate-900 leading-tight">
                Radha Jarvis AI
              </h2>
              <span className="text-[10px] bg-emerald-50 text-emerald-800 font-extrabold px-2.5 py-0.5 rounded-full border border-emerald-200 flex items-center gap-1.5 shadow-2xs">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Open AI Model Active
              </span>
            </div>
            <p className="text-[10px] sm:text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
              <span>Live Hall Agent &bull; Chat Kept 24h+</span>
            </p>
          </div>
        </div>

        {/* Action Controls in Header */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isLoading}
            className="px-2.5 sm:px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200/80 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-50"
            title="Upload Student Excel (.xlsx / .csv) to update seating"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span className="hidden sm:inline">Upload Excel</span>
          </button>

          {/* Memory Bank Trigger */}
          <button
            onClick={() => {
              refreshMemories();
              setShowMemoryModal(true);
            }}
            className="px-2.5 sm:px-3 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200/80 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer"
            title="Inspect Jarvis Memory Bank"
          >
            <Brain className="w-3.5 h-3.5 text-purple-600" />
            <span className="hidden sm:inline">Memory Bank</span>
            <span className="px-1.5 py-0.2 bg-purple-200 text-purple-800 rounded-full text-[10px]">
              {memories.length}
            </span>
          </button>

          {messages.length > 1 && (
            <button
              type="button"
              onClick={handleClearChat}
              className="p-1.5 sm:px-2.5 sm:py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1 cursor-pointer"
              title="Clear saved chat history"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Clear</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 sm:space-y-5 bg-gradient-to-b from-slate-50/70 via-white to-slate-50/40">
        
        {/* Welcome / Capabilities Card (shows when chat has few messages) */}
        {messages.length <= 2 && (
          <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-indigo-500/10 border border-emerald-200/70 flex flex-col sm:flex-row items-center gap-4 shadow-xs">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl overflow-hidden border-2 border-emerald-300 shadow-sm flex-shrink-0 bg-white p-0.5">
              <img 
                src="/images/avatar_girl_3d.png" 
                alt="Radha Jarvis AI"
                className="w-full h-full object-cover rounded-xl"
              />
            </div>
            <div className="space-y-1 text-center sm:text-left flex-1">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-white/90 rounded-full text-[11px] font-bold text-emerald-800 border border-emerald-200/60">
                <Sparkles className="w-3 h-3 text-emerald-600" />
                Open AI Models Connected • ChatGPT Intelligence
              </div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                What would you like me to handle for Radha Study Hall?
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Chat naturally like ChatGPT, teach custom rules, ask for revenue growth strategies, draft WhatsApp notices, or log today's admissions and shift attendance.
              </p>
            </div>
          </div>
        )}

        {/* 4 Interactive Action Cards */}
        {messages.length <= 2 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {sampleActionCards.map((card, i) => {
              const Icon = card.icon;
              return (
                <button
                  key={i}
                  onClick={() => handleSend(card.prompt)}
                  className={`p-3.5 rounded-2xl bg-gradient-to-br ${card.color} border text-left transition-all hover:scale-[1.02] hover:shadow-xs flex flex-col justify-between group cursor-pointer`}
                >
                  <div className={`w-8 h-8 rounded-xl ${card.iconColor} flex items-center justify-center shadow-xs mb-2.5`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-bold text-xs text-slate-900">{card.title}</div>
                    <div className="text-[10px] text-slate-500 line-clamp-1 mt-0.5">{card.desc}</div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Message Thread */}
        {messages.map((m) => (
          <div 
            key={m.id}
            className={`flex items-start gap-2.5 sm:gap-3 ${m.sender === 'user' ? 'flex-row-reverse' : 'flex-row'} max-w-2xl ${m.sender === 'user' ? 'ml-auto' : 'mr-auto'}`}
          >
            {/* Avatar */}
            {m.sender === 'bot' ? (
              <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-emerald-100 to-teal-100 border border-emerald-200/80 p-0.5 flex-shrink-0 flex items-center justify-center overflow-hidden shadow-xs mt-0.5">
                <img 
                  src="/images/avatar_girl_3d.png" 
                  alt="Jarvis"
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
              </div>
            ) : (
              <div className="w-8 h-8 rounded-xl bg-slate-900 border border-slate-800 p-0.5 flex-shrink-0 flex items-center justify-center overflow-hidden shadow-xs mt-0.5">
                <img 
                  src="/images/avatar_boy_3d.png" 
                  alt="Admin User"
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
              </div>
            )}

            {/* Message Bubble */}
            <div className={`space-y-2 max-w-[88%] sm:max-w-[85%] ${m.sender === 'user' ? 'items-end' : 'items-start'}`}>
              <div className={`p-4 rounded-3xl text-xs sm:text-sm leading-relaxed shadow-xs relative ${
                m.sender === 'user'
                  ? 'bg-slate-900 text-white rounded-tr-xs'
                  : 'bg-white text-slate-800 border border-slate-200/80 rounded-tl-xs'
              }`}>
                {/* Formatted Text */}
                <div className="whitespace-pre-wrap font-normal space-y-1">
                  {m.text.split('\n').map((line, idx) => {
                    const clean = line.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1');
                    if (line.trim().startsWith('**')) {
                      return <p key={idx} className="font-bold text-slate-900">{clean.replace(/\*/g, '')}</p>;
                    }
                    if (line.startsWith('• ') || line.startsWith('- ')) {
                      return <p key={idx} className="pl-2 text-slate-700">{clean}</p>;
                    }
                    if (line.startsWith('```')) {
                      return null;
                    }
                    return <p key={idx}>{clean}</p>;
                  })}
                </div>

                {/* Notice Copy Action Button */}
                {m.intent === 'NOTICE_DRAFT' && (
                  <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between">
                    <span className="text-[10px] text-slate-500 font-medium">Ready for WhatsApp Broadcast</span>
                    <button
                      onClick={() => copyToClipboard(m.text, m.id)}
                      className="px-3 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {copiedId === m.id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3 text-emerald-600" />}
                      <span>{copiedId === m.id ? 'Copied!' : 'Copy Notice'}</span>
                    </button>
                  </div>
                )}

                {/* Stored Memory Banner */}
                {m.intent === 'LEARNED_MEMORY' && (
                  <div className="mt-3 p-2.5 rounded-2xl bg-purple-50/90 border border-purple-200/80 flex items-center justify-between gap-3 text-purple-950">
                    <div className="flex items-center gap-2">
                      <Brain className="w-4 h-4 text-purple-600 flex-shrink-0" />
                      <span className="text-[11px] font-semibold">
                        Added to permanent Jarvis Memory Bank
                      </span>
                    </div>
                    <button
                      onClick={() => setShowMemoryModal(true)}
                      className="text-[10px] underline font-bold text-purple-700"
                    >
                      View All ({memories.length})
                    </button>
                  </div>
                )}

                {/* VISUAL REPORT EXTRACTION CARDS */}
                {m.extracted && (
                  <div className="mt-3 pt-3 border-t border-slate-100 space-y-2">
                    {/* Admissions Card */}
                    {m.extracted.newAdmissions !== undefined && m.extracted.newAdmissions !== null && (
                      <div className="p-2.5 rounded-2xl bg-emerald-50/80 border border-emerald-200/70 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold text-xs">
                            +{m.extracted.newAdmissions}
                          </div>
                          <div>
                            <div className="font-bold text-xs text-emerald-950">
                              {m.extracted.newAdmissions} New Admissions Added
                            </div>
                            <span className="text-[10px] text-emerald-700">
                              Logged in Excel & Today's Report
                            </span>
                          </div>
                        </div>
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                      </div>
                    )}

                    {/* Fees Card */}
                    {m.extracted.feeCollected !== undefined && m.extracted.feeCollected !== null && (
                      <div className="p-2.5 rounded-2xl bg-teal-50/80 border border-teal-200/70 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-teal-600 text-white flex items-center justify-center font-bold text-sm">
                            ₹
                          </div>
                          <div>
                            <div className="font-bold text-xs text-teal-950">
                              ₹{m.extracted.feeCollected.toLocaleString()} Fee Collection
                            </div>
                            <span className="text-[10px] text-teal-700">
                              {m.extracted.feePayingStudents || 1} students logged
                            </span>
                          </div>
                        </div>
                        <CheckCircle2 className="w-4 h-4 text-teal-600 flex-shrink-0" />
                      </div>
                    )}

                    {/* Shift Attendance Card */}
                    {m.extracted.eveningAttendance !== undefined && m.extracted.eveningAttendance !== null && (
                      <div className="p-2.5 rounded-2xl bg-sky-50/80 border border-sky-200/70 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-sky-600 text-white flex items-center justify-center font-bold text-xs">
                            {m.extracted.eveningAttendance}
                          </div>
                          <div>
                            <div className="font-bold text-xs text-sky-950">
                              Evening Shift Attendance: {m.extracted.eveningAttendance}
                            </div>
                            <span className="text-[10px] text-sky-700">
                              Ready for 8:00 PM WhatsApp Report
                            </span>
                          </div>
                        </div>
                        <CheckCircle2 className="w-4 h-4 text-sky-600 flex-shrink-0" />
                      </div>
                    )}

                    {/* Correction Applied Pill */}
                    {m.isCorrection && (
                      <div className="p-2 rounded-xl bg-purple-50 text-purple-900 border border-purple-200/60 text-xs font-semibold flex items-center gap-2">
                        <RotateCcw className="w-3.5 h-3.5 text-purple-600" />
                        <span>Correction confirmed: Updated database record.</span>
                      </div>
                    )}
                  </div>
                )}

                {/* EXCEL SEATING SYNC CARD */}
                {m.seatImportSummary && (
                  <div className="mt-3 pt-3 border-t border-slate-100 space-y-2.5">
                    <div className="p-3 rounded-2xl bg-emerald-50/80 border border-emerald-200/80 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-2xs">
                            <FileSpreadsheet className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="font-bold text-xs text-emerald-950">
                              Seating Synced &bull; {m.seatImportSummary.updatedCount} Updated
                            </div>
                            <div className="text-[10px] text-emerald-700">
                              {m.seatImportSummary.occupiedTotal}/{m.seatImportSummary.totalSeats || 100} Occupied &bull; AC {m.seatImportSummary.acOccupied}/{m.seatImportSummary.acTotal || 55} &bull; Non-AC {m.seatImportSummary.nonAcOccupied}/{m.seatImportSummary.nonAcTotal || 45}
                              {m.seatImportSummary.addedChairsCount > 0 ? ` • +${m.seatImportSummary.addedChairsCount} Chairs Added` : ''}
                            </div>
                          </div>
                        </div>
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                        <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 border border-sky-200">
                          Male (Light Blue): {m.seatImportSummary.maleCount}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-200">
                          Female (Light Purple): {m.seatImportSummary.femaleCount}
                        </span>
                        {m.seatImportSummary.vacatedCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-white text-slate-700 border border-slate-200">
                            Vacated: {m.seatImportSummary.vacatedCount}
                          </span>
                        )}
                      </div>

                      {m.seatImportSummary.detectedColumns.length > 0 && (
                        <p className="text-[10px] text-slate-600">
                          Mapped columns: {m.seatImportSummary.detectedColumns.join(', ')}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {onOpenSeating && (
                        <button
                          type="button"
                          onClick={onOpenSeating}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-[11px] font-bold flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
                        >
                          <Armchair className="w-3.5 h-3.5" />
                          <span>Open Seating Map</span>
                        </button>
                      )}
                      {!m.seatImportSummary.replaceAll && m.seatImportSummary.parsedRows.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleFullSyncFromCard(m.seatImportSummary!)}
                          disabled={isLoading}
                          className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
                          title="Empty all seats not listed in this Excel file"
                        >
                          Vacate Unlisted Seats
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleUndoSeatChange}
                        disabled={isLoading}
                        className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Undo2 className="w-3 h-3" />
                        <span>Undo Import</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* LIVE SINGLE-SEAT AGENT UPDATE CARD */}
                {m.seatActionCard && (
                  <div className="mt-3 pt-3 border-t border-slate-100 space-y-2">
                    <div className="p-3 rounded-2xl bg-sky-50/70 border border-sky-200/80 flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-sky-600 text-white flex items-center justify-center font-extrabold text-[11px] shadow-2xs flex-shrink-0">
                          {m.seatActionCard.seatCode}
                        </div>
                        <div>
                          <div className="font-bold text-xs text-slate-900 flex flex-wrap items-center gap-1.5">
                            <span>
                              {m.seatActionCard.action === 'VACATED'
                                ? `${m.seatActionCard.seatCode} Marked Empty`
                                : m.seatActionCard.studentName}
                            </span>
                            {m.seatActionCard.gender && m.seatActionCard.action !== 'VACATED' && (
                              <span
                                className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold ${
                                  m.seatActionCard.gender === 'female'
                                    ? 'bg-purple-100 text-purple-800'
                                    : 'bg-sky-100 text-sky-800'
                                }`}
                              >
                                {m.seatActionCard.gender === 'female' ? 'Female • Light Purple' : 'Male • Light Blue'}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-600 mt-0.5">
                            {m.seatActionCard.hall}
                            {m.seatActionCard.shift ? ` • ${m.seatActionCard.shift}` : ''}
                            {m.seatActionCard.monthlyFee ? ` • ₹${m.seatActionCard.monthlyFee.toLocaleString()} (${m.seatActionCard.feeStatus})` : ''}
                            {m.seatActionCard.secondarySeatCode ? ` • From ${m.seatActionCard.secondarySeatCode}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          type="button"
                          onClick={handleUndoSeatChange}
                          disabled={isLoading}
                          className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                          title="Revert this seat change"
                        >
                          <Undo2 className="w-3 h-3" />
                          <span>Undo</span>
                        </button>
                        {onOpenSeating && (
                          <button
                            type="button"
                            onClick={onOpenSeating}
                            className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-[10px] font-bold flex items-center gap-1 shadow-2xs cursor-pointer"
                          >
                            <Armchair className="w-3 h-3" />
                            <span>View Seat</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Timestamp */}
              <div className={`text-[10px] text-slate-400 px-1 ${m.sender === 'user' ? 'text-right' : 'text-left'}`}>
                {m.sender === 'user' ? 'Admin' : 'Radha Jarvis (Open AI Model)'} &bull; {m.timestamp}
              </div>
            </div>
          </div>
        ))}

        {/* Loading Indicator */}
        {isLoading && (
          <div className="flex items-center gap-3 bg-white p-3.5 rounded-2xl w-fit border border-slate-200/70 shadow-xs animate-pulse">
            <div className="w-6 h-6 rounded-full bg-emerald-100 flex items-center justify-center">
              <Sparkles className="w-3.5 h-3.5 text-emerald-600 animate-spin" />
            </div>
            <span className="text-xs text-slate-600 font-medium">
              Generating response with Open AI Models...
            </span>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* 3. Quick Prompts Bar */}
      <div className="px-4 py-2 bg-slate-50 border-t border-slate-100 flex items-center gap-2 overflow-x-auto no-scrollbar">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex-shrink-0">
          Excel &amp; Quick Prompts:
        </span>
        <button
          type="button"
          onClick={() => setReplaceAllOnImport((v) => !v)}
          className={`flex-shrink-0 px-2.5 py-1 text-[11px] font-bold rounded-full border transition-colors cursor-pointer ${
            replaceAllOnImport
              ? 'bg-amber-50 text-amber-800 border-amber-300'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
          }`}
          title="Toggle whether Excel upload merges matching rows or replaces all seats"
        >
          {replaceAllOnImport ? 'Mode: Full Hall Sync' : 'Mode: Merge / Update'}
        </button>
        <button
          type="button"
          onClick={handleDownloadSampleSheet}
          className="flex-shrink-0 px-2.5 py-1 bg-white hover:bg-emerald-50 hover:text-emerald-700 text-slate-600 text-[11px] font-semibold rounded-full border border-slate-200/80 hover:border-emerald-200 transition-colors cursor-pointer shadow-2xs flex items-center gap-1"
          title="Download sample Excel-ready CSV template"
        >
          <Download className="w-3 h-3 text-emerald-600" />
          <span>Sample Sheet CSV</span>
        </button>
        {[
          "Update seat 44 in AC name to Priya Sharma, female, paid",
          "Show expiring fees",
          "Calculate monthly revenue",
          "Export seating to Excel",
          "Who is sitting in AC-44?",
          "Today 5 new students joined",
          "Draft a notice for quiet hours after 9 PM"
        ].map((p, idx) => (
          <button
            key={idx}
            onClick={() => handleSend(p)}
            className="flex-shrink-0 px-2.5 py-1 bg-white hover:bg-emerald-50 hover:text-emerald-700 text-slate-600 text-[11px] font-medium rounded-full border border-slate-200/80 hover:border-emerald-200 transition-colors cursor-pointer shadow-2xs"
          >
            {p}
          </button>
        ))}
      </div>

      {/* 4. Input Bar */}
      <div className="p-3 sm:p-4 bg-white border-t border-slate-100 flex items-center gap-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isLoading}
          title="Import student Excel (.xlsx / .csv) to update Seating"
          className="p-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200/80 rounded-2xl transition-colors cursor-pointer disabled:opacity-40 flex-shrink-0"
        >
          <Upload className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={handleToggleVoice}
          disabled={isLoading}
          title={isListeningVoice ? 'Stop voice dictation' : 'Speak command via microphone'}
          className={`p-2.5 rounded-2xl border transition-colors cursor-pointer disabled:opacity-40 flex-shrink-0 ${
            isListeningVoice
              ? 'bg-rose-500 text-white border-rose-500 animate-pulse'
              : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200/80'
          }`}
        >
          {isListeningVoice ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSend()}
          onPaste={(e) => {
            const pasted = e.clipboardData?.getData('text');
            if (pasted && looksLikeSpreadsheetText(pasted)) {
              e.preventDefault();
              void handleSend(pasted);
            }
          }}
          placeholder="Ask anything, paste Excel table rows, or upload .xlsx/.csv..."
          className="flex-1 px-4 py-2.5 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs sm:text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
        />
        <button
          onClick={() => handleSend()}
          disabled={!inputText.trim() || isLoading}
          className="px-4 sm:px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold rounded-2xl text-xs shadow-xs flex items-center gap-1.5 transition-all cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </div>

      {/* 5. SLIDE-OVER JARVIS MEMORY BANK MODAL */}
      {showMemoryModal && (
        <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full max-h-[90%] flex flex-col shadow-2xl border border-slate-200/80 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-purple-50/50 to-indigo-50/50">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center shadow-xs">
                  <Brain className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-slate-900">
                    Radha Jarvis Memory Bank
                  </h3>
                  <p className="text-[11px] text-purple-700">
                    {memories.length} Learned Rules, Contacts &amp; Operations
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowMemoryModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 bg-slate-50 border-b border-slate-100">
              <label className="text-[11px] font-bold text-slate-700 block mb-1">
                Teach Jarvis a New Rule or Operational Fact:
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newMemoryText}
                  onChange={(e) => setNewMemoryText(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddManualMemory()}
                  placeholder="E.g., Clean the water filter every Wednesday, or Plumber phone is..."
                  className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
                <button
                  onClick={handleAddManualMemory}
                  disabled={!newMemoryText.trim()}
                  className="px-3 py-1.5 bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white font-bold text-xs rounded-xl transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Save
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {memories.map((m) => (
                <div 
                  key={m.id}
                  className="p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-2xs hover:border-purple-200 transition-all flex items-start justify-between gap-3 group"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[9px] uppercase tracking-wider font-extrabold px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200/60">
                        {m.category}
                      </span>
                      <h4 className="font-bold text-xs text-slate-900">{m.title}</h4>
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed">
                      "{m.content}"
                    </p>
                    <span className="text-[10px] text-slate-400 block">
                      Learned: {new Date(m.learnedAt).toLocaleDateString()}
                    </span>
                  </div>

                  <button
                    onClick={() => handleDeleteMemory(m.id)}
                    className="p-1.5 text-slate-300 hover:text-rose-600 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                    title="Delete Memory"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="p-3 border-t border-slate-100 bg-slate-50 flex items-center justify-between text-xs">
              <button
                onClick={() => {
                  if (confirm("Reset Jarvis memory bank to initial study hall defaults?")) {
                    setMemories(clearJarvisMemories());
                  }
                }}
                className="text-[11px] text-rose-600 hover:underline cursor-pointer"
              >
                Reset to Defaults
              </button>
              <button
                onClick={() => setShowMemoryModal(false)}
                className="px-4 py-1.5 bg-slate-900 text-white font-bold rounded-xl text-xs hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
