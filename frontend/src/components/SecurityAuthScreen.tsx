import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldCheck,
  Lock,
  Smartphone,
  KeyRound,
  Copy,
  Check,
  Eye,
  EyeOff,
  AlertCircle,
  ArrowRight,
  RefreshCw
} from 'lucide-react';
import { generateQrMatrix } from '../utils/qrSvg.ts';
import { resetStandaloneVault } from '../utils/clientTotp.ts';
import { api, AuthStatus } from '../services/api.ts';

interface SecurityAuthScreenProps {
  authStatus: AuthStatus;
  onAuthenticated: () => void;
}

export const SecurityAuthScreen: React.FC<SecurityAuthScreenProps> = ({
  authStatus,
  onAuthenticated
}) => {
  const isSetup = authStatus.setupRequired;

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  const [setupInfo, setSetupInfo] = useState<{
    username: string;
    manualKey: string;
    otpauthUri: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [useExistingKey, setUseExistingKey] = useState(false);
  const [existingKeyInput, setExistingKeyInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [envExport, setEnvExport] = useState<{
    RADHA_ADMIN_TOTP_SECRET: string;
    RADHA_ADMIN_PASS_HASH: string;
    RADHA_SESSION_SECRET: string;
  } | null>(null);
  const [copiedEnv, setCopiedEnv] = useState(false);
  const isStandalone = !api.isBackendAvailable();

  useEffect(() => {
    if (!isSetup) return;
    let active = true;
    api
      .authGetSetupInfo()
      .then((data) => {
        if (active) setSetupInfo(data);
      })
      .catch((err) => {
        if (active) setErrorMsg(err?.message || 'Unable to load Google Authenticator setup QR.');
      });
    return () => {
      active = false;
    };
  }, [isSetup]);

  const qrMatrix = useMemo(() => {
    if (!setupInfo?.otpauthUri) return null;
    try {
      return generateQrMatrix(setupInfo.otpauthUri);
    } catch {
      return null;
    }
  }, [setupInfo?.otpauthUri]);

  const handleCopyManualKey = () => {
    if (!setupInfo?.manualKey) return;
    navigator.clipboard.writeText(setupInfo.manualKey);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (password.length < 8) {
      setErrorMsg('Please set an admin password of at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    if (!/^\d{6}$/.test(totpCode.trim())) {
      setErrorMsg('Enter the 6-digit code shown in Google Authenticator.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await api.authCompleteSetup(
        password,
        totpCode.trim(),
        useExistingKey ? existingKeyInput : undefined
      );
      setPassword('');
      setConfirmPassword('');
      setTotpCode('');
      if (result?.envExport) {
        setEnvExport(result.envExport);
      } else {
        onAuthenticated();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Verification failed. Check code and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!password) {
      setErrorMsg('Enter your admin password.');
      return;
    }
    if (!/^\d{6}$/.test(totpCode.trim())) {
      setErrorMsg('Enter the 6-digit code from Google Authenticator.');
      return;
    }

    setSubmitting(true);
    try {
      await api.authLogin(password, totpCode.trim(), rememberMe);
      onAuthenticated();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Invalid password or Google Authenticator code.');
    } finally {
      setSubmitting(false);
    }
  };

  const formattedManualKey = setupInfo?.manualKey
    ? setupInfo.manualKey.replace(/(.{4})/g, '$1 ').trim()
    : '';

  return (
    <div className="min-h-screen bg-[#f8fafc] flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200/90 shadow-xl shadow-slate-900/5 overflow-hidden animate-fade-in">
        {/* Header */}
        <div className="p-6 bg-gradient-to-r from-emerald-900 via-teal-900 to-slate-900 text-white">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-white/10 border border-white/20 p-1 flex items-center justify-center overflow-hidden flex-shrink-0">
              <img
                src="/images/avatar_girl_3d.png"
                alt="Radha Study Hall"
                className="w-full h-full object-cover rounded-xl"
              />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-[10px] font-bold mb-1">
                <ShieldCheck className="w-3 h-3" />
                Protected Admin Vault
              </div>
              <h1 className="text-lg font-bold tracking-tight">Radha Study Hall</h1>
              <p className="text-xs text-emerald-100/80">
                {isSetup
                  ? 'Step-1 Security Setup with Google Authenticator'
                  : 'Admin Verification Required'}
              </p>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {envExport ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-1.5">
                <h2 className="text-sm font-bold text-emerald-950 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  1-Admin Authenticator Created!
                </h2>
                <p className="text-xs text-emerald-900 leading-relaxed">
                  To make <strong>this exact Password &amp; Google Authenticator</strong> final across{' '}
                  <strong>every mobile &amp; browser</strong> on Netlify (and never show QR Setup again), add these 3 Environment Variables in Netlify once and redeploy:
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-900 text-emerald-200 font-mono text-[11px] space-y-2 break-all">
                <div>
                  <span className="text-slate-400">RADHA_ADMIN_TOTP_SECRET=</span>
                  {envExport.RADHA_ADMIN_TOTP_SECRET}
                </div>
                <div>
                  <span className="text-slate-400">RADHA_ADMIN_PASS_HASH=</span>
                  {envExport.RADHA_ADMIN_PASS_HASH}
                </div>
                <div>
                  <span className="text-slate-400">RADHA_SESSION_SECRET=</span>
                  {envExport.RADHA_SESSION_SECRET}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  const txt = `RADHA_ADMIN_TOTP_SECRET=${envExport.RADHA_ADMIN_TOTP_SECRET}\nRADHA_ADMIN_PASS_HASH=${envExport.RADHA_ADMIN_PASS_HASH}\nRADHA_SESSION_SECRET=${envExport.RADHA_SESSION_SECRET}`;
                  navigator.clipboard.writeText(txt);
                  setCopiedEnv(true);
                  setTimeout(() => setCopiedEnv(false), 2500);
                }}
                className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-bold rounded-xl flex items-center justify-center gap-2 cursor-pointer"
              >
                {copiedEnv ? (
                  <Check className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                <span>{copiedEnv ? 'Copied All 3 Keys!' : 'Copy All 3 Netlify Env Vars'}</span>
              </button>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Netlify Dashboard &rarr; Site configuration &rarr; Environment variables &rarr; Import / Add &rarr; Deploys &rarr; Trigger deploy.
              </p>

              <button
                type="button"
                onClick={onAuthenticated}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl shadow-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Done, Enter Dashboard</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          ) : isSetup ? (
            <form onSubmit={handleSetupSubmit} className="space-y-4">
              {/* Step 1: Google Authenticator QR */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4 text-emerald-600" />
                    1. Scan QR in Google Authenticator
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                    Local QR
                  </span>
                </div>

                {qrMatrix ? (
                  <div className="flex flex-col items-center gap-2.5">
                    <div className="p-3 bg-white rounded-2xl border border-slate-200 shadow-2xs">
                      <svg
                        viewBox={`-2 -2 ${qrMatrix.length + 4} ${qrMatrix.length + 4}`}
                        className="w-40 h-40"
                        shapeRendering="crispEdges"
                        aria-label="Google Authenticator Setup QR Code"
                      >
                        <rect
                          x={-2}
                          y={-2}
                          width={qrMatrix.length + 4}
                          height={qrMatrix.length + 4}
                          fill="#ffffff"
                        />
                        {qrMatrix.map((row, r) =>
                          row.map((dark, c) =>
                            dark ? (
                              <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0f172a" />
                            ) : null
                          )
                        )}
                      </svg>
                    </div>

                    {setupInfo?.otpauthUri && (
                      <a
                        href={setupInfo.otpauthUri}
                        className="text-[11px] font-bold text-emerald-700 hover:underline"
                      >
                        On this phone? Tap to open Authenticator App &rarr;
                      </a>
                    )}
                  </div>
                ) : (
                  <div className="py-8 flex items-center justify-center text-xs text-slate-500 gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin text-emerald-600" />
                    Generating encrypted key...
                  </div>
                )}

                {formattedManualKey && !useExistingKey && (
                  <div className="flex items-center justify-between gap-2 p-2.5 bg-white rounded-xl border border-slate-200 text-[11px]">
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold text-slate-400 block uppercase">
                        Setup Key (If camera skipped)
                      </span>
                      <span className="font-mono font-bold text-slate-800 break-all">
                        {formattedManualKey}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyManualKey}
                      className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-lg text-slate-700 font-bold flex items-center gap-1 flex-shrink-0 cursor-pointer"
                    >
                      {copiedKey ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedKey ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                )}

                {isStandalone && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setUseExistingKey((v) => !v)}
                      className="text-[11px] font-semibold text-slate-600 hover:text-emerald-700 underline cursor-pointer"
                    >
                      {useExistingKey
                        ? 'Generate a new QR code instead'
                        : 'Already have your Setup Key in Google Authenticator? Enter it here'}
                    </button>
                    {useExistingKey && (
                      <input
                        type="text"
                        value={existingKeyInput}
                        onChange={(e) => setExistingKeyInput(e.target.value)}
                        placeholder="Paste existing Base32 Setup Key (e.g., JBSW Y3DP...)"
                        className="mt-2 w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500"
                      />
                    )}
                  </div>
                )}
              </div>

              {/* Step 2: Admin Password */}
              <div className="space-y-2.5">
                <label className="block text-xs font-bold text-slate-700">
                  2. Create Admin Password (min 8 characters)
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create strong password"
                    className="w-full pl-10 pr-10 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm password"
                  className="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500"
                />
              </div>

              {/* Step 3: Verify 6-digit TOTP */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  3. Enter 6-Digit Code from Google Authenticator
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-emerald-600 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full pl-10 pr-4 py-2.5 text-sm font-mono font-bold tracking-[0.35em] bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl shadow-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>{submitting ? 'Securing Vault...' : 'Activate 2FA & Enter Dashboard'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Admin Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoFocus
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your admin password"
                    className="w-full pl-10 pr-10 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Google Authenticator 6-Digit Code
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-emerald-600 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="6-digit code"
                    className="w-full pl-10 pr-4 py-2.5 text-sm font-mono font-bold tracking-[0.35em] bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>Keep this trusted browser signed in for 30 days</span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl shadow-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>{submitting ? 'Verifying...' : 'Unlock Radha Study Hall'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              {isStandalone && (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        confirm(
                          'Reset Authenticator & password for this browser so you can scan a new QR code?'
                        )
                      ) {
                        resetStandaloneVault();
                        window.location.reload();
                      }
                    }}
                    className="text-[11px] text-slate-500 hover:text-rose-600 underline cursor-pointer"
                  >
                    Reset Authenticator on this browser
                  </button>
                </div>
              )}
            </form>
          )}

          <p className="text-[11px] text-center text-slate-400 leading-relaxed pt-1 border-t border-slate-100">
            {isStandalone
              ? 'Browser Vault Mode (Netlify static hosting): saved once per browser/device. Keep "signed in" checked to stay unlocked.'
              : 'Student data is stored securely on your backend and blocked behind signed HttpOnly sessions + TOTP 2FA.'}
          </p>
        </div>
      </div>
    </div>
  );
};
