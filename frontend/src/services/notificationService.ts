/**
 * Radha Study Hall Jarvis Notification Engine
 * Manages automatic scheduled hourly alerts without firing on app open.
 */

import { fetchSeats, getSeatSummary } from './seatService.ts';
import { api } from './api.ts';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

const STORAGE_KEY_HOURLY_ENABLED = 'radha_jarvis_hourly_enabled_v1';
const STORAGE_KEY_LAST_NOTIFIED_HOUR = 'radha_jarvis_last_notified_hour_v1';

export interface JarvisInAppAlert {
  id: string;
  title: string;
  body: string;
  type: 'info' | 'success' | 'warning' | 'hourly';
  timestamp: string;
}

export const HOURLY_JARVIS_SCHEDULE: Record<number, { title: string; body: string }> = {
  6: {
    title: '☀️ Radha Study Hall: Morning Shift Begins (06:00)',
    body: 'Study hall doors are open. Check AC Wing (55 seats), Non-AC Wing (45 seats), and drinking water dispenser.'
  },
  7: {
    title: '📚 Morning Attendance Log (07:00)',
    body: 'Morning aspirants are arriving. Tap AI Chat to record early morning turnout.'
  },
  8: {
    title: '💧 Facility & Hygiene Audit (08:00)',
    body: 'Verify water purifier, newspaper rack, and restroom hygiene are ready for students.'
  },
  9: {
    title: '📝 Admissions & Seat Desk (09:00)',
    body: 'Peak enquiry hour. Check empty AC & Non-AC chairs in Seating Arrangement before new admissions.'
  },
  10: {
    title: '📶 High-Speed Wi-Fi Check (10:00)',
    body: 'Test main router bandwidth across AC and Non-AC wings for uninterrupted study.'
  },
  11: {
    title: '💰 Fee Collection Reminder (11:00)',
    body: 'Mid-morning fee check. Review fee-pending seats in the Seating Map or log payments in AI Chat.'
  },
  12: {
    title: '🔄 Shift Transition: Afternoon (12:00)',
    body: 'Afternoon shift commences. Monitor cabin vacancy and shift turnover.'
  },
  13: {
    title: '🤫 Quiet Hours Reminder (13:00)',
    body: 'Ensure lunch area remains separated from quiet study cabins. Zero phone calls policy.'
  },
  14: {
    title: '📊 Afternoon Turnout Check (14:00)',
    body: 'Log afternoon shift attendance in AI Chat to update today\'s Excel record automatically.'
  },
  15: {
    title: '⚡ Power & AC Efficiency Check (15:00)',
    body: 'Verify inverter backup and keep AC Wing (55 seats) set to optimal 24°C.'
  },
  16: {
    title: '☕ Pre-Evening Hall Prep (16:00)',
    body: 'Check drinking water refills and desk cleanliness before evening rush.'
  },
  17: {
    title: '🌆 Peak Evening Shift (17:00)',
    body: 'Evening shift begins! Check available empty chairs for walk-in students.'
  },
  18: {
    title: '👥 Evening Headcount Reminder (18:00)',
    body: 'Log evening shift attendance in AI Chat before the 8:00 PM WhatsApp report compiles.'
  },
  19: {
    title: '⏳ 1-Hour Report Countdown (19:00)',
    body: '1 hour remaining until today\'s 8:00 PM WhatsApp Daily Report auto-compilation.'
  },
  20: {
    title: '📊 8:00 PM Daily Report Ready! (20:00)',
    body: 'Today\'s Radha Study Hall summary is ready. Review and dispatch to WhatsApp before 8:15 PM.'
  },
  21: {
    title: '🌙 Night Shift Active (21:00)',
    body: 'Night study batch is settled. Ensure cabin reading lamps and AC are running smoothly.'
  },
  22: {
    title: '🔐 Security & Lockup Check (22:00)',
    body: 'Inspect rear exit doors and turn off lights in empty study rows.'
  },
  23: {
    title: '⚡ End-of-Day Power Saving (23:00)',
    body: 'Power down unoccupied AC units and complete closing checklist.'
  }
};

export function playJarvisChime() {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);

    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.42);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.42);
  } catch {
    // Audio might be silenced or waiting for user interaction
  }
}

class NotificationService {
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private alertListeners: Array<(alert: JarvisInAppAlert) => void> = [];
  private lastCheckedHour: number = new Date().getHours();

  isSupported(): boolean {
    return typeof window !== 'undefined' && 'Notification' in window;
  }

  getPermission(): NotificationPermission {
    if (!this.isSupported()) return 'denied';
    return Notification.permission;
  }

  isHourlyEnabled(): boolean {
    if (typeof localStorage === 'undefined') return true;
    const val = localStorage.getItem(STORAGE_KEY_HOURLY_ENABLED);
    return val === null ? true : val === 'true';
  }

  setHourlyEnabled(enabled: boolean) {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY_HOURLY_ENABLED, enabled ? 'true' : 'false');
    }
    this.syncScheduleToServiceWorker();
    if (enabled) {
      this.startHourlyWatcher();
    } else {
      this.stopHourlyWatcher();
    }
  }

  getNextScheduledAlert(): { hourLabel: string; title: string } {
    const now = new Date();
    const currentHour = now.getHours();
    const scheduledHours = Object.keys(HOURLY_JARVIS_SCHEDULE)
      .map(Number)
      .sort((a, b) => a - b);

    const nextHour = scheduledHours.find((h) => h > currentHour) ?? scheduledHours[0];
    const hour12 = nextHour % 12 === 0 ? 12 : nextHour % 12;
    const ampm = nextHour >= 12 ? 'PM' : 'AM';
    return {
      hourLabel: `${hour12}:00 ${ampm}`,
      title: HOURLY_JARVIS_SCHEDULE[nextHour].title
    };
  }

  subscribeAlerts(listener: (alert: JarvisInAppAlert) => void): () => void {
    this.alertListeners.push(listener);
    return () => {
      this.alertListeners = this.alertListeners.filter((l) => l !== listener);
    };
  }

  emitInAppAlert(title: string, body: string, type: JarvisInAppAlert['type'] = 'info') {
    const alert: JarvisInAppAlert = {
      id: 'alert-' + Date.now(),
      title,
      body,
      type,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };
    this.alertListeners.forEach((listener) => {
      try {
        listener(alert);
      } catch (e) {
        console.warn('Error in alert listener:', e);
      }
    });
  }

  async requestPermission(): Promise<boolean> {
    if (!this.isSupported()) {
      this.emitInAppAlert(
        'Browser Notifications Unsupported',
        'Your current browser does not support Web Notifications API. On iOS, add this app to your Home Screen first.',
        'warning'
      );
      return false;
    }

    try {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') {
        this.setHourlyEnabled(true);
        this.syncScheduleToServiceWorker();
        this.triggerNotification(
          '✅ Automatic Alerts Enabled',
          'You will receive scheduled hourly alerts automatically at the top of each hour (never on app open).',
          'jarvis-welcome',
          'success'
        );
        return true;
      } else {
        this.emitInAppAlert(
          'Notification Permission Blocked',
          'Notifications are blocked in your browser settings. Enable them in site settings to receive background alerts.',
          'warning'
        );
        return false;
      }
    } catch (err) {
      console.warn('Failed to request notification permission:', err);
      return false;
    }
  }

  async triggerNotification(
    title: string,
    body: string,
    tag = 'radha-jarvis-alert',
    type: JarvisInAppAlert['type'] = 'hourly'
  ): Promise<boolean> {
    playJarvisChime();

    try {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate([180, 90, 180]);
      }
    } catch {}

    this.emitInAppAlert(title, body, type);

    if (!this.isSupported() || Notification.permission !== 'granted') {
      return true;
    }

    try {
      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({
          type: 'SHOW_NOTIFICATION',
          title,
          options: {
            body,
            tag,
            icon: '/icon-192.png',
            badge: '/icon-192.png',
            renotify: true,
            requireInteraction: false
          }
        });
        return true;
      }

      const swReg = await navigator.serviceWorker?.getRegistration();
      if (swReg && 'showNotification' in swReg) {
        await swReg.showNotification(title, {
          body,
          tag,
          icon: '/icon-192.png',
          badge: '/icon-192.png',
          vibrate: [180, 90, 180]
        } as any);
        return true;
      }

      new Notification(title, {
        body,
        tag,
        icon: '/icon-192.png'
      });
      return true;
    } catch (e) {
      console.warn('Native notification fallback:', e);
      return true;
    }
  }

  async sendTestNotification(): Promise<boolean> {
    const currentPerm = this.getPermission();
    if (currentPerm !== 'granted') {
      const granted = await this.requestPermission();
      if (!granted) {
        this.triggerNotification(
          '🔔 Test Alert Preview',
          'In-app chime & banner verified. Enable browser notification permission for background alerts.',
          'jarvis-test',
          'info'
        );
        return false;
      }
    }

    let occupancyText = '100 seats monitored';
    try {
      const summary = getSeatSummary(await fetchSeats());
      occupancyText = `${summary.occupied}/${summary.total} seats occupied, ${summary.empty} free`;
    } catch {
      // fall back to generic label if offline
    }
    return this.triggerNotification(
      '✅ Radha Study Hall Auto-Notifier Ready',
      `Scheduled alerts are active (${occupancyText}).`,
      'jarvis-test',
      'success'
    );
  }

  syncScheduleToServiceWorker() {
    try {
      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({
          type: 'SYNC_SCHEDULE',
          enabled: this.isHourlyEnabled(),
          schedule: HOURLY_JARVIS_SCHEDULE
        });
      }
    } catch {
      // ignore if SW not ready
    }
  }

  /**
   * Starts the background clock watcher.
   * IMPORTANT: Never fires a notification immediately when the user opens the app.
   * Only triggers automatically when the clock rolls over to a new scheduled hour (XX:00).
   */
  startHourlyWatcher() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
    }

    // Record the hour when the app opened so we DO NOT fire on open
    const startupNow = new Date();
    this.lastCheckedHour = startupNow.getHours();
    this.syncScheduleToServiceWorker();

    const checkHourlyRollover = () => {
      if (!this.isHourlyEnabled()) return;

      const now = new Date();
      const currentHour = now.getHours();
      const currentMinute = now.getMinutes();

      // Only trigger when the hour actually rolls over while running (at the top of the hour)
      if (currentHour === this.lastCheckedHour) {
        return;
      }

      this.lastCheckedHour = currentHour;

      // Only send if we're within the top of the hour window (minutes 0-2)
      if (currentMinute > 2) return;

      const todayDate = now.toISOString().split('T')[0];
      const hourKey = `${todayDate}-${currentHour}`;
      const lastNotified = localStorage.getItem(STORAGE_KEY_LAST_NOTIFIED_HOUR);
      if (lastNotified === hourKey) return;

      const schedule = HOURLY_JARVIS_SCHEDULE[currentHour];
      if (schedule) {
        this.triggerNotification(schedule.title, schedule.body, `jarvis-hour-${currentHour}`, 'hourly');
        localStorage.setItem(STORAGE_KEY_LAST_NOTIFIED_HOUR, hourKey);
      }
    };

    // Check every 20 seconds for hour rollover — NO immediate call on mount!
    this.intervalId = setInterval(checkHourlyRollover, 20000);
  }

  stopHourlyWatcher() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  async getBackgroundPushState(): Promise<{ subscribed: boolean; endpoint?: string }> {
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        return { subscribed: false };
      }
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg?.pushManager) return { subscribed: false };
      const sub = await reg.pushManager.getSubscription();
      return { subscribed: Boolean(sub), endpoint: sub?.endpoint };
    } catch {
      return { subscribed: false };
    }
  }

  async subscribeBackgroundPush(): Promise<{
    subscribed: boolean;
    subscriberCount: number;
    message: string;
  }> {
    if (!this.isSupported()) {
      return {
        subscribed: false,
        subscriberCount: 0,
        message: 'On iPhone/iPad, tap Share -> Add to Home Screen first, then open from your Home Screen icon.'
      };
    }

    const granted = await this.requestPermission();
    if (!granted) {
      return {
        subscribed: false,
        subscriberCount: 0,
        message: 'Notification permission was denied in browser settings.'
      };
    }

    if (!('serviceWorker' in navigator)) {
      return { subscribed: false, subscriberCount: 0, message: 'Service Worker unavailable.' };
    }

    const existingReg = await navigator.serviceWorker.getRegistration();
    if (!existingReg) {
      await navigator.serviceWorker.register('/sw.js');
    } else {
      void existingReg.update().catch(() => {});
    }
    const reg = await navigator.serviceWorker.ready;

    try {
      const regAny = reg as any;
      if (regAny.periodicSync?.register) {
        await regAny.periodicSync.register('jarvis-hourly-alerts', { minInterval: 60 * 60 * 1000 });
      }
    } catch {
      // periodicSync unsupported on some browsers; Web Push works instead
    }

    if (!('PushManager' in window)) {
      const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
      return {
        subscribed: false,
        subscriberCount: 0,
        message: isIOS
          ? 'On iPhone, close Safari bookmark, tap Share → Add to Home Screen, open from the Home Screen icon, then tap Enable Background Push Alerts.'
          : 'Install as Home Screen app first so Web Push is supported.'
      };
    }

    const pushMeta = await api.pushGetStatus();
    if (!pushMeta?.publicKey) {
      return {
        subscribed: false,
        subscriberCount: 0,
        message: 'Local preview mode active (Background Cloud Web Push runs automatically on Netlify).'
      };
    }

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const appKeyBytes = urlBase64ToUint8Array(pushMeta.publicKey);
      const appKeyBuf = appKeyBytes.buffer.slice(
        appKeyBytes.byteOffset,
        appKeyBytes.byteOffset + appKeyBytes.byteLength
      ) as ArrayBuffer;
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appKeyBuf
      });
    }

    const deviceLabel = /iphone|ipad/i.test(navigator.userAgent)
      ? 'iPhone PWA'
      : /android/i.test(navigator.userAgent)
      ? 'Android Phone'
      : 'Desktop Browser';

    const saved = await api.pushSubscribe(sub.toJSON(), deviceLabel);
    return {
      subscribed: true,
      subscriberCount: saved.subscriberCount || 1,
      message: 'Background Push active! Phone notifications will arrive even when this app is closed.'
    };
  }

  async sendDelayedServerPushTest(delaySeconds = 5): Promise<{ ok: boolean; message: string }> {
    const pushMeta = await api.pushGetStatus();
    if (!pushMeta?.publicKey) {
      setTimeout(() => {
        void this.sendTestNotification();
      }, delaySeconds * 1000);
      return {
        ok: true,
        message: `Local timer set (${delaySeconds}s) — cloud Web Push delivers when deployed to Netlify.`
      };
    }

    const state = await this.getBackgroundPushState();
    if (!state.subscribed) {
      const subRes = await this.subscribeBackgroundPush();
      if (!subRes.subscribed) {
        return { ok: false, message: subRes.message };
      }
    }

    const res = await api.pushSendTest(
      delaySeconds,
      '🔔 Radha Study Hall Push Verified',
      'Background notification arrived even while minimized/closed!'
    );
    return {
      ok: true,
      message:
        res.sent > 0
          ? `Real background Web Push sent to ${res.sent} device(s)!`
          : 'Push triggered cleanly.'
    };
  }
}

export const notificationService = new NotificationService();
