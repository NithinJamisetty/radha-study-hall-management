/**
 * Client-Side Autonomous AI Operations & Storage Engine
 * Ensures 100% functionality on Netlify, mobile PWA, and offline environments
 * even when the Java backend is not actively running.
 */
import type { ChatResponse, DashboardStats, DailyReportItem } from './api.ts';

const STORAGE_KEY_STATS = 'radha_study_hall_stats_v2';
const STORAGE_KEY_REPORTS = 'radha_study_hall_reports_v1';

type CloudStateListener = (patch: Record<string, unknown>) => void;
let cloudStateListener: CloudStateListener | null = null;

export function setLocalEngineCloudSync(listener: CloudStateListener | null) {
  cloudStateListener = listener;
}

export function getLocalDashboardStats(): DashboardStats {
  const cached = localStorage.getItem(STORAGE_KEY_STATS);
  if (cached) {
    try {
      return JSON.parse(cached);
    } catch (e) {
      // fallback
    }
  }

  const today = new Date().toISOString().split('T')[0];
  const initial: DashboardStats = {
    today,
    totalActiveStudents: 0,
    todayNewAdmissions: 0,
    todayStudentsLeft: 0,
    todayFeeCollected: 0,
    todayFeePaidCount: 0,
    morningAttendance: 0,
    afternoonAttendance: 0,
    eveningAttendance: 0,
    openMaintenanceTickets: 0,
    recentMaintenance: [],
    todayReport: {
      id: 'rep-' + today,
      reportDate: today,
      formattedMarkdown: compileReportMarkdown(today, 0, 0, 0, 0, 0, 0, 0, 0, []),
      status: 'PENDING_APPROVAL',
      draftCreatedAt: new Date().toISOString(),
      dispatchChannel: 'WHATSAPP'
    }
  };

  localStorage.setItem(STORAGE_KEY_STATS, JSON.stringify(initial));
  return initial;
}

export function saveLocalDashboardStats(stats: DashboardStats, skipCloudEcho = false) {
  localStorage.setItem(STORAGE_KEY_STATS, JSON.stringify(stats));
  if (!skipCloudEcho && cloudStateListener) {
    cloudStateListener({ dashboardStats: stats });
  }
}

export function getLocalReports(): DailyReportItem[] {
  const cached = localStorage.getItem(STORAGE_KEY_REPORTS);
  if (cached) {
    try {
      return JSON.parse(cached);
    } catch (e) {}
  }
  const stats = getLocalDashboardStats();
  return stats.todayReport ? [stats.todayReport] : [];
}

export function saveLocalReports(reports: DailyReportItem[], skipCloudEcho = false) {
  localStorage.setItem(STORAGE_KEY_REPORTS, JSON.stringify(reports));
  if (!skipCloudEcho && cloudStateListener) {
    cloudStateListener({ reports });
  }
}

export function compileReportMarkdown(
  date: string,
  totalActive: number,
  admissions: number,
  departures: number,
  fees: number,
  paidCount: number,
  morning: number | undefined,
  afternoon: number | undefined,
  evening: number | undefined,
  maintenanceList: string[]
): string {
  const formattedDate = new Date().toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    weekday: 'long'
  });

  const maintSection = maintenanceList.length > 0
    ? maintenanceList.join('\n') + `\n• Maintenance pending: ${maintenanceList.length}`
    : '• Facility operational all clear';

  return `*RADHA STUDY HALL – DAILY REPORT*

📅 ${formattedDate}

*1. Student Updates*
• New admissions: ${admissions}
• Total active students: ${totalActive}
• Departures: ${departures}

*2. Fee Collection*
• Total collected: ₹${fees.toLocaleString()}
• Students paid: ${paidCount}

*3. Attendance*
• Morning shift: ${morning ?? 'N/A'}
• Afternoon shift: ${afternoon ?? 'N/A'}
• Evening shift: ${evening ?? 'N/A'}

*4. Maintenance & Facilities*
${maintSection}

*5. Important Updates*
• New students registered successfully
• Daily operational audit completed

_Generated automatically by Radha Study Hall Intelligence Engine_`;
}

export function processMessageLocally(text: string): ChatResponse {
  const lower = text.toLowerCase().trim();
  const looksLikeQuestion = lower.endsWith('?') ||
    /^(how|what|who|when|where|why|which|is|are|can|do|does|did|entha|enni|evaru|eppudu|ekkada|enduku|emiti|ela)\b/.test(lower) ||
    /\b(how many|how much|entha mandi)\b/.test(lower);
  if (looksLikeQuestion) {
    return {
      messageId: 'msg-' + Date.now(),
      reply: '',
      intent: 'QUESTION_NO_UPDATE',
      isCorrection: false,
      extracted: {},
      timestamp: new Date().toISOString()
    };
  }
  const isCorrection = lower.includes('correction') || lower.includes('correct that') || lower.includes('actually') || lower.includes('not 5');

  const stats = getLocalDashboardStats();
  const extracted: ChatResponse['extracted'] = {};
  const replies: string[] = [];

  // 1. Admissions parsing ("5 new students joined", "admission count is 6", "10 students enrolled")
  const admMatch = lower.match(/(\d+)\s*(?:new\s+)?(?:students?\s+joined|admissions?|enrolled|students?\s+admitted)/i) ||
                   lower.match(/(?:admission\s+count\s+is|admitted|registered)\s*(\d+)/i);
  if (admMatch) {
    const num = parseInt(admMatch[1] || admMatch[2], 10);
    if (!isNaN(num)) {
      if (isCorrection) {
        stats.totalActiveStudents = Math.max(0, stats.totalActiveStudents - stats.todayNewAdmissions + num);
        stats.todayNewAdmissions = num;
      } else {
        stats.todayNewAdmissions = num;
        stats.totalActiveStudents += num;
      }
      extracted.newAdmissions = num;
      replies.push(`Recorded ${num} new admissions (Active Total: ${stats.totalActiveStudents})`);
    }
  }

  // 2. Fees parsing ("collected fees from 12 students with ₹12,500", "collected 15000 from 10 students")
  const countMatch = lower.match(/(?:from|for)\s*(\d+)\s*students?/i);
  if (countMatch) {
    extracted.feePayingStudents = parseInt(countMatch[1], 10);
    stats.todayFeePaidCount = extracted.feePayingStudents;
  }

  if (lower.includes('fee') || lower.includes('collected') || lower.includes('₹') || lower.includes('rs')) {
    const amounts = lower.match(/\b\d{3,7}\b/g);
    if (amounts && amounts.length > 0) {
      const amount = parseInt(amounts[0], 10);
      extracted.feeCollected = amount;
      stats.todayFeeCollected = amount;
      replies.push(`Logged ₹${amount.toLocaleString()} in fee collections (${stats.todayFeePaidCount} students)`);
    }
  }

  // 3. Attendance parsing ("evening shift attendance was 85", "morning attendance 72", "85 in evening shift")
  const attMatch = lower.match(/(morning|afternoon|evening)\s*(?:shift)?\s*(?:attendance)?\s*(?:was|is)?\s*(\d+)/i) ||
                   lower.match(/(\d+)\s*in\s*(morning|afternoon|evening)/i);
  if (attMatch) {
    let shift = '';
    let count = 0;
    if (isNaN(parseInt(attMatch[1], 10))) {
      shift = attMatch[1].toLowerCase();
      count = parseInt(attMatch[2], 10);
    } else {
      count = parseInt(attMatch[1], 10);
      shift = attMatch[2].toLowerCase();
    }

    if (shift.includes('morning')) {
      stats.morningAttendance = count;
      extracted.morningAttendance = count;
      replies.push(`Morning shift attendance set to ${count}`);
    } else if (shift.includes('afternoon')) {
      stats.afternoonAttendance = count;
      extracted.afternoonAttendance = count;
      replies.push(`Afternoon shift attendance set to ${count}`);
    } else {
      stats.eveningAttendance = count;
      extracted.eveningAttendance = count;
      replies.push(`Evening shift attendance recorded as ${count}`);
    }
  }

  // 4. Maintenance parsing ("ac in room 2 is not working", "fan broken", "light not working", "wifi down")
  if (lower.includes('not working') || lower.includes('broken') || lower.includes('complaint') || lower.includes('repair') || lower.includes('leak') || lower.includes('down') || lower.includes('flicker') || lower.includes('pani cheyatledu') || lower.includes('panicheyatledu') || lower.includes('sarichey') || lower.includes('log chey')) {
    const roomMatch = lower.match(/room\s*(\w+)/i);
    const seatMatch = lower.match(/seat\s*([a-z]{1,2}-?\d{1,3})/i);
    const loc = seatMatch ? `SEAT ${seatMatch[1].toUpperCase()}` : roomMatch ? `ROOM ${roomMatch[1].toUpperCase()}` : 'STUDY HALL';
    let item = 'APPLIANCE';
    if (lower.includes('ac')) item = 'AC';
    else if (lower.includes('light')) item = 'LIGHTS';
    else if (lower.includes('fan')) item = 'FAN';
    else if (lower.includes('wifi') || lower.includes('wi-fi') || lower.includes('internet')) item = 'WI-FI';
    else if (lower.includes('chair') || lower.includes('desk') || lower.includes('table')) item = 'FURNITURE';

    const ticket = {
      id: 'm-' + Date.now(),
      item,
      location: loc,
      issue: text,
      priority: 'HIGH',
      status: 'OPEN'
    };

    stats.openMaintenanceTickets += 1;
    stats.recentMaintenance.unshift(ticket);
    extracted.maintenanceItems = [{
      equipment: item,
      location: loc,
      issue: text,
      priority: 'HIGH'
    }];
    replies.push(`Logged repair complaint for ${item} (${loc})`);
  }

  // Re-compile Today's Daily Report
  const maintList = stats.recentMaintenance
    .filter(m => m.status === 'OPEN')
    .map(m => `• ${m.location} ${m.item} — ${m.issue}`);

  const updatedMarkdown = compileReportMarkdown(
    stats.today,
    stats.totalActiveStudents,
    stats.todayNewAdmissions,
    stats.todayStudentsLeft,
    stats.todayFeeCollected,
    stats.todayFeePaidCount,
    stats.morningAttendance,
    stats.afternoonAttendance,
    stats.eveningAttendance,
    maintList
  );

  stats.todayReport = {
    id: 'rep-' + stats.today,
    reportDate: stats.today,
    formattedMarkdown: updatedMarkdown,
    status: 'PENDING_APPROVAL',
    draftCreatedAt: new Date().toISOString(),
    dispatchChannel: 'WHATSAPP'
  };

  saveLocalDashboardStats(stats);

  const replyText = replies.length > 0
    ? `✅ ${replies.join(' & ')}. Today's 8:00 PM WhatsApp Daily Report has been updated automatically!`
    : `I could not extract any numbers or actions from: "${text}". Nothing was changed. Try e.g. "5 new students joined" or "Collected ₹12,500 from 8 students".`;

  return {
    messageId: 'msg-' + Date.now(),
    reply: replyText,
    intent: isCorrection ? 'CORRECTION' : 'OPERATIONAL_UPDATE',
    isCorrection,
    extracted,
    timestamp: new Date().toISOString()
  };
}
