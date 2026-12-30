import {
  getLocalDashboardStats,
  saveLocalDashboardStats,
  getLocalReports,
  saveLocalReports,
  compileReportMarkdown
} from './localAiEngine.ts';
import { fetchOpenAiModelResponse } from './openModelService.ts';
import {
  getStandaloneAuthStatus,
  getStandaloneSetupInfo,
  completeStandaloneSetup,
  loginStandalone,
  logoutStandalone
} from '../utils/clientTotp.ts';

import type { SeatRecord } from './seatService.ts';
import type { PendingSeatAction, SeatActionCardSummary } from '../utils/seatCommandAgent.ts';

export interface AuthStatus {
  authenticated: boolean;
  setupRequired: boolean;
  username: string;
  totpEnabled: boolean;
  lockFinalized?: boolean;
  lockedUntilEpochMs?: number;
}

export interface ChatResponse {
  messageId: string;
  reply: string;
  intent: string;
  isCorrection: boolean;
  seatActionCard?: SeatActionCardSummary;
  updatedSeats?: SeatRecord[];
  pendingSeatAction?: PendingSeatAction | null;
  extracted: {
    newAdmissions?: number;
    studentsLeft?: number;
    feeCollected?: number;
    feePayingStudents?: number;
    morningAttendance?: number;
    afternoonAttendance?: number;
    eveningAttendance?: number;
    maintenanceItems?: Array<{
      equipment: string;
      location: string;
      issue: string;
      priority: string;
    }>;
    operationalNotes?: string[];
  };
  timestamp: string;
}

export interface DashboardStats {
  today: string;
  totalActiveStudents: number;
  todayNewAdmissions: number;
  todayStudentsLeft: number;
  todayFeeCollected: number;
  todayFeePaidCount: number;
  morningAttendance?: number;
  afternoonAttendance?: number;
  eveningAttendance?: number;
  openMaintenanceTickets: number;
  recentMaintenance: Array<{
    id: string;
    item: string;
    location: string;
    issue: string;
    priority: string;
    status: string;
  }>;
  todayReport?: {
    id: string;
    reportDate: string;
    formattedMarkdown: string;
    status: string;
    approvedBy?: string;
    draftCreatedAt: string;
    dispatchedAt?: string;
    dispatchChannel: string;
  };
}

export interface DailyReportItem {
  id: string;
  reportDate: string;
  formattedMarkdown: string;
  status: string;
  approvedBy?: string;
  draftCreatedAt: string;
  dispatchedAt?: string;
  dispatchChannel: string;
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api';

let unauthorizedHandler: (() => void) | null = null;
let authServerAvailable = true;
let dataBackendAvailable = true;
let cloudDbActive = false;
let cloudEngineName: string | null = null;
let authPrefix = `${API_BASE}/auth`;
let cloudPrefix = `${API_BASE}/cloud`;
let pushPrefix = `${API_BASE}/push`;

function isJsonResponse(res: Response): boolean {
  const ct = res.headers.get('content-type') || '';
  return ct.includes('application/json');
}

async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const url = path.startsWith('/auth/')
    ? `${authPrefix}${path.slice('/auth'.length)}`
    : path.startsWith('/cloud/')
    ? `${cloudPrefix}${path.slice('/cloud'.length)}`
    : path.startsWith('/push/')
    ? `${pushPrefix}${path.slice('/push'.length)}`
    : `${API_BASE}${path}`;
  const res = await fetch(url, {
    ...init,
    credentials: 'include'
  });
  if (
    res.status === 401 &&
    !path.startsWith('/auth/') &&
    !path.startsWith('/cloud/') &&
    !path.startsWith('/push/') &&
    unauthorizedHandler &&
    dataBackendAvailable
  ) {
    unauthorizedHandler();
  }
  return res;
}

export const api = {
  getApiBase() {
    return API_BASE;
  },

  isBackendAvailable() {
    return dataBackendAvailable;
  },

  isAuthServerAvailable() {
    return authServerAvailable;
  },

  isCloudDbActive() {
    return cloudDbActive;
  },

  getCloudEngineName() {
    return cloudEngineName;
  },

  setCloudDbStatus(active: boolean, engine: string | null = null) {
    cloudDbActive = active;
    cloudEngineName = engine;
  },

  onUnauthorized(cb: (() => void) | null) {
    unauthorizedHandler = cb;
  },

  async authGetStatus(): Promise<AuthStatus> {
    const candidatePrefixes = [`${API_BASE}/auth`, '/.netlify/functions/auth'];
    for (const prefix of candidatePrefixes) {
      try {
        authPrefix = prefix;
        const res = await apiFetch('/auth/status');
        if (res.ok && isJsonResponse(res)) {
          const data = await res.json();
          if (data.serverEnvConfigured === false) {
            authServerAvailable = false;
            dataBackendAvailable = false;
            return getStandaloneAuthStatus();
          }
          authServerAvailable = true;
          dataBackendAvailable = data.serverEnvConfigured !== true;
          return data;
        }
      } catch {
        // try next prefix
      }
    }
    authServerAvailable = false;
    dataBackendAvailable = false;
    return getStandaloneAuthStatus();
  },

  async authGetSetupInfo(): Promise<{
    username: string;
    manualKey: string;
    otpauthUri: string;
  }> {
    if (authServerAvailable) {
      const res = await apiFetch('/auth/setup-info');
      if (isJsonResponse(res)) {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load Authenticator setup');
        return data;
      }
      authServerAvailable = false;
    }
    return getStandaloneSetupInfo();
  },

  async authCompleteSetup(password: string, totpCode: string, overrideSecret?: string) {
    if (authServerAvailable) {
      try {
        const res = await apiFetch('/auth/complete-setup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password, totpCode })
        });
        if (isJsonResponse(res)) {
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Setup failed');
          return data;
        }
      } catch (err) {
        if (err instanceof Error && !err.message.includes('fetch')) throw err;
      }
      authServerAvailable = false;
    }
    return completeStandaloneSetup(password, totpCode, overrideSecret);
  },

  async authLogin(password: string, totpCode: string, rememberMe: boolean) {
    if (authServerAvailable) {
      try {
        const res = await apiFetch('/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password, totpCode, rememberMe })
        });
        if (isJsonResponse(res)) {
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Invalid credentials');
          return data;
        }
      } catch (err) {
        if (err instanceof Error && !err.message.includes('fetch')) throw err;
      }
      authServerAvailable = false;
    }
    return loginStandalone(password, totpCode, rememberMe);
  },

  async authLogout() {
    logoutStandalone();
    if (authServerAvailable) {
      try {
        await apiFetch('/auth/logout', { method: 'POST' });
      } catch {
        // ignore network error during logout
      }
    }
  },

  async getSeatsFromServer() {
    if (!dataBackendAvailable) {
      throw new Error('STANDALONE_MODE');
    }
    const res = await apiFetch('/seats');
    if (!res.ok || !isJsonResponse(res)) {
      if (isJsonResponse(res) === false && res.ok) {
        dataBackendAvailable = false;
        throw new Error('STANDALONE_MODE');
      }
      throw new Error('Unauthorized or failed to load seats');
    }
    return res.json();
  },

  async assignSeatOnServer(seatNumber: number, occupant: Record<string, unknown>) {
    if (!dataBackendAvailable) {
      throw new Error('STANDALONE_MODE');
    }
    const res = await apiFetch(`/seats/${seatNumber}/assign`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(occupant)
    });
    if (!res.ok || !isJsonResponse(res)) throw new Error('Failed to assign seat');
    return res.json();
  },

  async vacateSeatOnServer(seatNumber: number) {
    if (!dataBackendAvailable) {
      throw new Error('STANDALONE_MODE');
    }
    const res = await apiFetch(`/seats/${seatNumber}/vacate`, { method: 'POST' });
    if (!res.ok || !isJsonResponse(res)) throw new Error('Failed to vacate seat');
    return res.json();
  },

  async resetSeatsOnServer() {
    if (!dataBackendAvailable) {
      throw new Error('STANDALONE_MODE');
    }
    const res = await apiFetch('/seats/reset', { method: 'POST' });
    if (!res.ok || !isJsonResponse(res)) throw new Error('Failed to reset seats');
    return res.json();
  },

  async clearAllSeatsOnServer() {
    if (!dataBackendAvailable) {
      throw new Error('STANDALONE_MODE');
    }
    const res = await apiFetch('/seats/clear', { method: 'POST' });
    if (!res.ok || !isJsonResponse(res)) throw new Error('Failed to clear seats');
    return res.json();
  },

  async bulkImportSeatsOnServer(rows: Array<Record<string, unknown>>, replaceAll = false) {
    if (!dataBackendAvailable) {
      throw new Error('STANDALONE_MODE');
    }
    const res = await apiFetch('/seats/bulk-import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows, replaceAll })
    });
    if (!res.ok || !isJsonResponse(res)) {
      const errData = isJsonResponse(res) ? await res.json().catch(() => ({})) : {};
      throw new Error((errData as { error?: string }).error || 'Failed to bulk import seats');
    }
    return res.json();
  },

  async importSeatsExcelOnServer(file: File, replaceAll = false) {
    if (!dataBackendAvailable) {
      throw new Error('STANDALONE_MODE');
    }
    const form = new FormData();
    form.append('file', file);
    form.append('replaceAll', String(replaceAll));
    const res = await apiFetch('/seats/import-excel', {
      method: 'POST',
      body: form
    });
    if (!res.ok || !isJsonResponse(res)) {
      const errData = isJsonResponse(res) ? await res.json().catch(() => ({})) : {};
      throw new Error((errData as { error?: string }).error || 'Failed to import Excel file');
    }
    return res.json();
  },

  async undoSeatsOnServer() {
    if (!dataBackendAvailable) {
      throw new Error('STANDALONE_MODE');
    }
    const res = await apiFetch('/seats/undo', { method: 'POST' });
    if (!res.ok || !isJsonResponse(res)) {
      const errData = isJsonResponse(res) ? await res.json().catch(() => ({})) : {};
      throw new Error((errData as { error?: string }).error || 'Nothing to undo on server');
    }
    return res.json();
  },

  async addChairsOnServer(zone: 'AC' | 'NON_AC' | 'BOTH', count: number) {
    if (!dataBackendAvailable) {
      throw new Error('STANDALONE_MODE');
    }
    const res = await apiFetch('/seats/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ zone, count })
    });
    if (!res.ok || !isJsonResponse(res)) {
      const errData = isJsonResponse(res) ? await res.json().catch(() => ({})) : {};
      throw new Error((errData as { error?: string }).error || 'Failed to add chairs');
    }
    return res.json();
  },

  async sendMessage(
    message: string,
    username = 'admin',
    history: Array<{ role: 'user' | 'assistant'; text: string }> = [],
    pendingSeatAction: PendingSeatAction | null = null
  ): Promise<ChatResponse> {
    const response = await fetchOpenAiModelResponse(message, history, pendingSeatAction);

    const hasDataToSync =
      response.extracted &&
      (response.extracted.newAdmissions !== undefined ||
        response.extracted.feeCollected !== undefined ||
        response.extracted.eveningAttendance !== undefined ||
        response.extracted.morningAttendance !== undefined ||
        (response.extracted.maintenanceItems && response.extracted.maintenanceItems.length > 0));

    if (hasDataToSync) {
      try {
        await apiFetch('/chat/message', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message, username })
        });
      } catch {
        // local sync fallback handled if needed
      }
    }

    return response;
  },

  async getDashboardStats(): Promise<DashboardStats> {
    if (dataBackendAvailable) {
      const res = await apiFetch('/dashboard/stats');
      if (res.ok && isJsonResponse(res)) {
        return await res.json();
      }
      if (res.status === 401) {
        throw new Error('Unauthorized');
      }
    }
    return getLocalDashboardStats();
  },

  async getTodayReport(): Promise<DailyReportItem> {
    try {
      if (dataBackendAvailable) {
        const res = await apiFetch('/reports/today');
        if (res.ok && isJsonResponse(res)) {
          return await res.json();
        }
      }
    } catch {
      // fallback below
    }
    const stats = getLocalDashboardStats();
    if (stats.todayReport) return stats.todayReport;

    return {
      id: 'rep-' + stats.today,
      reportDate: stats.today,
      formattedMarkdown: compileReportMarkdown(
        stats.today,
        stats.totalActiveStudents,
        stats.todayNewAdmissions,
        stats.todayStudentsLeft,
        stats.todayFeeCollected,
        stats.todayFeePaidCount,
        stats.morningAttendance,
        stats.afternoonAttendance,
        stats.eveningAttendance,
        []
      ),
      status: 'PENDING_APPROVAL',
      draftCreatedAt: new Date().toISOString(),
      dispatchChannel: 'WHATSAPP'
    };
  },

  async generateDraftReport(date?: string): Promise<DailyReportItem> {
    try {
      if (dataBackendAvailable) {
        const path = date ? `/reports/generate?date=${date}` : '/reports/generate';
        const res = await apiFetch(path, { method: 'POST' });
        if (res.ok && isJsonResponse(res)) {
          return await res.json();
        }
      }
    } catch {}
    const stats = getLocalDashboardStats();
    return stats.todayReport!;
  },

  async approveReport(
    date: string,
    updatedMarkdown: string,
    dispatchImmediately = true
  ): Promise<DailyReportItem> {
    try {
      if (dataBackendAvailable) {
        const res = await apiFetch(`/reports/${date}/approve`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            updatedMarkdown,
            approvedByUsername: 'admin',
            dispatchImmediately
          })
        });
        if (res.ok && isJsonResponse(res)) {
          return await res.json();
        }
      }
    } catch {}

    const stats = getLocalDashboardStats();
    if (stats.todayReport) {
      stats.todayReport.status = dispatchImmediately ? 'DISPATCHED' : 'APPROVED';
      stats.todayReport.formattedMarkdown = updatedMarkdown;
      stats.todayReport.approvedBy = 'admin';
      if (dispatchImmediately) {
        stats.todayReport.dispatchedAt = new Date().toISOString();
      }
      saveLocalDashboardStats(stats);

      const reports = getLocalReports();
      const existingIdx = reports.findIndex((r) => r.reportDate === date);
      if (existingIdx >= 0) {
        reports[existingIdx] = stats.todayReport;
      } else {
        reports.unshift(stats.todayReport);
      }
      saveLocalReports(reports);

      return stats.todayReport;
    }

    return {
      id: 'rep-' + date,
      reportDate: date,
      formattedMarkdown: updatedMarkdown,
      status: dispatchImmediately ? 'DISPATCHED' : 'APPROVED',
      approvedBy: 'admin',
      draftCreatedAt: new Date().toISOString(),
      dispatchedAt: dispatchImmediately ? new Date().toISOString() : undefined,
      dispatchChannel: 'WHATSAPP'
    };
  },

  async sendReportNow(date: string): Promise<DailyReportItem> {
    try {
      if (dataBackendAvailable) {
        const res = await apiFetch(`/reports/${date}/send-now`, {
          method: 'POST'
        });
        if (res.ok && isJsonResponse(res)) {
          return await res.json();
        }
      }
    } catch {}

    const stats = getLocalDashboardStats();
    if (stats.todayReport) {
      stats.todayReport.status = 'DISPATCHED';
      stats.todayReport.dispatchedAt = new Date().toISOString();
      saveLocalDashboardStats(stats);
      const reports = getLocalReports();
      const idx = reports.findIndex((r) => r.reportDate === date);
      if (idx >= 0) reports[idx] = stats.todayReport;
      else reports.unshift(stats.todayReport);
      saveLocalReports(reports);
      api.openInWhatsApp(stats.todayReport.formattedMarkdown);
      return stats.todayReport;
    }

    const fallbackItem: DailyReportItem = {
      id: 'rep-' + date,
      reportDate: date,
      formattedMarkdown: `*RADHA STUDY HALL – DAILY REPORT*`,
      status: 'DISPATCHED',
      draftCreatedAt: new Date().toISOString(),
      dispatchedAt: new Date().toISOString(),
      dispatchChannel: 'WHATSAPP'
    };
    api.openInWhatsApp(fallbackItem.formattedMarkdown);
    return fallbackItem;
  },

  async getAllReports(): Promise<DailyReportItem[]> {
    try {
      if (dataBackendAvailable) {
        const res = await apiFetch('/reports');
        if (res.ok && isJsonResponse(res)) {
          return await res.json();
        }
      }
    } catch {}

    const localList = getLocalReports();
    if (localList.length > 0) return localList;

    const stats = getLocalDashboardStats();
    return stats.todayReport ? [stats.todayReport] : [];
  },

  async resolveMaintenance(ticketId: string) {
    try {
      if (dataBackendAvailable) {
        const res = await apiFetch(`/dashboard/maintenance/${ticketId}/resolve`, {
          method: 'PATCH'
        });
        if (res.ok && isJsonResponse(res)) {
          return await res.json();
        }
      }
    } catch {}

    const stats = getLocalDashboardStats();
    const ticket = stats.recentMaintenance.find((t) => t.id === ticketId);
    if (ticket) {
      ticket.status = 'RESOLVED';
      stats.openMaintenanceTickets = Math.max(0, stats.openMaintenanceTickets - 1);
      saveLocalDashboardStats(stats);
    }
    return { status: 'RESOLVED', ticketId };
  },

  async getMaintenanceTickets() {
    try {
      if (dataBackendAvailable) {
        const res = await apiFetch('/dashboard/maintenance');
        if (res.ok && isJsonResponse(res)) {
          return await res.json();
        }
      }
    } catch {}

    const stats = getLocalDashboardStats();
    return (stats.recentMaintenance || []).map((t: any) => ({
      id: t.id,
      itemName: t.itemName || t.item || 'Issue',
      location: t.location || 'STUDY HALL',
      issueDescription: t.issueDescription || t.issue || '',
      priority: t.priority || 'HIGH',
      status: t.status || 'OPEN',
      reportedDate: t.reportedDate || ''
    }));
  },

  async getTrainingTemplate() {
    try {
      if (dataBackendAvailable) {
        const res = await apiFetch('/training/template');
        if (res.ok && isJsonResponse(res)) {
          return await res.json();
        }
      }
    } catch {}

    const cached = localStorage.getItem('radha_study_hall_training_tpl');
    if (cached) {
      return JSON.parse(cached);
    }
    return {
      template: `*RADHA STUDY HALL – DAILY REPORT*\n\n📅 {date}\n\n*1. Student Updates*\n• New admissions: {newAdmissions}\n• Total active students: {totalActiveStudents}\n\n*2. Fee Collection*\n• Total collected: ₹{todayFeeCollected}\n\n*3. Attendance*\n• Evening shift: {eveningAttendance}\n\n*4. Maintenance & Facilities*\n{maintenanceSection}\n\n*5. Important Updates*\n• {operationalNotes}`,
      trainingPrompt: `You are the executive AI Operations Bot for Radha Study Hall. Parse natural language messages into admissions, fees, shift turnouts, and repair items.`
    };
  },

  async saveTrainingTemplate(template: string, trainingPrompt: string) {
    try {
      if (dataBackendAvailable) {
        const res = await apiFetch('/training/template', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ template, trainingPrompt })
        });
        if (res.ok && isJsonResponse(res)) {
          return await res.json();
        }
      }
    } catch {}

    const tplObj = { template, trainingPrompt };
    localStorage.setItem('radha_study_hall_training_tpl', JSON.stringify(tplObj));
    if (cloudDbActive) {
      void this.cloudSaveAppState({ trainingTemplate: tplObj });
    }
    return { status: 'SAVED_LOCALLY', template, trainingPrompt };
  },

  getExcelDownloadUrl() {
    return `${API_BASE}/reports/download-excel`;
  },

  openInWhatsApp(rawText: string) {
    const waText = rawText
      .replace(/<b>(.*?)<\/b>/gi, '*$1*')
      .replace(/<strong>(.*?)<\/strong>/gi, '*$1*')
      .replace(/<i>(.*?)<\/i>/gi, '_$1_')
      .replace(/<br\s*\/?>/gi, '\n');
    const url = `https://api.whatsapp.com/send?text=${encodeURIComponent(waText)}`;
    window.open(url, '_blank');
  },

  openWhatsAppToPhone(phone: string, rawText: string) {
    const digits = phone.replace(/\D/g, '');
    const normalized = digits.length === 10 ? `91${digits}` : digits;
    const url = normalized
      ? `https://api.whatsapp.com/send?phone=${normalized}&text=${encodeURIComponent(rawText)}`
      : `https://api.whatsapp.com/send?text=${encodeURIComponent(rawText)}`;
    window.open(url, '_blank');
  },

  async cloudGetState(): Promise<{
    ok: boolean;
    engine?: string;
    seats?: unknown[] | null;
    canUndoSeat?: boolean;
    appState?: Record<string, unknown>;
  } | null> {
    const candidatePrefixes = [`${API_BASE}/cloud`, '/.netlify/functions/cloud'];
    for (const prefix of candidatePrefixes) {
      try {
        cloudPrefix = prefix;
        const res = await apiFetch('/cloud/state');
        if (res.ok && isJsonResponse(res)) {
          const data = await res.json();
          if (data?.ok) {
            cloudDbActive = true;
            cloudEngineName = data.engine || 'netlify-blobs';
            return data;
          }
        }
      } catch {
        // try next prefix
      }
    }
    return null;
  },

  async cloudSaveSeats(seats: unknown[], saveUndo = true): Promise<boolean> {
    if (!cloudDbActive) return false;
    try {
      const res = await apiFetch('/cloud/seats', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seats, saveUndo })
      });
      return res.ok && isJsonResponse(res);
    } catch {
      return false;
    }
  },

  async cloudUndoSeats(): Promise<{ ok: boolean; seats?: unknown[] } | null> {
    if (!cloudDbActive) return null;
    try {
      const res = await apiFetch('/cloud/seats/undo', { method: 'POST' });
      if (res.ok && isJsonResponse(res)) {
        return await res.json();
      }
    } catch {}
    return null;
  },

  async cloudSaveAppState(patch: Record<string, unknown>): Promise<boolean> {
    if (!cloudDbActive) return false;
    try {
      const res = await apiFetch('/cloud/app-state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
      return res.ok && isJsonResponse(res);
    } catch {
      return false;
    }
  },

  async pushGetStatus(): Promise<{ publicKey: string; subscriberCount: number } | null> {
    const candidatePrefixes = [`${API_BASE}/push`, '/.netlify/functions/push'];
    for (const prefix of candidatePrefixes) {
      try {
        pushPrefix = prefix;
        const res = await apiFetch('/push/vapid-public-key');
        if (res.ok && isJsonResponse(res)) {
          return await res.json();
        }
      } catch {
        // try next prefix
      }
    }
    return null;
  },

  async pushSubscribe(subscription: PushSubscriptionJSON, deviceLabel: string) {
    const res = await apiFetch('/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription, deviceLabel })
    });
    if (!res.ok || !isJsonResponse(res)) {
      const err = isJsonResponse(res) ? await res.json().catch(() => ({})) : {};
      throw new Error((err as { error?: string }).error || 'Failed to register device push notifications.');
    }
    return res.json();
  },

  async pushUnsubscribe(endpoint: string) {
    const res = await apiFetch('/push/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint })
    });
    if (!res.ok || !isJsonResponse(res)) return { subscribed: false };
    return res.json();
  },

  async pushSendTest(delaySeconds = 0, title?: string, body?: string) {
    const res = await apiFetch('/push/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delaySeconds, title, body })
    });
    if (!res.ok || !isJsonResponse(res)) {
      const err = isJsonResponse(res) ? await res.json().catch(() => ({})) : {};
      throw new Error((err as { error?: string }).error || 'Push delivery failed.');
    }
    return res.json();
  }
};
