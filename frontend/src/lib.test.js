import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import {
  alertMonths,
  alertTotals,
  cycleAlerts,
  fmtLakh,
  fmtMarketDate,
  fmtSigned,
  groupAlerts,
  isMetal,
  levelRows,
  metalUnit,
  moveRatio,
  movedToday,
  nextAlertPrice,
  niceTicks,
  priceParts,
  safeBrokerUrl,
  severity,
  shortName,
  timeAgo,
  toIndianMetalPrice,
} from './lib.js'
import { createVelocityTracker, project, rubberband, stepSpring } from './spring.js'

assert.equal(severity(0.5).bar, '#2FE6A3')
assert.equal(severity(1.5).bar, '#F6C65B')
assert.equal(severity(4).bar, '#FF5E6C')

// timeAgo: freshness of the last successful status poll (client epoch)
const T0 = 1_700_000_000_000
assert.equal(timeAgo(null, T0), '—')
assert.equal(timeAgo(T0, T0), 'just now')
assert.equal(timeAgo(T0 - 44_000, T0), 'just now')
assert.equal(timeAgo(T0 - 60_000, T0), '1 min ago')
assert.equal(timeAgo(T0 - 5 * 60_000, T0), '5 min ago')
assert.equal(timeAgo(T0 - 90 * 60_000, T0), '1 hr ago')
assert.equal(timeAgo(T0 - 30 * 60 * 60_000, T0), '1d ago')
// Clock skew must not render a negative duration.
assert.equal(timeAgo(T0 + 10_000, T0), 'just now')

// --- Indian-context metal pricing -----------------------------------------
assert.equal(isMetal('GC=F'), true)
assert.equal(isMetal('SI=F'), true)
assert.equal(isMetal('^NDX'), false)
assert.equal(isMetal('^NSEI'), false)

// Gold quotes per 10g, silver per kg — the Indian convention, not troy ounces.
assert.equal(metalUnit('GC=F').grams, 10)
assert.equal(metalUnit('SI=F').grams, 1000)

// 1 troy oz = 31.1034768 g. Gold at $4,440.30/oz and ₹94.92/$ -> ₹/10g.
const gold = toIndianMetalPrice(4440.3, 'GC=F', 94.92)
assert.ok(Math.abs(gold - 135506.8) < 1, `gold ₹/10g was ${gold}`)
const silver = toIndianMetalPrice(66.345, 'SI=F', 94.92)
assert.ok(Math.abs(silver - 202471) < 50, `silver ₹/kg was ${silver}`)

// A missing or nonsensical rate must yield null, never NaN/0 — the UI drops the
// rupee line rather than rendering an invented number.
assert.equal(toIndianMetalPrice(4440.3, 'GC=F', null), null)
assert.equal(toIndianMetalPrice(null, 'GC=F', 94.92), null)
assert.equal(toIndianMetalPrice(4440.3, 'GC=F', 0), null)

// priceParts: one rule for every price cell in the app.
const goldParts = priceParts('GC=F', 4440.3, 94.92)
assert.equal(goldParts.prefix, '₹')
assert.equal(goldParts.unit, '/10g')
// No FX -> fall back to the native dollar quote, not a rupee guess.
assert.deepEqual(priceParts('GC=F', 4440.3, null), { prefix: '$', value: 4440.3, unit: null })
// Index levels are points: unit shown, and never a currency symbol.
assert.deepEqual(priceParts('^NDX', 29448.1, 94.92), { prefix: '', value: 29448.1, unit: 'pts' })
assert.deepEqual(priceParts('^GSPC', 6000, 94.92), { prefix: '', value: 6000, unit: 'pts' })
// Indian assets are already in rupees and gain no suffix.
assert.deepEqual(priceParts('^NSEI', 24042.3, 94.92), { prefix: '₹', value: 24042.3, unit: null })

// --- Display helpers ------------------------------------------------------
assert.equal(shortName('Gold (COMEX)'), 'Gold')
assert.equal(shortName('Nifty 50 Index'), 'Nifty 50')
assert.equal(shortName('S&P 500'), 'S&P 500')
assert.equal(fmtSigned(-3.29), '−3.29%')
assert.equal(fmtSigned(1.5), '+1.50%')
assert.equal(fmtSigned(0), '0.00%')
assert.equal(fmtSigned(null), '—')
// A market date must not shift with the viewer's timezone.
assert.match(fmtMarketDate('2026-01-02'), /^2 Jan/)

// --- Broker links: https only, whatever the database holds ----------------
assert.equal(safeBrokerUrl('https://groww.in/etfs/sbietf-nifty'), 'https://groww.in/etfs/sbietf-nifty')
for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'http://groww.in', 'https://u:p@groww.in', '', null, undefined, 'not a url']) {
  assert.equal(safeBrokerUrl(bad), null, `${bad} must not render as a link`)
}

// --- The pool: levels and what was sent at each -----------------
const CHRISTMAS = new Date('2026-12-25T06:00:00Z')
const nifty = {
  ticker: '^NSEI',
  ath_price: 1000,
  ath_date: '2026-12-01',
  threshold_pct: 1,
  next_alert_level: 5,
  last_alerted_level: 4,
  current_price: 985,
}
const dip = (day, level, price, extra = {}) => ({
  id: level, ticker: '^NSEI', alert_direction: null, level_pct: level, current_price: price, invest_amount: 100000, alerted_at: `${day}T05:00:00`, ...extra,
})
const fall = [dip('2026-12-09', 4, 958), dip('2026-12-03', 2, 979), dip('2026-12-02', 1, 989)] // Newest first, as the API sends them.
assert.ok(Math.abs(nextAlertPrice({ ath_price: 26328.55, next_alert_level: 13 }) - 22905.84) < 0.01)

// --- Levels: the live price sits where it really is -----------------------
const rows = levelRows(nifty, fall)
assert.deepEqual(rows.map((r) => (r.kind === 'now' ? 'now' : `${r.pct} ${r.state}`)), [
  '1 sent', 'now', '2 sent', '3 covered', '4 sent', '5 next', '6 ahead', '7 ahead',
])
// Levels crossed with nothing sent must not claim an alert went out.
const unsent = levelRows({ ...nifty, last_alerted_level: 0, next_alert_level: 3, current_price: 975 }, [])
assert.deepEqual(unsent.slice(0, 4).map((r) => r.state ?? r.kind), ['missed', 'missed', 'now', 'next'])
// A half-percent step keeps levels in percent, not in index.
assert.deepEqual(levelRows({ ...nifty, threshold_pct: 0.5, next_alert_level: 0.5, last_alerted_level: 0, current_price: 1000 }, []).map((r) => r.pct), [0, 0.5, 1, 1.5])
assert.deepEqual(levelRows({ threshold_pct: 1, next_alert_level: null }, []), [])
// The list folds levels a long fall went straight past. The pool draws every step.
const long = { ...nifty, threshold_pct: 0.5, last_alerted_level: 60, next_alert_level: 30.5 }
assert.ok(levelRows(long, []).length < 10)
assert.deepEqual(levelRows(long, [], { ahead: 0, all: true }).filter((r) => r.kind === 'level').map((r) => r.index), Array.from({ length: 61 }, (_, i) => i + 1))

// --- Totals come from alerts sent, not from level × amount ----------------
const totals = alertTotals(cycleAlerts(nifty, fall))
assert.equal(totals.count, 3)
assert.equal(totals.amount, 300000) // Not 400000, though level 4 has been reached.
assert.ok(totals.average < (989 + 979 + 958) / 3 && totals.average > 958) // Equal money buys more at lower prices.
assert.deepEqual(alertTotals([dip('2026-12-02', 1, 989, { invest_amount: null })]), { count: 1, amount: 0, average: null })
// An alert from before the current high belongs to an earlier fall.
assert.equal(cycleAlerts(nifty, [dip('2026-11-20', 3, 900)]).length, 0)

// --- Daily moves, on one shared scale -------------------------------------
assert.equal(moveRatio({ daily_change_pct: -3, threshold_pct: 2 }), -1.5)
assert.equal(moveRatio({ daily_change_pct: null, threshold_pct: 2 }), null)
const goldAlerts = [{ ticker: 'GC=F', alert_direction: 'up', alerted_at: '2026-12-25T01:00:00' }, { ticker: 'GC=F', alert_direction: 'down', alerted_at: '2026-12-24T23:00:00' }]
assert.deepEqual(movedToday({ ticker: 'GC=F' }, goldAlerts, CHRISTMAS).map((a) => a.alert_direction), ['up']) // The backend's window is the UTC day.

// --- Chart ticks land on a familiar sequence ------------------------------
assert.deepEqual(niceTicks(22311, 23368), [22500, 23000])
assert.deepEqual(niceTicks(0, 100), [0, 25, 50, 75, 100])
assert.deepEqual(niceTicks(5, 5), [5])

// --- Alert history: IST months, then days ---------------------------------
const log = [
  { id: 1, alerted_at: '2026-10-31T05:00:00', alert_direction: null, invest_amount: 100000 },
  { id: 2, alerted_at: '2026-10-31T04:00:00', alert_direction: 'up', invest_amount: 0 },
  { id: 3, alerted_at: '2026-10-30T20:00:00', alert_direction: null, invest_amount: 100000 }, // Already the 31st in IST.
  { id: 4, alerted_at: '2026-09-12T05:00:00', alert_direction: null, invest_amount: null },
  { id: 5, alerted_at: '2026-09-11T05:00:00', alert_direction: null, invest_amount: 50000 },
]
const grouped = groupAlerts(log)
assert.deepEqual(grouped.map((g) => [g.title, g.days.map((d) => [d.day, d.rows.length])]), [
  ['October 2026', [['2026-10-31', 3]]],
  ['September 2026', [['2026-09-12', 1], ['2026-09-11', 1]]],
])
assert.deepEqual(grouped.map((g) => g.amount), [200000, 50000]) // A daily move asks for nothing; a legacy row with no amount counts as zero.
const months = alertMonths(log, 3, new Date('2026-11-05T06:00:00Z'))
assert.deepEqual(months.map((m) => [m.key, m.dips, m.moves]), [['2026-09', 2, 0], ['2026-10', 2, 1], ['2026-11', 0, 0]])
assert.deepEqual(alertMonths([], 3, new Date('2027-01-31T06:00:00Z')).map((m) => m.key), ['2026-11', '2026-12', '2027-01'])
assert.deepEqual([100000, 1250000, 10000000, 5000].map(fmtLakh), ['₹1L', '₹12.5L', '₹1Cr', '₹5,000'])

// --- Spring physics -------------------------------------------------------
const settle = (params, velocity = 0) => {
  const s = { x: 0, v: velocity }
  let peak = 0
  for (let t = 0; t < 4; t += 1 / 240) {
    stepSpring(s, 100, params, 1 / 240)
    peak = Math.max(peak, s.x)
  }
  return { final: s.x, peak }
}
// Critically damped reaches the target and never passes it.
const critical = settle({ damping: 1, response: 0.4 })
assert.ok(Math.abs(critical.final - 100) < 0.01)
assert.ok(critical.peak <= 100.01, `damping 1 overshot to ${critical.peak}`)
// Under-damped overshoots, which is the whole reason to reach for 0.8 on a flick.
assert.ok(settle({ damping: 0.8, response: 0.4 }).peak > 100.5)
// Lower response is snappier.
const after = (response) => {
  const s = { x: 0, v: 0 }
  for (let t = 0; t < 0.2; t += 1 / 240) stepSpring(s, 100, { damping: 1, response }, 1 / 240)
  return s.x
}
assert.ok(after(0.2) > after(0.6))

// Projection and resistance use Apple's published forms.
assert.ok(Math.abs(project(1000, 0.998) - 499) < 0.01)
assert.equal(project(0), 0)
assert.ok(rubberband(100, 800) < 100 && rubberband(100, 800) > 0)
assert.ok(rubberband(-100, 800) < 0)
assert.ok(rubberband(800, 800) < 800 * 0.55) // Never reaches its asymptote.

// Velocity comes from recent samples, so an old pause doesn't dilute a flick.
const tracker = createVelocityTracker()
tracker.push(0, 0)
tracker.push(0, 500)
tracker.push(100, 550)
tracker.push(200, 600)
assert.ok(Math.abs(tracker.velocity() - 2000) < 1, `velocity was ${tracker.velocity()}`)

// --- Structural rules that are easy to regress ----------------------------
const appSource = readFileSync(new URL('./App.jsx', import.meta.url), 'utf8')
const cssSource = readFileSync(new URL('./index.css', import.meta.url), 'utf8')
const sheetSource = readFileSync(new URL('./Sheet.jsx', import.meta.url), 'utf8')

// All panels stay mounted, so tabs keep scroll position and never flash on switching.
assert.doesNotMatch(appSource, /\{tab === '\w+' && </)
assert.match(cssSource, /\.panel\s*\{[^}]*visibility:\s*hidden/s)
// Glass is the floating tab bar alone: content must not blur.
for (const selector of ['.pool', '.move', '.group', '.chart']) {
  const rule = cssSource.match(new RegExp(`${selector.replace('.', '\\.')}\\s*\\{[^}]*\\}`))
  assert.ok(rule, `${selector} rule exists`)
  assert.doesNotMatch(rule[0], /backdrop-filter/, `${selector} must stay solid`)
}
// A sheet's content must be able to hand a pull-down to the sheet itself.
assert.match(sheetSource, /passive: false/)
// The lens must stay outside the glass: a backdrop-filter makes its element a backdrop
// root, so a lens inside it couldn't see past the bar's edge.
const tabBarSource = readFileSync(new URL('./TabBar.jsx', import.meta.url), 'utf8')
assert.ok(tabBarSource.includes('<div className="tab-glass" />'), 'the lens stays outside the glass')
// Refraction maps are same-origin files: the CSP's img-src is 'self', so no data: URIs.
for (const map of ['glass-bar.png']) {
  assert.match(tabBarSource, new RegExp(`/${map}`))
  assert.ok(existsSync(new URL(`../public/${map}`, import.meta.url)), `${map} exists`)
}
// Accessibility preferences stay wired up.
assert.match(cssSource, /prefers-reduced-motion/)
assert.match(cssSource, /prefers-reduced-transparency/)
assert.match(cssSource, /prefers-contrast: more/)

console.log('frontend regression tests passed')
