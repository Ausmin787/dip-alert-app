![Dip Alert: WhatsApp alerts when the market falls. A pool cut open to show its steps, one for each alert, with a ball for the price hanging between the surface and the coral floor, the next alert.](docs/banner-dark.png#gh-dark-mode-only)
![Dip Alert: WhatsApp alerts when the market falls. A pool cut open to show its steps, one for each alert, with a ball for the price hanging between the surface and the coral floor, the next alert.](docs/banner-light.png#gh-light-mode-only)

# Dip Alert — Market Alert Dashboard

A personal web app that watches a small asset list and sends **WhatsApp alerts** for two modes:

- **Dip alerts** for Indian assets such as Nifty 50: fire at each new configured % level below all-time high.
- **Momentum alerts** for global assets such as Gold, Silver, S&P 500, and Nasdaq 100: fire once per UTC day per direction when the daily move crosses the configured threshold.

The original dip strategy is still supported: *"Buy ₹1L of Nifty 50 ETF for every −1% fall from ATH."*

<p align="center">
  <img
    src="docs/screenshots/dashboard-desktop.png"
    alt="Dip Alert on a wide screen: Nifty 50 drawn as a pool cut open, the price a ball 4.04% below the high, each step down an alert and the coral floor the next one. Beside it, daily moves as four small widgets, one coral because its alert was reached, and the list of levels"
    width="720"
  />
</p>
<p align="center"><sub>Real prices, with a year of alerts replayed from them through the app's own rules.</sub></p>

## How it works

**Dip mode**

```
drop% = (ATH - current) / ATH x 100
Alert fires when floor(drop% / threshold) > last_alerted_level
```

- No re-alerts at the same level within a dip cycle.
- Levels reset when price recovers to within 0.5% of ATH or makes a new ATH.
- Indian dip assets run during NSE market hours, 9:15 AM-3:30 PM IST, Mon-Fri.
- Per-asset custom threshold %, investment reminder amount, and broker Buy link.

**Momentum mode**

```
daily_change% = (current - previous_close) / previous_close x 100
Alert fires once per UTC day per direction when abs(daily_change%) >= threshold
```

- Continuous scheduler evaluation for global and weekend-traded assets without the NSE-hours gate.
- Directional up/down WhatsApp alerts are de-duplicated separately.
- Default seeded global assets use a +/-2% threshold.

## Stack

| Layer | Tech |
|---|---|
| Backend | Python 3.11+, FastAPI, SQLModel (SQLite), APScheduler, yfinance |
| Alerts | CallMeBot WhatsApp API (free, personal use) |
| Frontend | React + Vite, plain CSS, Axios (requires Node 20.19+ — Vite 8 floor) |
| Deployment targets | Oracle Cloud Always Free VM (backend, systemd service), Vercel (frontend) |

## Interface

A dip asset is drawn as **a pool with steps cut into it**. The surface is the all-time high. Each step down is one alert, and its edge turns coral once that alert has gone out. The ball is the price, hanging at its real depth. The coral floor is the next alert: when the ball touches it, WhatsApp goes out and the floor drops one step. Drag along the steps to read any of them.

Daily-move assets are small widgets: name, move, price, and a bar that fills from the last close towards the alert. A widget turns coral when its alert is reached. Three tabs: **Today**, **Alerts** (a year at a glance, then every alert by day), and **Settings**. On phones a floating tab bar and a sheet you can drag; from 1000px wide, the levels and price chart sit beside the pool.

Gold and silver are shown in Indian units (₹ per 10 g, ₹ per kg) with the dollar quote and exchange rate printed beside them; these are international equivalents and exclude duty and GST.

It follows the device between light and dark, and honours reduced motion, reduced transparency, and increased contrast. Verified in Chromium at twelve window sizes with emulated touch, and for layout in WebKit. Real iPhone Safari (Dynamic Type, safe areas, touch feel) is still to be checked on a device.

## Run locally

**Backend** (http://localhost:8000):

```bash
cd backend
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt   # Windows
.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

**Frontend** (http://localhost:5173, proxies `/api` to the backend):

```bash
cd frontend
npm install
npm run dev
```

**Full local verification:**

```powershell
backend\.venv\Scripts\python backend\test_logic.py
backend\.venv\Scripts\python backend\test_security.py
backend\.venv\Scripts\python backend\test_migrations.py
backend\.venv\Scripts\python deploy\test_deploy_safety.py

cd frontend
npm.cmd test
npm.cmd run lint
npm.cmd run build
```

## WhatsApp setup (one-time, done by the app's owner)

1. Save `+34 644 59 89 29` in your phone's contacts
2. From WhatsApp, message it: `I allow callmebot to send me messages`
3. You'll get your personal API key back on WhatsApp
4. Open the app's **Settings** tab → enter phone (with country code) + API key → **Save changes** → **Send a test**

Credentials live in the app's database — never in code, git, or env vars.

## Deploy (owner's own accounts — zero developer involvement)

**Backend → Oracle Cloud Always Free VM:**
1. Create an Oracle Cloud account and provision an Always Free VM instance (AMD micro or Arm A1 shape)
2. SSH in, install Python 3.11+, clone this repo, create a venv, and `pip install -r backend/requirements.txt`
3. The default `DATABASE_URL` (a local SQLite file) is fine as-is — the VM's disk is persistent, unlike a container platform, so there's no separate volume to configure
4. Set `FRONTEND_ORIGIN=https://<your-vercel-app>.vercel.app` for CORS
5. **Recommended:** set `APP_TOKEN=<any-long-random-string>` — with it set, every write
   (settings, watchlist changes, test alerts) requires that token, so strangers who find
   your URL can't touch anything. Leave it unset and the API is open (fine for local dev).
   It also auto-disables `/docs` and `/openapi.json` once set.
6. Run the app as a `systemd` service (so it restarts on reboot/crash) and set up
   **auto-deploy** so backend fixes pushed to `master` roll out on their own — the
   ready-made units, deploy script, and one-time setup steps are in
   [`deploy/README.md`](deploy/README.md). uvicorn binds to `127.0.0.1:8000` there.
7. Point a domain (even a free one) at the VM's public IP and put a reverse proxy with
   TLS in front of uvicorn — e.g. Caddy or nginx + Let's Encrypt (Caddy auto-provisions
   the certificate with one line of config). **This step isn't optional**: the frontend's
   CSP only allows `connect-src https:`, and browsers block "mixed content" (an HTTPS
   page calling an HTTP API) outright — a bare `http://<ip>:8000` backend will not work
   from the deployed Vercel frontend.
8. That HTTPS domain is your backend URL

**Frontend → Vercel:**
1. Create a Vercel account, import this repo with root directory `frontend`
2. Set env var `VITE_API_URL=https://<your-backend-domain>`
3. Deploy — then open the **Settings** tab, paste your `APP_TOKEN` value into the *Access token*
   field (it appears only when the backend has one set, and is stored only in your browser),
   and configure WhatsApp

## API

```
GET  /api/status            current price, mode-aware status, ATH/drop or daily change per asset
GET  /api/history/{ticker}  last N days of closes (chart data)
GET  /api/watchlist         POST /api/watchlist        add asset
PUT  /api/watchlist/{id}    DELETE /api/watchlist/{id}
GET  /api/alerts            paginated alert history
GET  /api/settings          PUT /api/settings
POST /api/test-alert        send a test WhatsApp message
```

Default seeded tickers: `^NSEI` (Nifty 50 dip alert), `GC=F` (Gold), `SI=F` (Silver), `^GSPC` (S&P 500), and `^NDX` (Nasdaq 100).

Tickers use Yahoo Finance format: `^NSEI` (Nifty 50 index), `SETFNIF50.NS` (SBI Nifty 50 ETF), `.NS` for NSE stocks, `.BO` for BSE, `GC=F` / `SI=F` for COMEX futures, and `^GSPC` / `^NDX` for US indices.
