# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This App Is

A single-user web app (built for a friend — no auth) that watches assets during market hours and fires WhatsApp alerts (via CallMeBot). A dip asset is drawn as a pool with steps cut into it: the surface is the all-time high, each step down is one alert, the floor is the next one. Three tabs (Today · Alerts · Settings), on a floating tab bar on phones and a rail on wide screens.

**Two alert modes on the watchlist:**
- **Dip Alert** (`alert_mode="dip"`, default): watches Indian indices/ETFs, fires when price crosses a new −X% level below its all-time high. Strategy: "buy ₹1L of Nifty 50 ETF for every −1% fall from ATH." Runs only during NSE market hours (9:15–15:30 IST, Mon–Fri).
- **Momentum Alert** (`alert_mode="momentum"`): watches global assets (Gold, Silver, S&P 500, Nasdaq 100, etc.), fires once per UTC day per direction when `|daily change from prev close| >= threshold%`. Evaluated on every scheduler tick because global markets span time zones and weekend-traded symbols are allowed.

**Default seeded assets (5 total):**
- `^NSEI` Nifty 50 Index — dip 1%, ₹1L deploy, Groww broker URL
- `GC=F` Gold (COMEX) — momentum ±2%
- `SI=F` Silver (COMEX) — momentum ±2%
- `^GSPC` S&P 500 — momentum ±2%
- `^NDX` Nasdaq 100 — momentum ±2%

GitHub: https://github.com/Ausmin787/dip-alert-app (branch: `master`)

> **Agent guidance:** `CLAUDE.md` is the detailed repository source of truth. `GEMINI.md` and the current files under `.planning/` are kept as concise, synchronized companion guides. Files under `.planning/phases/` are historical implementation records and are superseded by the current design.

## Commands

**Backend** (Python 3.11+, FastAPI; venv lives at `backend/.venv`):

```powershell
cd backend
.venv\Scripts\python -m uvicorn app.main:app --port 8000   # run API
.venv\Scripts\python test_logic.py                          # run core-logic tests
.venv\Scripts\python test_security.py                       # run security regression tests
.venv\Scripts\python test_migrations.py                     # verify legacy SQLite upgrades and idempotence
.venv\Scripts\pip install -r requirements.txt               # (re)install deps
```

There is no pytest — the three backend checks are standalone scripts that exit non-zero on failure. `test_logic.py` monkeypatches price/delivery functions, `test_security.py` uses a `TestClient` with a temporary database, and `test_migrations.py` upgrades a synthetic legacy SQLite database twice to prove compatibility and idempotence.

Set `DISABLE_SCHEDULER=1` to run the API without APScheduler (useful in dev/tests).

**Frontend** (React + Vite, in `frontend/`):

```powershell
cd frontend
npm run dev      # dev server on :5173, proxies /api -> localhost:8000
npm test         # tiny Node regression tests for shared frontend helpers
npm run build    # production bundle verification
npm run lint
```

Full-stack dev = run both servers; the Vite proxy handles API calls, no CORS config needed locally.

## Architecture

### Alert flow (the core of the app)

**Dip mode** (existing logic, IST-gated):
```
APScheduler (every N min) → market_hours_check()
  → check_all_assets(market_open=True/False)
    → for each active dip-mode Watchlist row (only when market_open=True):
       check_asset(session, item)
         - fetches current price (price_service.py / yfinance)
         - compares to AthTracker.ath_price
         - level = floor(drop_pct / item.threshold_pct)
         - fires only if level > tracker.last_alerted_level
         - sends WhatsApp, writes AlertLog row (alert_direction=None),
           advances last_alerted_level
```

**Momentum mode** (continuous, no NSE gate):
```
APScheduler (every N min) → market_hours_check()
  → check_all_assets(market_open=...)
    → for each active momentum-mode Watchlist row (runs on every tick):
       check_momentum_asset(session, item)
         - fetches current price + prev_close (price_service.py / yfinance)
         - daily_change_pct = (price - prev_close) / prev_close * 100
         - skips if |change| < item.threshold_pct
         - determines direction ("up" / "down")
         - de-duplicates: queries AlertLog for today+ticker+direction, skips if found
         - sends WhatsApp (format_momentum_message), writes AlertLog row
           with alert_direction="up"/"down"
```

State rules for **dip mode** (all in `ath_logic.py`, verified by `test_logic.py`):
- **No re-alert** at the same level within a dip cycle (`last_alerted_level` gate)
- **Recovery reset**: price within 0.5% of ATH (`RECOVERY_RESET_PCT`) resets `last_alerted_level = 0`
- **New ATH** updates the tracker and resets the level to 0
- Levels are in units of `threshold_pct`; `level_pct = level × threshold_pct` stored on `AlertLog`
- **Failed WhatsApp delivery does not consume the level**: no `AlertLog` row, level unchanged, next tick retries
- **Missing WhatsApp credentials also leave the alert pending**: no delivery attempt, log row, or state advance
- **Scheduler loops must `session.rollback()`** in per-asset exception handlers — without it one DB error poisons the shared session (`PendingRollbackError`). Regression-tested.

State rules for **momentum mode**:
- At most **one alert per UTC day per direction** (de-duplicated via AlertLog query on `alert_direction` + `ticker` + `alerted_at >= today_start`)
- Failed WhatsApp delivery: same retry pattern as dip mode (no AlertLog row written if `send=False`)
- `AlertLog.ath_price` stores `prev_close` (reference price) for momentum rows; `drop_pct` stores the signed daily change (positive = up, negative = down)

### Backend layout (`backend/app/`)
- `models.py` — SQLModel tables: `watchlist` (now has `alert_mode`), `ath_tracker`, `alert_log` (now has `alert_direction`), `settings` (single row)
- `price_service.py` — validated finite-positive Yahoo reads with short TTL caches and per-key single-flight; `get_current_price`, `get_historical_max`, `get_prev_close`, `get_usd_inr`, and chart history
  - `get_usd_inr()` reads Yahoo's `USDINR=X` on a 15-minute TTL, surfaced as `usd_inr` on `/api/status` (once per request, not per asset; `null` when unavailable so the UI falls back to each asset's own quote currency rather than showing a stale rate). **Display only — it never feeds alert thresholds**, which stay in each asset's own quote currency.
  - **`usd_inr` is supplied unconditionally, on purpose.** *Which* assets are shown in rupees is a presentation decision owned solely by `isMetal()` in `frontend/src/lib.js`. An earlier version guarded the fetch with a `needs_fx` ticker check in `routes.py`, which duplicated that rule in a second language — widening it (adding a US stock, say) would have silently required both edited in step. The backend states a fact; the UI decides what to do with it. The cost is one Yahoo read per 15 min even for an all-Indian watchlist, negligible beside the per-asset price reads the same handler already does per request. **Don't reintroduce a ticker-shape guard here.**
- `ath_logic.py` — `check_asset` (dip), **`check_momentum_asset`** (momentum), `check_all_assets(market_open)`, `refresh_ath`, `refresh_all_aths`
- `whatsapp.py` — `format_alert_message` (dip), **`format_momentum_message`** (momentum: "📈 Gold UP +2.5%"), `send_whatsapp`
- `scheduler.py` — every tick passes `market_open=is_market_open()` to `check_all_assets()`. Dip assets skip when `market_open=False`; momentum assets always run.
- `routes.py` — all endpoints under `/api` (status, history, watchlist CRUD, alerts, settings, test-alert)
  - `WatchlistIn` Pydantic model includes `alert_mode: Literal["dip", "momentum"] = "dip"`
  - `/api/status` returns `alert_mode` and `daily_change_pct` for each asset; momentum items have `ath_price/drop_pct/next_alert_level = None` and carry `prev_close` (so the UI can state both alert prices exactly instead of deriving them from a rounded percent), dip items have `daily_change_pct = None`
  - `next_alert_level` in dip status is `(max(last_alerted_level, current_crossed_level) + 1) × threshold_pct`
- `main.py` — lifespan: create tables → migrate → seed defaults → refresh ATHs in background thread → start scheduler
  - `seed_defaults()` seeds the starter list once per database; intentionally deleted defaults do not reappear on restart
  - Default seed: 5 assets (^NSEI dip + 4 global momentum)
  - `migrate_db()` includes guarded additions for alert mode/direction, alert investment snapshots, and the one-time seed marker
- WhatsApp credentials live in the `settings` DB row (entered in the Settings tab), **never** in env vars or code
- **Settings API is redacted**: GET/PUT `/api/settings` return only `whatsapp_phone_masked` + `apikey_set` + `check_interval_min` + `write_protected`
- **Optional write protection**: `APP_TOKEN` env var gates all write endpoints; frontend stores token in localStorage. If unset, `warn_if_unprotected()` (`main.py`, called from `lifespan`) logs a loud startup warning since writes are then fully open to anyone with the URL.
- `/api/test-alert` enforces a 60s in-memory cooldown (`TEST_ALERT_COOLDOWN_SECONDS` in `routes.py`) to stop CallMeBot quota burn/spam from repeated calls.
- **Strict input validation** (`WatchlistIn`/`SettingsIn` in `routes.py`): `ticker` capped at 24 chars and regex-restricted to Yahoo-style symbols (`TICKER_RE`); `display_name` capped at 80 chars; `alert_mode` is a `Literal["dip", "momentum"]`; `broker_url` must be blank or `https://`; WhatsApp phone/apikey are length-capped to prevent oversized settings payloads.
- **HTTP security headers**: backend sets `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security` via middleware in `main.py`; frontend sets the equivalent (plus CSP) via `frontend/vercel.json` `headers` block.
- Input validation: `threshold_pct` >0 and ≤50, `check_interval_min` 1–60, ticker changes via PUT rejected
- Tickers are Yahoo Finance format: `^NSEI`, `SETFNIF50.NS` (NSE), `.BO` (BSE), `GC=F` / `SI=F` (COMEX), `^GSPC` / `^NDX` (US indices)
- `migrate_db()` in `main.py` holds all additive SQLite migrations — `create_all` only creates missing tables, never alters columns, so every new column needs a guard here.

### Frontend layout (`frontend/src/`)

The frontend is a **mobile-first single-page app designed around one instrument, the pool** (redesigned 2026-12-25; it replaced an Apple HIG / Stocks rebuild from 2026-10-31). **No router**: the tab is React `useState` in `App.jsx`. Deps: `axios`, `react`, `react-dom`, `@fontsource-variable/archivo`. **No animation library and no Tailwind**: `spring.js` does the motion, `index.css` is plain CSS. Plan, samples and reasons: `docs/designs/deep-end-plan.md`.
- `api.js`: all backend calls; baseURL is `VITE_API_URL` in production, relative (proxied) in dev. Axios `X-App-Token` interceptor.
- `App.jsx`: shell, tab state, size class. All three panels stay mounted and hidden ones go `inert`, so tabs keep scroll position and never flash, and `TodayTab`/`AlertsTab` are `memo`ised with no `active` prop, so a tab switch re-renders neither. Inside `#stage`, which is what recedes behind a phone sheet; the tab bar lives in it so a sheet covers the bar.
- `spring.js`: two-parameter spring (damping ratio, response), plus `project()`, `rubberband()`, `createVelocityTracker()`, `prefersReducedMotion()`. Covered by `lib.test.js`.
- `hooks.js`: `useTick`, `useSizeClass` (regular from 1000px), `useScrollState` (rest / edge / title, for the navigation bar), `useUnseenAlerts` (tab badge) and `useNeedsSetup`. The last two live outside the asset context on purpose: opening Alerts must not re-render every screen.
- `Pool.jsx`: the instrument, a pool cut open along its near side. The front cut is flat and to scale; everything else recedes from it along one vector, so depth stays readable. Surface = all-time high, one step per alert level (coral edge = that alert was sent), ball = price at its true depth, coral floor = the next alert. Drag, hover or arrow keys pick a step and the figure above reads it. On first sight the ball sinks to the deepest level used, lighting each step, then floats back to today. It has no time axis and loads no history; price over time is `PriceChart`. Opens the asset on `click`, not `pointerup` (see Gotchas).
- `Moves.jsx`: one small widget per daily-move asset: name, move, price, and a bar that starts at the last close in the middle and fills towards the side the price has gone (a full side = its alert). A tile past its alert turns coral. Keep it this plain: a shared tank and a 3D machine were both tried here and the owner found them too complex.
- `AlertInstrument.jsx`: `DipLevels` and `MoveLevels`, the same facts as a list, with "Now" in its true place. On wide screens, pointing at a level lights its step in the pool.
- `AssetDetail.jsx`: everything about one asset, in a sheet on phones and in the side column on wide screens.
- `PriceChart.jsx`: line and area, trailing y-axis, nice ticks, rule lines for next alert and all-time high, whole-plot scrub (1:1, arrow keys, `role="slider"`), and a line that morphs between periods.
- `TabBar.jsx`: floating 62pt Liquid Glass tab bar, built from WWDC25 219 at the owner's request. At rest the selection is a quiet fill; pressed, it lifts into a clear lens that can be dragged across, and tabs swell as it passes under them. **Speed is a requirement here** (the owner's): only `transform` and `opacity` change, under the finger it is hand-driven 1:1, and on release the whole flight is computed at once and handed to the browser as keyframes, so React work can't stall it. One copy of each tab. Also exports `Rail`, its wide-screen form.
- `Sheet.jsx`: the draggable sheet. One spring on y, grabbable mid-flight, release carries finger velocity, momentum projection decides dismiss or settle. Touch events are deliberate (see Gotchas). If the owner declines `onClose` (unsaved edits), the sheet springs back.
- `ui.jsx`: `Screen` (large title that hands off to an inline one), `Segmented`, `RollingText` (digit roll on a real value change only).
- `AlertRow.jsx` (`AlertLine`), `AssetForm.jsx` (preset assets first, then the Yahoo symbol, with a live preview of the steps), `Menu.jsx`, `ConfirmDialog.jsx`, `Toast.jsx`, `Skeleton.jsx`, `ErrorCard.jsx` (`Unavailable`, for empty and failed states), `Icon.jsx`.
- `AssetContext.jsx`: `AssetProvider`. 60-second `/api/status` and `/api/alerts` polling with an in-flight guard, selection memory (localStorage), `lastUpdated` (client epoch of the last successful poll: `/api/status` carries **no** server timestamp), `historyFor`/`ensureHistory` (cache per ticker and period), and `refresh()`. The context value is one `useMemo`. **`alerts` is the whole log, not page one**: daily moves outnumber dips so heavily that the newest 100 can hold no dips at all, and the pool's steps are drawn from them. History is never fetched on the 60-second poll, because that is the Yahoo traffic this module exists to avoid. `useAssets` lives in `useAssets.js`.
- `tabs/TodayTab.jsx`: figure, pool, totals, daily moves, latest alerts, add, and the sheets. With several dip assets, chips choose which one fills the pool. Sheets go one at a time: Edit closes detail, and closing the form brings it back. Dismissing a dirty form asks first.
- `tabs/AlertsTab.jsx`: a year (moves above the line, dip alerts below it, tap a month to go there), then months and days, with filters All / Dips / Daily moves.
- `tabs/SettingsTab.jsx`: the WhatsApp link first (coral until it is connected, with the CallMeBot steps in it), check interval, access token. "Save changes" floats in only when something changed.
- `lib.js`: `tickerMeta(ticker)` returns `{ exchange, type, currency }`:
  - `=F` suffix: `{ exchange: 'COMEX', type: 'Futures', currency: '$' }`
  - `^GSPC`: `{ exchange: 'NYSE', type: 'Index', currency: 'pts' }`
  - `^NDX`: `{ exchange: 'NASDAQ', type: 'Index', currency: 'pts' }`
  - Default Indian: `{ ..., currency: '₹' }`
  - `priceParts(ticker, price, usdInr)` returns `{ prefix, value, unit }` and is the **single source of truth for how any price is written**. Covered by `lib.test.js`.
  - **Indian-context metal pricing** (`isMetal`/`metalUnit`/`toIndianMetalPrice`): COMEX quotes gold and silver in USD per troy ounce, which is not a unit anyone in India prices metal in. `=F` assets are therefore shown as **₹ per 10 g (gold) / per kg (silver)**, currency *and* unit converted, with the source `$/oz` quote and the exact rate printed in the detail view. **This is an international-equivalent figure, not the MCX or jeweller rate**: Indian physical metal adds ~6% import duty and 3% GST, so the UI must keep saying "excludes duty and GST" and must never be relabelled as an official Indian rate.
  - **`^GSPC`/`^NDX` are deliberately never converted**: an index level is not a price, so they render in points.
  - **Past prices are never converted at today's rate.** Alert rows pass `usdInr = null`, and the chart axis, scrub readout and level list stay in the quote currency, because a past dollar price at today's FX would invent a rupee number that was never true.
  - `levelRows(item, alerts, { ahead, all })`: states are `sent`, `covered` (a deeper alert went out in the same fall), `missed` (crossed, nothing sent), `next`, `ahead`. `missed` must never read as an alert having gone out. The pool passes `all`, because the list folds covered levels in a long fall.
  - `alertTotals(list)`: totals come from alerts that were sent, **never `last_alerted_level × invest_amount`**. A fall through two levels between checks sends one alert for one amount, so the product overstates it.
  - `RANGES`: chart periods in **trading days** (22, 66, 132, 252). yfinance reads the backend's `days` as market sessions, so "1M" asking for 30 would be a mislabelled six weeks.
  - `severity()` kept: `lib.test.js` depends on it. **Do not use severity colors in the UI.**
  - `timeAgo(ms, now)` takes a **client epoch**, not a backend ISO string. **Backend timestamps are naive UTC** (`datetime.utcnow`): the `asUTC` helper appends `Z`, don't strip it.

### Design system: the deep end (don't regress these)

All tokens are in `frontend/src/index.css`. Follows the device between light (a pool by day) and dark (the same pool lit at night), with no in-app switch.
- **Three colours, one job each.** Water = depth below the high, darker is deeper, by real percent and not by the size of the drawing (`waterAt` in `lib.js`). Coral = an alert: the next level, a limit that was reached, an unread badge, WhatsApp not connected. Ink = anything you can press or have chosen. No blue buttons.
- **No green and red for prices.** Position and sign say up or down. A dip is what this person is waiting to buy, so red would call it a loss.
- **Every edge in the pool is a number the backend holds.** Don't add waves, fish or a ladder. An untouched pool is still. The one arrival animation is the dive, which is the alert rule shown once.
- **Depth has to carry meaning.** The first pool was a flat chart coloured blue, and the owner couldn't tell what it was for. Keep it a solid object with its parts named in place (High, Now, to go, Next alert, Each step), and keep the price line out of it.
- **White is the price** wherever it is drawn: the ball in the pool. One light, from the upper left: tops lightest, sides darkest.
- **Text on water** takes its colour from `inkAt(depth)`: ink in the shallows, white below about 7%. White on the pale end fails contrast.
- **Never claim a market is open.** Hours alone get holidays wrong (the old header said "NSE open" on 25 December). State the hours instead.
- **Type**: Archivo (OFL, self-hosted). Figures and headings use `--wide`, a separate wide cut made by `scripts/archivo-wide.py`, because WebKit builds exist that space the letters for the variable width axis without widening them. Don't go back to `font-stretch`. Sizes are rem; on iPhone `html { font: -apple-system-body }` makes that real Dynamic Type.
- **Glass is the tab bar only.** It really bends what's behind it on Chromium only: that takes `backdrop-filter: url()`, an open WebKit bug (245510), so `refracts()` in `TabBar.jsx` gates it by engine and never by `CSS.supports`. Elsewhere the bar gets blur and more of its own colour. The displacement map is `public/glass-bar.png`, from `npm run glass-maps`; it is a file because the CSP's `img-src` is `'self'`. The lens itself doesn't refract: three filter passes per frame made dragging stutter.
- **Motion**: every moving thing is a spring from its live on-screen value. Press states are CSS `:active`. Tab switches don't animate. No fade-ups, no staggers.
- **Accessibility preferences are real code paths**: reduced motion jumps with a short fade (dragging still tracks), reduced transparency removes blur, increased contrast strengthens lines and labels.
- **Words**: labels are nouns or bare verbs, no line under a heading explains it, and a status states a fact.
- **App icon**: `public/favicon.svg` and the PNGs beside it: three levels, the deepest one alerting.

## Gotchas
- **Never cut a moving hole with `clip-path`.** Chromium didn't repaint what the hole uncovered, so dragging the tab lens right to left erased the icons for good. It shows only in a real drag in one direction: test both.
- **The pool opens its asset on `click`, never on `pointerup`.** A sheet that opens on `pointerup` is already under the finger when the click lands, and the click closes it again.
- **Vite caches a stylesheet's `url()` for a file that didn't exist yet**, and then serves `index.html` in place of the font. Restart the dev server after adding an asset the CSS already names.
- **Headless WebKit on Windows draws in software** (about 26 ms a frame on an empty page), so its frame rate says nothing about an iPhone. Its layout and font rendering are still worth checking.
- **Sheet dragging uses touch events on purpose.** Pointer events get `pointercancel` as soon as the browser starts a pan, so a sheet could never take over a pull-down from its scroller. `touchmove` must be registered `{ passive: false }` by hand; React's is passive. A horizontal first move is left for the chart (`touch-action: pan-y`).
- **Springs need a sane rest tolerance.** A critically damped spring creeps for a long time over its last fraction of a pixel, and `#root` stays `inert` until the sheet has finished, so too fine a `precision` blocks taps with nothing visibly moving. The sheet uses 0.5.
- **In headless Chrome over CDP, `Input.synthesizeTapGesture` produces no click**, even on a bare page. Use `dispatchTouchEvent` start and end. Not an app bug.
- Market-hours check uses `Asia/Kolkata` via `zoneinfo` — never compare against UTC or server-local time
- **Momentum assets run on every scheduler tick, no IST hours gate** — this supports global and weekend-traded symbols; UTC-day directional de-duplication bounds repeat notifications.
- **Known limitation**: NSE holidays not modeled (dip mode). Harmless — prices don't move on holidays.
- yfinance is unauthenticated and rate-limited; don't poll faster than every few minutes. Momentum mode adds `get_prev_close()` per asset per tick — the `fast_info` call is cached by yfinance so it's fast.
- Backend runs on an Oracle Cloud "Always Free" VM (not a container platform), so the default `DATABASE_URL` (a local SQLite file) persists fine across restarts on the VM's own disk — no separate volume needed
- The VM has no TLS by default — a reverse proxy (Caddy or nginx + Let's Encrypt) must sit in front of uvicorn, since the frontend's CSP (`connect-src https:`) and browser mixed-content rules both block a bare `http://` backend
- `git add -A` traps: `.playwright-mcp/`, `*.db` are gitignored. Playwright/screenshot debug PNGs accumulate in repo root during design work (e.g. `nav-*.png`, `dashboard-screenshot.png`, `tab-*.png`, `zoom-*.png`, `debug-*.png`) — untracked, safe to delete, never commit. Clean these up at the end of a design session.
- Groww ETF URLs use their internal slug — verify at groww.in before hardcoding
- `alert_direction` in AlertLog is `None` for all legacy dip alerts; only set for momentum rows. Frontend checks `a.alert_direction != null` to detect momentum vs dip in the alerts list.
- **`docs/screenshots/dashboard-desktop.png` is a real screenshot of the live app**, not a mockup — regenerate it (live dev server + Playwright, not the static design source) whenever the dashboard's visual design changes meaningfully, so README stays accurate.
- **The README banner is an export, not a live page.** GitHub strips CSS and scripts from READMEs, so `docs/designs/readme-banner.html` computes its Liquid Glass refraction per pixel and is exported to `docs/readme-banner-dark.png` and `docs/readme-banner-light.png`, which the README picks between with GitHub's `#gh-dark-mode-only` and `#gh-light-mode-only` markers. Don't use `<picture>` here: `prefers-color-scheme` follows the device, not the viewer's GitHub theme. Its chart is a drawn shape, not market data. **It shows the pre-pool look on purpose**: a pool banner was tried and the owner asked for this one back, so don't redraw it; only its app icon and tab names follow the app. When the images change, give them new file names: GitHub lets browsers cache an image, so an old one lingers under the same name. Re-export steps are in the file's top comment.
- **Settings save**: submitting with blank phone/apikey fields does NOT overwrite the stored secrets — only `check_interval_min` changes. The UI never echoes back the real values (masked display only), so this blank-means-preserve pattern is load-bearing.
- **A design source file (e.g. dropped into `frontend/index.html` directly) can silently replace the Vite entry point** — it'll still render in the browser (looks like progress) but with zero React, zero live data, and zero of the app's actual logic. If a "redesign" suddenly shows hardcoded/fake numbers instead of real backend data, check `git diff frontend/index.html` first before debugging anything else.



## Ownership Model

The friend deploys on **their own** Oracle Cloud Always Free VM (backend, SSH + systemd service, no platform auto-deploy) + Vercel (frontend, root dir `frontend`, `VITE_API_URL` env var) accounts and enters their own CallMeBot phone/key in the Settings tab. No developer credentials, phone numbers, or data anywhere in the repo — keep it that way. Full deploy steps are in README.md.

**Backend auto-deploy (pull-based, in `deploy/`):** a `dip-alert-deploy.timer` on the VM polls `master` every ~5 min and runs `deploy/deploy.sh` (transactionally consistent DB backup → `git pull --ff-only` → conditional `pip install` → compile/`pip check`/logic/security/migration regression gate → `systemctl restart` → health check on `GET /` at `127.0.0.1:8000` → **auto-rollback to the previous commit on any post-update failure**). Failed commits are quarantined until `master` advances, preventing an endless five-minute retry/restart loop. Chosen over GitHub-Actions-over-SSH so **no secrets ever leave the friend's VM** (fits the ownership model). Key facts: runs as unprivileged user `dipalert`; backend binds `127.0.0.1` (Caddy/nginx terminates TLS in front); DB lives at `/var/lib/dip-alert/dip_alert.db` (env `DATABASE_URL`, 4 slashes) and the env file at `/etc/dip-alert/dip-alert.env` (`APP_TOKEN`/`DATABASE_URL`/`FRONTEND_ORIGIN`), both **outside** the checkout; the only sudo grant is `systemctl restart/is-active dip-alert.service` via a `/etc/sudoers.d/` drop-in. Rollback reverts **code only** (additive migrations are backward-compatible); DB backups under `/var/lib/dip-alert/backups/` are for manual recovery. Changes to copied systemd/sudoers files require a deliberate SSH maintenance step. Full runbook: `deploy/README.md`. **Status (2026-06-21):** built, committed, and pushed to public `master` (exact revision tracked in `docs/SECURITY_AUDIT_PLAN.md` rather than hard-coded here); the full local gate is green, but it has **not** been installed on a VM yet — VM install, `visudo -c`/unit validation, a live timer-deploy, a rollback/quarantine drill, a backup restore drill, and reverse-proxy/TLS/firewall/Vercel checks are all still pending (tracked in `docs/SECURITY_AUDIT_PLAN.md`, SEC-001..004). Deployment-failure alerting **is** built and opt-in: set `DEPLOY_ALERT_PHONE`/`DEPLOY_ALERT_APIKEY` (the developer's own CallMeBot creds, distinct from the friend's app-alert creds in the DB) in `/etc/dip-alert/deploy-alert.env` — a **deploy-only** file (loaded only by `dip-alert-deploy.service`, never by the app, so the internet-facing process can't leak them) — and `deploy.sh`'s `notify_failure()` sends one best-effort WhatsApp ping per rolled-back commit; left unset it's silent (journalctl only). Pre-update refusals (dirty checkout / non-ff / failed fetch) are intentionally not alerted.

Switched from Railway to Oracle Cloud Always Free (2026-06-21): Railway's $5 one-time trial credit isn't a recurring free tier — past it, the only ongoing free allowance is $1/month, far short of what an always-on backend with a persistent SQLite file + in-process APScheduler needs. Render's free tier has no persistent disk and spins down after 15 min idle (kills both the DB and the scheduler); Fly.io dropped its free tier entirely (Oct 2024). Oracle's Always Free tier is the one host that's genuinely free forever **and** matches this app's existing architecture (real VM, persistent disk, always-on process) with zero code changes — the tradeoff is manual VM/systemd setup instead of a one-click GitHub deploy, plus the backend now needs its own reverse-proxy TLS (see Gotchas) since there's no platform-provided HTTPS.

## Health Stack
- typecheck: `npx tsc --noEmit` (frontend) — `tsconfig.json` added with `allowJs`/`checkJs` against plain JS/JSX; this surfaces "untyped JS" findings (missing prop shapes, implicit any), not necessarily real bugs. `src/lib.test.js` is excluded (Node test script, not part of the app bundle).
- lint: `npm run lint` (frontend, `eslint .`)
- test: `.venv\Scripts\python.exe test_logic.py && .venv\Scripts\python.exe test_security.py && .venv\Scripts\python.exe test_migrations.py` (backend, run from `backend/`) + `node src/lib.test.js` (frontend, run from `frontend/`)
- deadcode: `npx knip` (frontend)
- shell: `./.tools/shellcheck.exe deploy/deploy.sh` (project-local Windows binary, gitignored — no system package manager available; downloaded from the official koalaman/shellcheck GitHub releases)
- build (bonus, not scored): `npm run build` (frontend)
