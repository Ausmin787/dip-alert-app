import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { deleteAsset, updateAsset } from './api.js'
import { useAssets } from './useAssets.js'
import { useToast } from './Toast.jsx'
import { useConfirm } from './ConfirmDialog.jsx'
import { useScrollState } from './hooks.js'
import { RollingText } from './ui.jsx'
import Icon from './Icon.jsx'
import Menu from './Menu.jsx'
import PriceChart from './PriceChart.jsx'
import AlertLine from './AlertRow.jsx'
import { DipLevels, MoveLevels } from './AlertInstrument.jsx'
import {
  RANGES,
  fmtLevel,
  fmtMarketDate,
  fmtPrice,
  fmtSigned,
  isMetal,
  movedToday,
  nextAlertPrice,
  priceParts,
  safeBrokerUrl,
  shortName,
  tickerMeta,
  unitWords,
} from './lib.js'

const apiError = (err, fallback) => err.response?.data?.detail ?? fallback

const brokerName = (url) => {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').split('.')[0]
    return host.charAt(0).toUpperCase() + host.slice(1)
  } catch {
    return 'Broker'
  }
}

/* Price readout and chart live together: scrubbing re-renders only this subtree, so
   the number under the finger never waits on the rest of the screen. */
function ChartSection({ item, usdInr }) {
  const { historyFor, ensureHistory } = useAssets()
  const [rangeId, setRangeId] = useState('1M')
  const [scrub, setScrub] = useState(null)
  const days = RANGES.find((r) => r.id === rangeId).days

  useEffect(() => {
    ensureHistory(item.ticker, days)
    const interval = setInterval(() => ensureHistory(item.ticker, days), 5 * 60_000)
    return () => clearInterval(interval)
  }, [item.ticker, days, ensureHistory])

  const loaded = historyFor(item.ticker, days)
  // Hold the last line on screen while the next one loads, so it can morph across.
  const [shown, setShown] = useState(null)
  if (loaded && loaded !== shown) setShown(loaded)
  const history = loaded ?? shown

  const isDip = item.alert_mode === 'dip'
  const rules = useMemo(() => {
    if (!isDip) return []
    const next = nextAlertPrice(item)
    return [
      ...(item.ath_price != null ? [{ id: 'high', value: item.ath_price, label: 'High', kind: 'high' }] : []),
      ...(next != null ? [{ id: 'next', value: next, label: `−${fmtLevel(item.next_alert_level)}%`, kind: 'level' }] : []),
    ]
  }, [isDip, item])

  const first = history?.[0]?.close
  const last = history?.[history.length - 1]?.close

  // Past closes stay in the quote currency: converting them at today's rate would
  // invent a rupee figure that was never true.
  const quote = priceParts(item.ticker, 1, null)
  const metal = isMetal(item.ticker)
  const fmtQuote = useCallback(
    (v) => `${quote.prefix}${fmtPrice(v)}${metal ? '/oz' : quote.unit ? ` ${quote.unit}` : ''}`,
    [quote.prefix, quote.unit, metal],
  )

  const live = priceParts(item.ticker, item.current_price, usdInr)
  const change = isDip ? (item.drop_pct != null ? -item.drop_pct : null) : item.daily_change_pct

  const summary = history?.length >= 2
    ? `Closed at ${fmtQuote(first)} on ${fmtMarketDate(history[0].date)} and ${fmtQuote(last)} on ${fmtMarketDate(history[history.length - 1].date)}`
    : 'No price history available'

  const scrubChange = scrub && first ? ((scrub.close - first) / first) * 100 : null

  return (
    <>
      <div className="d-price" aria-live="off">
        {scrub ? (
          <>
            <div className="d-price-row">
              <span className="d-hero num">{fmtQuote(scrub.close)}</span>
              <span className="d-change num">{fmtSigned(scrubChange)}</span>
            </div>
            <p className="t-sub c-2 num">
              {fmtMarketDate(scrub.date, { year: true })}, against {fmtMarketDate(history[0].date)}
            </p>
          </>
        ) : (
          <>
            <div className="d-price-row">
              <RollingText text={`${live.prefix}${fmtPrice(live.value)}`} className="d-hero num" />
              {live.unit && <span className="t-sub c-2">{unitWords(live.unit)}</span>}
              {change != null && (
                <span className="d-change num">{fmtSigned(change)}</span>
              )}
            </div>
            <p className="t-sub c-2 num">
              {isDip
                ? item.ath_price != null
                  ? `Below the ${quote.prefix}${fmtPrice(item.ath_price)} high${item.ath_date ? ` of ${fmtMarketDate(item.ath_date)}` : ''}`
                  : 'All-time high still loading'
                : 'Since the last close'}
            </p>
          </>
        )}
      </div>

      {/* Indian-context metal pricing. Never let this read as the jeweller or MCX
          rate: Indian physical metal adds ~6% import duty and 3% GST on top. */}
      {metal && live.prefix === '₹' && usdInr != null && (
        <p className="d-fx num">
          ${fmtPrice(item.current_price)}/oz at ₹{usdInr.toFixed(2)} to the dollar. International equivalent, excludes duty and GST.
        </p>
      )}

      <div className="ranges" role="group" aria-label="Chart period">
        {RANGES.map((r) => (
          <button
            key={r.id}
            type="button"
            className="rng"
            aria-pressed={r.id === rangeId}
            onClick={() => {
              setScrub(null)
              setRangeId(r.id)
            }}
          >
            {r.id}
          </button>
        ))}
      </div>

      <PriceChart
        history={history}
        rules={rules}
        loading={!loaded}
        label={`${shortName(item.display_name)} closing price, ${rangeId}`}
        summary={summary}
        formatValue={fmtQuote}
        onScrub={setScrub}
      />
    </>
  )
}

/* Everything about one asset: the phone's sheet and the wide screen's side column. */
export default function AssetDetail({ item, usdInr, onClose = null, onEdit, inline = false, onShowLevel = null }) {
  const { refresh, alerts } = useAssets()
  const toast = useToast()
  const { confirm } = useConfirm()
  const barRef = useRef(null)
  const titleRef = useRef(null)
  const scroll = useScrollState(barRef, titleRef)

  const name = shortName(item.display_name)
  const { exchange, type } = tickerMeta(item.ticker)
  const isDip = item.alert_mode === 'dip'

  const togglePause = async () => {
    try {
      await updateAsset(item.id, { ...item, active: !item.active })
      await refresh()
      toast.ok(item.active ? `${name} paused` : `${name} resumed`)
    } catch (err) {
      toast.err(apiError(err, 'Couldn’t update this asset.'))
    }
  }

  const remove = async () => {
    const ok = await confirm({
      title: `Stop tracking ${name}?`,
      body: 'Its alert history is kept.',
      confirmLabel: 'Stop tracking',
    })
    if (!ok) return
    try {
      await deleteAsset(item.id)
      onClose?.()
      await refresh()
      toast.ok(`Stopped tracking ${name}`)
    } catch (err) {
      toast.err(apiError(err, 'Couldn’t remove this asset.'))
    }
  }

  const brokerHref = safeBrokerUrl(item.broker_url)
  const menu = [
    { label: 'Edit alert', icon: 'pencil', onSelect: onEdit },
    { label: item.active ? 'Pause' : 'Resume', icon: item.active ? 'pause' : 'play', onSelect: togglePause },
    { separator: true },
    { label: 'Stop tracking', icon: 'trash', danger: true, onSelect: remove },
  ]

  const recent = (alerts ?? []).filter((a) => a.ticker === item.ticker).slice(0, 5)
  const title = (
    <div className="d-title">
      <h2 className="t-title2" ref={titleRef}>{name}</h2>
      <span className="t-sub c-2">{item.active ? `${exchange} ${type}` : 'Paused'}</span>
    </div>
  )
  const actions = <Menu label={`More for ${name}`} items={menu} />

  return (
    <>
      {inline ? (
        <div className="detail-head">{title}{actions}</div>
      ) : (
        <div className="detail-toolbar" ref={barRef} data-scroll={scroll}>
          <div className="scroll-edge" aria-hidden="true" />
          <div className="nav-inline-title t-head clip" aria-hidden="true">{name}</div>
          <button type="button" className="gbtn quiet" aria-label="Close" onClick={onClose}>
            <Icon name="x" weight={2.6} />
          </button>
          {actions}
        </div>
      )}

      <div className="detail">
        {!inline && title}
        {/* A dip asset's history is already in the pool, so its levels come first. */}
        {isDip && <DipLevels item={item} alerts={alerts} onShow={onShowLevel} />}
        {brokerHref && (
          <a className="btn btn-soft btn-block" href={brokerHref} target="_blank" rel="noopener noreferrer">
            Open in {brokerName(brokerHref)}
            <Icon name="link" weight={2.6} />
          </a>
        )}
        <ChartSection item={item} usdInr={usdInr} />
        {!isDip && <MoveLevels item={item} sentToday={movedToday(item, alerts)} />}
        {!isDip && recent.length > 0 && (
          <section aria-labelledby="recent-title">
            <div className="block-head"><h2 className="t-title3" id="recent-title">Latest</h2></div>
            <div className="lines">
              {recent.map((a) => <AlertLine key={a.id} alert={a} name={item.display_name} withDate />)}
            </div>
          </section>
        )}
      </div>
    </>
  )
}
