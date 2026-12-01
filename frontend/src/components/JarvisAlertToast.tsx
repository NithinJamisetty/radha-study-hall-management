import React, { useState, useEffect } from 'react';
import {
  Brain,
  X,
  Volume2
} from 'lucide-react';
import { notificationService, JarvisInAppAlert } from '../services/notificationService.ts';

export const JarvisAlertToast: React.FC = () => {
  const [activeAlert, setActiveAlert] = useState<JarvisInAppAlert | null>(null);

  useEffect(() => {
    const unsubscribe = notificationService.subscribeAlerts((alert) => {
      setActiveAlert(alert);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (activeAlert) {
      const timer = setTimeout(() => {
        setActiveAlert(null);
      }, 7000);
      return () => clearTimeout(timer);
    }
  }, [activeAlert]);

  if (!activeAlert) return null;

  const isWarning = activeAlert.type === 'warning';
  const isSuccess = activeAlert.type === 'success';

  return (
    <div className="fixed top-4 inset-x-0 z-[1000000] flex justify-center px-3 sm:px-4 pointer-events-none">
      <div
        className={`w-full max-w-lg animate-fade-in pointer-events-auto p-3.5 sm:p-4 rounded-2xl sm:rounded-3xl shadow-2xl border backdrop-blur-xl flex items-start gap-3 transition-all ${
          isWarning
            ? 'bg-amber-950/95 text-amber-50 border-amber-500/50 shadow-amber-900/20'
            : isSuccess
            ? 'bg-emerald-950/95 text-emerald-50 border-emerald-500/50 shadow-emerald-900/20'
            : 'bg-slate-900/95 text-white border-emerald-500/40 shadow-slate-900/30'
        }`}
      >
        {/* Animated Icon Avatar */}
        <div className="relative flex-shrink-0">
          <div
            className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl flex items-center justify-center p-0.5 shadow-md ${
              isWarning
                ? 'bg-amber-600 text-white'
                : 'bg-gradient-to-tr from-emerald-500 to-teal-400 text-slate-950'
            }`}
          >
            <Brain className="w-5 h-5 animate-pulse" />
          </div>
          <span className="absolute -bottom-1 -right-1 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-slate-950 animate-ping" />
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
            <h4 className="font-bold text-xs sm:text-sm tracking-tight text-white break-words">
              {activeAlert.title}
            </h4>
            <span className="text-[10px] text-slate-300 flex items-center gap-1 flex-shrink-0">
              <Volume2 className="w-3 h-3 text-emerald-400" />
              {activeAlert.timestamp}
            </span>
          </div>
          <p className="text-xs text-slate-200 mt-1 leading-relaxed break-words">
            {activeAlert.body}
          </p>
        </div>

        {/* Close Button */}
        <button
          onClick={() => setActiveAlert(null)}
          className="p-1 text-slate-400 hover:text-white rounded-lg transition-colors flex-shrink-0 cursor-pointer"
          aria-label="Close notification"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
