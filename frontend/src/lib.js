// Built once: toLocaleString() builds a formatter on every call, and a drag across the
// pool formats several figures per frame.
const IST = 'Asia/Kolkata'
const money2 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 })
const whole = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })
const isoDayIST = new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit' })
const timeIST = new Intl.DateTimeFormat('en-IN', { timeZone: IST, hour: 'numeric', minute: '2-digit', hour12: true })
const dayMonthIST = new Intl.DateTimeFormat('en-IN', { timeZone: IST, day: 'numeric', month: 'short' })
const monthYearIST = new Intl.DateTimeFormat('en-IN', { timeZone: IST, month: 'long', year: 'numeric' })
const marketDay = new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' })
const marketDayYear = new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' })

export const fmtWhole = (n) => whole.format(n)
export const fmtPrice = (n) =>
  n == null ? '—' : money2.format(n)

// "-2%" not "-2.0%", but "-1.5%" keeps its decimal
export const fmtLevel = (pct) => (pct == null ? '—' : pct % 1 === 0 ? `${pct}` : pct.toFixed(1))

// Severity by % below ATH: mint within 1%, amber 1-3%, rose 3%+
export const severity = (dropPct) => {
  if (dropPct == null)
    return {
      label: 'no data',
      text: 'text-ink-muted',
      chip: 'bg-white/5 text-ink-muted ring-1 ring-white/10',
      bar: '#8A97A6',
    }
  if (dropPct < 1)
    return {
      label: 'near high',
      text: 'text-mint',
      chip: 'bg-mint/10 text-mint ring-1 ring-mint/30',
      bar: '#2FE6A3',
    }
  if (dropPct < 3)
    return {
      label: 'dipping',
      text: 'text-orange',
      chip: 'bg-orange/10 text-orange ring-1 ring-orange/30',
      bar: '#F6C65B',
    }
  return {
    label: 'deep dip',
    text: 'text-coral',
    chip: 'bg-coral/10 text-coral ring-1 ring-coral/30',
    bar: '#FF5E6C',
  }
}

const dayIST = (date) => isoDayIST.format(date) // YYYY-MM-DD

// Backend timestamps are naive UTC (datetime.utcnow); add 'Z' so the browser
// converts to local/IST instead of treating them as local.
const asUTC = (iso) => new Date(iso + (iso.endsWith('Z') ? '' : 'Z'))

// Exchange + instrument type label from a Yahoo Finance ticker
export const tickerMeta = (ticker = '') => {
  if (ticker.endsWith('=F')) return { exchange: 'COMEX', type: 'Futures', currency: '$' }
  if (ticker === '^GSPC') return { exchange: 'NYSE', type: 'Index', currency: 'pts' }
  if (ticker === '^NDX') return { exchange: 'NASDAQ', type: 'Index', currency: 'pts' }
  if (ticker === '^DJI') return { exchange: 'NYSE', type: 'Index', currency: 'pts' }
  const isIndex = ticker.startsWith('^')
  let exchange = 'NSE'
  if (ticker.endsWith('.BO') || ticker.startsWith('^BSE')) exchange = 'BSE'
  return { exchange, type: isIndex ? 'Index' : 'ETF', currency: '₹' }
}

/* ── Indian-context pricing for dollar-quoted metals ───────────────────────
   COMEX quotes gold and silver in USD per *troy ounce*, which is not a unit
   anyone in India prices metal in — jewellers and MCX quote gold per 10 grams
   and silver per kilogram. Converting to plain ₹/oz would be a rupee number in
   a foreign unit, so we convert the unit as well as the currency. Pattern taken
   from docs/design-refs/gold-local-currency-treasury.png (Mobbin), which prices
   the same global metal as "Rp2.301.436 /gram" for an Indonesian audience.

   IMPORTANT — this is an *international-equivalent* price, not the Indian
   retail or MCX rate. Indian physical gold additionally carries ~6% import duty
   and 3% GST, so the real counter price runs roughly 10% above this. The UI must
   keep saying so; do not quietly relabel these as "MCX" or "jeweller" rates. */
const TROY_OUNCE_G = 31.1034768

/* The USD-quoted family we convert. US indices are points, not prices, and are
   deliberately excluded. This is the *only* place that decision lives — the
   backend supplies `usd_inr` unconditionally rather than second-guessing which
   tickers need it, so widening the rule (a US stock, say) is a one-line change
   here with no backend edit to keep in step. */
export const isMetal = (ticker = '') => ticker.endsWith('=F')

// Indian quoting convention per metal: gold in 10g lots, silver by the kilo.
export const metalUnit = (ticker = '') => {
  if (ticker.startsWith('SI')) return { label: '/kg', grams: 1000 }
  return { label: '/10g', grams: 10 }
}

/* USD per troy ounce -> INR per Indian unit. Returns null (not 0, not NaN) when
   either input is missing so callers can drop the rupee line entirely rather
   than render an invented number. */
export const toIndianMetalPrice = (usdPerOz, ticker, usdInr) => {
  if (usdPerOz == null || usdInr == null || !(usdPerOz > 0) || !(usdInr > 0)) return null
  return (usdPerOz * usdInr * metalUnit(ticker).grams) / TROY_OUNCE_G
}

/* Single source of truth for "how is this asset's price written", used by the
   hero, the watchlist rows and both alert lists so they can never disagree.
   `unit` is a suffix the caller renders muted after the number; null when the
   currency prefix already says everything (₹24,042 needs no trailing unit). */
export const priceParts = (ticker, price, usdInr) => {
  const inr = isMetal(ticker) ? toIndianMetalPrice(price, ticker, usdInr) : null
  if (inr != null) return { prefix: '₹', value: inr, unit: metalUnit(ticker).label }
  const { currency } = tickerMeta(ticker)
  // An index level is not a price — show the unit so a bare number can't be
  // mistaken for one, and never put a currency symbol in front of it.
  if (currency === 'pts') return { prefix: '', value: price, unit: 'pts' }
  return { prefix: currency, value: price, unit: null }
}

// The priceParts unit in words, for wherever it sits beside a label.
const UNIT_WORDS = { '/10g': 'per 10 g', '/kg': 'per kg', pts: 'points' }
export const unitWords = (unit) => UNIT_WORDS[unit]

export const isTodayIST = (iso) => iso && dayIST(asUTC(iso)) === dayIST(new Date())

export const fmtTimeIST = (iso) => (iso ? timeIST.format(asUTC(iso)) : '—')

// "14 Jun" day label in IST
export const fmtDayIST = (iso) => (iso ? dayMonthIST.format(asUTC(iso)) : '—')

// Freshness label for the last successful /api/status poll. Takes a client-side
// epoch (Date.now()), not a backend timestamp, so asUTC is deliberately not
// involved here. Prices poll every 60s, so minute resolution is enough.
export const timeAgo = (ms, now = Date.now()) => {
  if (ms == null) return '—'
  const secs = Math.floor((now - ms) / 1000)
  if (secs < 0) return 'just now'
  if (secs < 45) return 'just now'
  const mins = Math.round(secs / 60)
  if (mins < 60) return `${mins} min ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs} hr ago`
  return `${Math.floor(hrs / 24)}d ago`
}

// "June 2025" month bucket key/label in IST
const monthLabelIST = (iso) => monthYearIST.format(asUTC(iso))

/* The backend only accepts https:// broker URLs, and this repeats that check where the
   link renders, so a legacy or hand-edited row can't put a javascript: or data: URL
   into an href. Returns the normalised URL, or null. */
export const safeBrokerUrl = (value) => {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}

// Row titles drop the instrument suffix the seed data carries ("Gold (COMEX)",
// "Nifty 50 Index"): the exchange is printed beside the name wherever it matters.
export const shortName = (name = '') =>
  name.replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+Index$/i, '') || name

// A true minus sign, and no sign at all on zero.
export const fmtSigned = (pct, digits = 2) => {
  if (pct == null) return '—'
  const sign = pct > 0 ? '+' : pct < 0 ? '−' : ''
  return `${sign}${Math.abs(pct).toFixed(digits)}%`
}

export const fmtRupees = (n) => (n == null ? '—' : `₹${whole.format(Math.round(n))}`)

// "2 Jan" from a plain YYYY-MM-DD market date. HIG Charts: never "1/2", which is
// ambiguous. Parsed as UTC so the day cannot shift with the viewer's timezone.
export const fmtMarketDate = (ymd, { year = false } = {}) =>
  ymd ? (year ? marketDayYear : marketDay).format(new Date(`${ymd}T00:00:00Z`)) : '—'

/* Chart periods in trading days. yfinance reads the backend's `days` as market
   sessions, so "1M" has to ask for ~22 of them, not 30, or the label is wrong. */
export const RANGES = [
  { id: '1M', days: 22 },
  { id: '3M', days: 66 },
  { id: '6M', days: 132 },
  { id: '1Y', days: 252 },
]

export const nextAlertPrice = (item) =>
  item?.ath_price != null && item?.next_alert_level != null
    ? item.ath_price * (1 - item.next_alert_level / 100)
    : null

/* Axis ticks on a familiar sequence (HIG Charts: 0, 5, 10, not 1, 6, 11). */
export const niceTicks = (min, max, count = 4) => {
  if (!(max > min)) return [min]
  const rough = (max - min) / count
  const power = 10 ** Math.floor(Math.log10(rough))
  const unit = [1, 2, 2.5, 5, 10].find((m) => m * power >= rough) * power
  const ticks = []
  for (let v = Math.ceil(min / unit) * unit; v <= max + unit * 1e-6; v += unit) ticks.push(Number(v.toFixed(6)))
  return ticks
}

const alertDay = (alert) => dayIST(asUTC(alert.alerted_at))

/* ── The pool ──────────────────────────────────────────────────────────────
   A dip asset is drawn as a pool with steps cut into it: the surface is the all-time
   high, each step is one alert level, and the floor is always the next alert. */

/* Water darkens with real depth, not with the size of the drawing, so a 3% dip and
   a 15% one never look alike. Levels off, because past 25% it is all deep. */
export const waterAt = (depth) =>
  `color-mix(in oklch, var(--water-deep) ${((1 - Math.exp(-depth / 10)) * 100).toFixed(1)}%, var(--water-top))`

// What reads on water of that depth: ink in the shallows, white below about 7%.
export const inkAt = (depth) => (depth < 7 ? '#06232b' : '#ffffff')

// Dip alerts for one asset since its current high, oldest first.
export const cycleAlerts = (item, alerts) =>
  (alerts ?? [])
    .filter((a) => a.ticker === item.ticker && a.alert_direction == null && (!item.ath_date || alertDay(a) >= item.ath_date))
    .sort((a, b) => (a.alerted_at < b.alerted_at ? -1 : 1))

/* Totals come from the alerts that were sent, never from level × amount: a fall
   through two levels between checks sends one alert, for one amount. The average
   weights by amount, so it is the level a buyer of every alert would sit at. */
export const alertTotals = (list) => {
  const priced = list.filter((a) => a.invest_amount > 0 && a.current_price > 0)
  const amount = priced.reduce((sum, a) => sum + a.invest_amount, 0)
  const units = priced.reduce((sum, a) => sum + a.invest_amount / a.current_price, 0)
  return { count: list.length, amount, average: units > 0 ? amount / units : null }
}

/* Alert levels from the surface down, with the live price in its true place.
   sent    an alert went out for exactly this level
   covered a deeper alert went out in the same fall, so this one never needed to
   missed  crossed, but nothing was sent (WhatsApp not connected yet)
   A missed level must never read as an alert having gone out. */
export const levelRows = (item, alerts, { ahead = 2, all = false } = {}) => {
  const { threshold_pct: step, next_alert_level: next, ath_price: high, current_price: price } = item ?? {}
  if (!step || next == null || !high) return []
  const sent = cycleAlerts(item, alerts)
  const nextIndex = Math.round(next / step)
  const lastAlerted = item.last_alerted_level || 0
  const rows = []
  for (let i = 1; i <= nextIndex + ahead; i += 1) {
    const pct = i * step
    const alert = i <= lastAlerted ? sent.findLast((a) => Math.abs(a.level_pct - pct) < 1e-6) : undefined
    let state = 'ahead'
    if (i === nextIndex) state = 'next'
    else if (alert) state = 'sent'
    else if (i <= lastAlerted) state = 'covered'
    else if (i < nextIndex) state = 'missed'
    rows.push({ kind: 'level', index: i, pct, price: high * (1 - pct / 100), state, alert })
  }
  // A long fall in small steps would bury the next alert under rows that need nothing.
  const kept = !all && rows.length > 24 ? rows.filter((r) => r.state !== 'covered') : rows
  if (price == null) return kept
  const depth = ((high - price) / high) * 100
  const at = kept.findIndex((r) => r.pct > depth)
  kept.splice(at === -1 ? kept.length : at, 0, { kind: 'now', pct: depth, price })
  return kept
}

/* Where a daily move sits between its own alert points: 0 is yesterday's close,
   ±1 is an alert, so assets with different alert sizes share one scale. */
export const moveRatio = (item) =>
  item?.daily_change_pct == null || !item.threshold_pct ? null : item.daily_change_pct / item.threshold_pct

// Whether an up or down alert already went out in this UTC day, the backend's own window.
export const movedToday = (item, alerts, now = new Date()) => {
  const today = now.toISOString().slice(0, 10)
  return (alerts ?? []).filter((a) => a.ticker === item.ticker && a.alert_direction != null && a.alerted_at.slice(0, 10) === today)
}

/* ── Alert history ─────────────────────────────────────────────────────────── */

// The last `count` months in IST, oldest first, whether or not anything happened.
export const alertMonths = (alerts, count = 12, now = new Date()) => {
  const [year, month] = dayIST(now).split('-').map(Number)
  const months = Array.from({ length: count }, (_, k) => {
    const first = new Date(Date.UTC(year, month - 1 - (count - 1 - k), 1))
    return {
      key: first.toISOString().slice(0, 7),
      label: first.toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'short' }),
      title: first.toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'long', year: 'numeric' }),
      dips: 0,
      moves: 0,
      amount: 0,
    }
  })
  const byKey = Object.fromEntries(months.map((m) => [m.key, m]))
  for (const alert of alerts) {
    const bucket = byKey[alertDay(alert).slice(0, 7)]
    if (!bucket) continue
    if (alert.alert_direction == null) {
      bucket.dips += 1
      bucket.amount += alert.invest_amount ?? 0
    } else bucket.moves += 1
  }
  return months
}

/* Months, then days. A busy day is one date with several lines under it, because
   daily moves outnumber dips many times over and would bury them. Input is newest
   first and stays so; the day boundary is India's, not UTC's. */
export const groupAlerts = (alerts) => {
  const months = []
  for (const alert of alerts) {
    const day = alertDay(alert)
    let month = months[months.length - 1]
    if (month?.key !== day.slice(0, 7)) {
      month = { key: day.slice(0, 7), title: monthLabelIST(alert.alerted_at), amount: 0, days: [] }
      months.push(month)
    }
    let bucket = month.days[month.days.length - 1]
    if (bucket?.day !== day) {
      bucket = { day, rows: [] }
      month.days.push(bucket)
    }
    bucket.rows.push(alert)
    if (alert.alert_direction == null) month.amount += alert.invest_amount ?? 0
  }
  return months
}

// ₹1L, ₹12.5L, ₹1Cr: for places too narrow for the full figure.
export const fmtLakh = (n) => {
  if (n == null) return '—'
  const trim = (v) => String(Number(v.toFixed(2)))
  if (n >= 10_000_000) return `₹${trim(n / 10_000_000)}Cr`
  if (n >= 100_000) return `₹${trim(n / 100_000)}L`
  return fmtRupees(n)
}
