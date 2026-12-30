import { useState, useEffect, useCallback } from 'react';
import { Sidebar, TabType } from './components/Sidebar.tsx';
import { MobileBottomNav } from './components/MobileBottomNav.tsx';
import { NotificationBanner } from './components/NotificationBanner.tsx';
import { DashboardOverview } from './components/DashboardOverview.tsx';
import { SeatingArrangement } from './components/SeatingArrangement.tsx';
import { ChatWidget } from './components/ChatWidget.tsx';
import { ReportReviewModal } from './components/ReportReviewModal.tsx';
import { MaintenanceList } from './components/MaintenanceList.tsx';
import { ReportHistory } from './components/ReportHistory.tsx';
import { BotTrainingStudio } from './components/BotTrainingStudio.tsx';
import { InstallAppModal } from './components/InstallAppModal.tsx';
import { SecurityAuthScreen } from './components/SecurityAuthScreen.tsx';
import { api, AuthStatus, DashboardStats } from './services/api.ts';
import { notificationService } from './services/notificationService.ts';
import {
  SeatRecord,
  SeatSummary,
  fetchSeats,
  getSeatSummary,
  purgeLegacyLocalSeatData,
  setStandaloneSeatCacheFromCloud
} from './services/seatService.ts';
import {
  getLocalDashboardStats,
  saveLocalDashboardStats,
  saveLocalReports,
  setLocalEngineCloudSync
} from './services/localAiEngine.ts';
import {
  saveJarvisMemories,
  setJarvisMemoriesCloudSync,
  JarvisMemory
} from './services/jarvisEngine.ts';
import {
  ExpenseEntry,
  HallSettings,
  WaitlistEntry,
  saveExpenses,
  saveHallSettings,
  saveWaitlist,
  setOperationsCloudSync
} from './services/operationsStore.ts';
import type { DailyReportItem } from './services/api.ts';
import { JarvisAlertToast } from './components/JarvisAlertToast.tsx';
import { RefreshCw, Smartphone, FileText, Bell, BellOff, Clock, LogOut, ShieldCheck, Cloud } from 'lucide-react';

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [activeTab, setActiveTab] = useState<TabType>('dashboard');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false);
  const [isNotifMenuOpen, setIsNotifMenuOpen] = useState(false);
  const [autoNotifEnabled, setAutoNotifEnabled] = useState(() =>
    notificationService.isHourlyEnabled()
  );
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [seats, setSeats] = useState<SeatRecord[]>([]);
  const [seatSummary, setSeatSummary] = useState<SeatSummary>(() => getSeatSummary([]));
  const [refreshing, setRefreshing] = useState(false);
  const [cloudSyncedEngine, setCloudSyncedEngine] = useState<string | null>(null);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushStatusText, setPushStatusText] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);

  const checkAuth = useCallback(async () => {
    purgeLegacyLocalSeatData();
    try {
      const status = await api.authGetStatus();
      setAuthStatus(status);
    } catch {
      setAuthStatus({
        authenticated: false,
        setupRequired: false,
        username: 'admin',
        totpEnabled: true
      });
    } finally {
      setAuthChecking(false);
    }
  }, []);

  useEffect(() => {
    api.onUnauthorized(() => {
      setSeats([]);
      setStats(null);
      setSeatSummary(getSeatSummary([]));
      checkAuth();
    });
    checkAuth();
    return () => api.onUnauthorized(null);
  }, [checkAuth]);

  // Catch PWA beforeinstallprompt event
  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  // Initialize Autonomous Scheduled Watcher once authenticated
  useEffect(() => {
    if (!authStatus?.authenticated) return;
    notificationService.startHourlyWatcher();
    return () => notificationService.stopHourlyWatcher();
  }, [authStatus?.authenticated]);

  const pullLatestCloudState = useCallback(async () => {
    if (api.isBackendAvailable() || !api.isAuthServerAvailable()) return;
    const cloudState = await api.cloudGetState();
    if (!cloudState?.ok) return;

    setCloudSyncedEngine(cloudState.engine || 'netlify-blobs');
    if (Array.isArray(cloudState.seats) && cloudState.seats.length > 0) {
      setStandaloneSeatCacheFromCloud(cloudState.seats as SeatRecord[]);
    }

    const appState = cloudState.appState || {};
    if (appState.dashboardStats && typeof appState.dashboardStats === 'object') {
      saveLocalDashboardStats(appState.dashboardStats as DashboardStats, true);
    }
    if (Array.isArray(appState.reports)) {
      saveLocalReports(appState.reports as DailyReportItem[], true);
    }
    if (appState.trainingTemplate && typeof appState.trainingTemplate === 'object') {
      localStorage.setItem('radha_study_hall_training_tpl', JSON.stringify(appState.trainingTemplate));
    }
    if (Array.isArray(appState.memories) && appState.memories.length > 0) {
      saveJarvisMemories(appState.memories as JarvisMemory[], true);
    }
    if (appState.hallSettings && typeof appState.hallSettings === 'object') {
      saveHallSettings(appState.hallSettings as HallSettings, true);
    }
    if (Array.isArray(appState.waitlist)) {
      saveWaitlist(appState.waitlist as WaitlistEntry[], true);
    }
    if (Array.isArray(appState.expenses)) {
      saveExpenses(appState.expenses as ExpenseEntry[], true);
    }
    if (appState.chatHistory && typeof appState.chatHistory === 'object') {
      const remoteChat = appState.chatHistory as { savedAt?: number; messages?: unknown[] };
      const localRaw = localStorage.getItem('radha_jarvis_chat_history_v1');
      const localParsed = localRaw ? JSON.parse(localRaw) : null;
      if (!localParsed?.savedAt || (remoteChat.savedAt && remoteChat.savedAt > localParsed.savedAt)) {
        localStorage.setItem('radha_jarvis_chat_history_v1', JSON.stringify(remoteChat));
      }
    }
  }, []);

  const loadStats = useCallback(async (overrideSeats?: SeatRecord[], skipCloudPull = false) => {
    if (!authStatus?.authenticated) return;
    setRefreshing(true);
    try {
      if (!overrideSeats && !skipCloudPull && !api.isBackendAvailable() && api.isCloudDbActive()) {
        await pullLatestCloudState();
      }
      const liveSeats = overrideSeats || (await fetchSeats());
      setSeats(liveSeats);
      const liveSummary = getSeatSummary(liveSeats);
      setSeatSummary(liveSummary);

      const localFallback = getLocalDashboardStats();
      if (localFallback.totalActiveStudents !== liveSummary.occupied) {
        saveLocalDashboardStats({ ...localFallback, totalActiveStudents: liveSummary.occupied }, true);
      }
      try {
        const data = await api.getDashboardStats();
        setStats({
          ...localFallback,
          ...data,
          totalActiveStudents: liveSummary.occupied,
          todayFeeCollected:
            data.todayFeeCollected && data.todayFeeCollected > 0
              ? data.todayFeeCollected
              : localFallback.todayFeeCollected,
          todayFeePaidCount:
            data.todayFeePaidCount && data.todayFeePaidCount > 0
              ? data.todayFeePaidCount
              : localFallback.todayFeePaidCount,
          morningAttendance: data.morningAttendance ?? localFallback.morningAttendance,
          afternoonAttendance: data.afternoonAttendance ?? localFallback.afternoonAttendance,
          eveningAttendance: data.eveningAttendance ?? localFallback.eveningAttendance,
          todayReport: data.todayReport ?? localFallback.todayReport
        });
      } catch {
        setStats({
          ...localFallback,
          totalActiveStudents: liveSummary.occupied
        });
      }
    } finally {
      setRefreshing(false);
    }
  }, [authStatus?.authenticated, pullLatestCloudState]);

  useEffect(() => {
    if (!authStatus?.authenticated) {
      setLocalEngineCloudSync(null);
      setJarvisMemoriesCloudSync(null);
      setOperationsCloudSync(null);
      return;
    }

    const initCloudAndPush = async () => {
      await pullLatestCloudState();
      setLocalEngineCloudSync((patch) => {
        void api.cloudSaveAppState(patch);
      });
      setJarvisMemoriesCloudSync((memories) => {
        void api.cloudSaveAppState({ memories });
      });
      setOperationsCloudSync((patch) => {
        void api.cloudSaveAppState(patch);
      });

      const pushState = await notificationService.getBackgroundPushState();
      setPushSubscribed(pushState.subscribed);
      loadStats(undefined, true);
    };

    void initCloudAndPush();
    const interval = setInterval(() => loadStats(), 15000);
    return () => {
      clearInterval(interval);
      setLocalEngineCloudSync(null);
      setJarvisMemoriesCloudSync(null);
      setOperationsCloudSync(null);
    };
  }, [authStatus?.authenticated, loadStats, pullLatestCloudState]);

  const handleLogout = async () => {
    await api.authLogout();
    setSeats([]);
    setStats(null);
    setSeatSummary(getSeatSummary([]));
    await checkAuth();
  };

  const handleToggleAutoNotif = () => {
    const next = !autoNotifEnabled;
    setAutoNotifEnabled(next);
    notificationService.setHourlyEnabled(next);
  };

  if (authChecking || !authStatus) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex flex-col items-center justify-center p-6 text-center">
        <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center mb-3 animate-pulse">
          <ShieldCheck className="w-6 h-6 text-emerald-600" />
        </div>
        <p className="text-xs font-bold text-slate-700">Verifying Radha Study Hall Session...</p>
      </div>
    );
  }

  if (!authStatus.authenticated) {
    return (
      <SecurityAuthScreen
        authStatus={authStatus}
        onAuthenticated={() => {
          setAuthChecking(true);
          checkAuth();
        }}
      />
    );
  }

  const nextAlert = notificationService.getNextScheduledAlert();

  return (
    <div className="flex h-screen bg-[#f8fafc] font-sans text-slate-900 overflow-hidden">
      {/* Desktop Sidebar */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        openReportsModal={() => setIsModalOpen(true)}
        pendingReportCount={stats?.todayReport?.status === 'PENDING_APPROVAL' ? 1 : 0}
        occupiedSeats={seatSummary.occupied}
        totalSeats={seatSummary.total || 100}
        acSeats={seatSummary.halls.find((h) => h.zone === 'AC')?.total ?? 55}
        nonAcSeats={seatSummary.halls.find((h) => h.zone === 'NON_AC')?.total ?? 45}
        onInstallApp={() => setIsInstallModalOpen(true)}
        onLogout={handleLogout}
        canInstall={true}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
        {/* Top Navbar */}
        <header className="h-14 sm:h-16 bg-white/80 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-6 flex items-center justify-between flex-shrink-0 z-30">
          <div className="flex items-center gap-3">
            {/* Mobile & Tablet Brand Mascot */}
            <div className="lg:hidden relative">
              <div className="w-9 h-9 rounded-2xl bg-emerald-100 border border-emerald-300 p-0.5 overflow-hidden shadow-xs flex items-center justify-center">
                <img
                  src="/images/avatar_girl_3d.png"
                  alt="Radha Study Hall"
                  className="w-full h-full object-cover"
                />
              </div>
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white" />
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight leading-tight flex items-center gap-1.5">
                <span>Radha Study Hall</span>
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold border border-emerald-200/70">
                  <ShieldCheck className="w-3 h-3" /> 2FA Protected
                </span>
                {cloudSyncedEngine && (
                  <span
                    className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 text-[10px] font-bold border border-sky-200/70"
                    title={`Cloud database active (${cloudSyncedEngine})`}
                  >
                    <Cloud className="w-3 h-3" /> Cloud Synced
                  </span>
                )}
              </h1>
              <p className="text-[11px] text-emerald-600 font-semibold capitalize">
                {activeTab === 'dashboard' && 'Dashboard Overview'}
                {activeTab === 'seats' &&
                  `Seating Arrangement • ${seatSummary.halls.find((h) => h.zone === 'AC')?.total ?? 55} AC + ${seatSummary.halls.find((h) => h.zone === 'NON_AC')?.total ?? 45} Non-AC`}
                {activeTab === 'chat' && 'AI Chat Assistant'}
                {activeTab === 'training' && 'Bot Report Studio'}
                {activeTab === 'reports' && 'WhatsApp Daily Reports'}
                {activeTab === 'maintenance' && 'Facility Repairs'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Scheduled Notifications Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsNotifMenuOpen((v) => !v)}
                title="Scheduled Auto Alerts"
                className="p-2 text-slate-500 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer relative"
              >
                {autoNotifEnabled ? (
                  <Bell className="w-4 h-4 text-emerald-600" />
                ) : (
                  <BellOff className="w-4 h-4 text-slate-400" />
                )}
                {autoNotifEnabled && (
                  <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-emerald-500" />
                )}
              </button>

              {isNotifMenuOpen && (
                <div className="fixed sm:absolute right-3 sm:right-0 left-3 sm:left-auto top-16 sm:top-full sm:mt-2 w-auto sm:w-80 bg-white rounded-2xl shadow-xl border border-slate-200 p-4 z-50 space-y-3 animate-fade-in">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">Auto Hourly Alerts</h4>
                      <p className="text-[11px] text-slate-500">
                        Triggers automatically on the hour
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleAutoNotif}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer flex-shrink-0 ${
                        autoNotifEnabled
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {autoNotifEnabled ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-[11px] space-y-1">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                      <Clock className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                      <span>Next Scheduled: {nextAlert.hourLabel}</span>
                    </div>
                    <p className="text-[11px] text-slate-600 break-words">{nextAlert.title}</p>
                  </div>

                  <div className="space-y-2 pt-1 border-t border-slate-100">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-slate-700">Phone Push (When Closed)</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          pushSubscribed
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {pushSubscribed ? 'Active' : 'Setup Needed'}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={async () => {
                        setPushBusy(true);
                        try {
                          const res = await notificationService.subscribeBackgroundPush();
                          setPushSubscribed(res.subscribed);
                          setPushStatusText(res.message);
                        } catch (err: any) {
                          setPushStatusText(err?.message || 'Push setup failed.');
                        } finally {
                          setPushBusy(false);
                        }
                      }}
                      className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl cursor-pointer transition-colors"
                    >
                      {pushBusy
                        ? 'Activating...'
                        : pushSubscribed
                        ? 'Refresh Phone Push Registration'
                        : 'Enable Background Push Alerts'}
                    </button>

                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={async () => {
                        setPushBusy(true);
                        try {
                          setPushStatusText('Sending push in 5s — minimize or close app to test!');
                          const res = await notificationService.sendDelayedServerPushTest(5);
                          setPushStatusText(res.message);
                        } catch (err: any) {
                          setPushStatusText(err?.message || 'Push test failed.');
                        } finally {
                          setPushBusy(false);
                        }
                      }}
                      className="w-full py-2 px-3 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 text-xs font-bold rounded-xl cursor-pointer transition-colors"
                    >
                      Test Push in 5s (Try Closing App)
                    </button>

                    {pushStatusText && (
                      <p className="text-[10px] text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200">
                        {pushStatusText}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Quick Report Review Button */}
            <button
              onClick={() => setIsModalOpen(true)}
              className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100/80 text-emerald-800 font-semibold text-xs rounded-xl border border-emerald-200/70 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-emerald-600" />
              <span className="hidden sm:inline">Preview</span> 8 PM Report
            </button>

            {/* Install PWA Button */}
            <button
              onClick={() => setIsInstallModalOpen(true)}
              className="hidden sm:flex px-3 py-1.5 bg-slate-100 hover:bg-slate-200/80 text-slate-700 font-semibold text-xs rounded-xl items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Install App</span>
            </button>

            <button
              onClick={() => loadStats()}
              disabled={refreshing}
              title="Refresh Live Data"
              className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`w-4 h-4 ${refreshing ? 'animate-spin text-emerald-600' : ''}`}
              />
            </button>

            <button
              onClick={handleLogout}
              title="Lock & Sign Out"
              className="p-2 text-rose-500 hover:text-rose-700 rounded-xl hover:bg-rose-50 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* View Router */}
        <main className="flex-1 p-3.5 sm:p-6 overflow-y-auto pb-20 lg:pb-8">
          <NotificationBanner
            onOpenReport={() => setIsModalOpen(true)}
            reportStatus={stats?.todayReport?.status}
            reportMarkdown={stats?.todayReport?.formattedMarkdown}
          />

          {activeTab === 'dashboard' && (
            <DashboardOverview
              stats={stats}
              seats={seats}
              seatSummary={seatSummary}
              openReviewModal={() => setIsModalOpen(true)}
              switchToChat={() => setActiveTab('chat')}
              onRefresh={() => loadStats()}
              onNavigateTab={(tab: string) => setActiveTab(tab as TabType)}
            />
          )}

          {activeTab === 'seats' && (
            <SeatingArrangement
              seats={seats}
              onSeatsChanged={(updated) => loadStats(updated)}
            />
          )}

          {activeTab === 'chat' && (
            <ChatWidget
              onUpdateEvent={() => loadStats()}
              onSeatsUpdated={(updated) => loadStats(updated)}
              onOpenSeating={() => setActiveTab('seats')}
            />
          )}

          {activeTab === 'training' && <BotTrainingStudio />}

          {activeTab === 'reports' && <ReportHistory />}

          {activeTab === 'maintenance' && <MaintenanceList />}
        </main>

        <MobileBottomNav
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          pendingCount={stats?.todayReport?.status === 'PENDING_APPROVAL' ? 1 : 0}
        />
      </div>

      <ReportReviewModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onReportDispatched={() => loadStats()}
      />

      <InstallAppModal
        isOpen={isInstallModalOpen}
        onClose={() => setIsInstallModalOpen(false)}
        deferredPrompt={deferredPrompt}
      />

      <JarvisAlertToast />
    </div>
  );
}
