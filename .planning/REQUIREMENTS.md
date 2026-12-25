# Requirements: Dip Alert

**Current-state requirements — verified 2026-07-21.** The old `LAY-*`, `FEED-*`, and `WORKSPACE-*` split-pane requirements are superseded by the implemented phone-shell product.

## Alert Engine

- [x] **ALERT-01:** Poll active watchlist assets through APScheduler and yfinance.
- [x] **ALERT-02:** In dip mode, calculate drop from ATH and alert only on newly crossed configured levels.
- [x] **ALERT-03:** Reset dip progression on a new ATH or recovery to within 0.5% of ATH.
- [x] **ALERT-04:** Apply the NSE weekday and 09:15–15:30 IST gate to Indian dip assets.
- [x] **ALERT-05:** In momentum mode, compare current price with previous close and alert once per UTC day per direction.
- [x] **ALERT-06:** Advance alert state and write history only after successful WhatsApp delivery.

## Frontend Experience

- [x] **UI-01:** Render a mobile-first interface with Today, Alerts, and Settings tabs, adapting to a rail and side column on wide screens.
- [x] **UI-02:** Keep all tab panels mounted and switch them with local React state rather than URL routes.
- [x] **UI-03:** Show live asset status, mode-aware metrics, alert levels, and scrubbable price history over 1M, 3M, 6M, and 1Y.
- [x] **UI-04:** Support watchlist add, edit, pause, and remove from the Today tab, and app-token entry, CallMeBot settings, and test alerts in Settings.
- [x] **UI-05:** Give each colour one job (water = depth, coral = alert, ink = controls), following the device between light and dark, with glass only on the tab bar.
- [x] **UI-06:** Use a floating tab bar with a draggable spring lens, and a detail sheet that can be grabbed, flicked, and interrupted.
- [x] **UI-07:** Respect reduced motion, reduced transparency, and increased contrast.

## State, API, and Security

- [x] **STATE-01:** Poll `/api/status` every 60 seconds and load 30-day history only for the selected asset every five minutes.
- [x] **STATE-02:** Persist selected asset and optional app token in browser `localStorage`.
- [x] **STATE-03:** Attach `X-App-Token` to API requests when a browser token is configured.
- [x] **STATE-04:** Protect backend write endpoints when `APP_TOKEN` is set and redact stored messaging credentials in responses.
- [x] **STATE-05:** Keep additive SQLite startup migrations compatible with existing databases.

## Operations

- [x] **OPS-01:** Provide systemd service/timer files and a pull-based deployment script for an Oracle VM.
- [x] **OPS-02:** Back up SQLite consistently before deployment and verify the backup.
- [x] **OPS-03:** Gate deployment on compile, dependency, logic, security, restart, and health checks.
- [x] **OPS-04:** Roll back failed releases and quarantine rejected commits.
- [ ] **OPS-05:** Install and verify the deployment stack on the actual Oracle VM.
- [ ] **OPS-06:** Verify live reverse proxy, TLS, DNS, firewall, Vercel, backup restore, and failure alerting.

## Verification Gate

```powershell
backend\.venv\Scripts\python backend\test_logic.py
backend\.venv\Scripts\python backend\test_security.py
backend\.venv\Scripts\python backend\test_migrations.py
npm.cmd --prefix frontend test
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend run build
backend\.venv\Scripts\python -m pip check
```

Run `backend\.venv\Scripts\python deploy\test_deploy_safety.py` and Bash syntax validation when deployment files change.

## Out of Scope

- Multi-user authentication.
- Automated order execution.
- Hardcoded market-holiday synchronization.
- The archived desktop sidebar, middle feed, right workspace, route-based page shell, Recharts, Motion, and three.js design.

---
*Last updated: 2026-07-21 from live source and package manifests*
