/**
 * Admin auth: ONE fixed setup for every browser/device.
 *
 * The server (netlify/functions/auth.mjs) holds the admin config — password
 * hash + Google Authenticator secret — either in env vars or in the one-time
 * setup stored server-side, so a new browser only ever sees sign-in, never a
 * fresh Authenticator setup. The async API at the bottom of this file
 * (getAuthStatus / getSetupInfo / completeSetup / login / logout) is what the
 * UI uses.
 *
 * The Browser WebCrypto vault below (radha_vault_cfg_v1) is the original
 * per-browser setup. It still works as the offline fallback, and a browser
 * that already has it migrates it to the server automatically on next login,
 * keeping the same password and Authenticator entry.
 */

const VAULT_STORAGE_KEY = 'radha_vault_cfg_v1';
const VAULT_SESSION_KEY = 'radha_vault_session_v1';
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

interface LocalVaultConfig {
  username: string;
  passwordSaltB64: string;
  passwordHashB64: string;
  totpSecret: string;
  setupCompleted: boolean;
}

function bytesToB64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function encodeBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function decodeBase32(input: string): Uint8Array {
  const clean = input.trim().toUpperCase().replace(/[^A-Z2-7]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 5) / 8));
  let bits = 0;
  let value = 0;
  let idx = 0;
  for (let i = 0; i < clean.length; i++) {
    const pos = BASE32_ALPHABET.indexOf(clean[i]);
    if (pos < 0) continue;
    value = (value << 5) | pos;
    bits += 5;
    if (bits >= 8) {
      out[idx++] = (value >>> (bits - 8)) & 0xff;
      bits -= 8;
    }
  }
  return out.slice(0, idx);
}

async function derivePbkdf2(password: string, salt: Uint8Array): Promise<string> {
  const enc = new TextEncoder().encode(password);
  const keyMaterial = await crypto.subtle.importKey('raw', enc, 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: 210000, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return bytesToB64(new Uint8Array(bits));
}

async function verifyTotpWebCrypto(base32Secret: string, code: string): Promise<boolean> {
  const clean = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;

  const keyBytes = decodeBase32(base32Secret);
  if (!keyBytes.length) return false;

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes as BufferSource,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );

  const bucket = Math.floor(Date.now() / 1000 / 30);
  for (let offset = -1; offset <= 1; offset++) {
    const buf = new ArrayBuffer(8);
    const view = new DataView(buf);
    view.setUint32(4, bucket + offset, false);
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, buf));
    const o = sig[sig.length - 1] & 0x0f;
    const bin =
      ((sig[o] & 0x7f) << 24) |
      ((sig[o + 1] & 0xff) << 16) |
      ((sig[o + 2] & 0xff) << 8) |
      (sig[o + 3] & 0xff);
    const expected = String(bin % 1000000).padStart(6, '0');
    if (expected === clean) return true;
  }
  return false;
}

function getOrCreateLocalVault(): LocalVaultConfig {
  const raw = localStorage.getItem(VAULT_STORAGE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw) as LocalVaultConfig;
    } catch {
      // recreate below
    }
  }
  const secretBytes = crypto.getRandomValues(new Uint8Array(20));
  const cfg: LocalVaultConfig = {
    username: 'admin',
    passwordSaltB64: '',
    passwordHashB64: '',
    totpSecret: encodeBase32(secretBytes),
    setupCompleted: false
  };
  localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(cfg));
  return cfg;
}

export function getStandaloneAuthStatus() {
  const cfg = getOrCreateLocalVault();
  const sessRaw = sessionStorage.getItem(VAULT_SESSION_KEY) || localStorage.getItem(VAULT_SESSION_KEY);
  let authenticated = false;
  if (cfg.setupCompleted && sessRaw) {
    try {
      const parsed = JSON.parse(sessRaw);
      authenticated = Boolean(parsed?.exp && Date.now() < parsed.exp);
    } catch {
      authenticated = false;
    }
  }
  return {
    authenticated,
    setupRequired: !cfg.setupCompleted,
    username: cfg.username,
    totpEnabled: true
  };
}

export function getStandaloneSetupInfo() {
  const cfg = getOrCreateLocalVault();
  if (cfg.setupCompleted) {
    throw new Error('Setup already completed.');
  }
  const issuer = encodeURIComponent('Radha Study Hall');
  // Account label shown in Google Authenticator (user asked for "deepu").
  const account = encodeURIComponent('deepu');
  return {
    username: 'deepu',
    manualKey: cfg.totpSecret,
    otpauthUri: `otpauth://totp/${issuer}:${account}?secret=${cfg.totpSecret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`
  };
}

export async function completeStandaloneSetup(
  password: string,
  totpCode: string,
  overrideSecret?: string
) {
  const cfg = getOrCreateLocalVault();
  if (cfg.setupCompleted) throw new Error('Setup already completed.');
  if (password.length < 8) throw new Error('Password must be at least 8 characters.');

  const normalizedOverride = overrideSecret
    ? overrideSecret.toUpperCase().replace(/[^A-Z2-7]/g, '')
    : '';
  const activeSecret = normalizedOverride.length >= 16 ? normalizedOverride : cfg.totpSecret;

  const ok = await verifyTotpWebCrypto(activeSecret, totpCode);
  if (!ok) throw new Error('Invalid 6-digit Google Authenticator code.');

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePbkdf2(password, salt);
  const passHashCombined = `${bytesToB64(salt)}:${hash}`;
  const sessionSecret = encodeBase32(crypto.getRandomValues(new Uint8Array(24)));

  cfg.totpSecret = activeSecret;
  cfg.passwordSaltB64 = bytesToB64(salt);
  cfg.passwordHashB64 = hash;
  cfg.setupCompleted = true;
  localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(cfg));

  const sess = JSON.stringify({ exp: Date.now() + 30 * 24 * 60 * 60 * 1000 });
  localStorage.setItem(VAULT_SESSION_KEY, sess);
  return {
    authenticated: true,
    username: cfg.username,
    envExport: {
      RADHA_ADMIN_TOTP_SECRET: activeSecret,
      RADHA_ADMIN_PASS_HASH: passHashCombined,
      RADHA_SESSION_SECRET: sessionSecret
    }
  };
}

export function resetStandaloneVault() {
  localStorage.removeItem(VAULT_STORAGE_KEY);
  localStorage.removeItem(VAULT_SESSION_KEY);
  sessionStorage.removeItem(VAULT_SESSION_KEY);
}

export async function loginStandalone(password: string, totpCode: string, rememberMe: boolean) {
  const cfg = getOrCreateLocalVault();
  if (!cfg.setupCompleted) throw new Error('First-time setup required.');

  const salt = b64ToBytes(cfg.passwordSaltB64);
  const hash = await derivePbkdf2(password, salt);
  if (hash !== cfg.passwordHashB64) {
    throw new Error('Invalid password or Google Authenticator code.');
  }
  const totpOk = await verifyTotpWebCrypto(cfg.totpSecret, totpCode);
  if (!totpOk) {
    throw new Error('Invalid password or Google Authenticator code.');
  }

  const maxAgeMs = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
  const sess = JSON.stringify({ exp: Date.now() + maxAgeMs });
  if (rememberMe) {
    localStorage.setItem(VAULT_SESSION_KEY, sess);
  } else {
    localStorage.removeItem(VAULT_SESSION_KEY);
    sessionStorage.setItem(VAULT_SESSION_KEY, sess);
  }
  return { authenticated: true, username: cfg.username };
}

export function logoutStandalone() {
  sessionStorage.removeItem(VAULT_SESSION_KEY);
  localStorage.removeItem(VAULT_SESSION_KEY);
}

// ---------------------------------------------------------------------------
// Server-backed auth API (one fixed setup across browsers).
// The local vault above remains the offline fallback + migration source.
// ---------------------------------------------------------------------------

export interface AuthStatus {
  authenticated: boolean;
  setupRequired: boolean;
  username: string;
  totpEnabled: boolean;
  source: 'server' | 'local';
}

interface ServerAuthStatus {
  authenticated: boolean;
  setupRequired: boolean;
  serverConfigured: boolean;
  username: string;
  totpEnabled: boolean;
}

interface LocalVaultPeek {
  exists: boolean;
  setupCompleted: boolean;
  username: string;
  sessionValid: boolean;
  /** Session marker written after a successful server login (no local vault). */
  serverSessionValid: boolean;
  config: LocalVaultConfig | null;
}

// Read the local vault WITHOUT creating one (getOrCreateLocalVault would
// invent a pending secret, which must not happen once the server is set up).
function peekLocalVault(): LocalVaultPeek {
  let cfg: LocalVaultConfig | null = null;
  try {
    const raw = localStorage.getItem(VAULT_STORAGE_KEY);
    if (raw) cfg = JSON.parse(raw) as LocalVaultConfig;
  } catch {
    cfg = null;
  }
  let sessionValid = false;
  let serverSessionValid = false;
  try {
    const sessRaw =
      sessionStorage.getItem(VAULT_SESSION_KEY) || localStorage.getItem(VAULT_SESSION_KEY);
    if (sessRaw) {
      const parsed = JSON.parse(sessRaw);
      if (parsed?.exp && Date.now() < parsed.exp) {
        sessionValid = true;
        serverSessionValid = parsed.server === true;
      }
    }
  } catch {
    sessionValid = false;
  }
  return {
    exists: Boolean(cfg),
    setupCompleted: Boolean(cfg?.setupCompleted),
    username: cfg?.username || 'admin',
    sessionValid,
    serverSessionValid,
    config: cfg
  };
}

async function apiFetch(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(path, { credentials: 'include', ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Null when the server cannot be reached or does not answer like the auth
// function (offline, static hosting serving index.html, 5xx, ...).
async function fetchServerStatus(): Promise<ServerAuthStatus | null> {
  try {
    const res = await apiFetch('/api/auth/status', { method: 'GET' }, 4000);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || typeof data.setupRequired !== 'boolean') return null;
    const serverConfigured =
      typeof data.serverConfigured === 'boolean'
        ? data.serverConfigured
        : typeof data.serverEnvConfigured === 'boolean'
          ? data.serverEnvConfigured
          : !data.setupRequired;
    return {
      authenticated: Boolean(data.authenticated),
      setupRequired: Boolean(data.setupRequired),
      serverConfigured,
      username: typeof data.username === 'string' && data.username ? data.username : 'admin',
      totpEnabled: data.totpEnabled !== false
    };
  } catch {
    return null;
  }
}

function localAuthStatus(local: LocalVaultPeek): AuthStatus {
  // A marker from a previous server login also keeps the UI unlocked offline,
  // even in a browser that never had a local vault.
  const authenticated =
    local.sessionValid && (local.setupCompleted || local.serverSessionValid);
  return {
    authenticated,
    setupRequired: !local.setupCompleted && !authenticated,
    username: local.username,
    totpEnabled: true,
    source: 'local'
  };
}

export async function getAuthStatus(): Promise<AuthStatus> {
  const server = await fetchServerStatus();
  const local = peekLocalVault();

  if (server?.serverConfigured) {
    // Setup already done once on the server: this browser only signs in.
    return {
      authenticated: server.authenticated,
      setupRequired: false,
      username: server.username,
      totpEnabled: server.totpEnabled,
      source: 'server'
    };
  }
  if (server && !server.serverConfigured) {
    if (local.setupCompleted) {
      // This browser has the original setup; it migrates to the server on
      // next login, so no new Authenticator setup is shown here either.
      return {
        authenticated: local.sessionValid,
        setupRequired: false,
        username: local.username,
        totpEnabled: true,
        source: 'local'
      };
    }
    return {
      authenticated: false,
      setupRequired: true,
      username: server.username,
      totpEnabled: server.totpEnabled,
      source: 'server'
    };
  }
  // Server unreachable: fall back to whatever this browser already has.
  return localAuthStatus(local);
}

export async function getSetupInfo(): Promise<{
  username: string;
  manualKey: string;
  otpauthUri: string;
} | null> {
  const local = peekLocalVault();
  if (local.setupCompleted) return null;
  const server = await fetchServerStatus();
  if (server?.serverConfigured) return null;
  // Truly first setup (or offline with nothing set up): local secret/QR,
  // exactly as before. completeSetup then saves it to the server.
  return getStandaloneSetupInfo();
}

async function postSetupToServer(
  cfg: LocalVaultConfig,
  totpCode: string,
  rememberMe?: boolean
): Promise<Response> {
  return apiFetch(
    '/api/auth/setup',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        username: cfg.username,
        passwordSaltB64: cfg.passwordSaltB64,
        passwordHashB64: cfg.passwordHashB64,
        totpSecret: cfg.totpSecret,
        totpCode,
        ...(rememberMe === undefined ? {} : { rememberMe })
      })
    },
    8000
  );
}

export async function completeSetup(password: string, code: string): Promise<void> {
  if (peekLocalVault().setupCompleted) {
    throw new Error(
      'Setup is already completed on this device. Sign in with your password and Google Authenticator code.'
    );
  }
  // Local first (verifies the Authenticator code, works offline), then save
  // the same config to the server so every other browser reuses it.
  await completeStandaloneSetup(password, code);
  const cfg = peekLocalVault().config;
  if (!cfg) return;

  let res: Response;
  try {
    res = await postSetupToServer(cfg, code);
  } catch {
    // Offline: keep the local setup; it migrates on a later login.
    return;
  }
  if (res.status === 403) {
    // Another browser already finished the one fixed setup. Drop the vault
    // just created here so the next open shows sign-in, not setup again.
    resetStandaloneVault();
    throw new Error(
      'Setup is already completed. Sign in with your existing password and Google Authenticator code.'
    );
  }
  // Any other server hiccup: keep the local setup (user is unlocked here);
  // migration on next login will save it to the server.
}

function setLocalSessionMarker(remember: boolean) {
  const maxAgeMs = remember ? 30 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
  const sess = JSON.stringify({ exp: Date.now() + maxAgeMs, server: true });
  if (remember) {
    localStorage.setItem(VAULT_SESSION_KEY, sess);
  } else {
    localStorage.removeItem(VAULT_SESSION_KEY);
    sessionStorage.setItem(VAULT_SESSION_KEY, sess);
  }
}

export async function login(password: string, code: string, remember: boolean): Promise<void> {
  const server = await fetchServerStatus();
  const local = peekLocalVault();

  if (server?.serverConfigured) {
    let res: Response;
    try {
      res = await apiFetch(
        '/api/auth/login',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ password, totpCode: code, rememberMe: remember })
        },
        8000
      );
    } catch {
      // Connection dropped mid-login: local vault can still unlock offline.
      if (local.setupCompleted) {
        await loginStandalone(password, code, remember);
        return;
      }
      throw new Error('Could not reach the sign-in service. Check your connection and try again.');
    }
    if (res.ok) {
      setLocalSessionMarker(remember);
      return;
    }
    if (res.status === 401) {
      throw new Error('Invalid password or Google Authenticator code.');
    }
    throw new Error('Could not sign in right now. Please try again.');
  }

  if (server && !server.serverConfigured) {
    if (!local.setupCompleted) {
      throw new Error(
        'First-time setup is required. Please complete setup with Google Authenticator first.'
      );
    }
    await loginStandalone(password, code, remember);
    // One-time migration: save this browser's existing setup to the server
    // (same password + Authenticator entry) so new browsers reuse it.
    // Best-effort: 403/network just means it is already done or will retry
    // on the next login.
    const cfg = peekLocalVault().config;
    if (cfg) {
      try {
        await postSetupToServer(cfg, code, remember);
      } catch {
        // ignore; local login already succeeded
      }
    }
    return;
  }

  // Server unreachable: local vault only.
  await loginStandalone(password, code, remember);
}

export async function logout(): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' }, 4000);
  } catch {
    // best-effort; local marker is cleared regardless
  }
  logoutStandalone();
}
