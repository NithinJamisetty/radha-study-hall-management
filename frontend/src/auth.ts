/**
 * Browser WebCrypto TOTP + PBKDF2 fallback used ONLY when no Spring Boot backend is attached
 * (for example, static-only Netlify hosting where /api/* redirects to index.html).
 * When the Spring Boot backend is running, all verification and seat storage occur strictly on the server.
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
  const account = encodeURIComponent(cfg.username);
  return {
    username: cfg.username,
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
