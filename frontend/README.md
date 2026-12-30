# Radha Study Hall v2 (from-scratch frontend)

Built locally only — NOT pushed or deployed. Replaces the v1 `frontend/` when approved.

## Architecture
- `src/store.ts` — single source of truth. One typed state in localStorage
  (`radha_v2_store`): 100 seats (AC-01..55, NA-01..45) with students,
  fee collections, attendance per shift/day, repairs, notices, chat,
  memories, learned user name. Every page and the bot read/write only
  this store. No seed/demo data; all counts are derived (`deriveStats`).
- `src/bot.ts` — deepuu. Deterministic local handling first: name
  learning, exact data answers from the store, executed actions
  (admission, fee payment, attendance, repair log, vacate, notice
  drafting with date/shift/topic) confirmed only after execution.
  General questions go to `/.netlify/functions/ai` (Gemini) with a
  store summary + memories; honest local fallback if unavailable.
  No markdown asterisks, never assumes the user's name.
- `src/App.tsx` — mobile-first UI, bottom nav: Overview, Seating
  (search + zone filter + tap-to-edit), deepuu chat, Reports
  (today report from store, copy for WhatsApp, recent notices),
  Repairs (full details, add/resolve/delete).
- `src/auth.ts` — the v1 browser-vault mechanism, reused verbatim
  (same `radha_vault_cfg_v1` / `radha_vault_session_v1` keys, PBKDF2 +
  WebCrypto TOTP), so the existing password + Authenticator keep working
  on the same origin. First run on a fresh browser does setup with a
  manual Authenticator key.
- `netlify/functions/` — copied from v1 unchanged (auth, cloud, ai,
  push). `ai.mjs` already allows same-origin calls in vault mode and
  reads `GEMINI_API_KEY` from Netlify env.

## Migration from v1 (same origin, first load)
Imports real records only: seat occupants (`radha_netlify_seats_v1`),
repair tickets (`radha_study_hall_stats_v2.recentMaintenance`),
memories + learned name (`radha_jarvis_memories_v2`), chat history
(`radha_jarvis_chat_history_v1`). Old aggregate counters are NOT
imported — that was the source of the wrong 78/185 counts.

## Test
`npm test` — 15 node checks over store+bot (fresh empty state, name
learning, admission, occupied-seat refusal, exact counts, pending
fees, fee payment, attendance, repair details, notice date/shift,
vacate, report accuracy, greeting name, v1 migration).
`npm run build` — tsc + vite, passes.

## Dropped vs v1 (deliberately, for now)
Bot Training Studio, Google Sheets sync, Excel seat import/export,
waitlist/expenses, push-notification UI, cloud DB sync of app state
(functions still copied, client does not call them), dual-occupant
seats, QR codes. Data is per-browser localStorage like v1 vault mode.

## Before replacing the live frontend
1. Test on the real origin data (migration + existing password/TOTP).
2. Decide on cloud sync: v1 could sync seats/state via Netlify Blobs;
   v2 is local-only until that is re-added against the new store.
3. Keep `GEMINI_API_KEY` env var on the Netlify site (already set).
4. Swap `frontend/` contents with this folder (netlify.toml base is
   already adjusted to `.` for this folder; set base back to
   `frontend` if it is placed there).
