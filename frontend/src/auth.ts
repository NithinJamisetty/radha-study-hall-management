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
 * The server status is authoritative. A reset/unconfigured server always
 * means first-time setup, even if this browser still has an old local vault:
 * that stale vault/session is cleared and is never migrated back. The old
 * Browser WebCrypto vault is only an offline unlock fallback when the server
 * cannot be reached and a completed local vault already exists.
 */

const VAULT_STORAGE_KEY = 'radha_vault_cfg_v1';
const VAULT_SESSION_KEY = 'radha_vault_session_v1';
const PENDING_SETUP_SECRET_KEY = 'radha_pending_setup_secret_v1';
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
  const local = peekLocalVault();
  return {
    authenticated: local.setupCompleted && local.sessionValid,
    setupRequired: !local.setupCompleted,
    username: local.username,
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
  localStorage.removeItem(PENDING_SETUP_SECRET_KEY);
  sessionStorage.removeItem(PENDING_SETUP_SECRET_KEY);
}

export async function loginStandalone(password: string, totpCode: string, rememberMe: boolean) {
  const local = peekLocalVault();
  const cfg = local.config;
  if (!cfg || !local.setupCompleted) throw new Error('First-time setup required.');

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
// The local vault above is never migrated to the server; it is only an
// offline unlock fallback when the server is unreachable.
// ---------------------------------------------------------------------------

export interface AuthStatus {
  authenticated: boolean;
  setupRequired: boolean;
  username: string;
  totpEnabled: boolean;
  source: 'server' | 'local';
  /** True only when server status could not be reached and local fallback is in use. */
  offline?: boolean;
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


function clearLocalVaultAndSession() {
  localStorage.removeItem(VAULT_STORAGE_KEY);
  localStorage.removeItem(VAULT_SESSION_KEY);
  sessionStorage.removeItem(VAULT_SESSION_KEY);
}

function clearPendingSetupSecret() {
  localStorage.removeItem(PENDING_SETUP_SECRET_KEY);
  sessionStorage.removeItem(PENDING_SETUP_SECRET_KEY);
}

// Once the server is configured, a legacy local vault must not become a
// second credential. Preserve only a marker from a previous server login so
// the UI can remain unlocked during a later outage.
function clearLocalVaultForServer(local: LocalVaultPeek) {
  localStorage.removeItem(VAULT_STORAGE_KEY);
  clearPendingSetupSecret();
  if (!local.serverSessionValid) {
    localStorage.removeItem(VAULT_SESSION_KEY);
    sessionStorage.removeItem(VAULT_SESSION_KEY);
  }
}

function peekPendingSetupSecret(): string | null {
  try {
    const raw =
      localStorage.getItem(PENDING_SETUP_SECRET_KEY) ||
      sessionStorage.getItem(PENDING_SETUP_SECRET_KEY);
    const clean = String(raw || '').trim().toUpperCase().replace(/[^A-Z2-7]/g, '');
    return clean.length >= 16 ? clean : null;
  } catch {
    return null;
  }
}

function getOrCreatePendingSetupSecret(): string {
  const existing = peekPendingSetupSecret();
  if (existing) return existing;
  const secret = encodeBase32(crypto.getRandomValues(new Uint8Array(20)));
  localStorage.setItem(PENDING_SETUP_SECRET_KEY, secret);
  return secret;
}

function setupInfoForSecret(manualKey: string) {
  const issuer = encodeURIComponent('Radha Study Hall');
  const account = encodeURIComponent('deepu');
  return {
    username: 'deepu',
    manualKey,
    otpauthUri: `otpauth://totp/${issuer}:${account}?secret=${manualKey}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`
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
    // Never invent a new Authenticator setup merely because the server is
    // unreachable. Without an existing local vault, the user must reconnect
    // so the server can say whether setup or unlock is required.
    setupRequired: false,
    username: local.username,
    totpEnabled: true,
    source: 'local',
    offline: true
  };
}

export async function getAuthStatus(): Promise<AuthStatus> {
  const server = await fetchServerStatus();
  const local = peekLocalVault();

  if (server?.setupRequired) {
    // A server reset wins over every stale browser credential. Always show
    // first-time setup; never unlock locally or migrate the old vault back.
    clearLocalVaultAndSession();
    return {
      authenticated: false,
      setupRequired: true,
      username: server.username,
      totpEnabled: server.totpEnabled,
      source: 'server',
      offline: false
    };
  }
  if (server) {
    // Configured on the server: unlock only, on every device. Remove any
    // legacy local credential so it cannot become a different Authenticator.
    clearLocalVaultForServer(local);
    return {
      authenticated: server.authenticated,
      setupRequired: false,
      username: server.username,
      totpEnabled: server.totpEnabled,
      source: 'server',
      offline: false
    };
  }
  // Server unreachable: clearly-labelled local fallback, and only from an
  // already-completed local vault or a previous server-session marker.
  return localAuthStatus(local);
}

export async function getSetupInfo(): Promise<{
  username: string;
  manualKey: string;
  otpauthUri: string;
} | null> {
  const server = await fetchServerStatus();
  const local = peekLocalVault();
  if (!server) return null; // Do not create a secret while server state is unknown.
  if (!server.setupRequired) {
    clearLocalVaultForServer(local);
    return null;
  }
  // Fresh server setup: discard stale credentials, then use a pending secret
  // kept separately from the old vault so switching to Authenticator and
  // returning (or reloading) does not change the key being linked.
  clearLocalVaultAndSession();
  return setupInfoForSecret(getOrCreatePendingSetupSecret());
}

async function postSetupToServer(
  cfg: Pick<LocalVaultConfig, 'username' | 'passwordSaltB64' | 'passwordHashB64' | 'totpSecret'>,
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

function setLocalSessionMarker(remember: boolean) {
  const maxAgeMs = remember ? 30 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
  const sess = JSON.stringify({ exp: Date.now() + maxAgeMs, server: true });
  if (remember) {
    sessionStorage.removeItem(VAULT_SESSION_KEY);
    localStorage.setItem(VAULT_SESSION_KEY, sess);
  } else {
    localStorage.removeItem(VAULT_SESSION_KEY);
    sessionStorage.setItem(VAULT_SESSION_KEY, sess);
  }
}

export async function completeSetup(password: string, code: string): Promise<void> {
  if (password.length < 8) throw new Error('Password must be at least 8 characters.');

  const server = await fetchServerStatus();
  if (!server) {
    throw new Error(
      'Could not reach the sign-in service. Setup needs a connection so the same password and Authenticator work on every device. Please reconnect and try again.'
    );
  }
  if (!server.setupRequired) {
    resetStandaloneVault();
    throw new Error(
      'Setup is already completed. Sign in with your existing password and Google Authenticator code.'
    );
  }

  // Server reset/unconfigured is authoritative: old local credentials are
  // discarded and never posted back as a silent migration.
  clearLocalVaultAndSession();
  const totpSecret = peekPendingSetupSecret();
  if (!totpSecret) {
    throw new Error('The setup key has expired. Please refresh the page and add the new key to Google Authenticator.');
  }
  const ok = await verifyTotpWebCrypto(totpSecret, code);
  if (!ok) throw new Error('Invalid 6-digit Google Authenticator code.');

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const passwordHashB64 = await derivePbkdf2(password, salt);
  const cfg = {
    username: 'admin',
    passwordSaltB64: bytesToB64(salt),
    passwordHashB64,
    totpSecret
  };

  let res: Response;
  try {
    res = await postSetupToServer(cfg, code, true);
  } catch {
    // Keep only the pending key for a retry; do not create a local vault or
    // session that could later compete with the server setup.
    throw new Error(
      'Could not reach the sign-in service. Setup was not saved; please reconnect and try again with the same Authenticator code.'
    );
  }
  if (res.status === 403) {
    // Another browser already finished the one fixed setup.
    resetStandaloneVault();
    throw new Error(
      'Setup is already completed. Sign in with your existing password and Google Authenticator code.'
    );
  }
  if (!res.ok) {
    let message = 'Could not save the setup. Please try again.';
    try {
      const data = await res.json();
      if (typeof data?.error === 'string' && data.error) message = data.error;
    } catch {
      // keep the clear fallback above
    }
    throw new Error(message);
  }

  // Success: no local vault/pending secret remains—only the server session
  // marker (the real session cookie was set by the server response).
  clearLocalVaultAndSession();
  clearPendingSetupSecret();
  setLocalSessionMarker(true);
}

export async function login(password: string, code: string, remember: boolean): Promise<void> {
  const server = await fetchServerStatus();
  const local = peekLocalVault();

  if (server?.setupRequired) {
    clearLocalVaultAndSession();
    throw new Error(
      'First-time setup is required. Please complete setup with Google Authenticator first.'
    );
  }

  if (server) {
    clearLocalVaultForServer(local);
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
      throw new Error('Could not reach the sign-in service. Check your connection and try again.');
    }
    if (res.ok) {
      setLocalSessionMarker(remember);
      return;
    }
    if (res.status === 401) {
      throw new Error('Invalid password or Google Authenticator code.');
    }
    if (res.status === 409) {
      clearLocalVaultAndSession();
      throw new Error(
        'First-time setup is required. Please complete setup with Google Authenticator first.'
      );
    }
    throw new Error('Could not sign in right now. Please try again.');
  }

  // Server unreachable: local fallback only if a completed local vault
  // already exists. No migration is attempted from this path.
  if (!local.setupCompleted) {
    throw new Error(
      'Could not reach the sign-in service. Please reconnect so the server can confirm whether setup or unlock is required.'
    );
  }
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
