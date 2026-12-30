# Radha Study Hall (v3)

Top-notch 3D redesign with every old feature on the accurate single-store core.
Daily report at 9 PM (configurable), notifications, deepuu bot (Telugu + English).

## Run / test
- `npm install && npm run dev`
- `npm test` — 25 logic checks (store, bot, migration, old-vault unlock)
- `npm run build`

## Auth
`src/auth.ts` is byte-identical to v1 `src/utils/clientTotp.ts`:
same vault keys (`radha_vault_cfg_v1`, `radha_vault_session_v1`), PBKDF2
210k/SHA-256, TOTP SHA1/6-digit/30s. On the same origin the OLD password +
Google Authenticator unlock v3 with zero re-setup (tested).

## Deploy mapping (existing repo)
Copy this folder's contents into repo `frontend/` (keep repo-root
`netlify.toml` with base="frontend"). Push: index.html, package.json,
package-lock.json, postcss/tailwind/tsconfig/vite config, src/*,
public/manifest.json, public/sw.js, public/_redirects,
netlify/functions/* (ai/auth/cloud/push/push-cron/lib).
Binary public images/icons already exist in repo; unchanged.
Obsolete old files (safe to delete, unused): frontend/src/components/*,
frontend/src/services/*, frontend/src/utils/* (except none needed),
frontend/src/App.tsx is replaced. GEMINI_API_KEY env must stay set.
