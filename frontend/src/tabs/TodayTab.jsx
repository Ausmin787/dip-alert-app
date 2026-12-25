import { memo, useCallback, useMemo, useRef, useState } from 'react'
import { addAsset, updateAsset } from '../api.js'
import { useAssets } from '../useAssets.js'
import { useToast } from '../Toast.jsx'
import { useConfirm } from '../ConfirmDialog.jsx'
import { useTick } from '../hooks.js'
import { RollingText } from '../ui.jsx'
import AlertLine from '../AlertRow.jsx'
import AssetDetail from '../AssetDetail.jsx'
import AssetForm from '../AssetForm.jsx'
import ErrorCard, { Unavailable } from '../ErrorCard.jsx'
import Icon from '../Icon.jsx'
import Moves from '../Moves.jsx'
import Pool from '../Pool.jsx'
import Sheet from '../Sheet.jsx'
import {
  alertTotals,
  cycleAlerts,
  fmtDayIST,
  fmtLevel,
  fmtMarketDate,
  fmtPrice,
  fmtRupees,
  fmtSigned,
  fmtWhole,
  priceParts,
  shortName,
  timeAgo,
} from '../lib.js'

/* The figure, the pool and what the alerts add up to. Picking a step re-renders only
   this subtree, so the number above never lags the finger below it. */
function DipStage({ item, alerts, onOpen, poolRef }) {
  const [row, setRow] = useState(null) // The step under the finger, or null for the price now.
  const known = alerts != null // Until the log has loaded, zero would be a claim.
  const totals = useMemo(() => alertTotals(cycleAlerts(item, alerts)), [item, alerts])
  const { prefix } = priceParts(item.ticker, 1, null)
  const money = (n) => `${prefix}${fmtPrice(n)}`
  const name = shortName(item.display_name)

  if (!item.active || item.current_price == null || !item.ath_price) {
    return (
      <Unavailable
        icon="pool"
        title={!item.active ? `${name} is paused` : `No price for ${name} yet`}
        message={!item.active ? 'No alerts go out until it is resumed.' : 'It is tried again every minute.'}
        action={<button type="button" className="btn btn-main" onClick={onOpen}>Open {name}</button>}
      />
    )
  }

  const pct = row ? fmtLevel(row.pct) : item.drop_pct.toFixed(2)
  const did = row && { sent: `Sent ${fmtDayIST(row.alert?.alerted_at)}`, covered: 'Fell past', missed: 'Not sent' }[row.state]
  return (
    <>
      <div className="hero">
        <p className="hero-figure num">
          <RollingText text={Number(pct) > 0 ? `−${pct}%` : '0.00%'} still={row != null} />
        </p>
        <p className="hero-line num">
          <b>{money(row ? row.price : item.current_price)}</b>
          {row
            ? <span className={row.state === 'sent' ? 'hero-event' : 'hero-event quiet'}>{did}</span>
            : item.drop_pct > 0
              ? ` now, down from the high${item.ath_date ? ` of ${fmtMarketDate(item.ath_date)}` : ''}`
              : ' now, its all-time high'}
        </p>
      </div>
      <Pool ref={poolRef} item={item} alerts={alerts} prefix={prefix} label={`${name}, in steps down from its high`} onPick={setRow} onOpen={onOpen} />
      <button type="button" className="facts" onClick={onOpen} aria-label={`${name}: levels and price chart`}>
        <span>
          <span className="t-foot c-2">Alerts sent</span>
          <b className="num">{known ? totals.count : '—'}</b>
        </span>
        <span>
          <span className="t-foot c-2">Asked to buy</span>
          <b className="num">{known ? fmtRupees(totals.amount) : '—'}</b>
        </span>
        <span>
          <span className="t-foot c-2">Average level</span>
          <b className="num">{totals.average ? `${prefix}${fmtWhole(totals.average)}` : '—'}</b>
        </span>
        <Icon name="chevron" weight={2.6} />
      </button>
    </>
  )
}

/* Until CallMeBot credentials are saved the app looks alive, with live prices, but no
   alert can go out. That outranks everything else on the screen, so it comes first. */
function SetupNotice({ onSetup }) {
  return (
    <button type="button" className="notice" onClick={onSetup}>
      <Icon name="bell" filled />
      <span><b>No alerts are going out.</b> WhatsApp isn’t connected.</span>
      <Icon name="chevron" weight={3} />
    </button>
  )
}

function TodayTab({ needsSetup, regular, onOpenSettings, onOpenAlerts }) {
  const { items, selectedItem, setSelectedAsset, loading, error, lastUpdated, usdInr, alerts, refresh } = useAssets()
  const toast = useToast()
  const { confirm } = useConfirm()
  const [detailOpen, setDetailOpen] = useState(false)
  const [form, setForm] = useState(null) // null | { initial, reopenDetail }
  const formDirty = useRef(false)
  const poolRef = useRef(null)
  const onFormDirty = useCallback((dirty) => {
    formDirty.current = dirty
  }, [])
  useTick(30_000)

  const dips = items.filter((i) => i.alert_mode === 'dip')
  const moves = items.filter((i) => i.alert_mode !== 'dip')
  // The pool holds the last dip asset looked at, and stays put while a daily move is open.
  const [stageTicker, setStageTicker] = useState(null)
  const stage = dips.find((i) => i.ticker === stageTicker)
    ?? dips.find((i) => i.ticker === selectedItem?.ticker)
    ?? dips.find((i) => i.active)
    ?? dips[0]
  const names = useMemo(() => Object.fromEntries(items.map((i) => [i.ticker, i.display_name])), [items])

  const openAsset = (item) => {
    setSelectedAsset(item.ticker)
    if (item.alert_mode === 'dip') setStageTicker(item.ticker)
    if (!regular) setDetailOpen(true)
  }

  /* One sheet at a time. Editing closes the detail sheet, and closing the form brings
     it back, so people return to where they were. */
  const openEdit = () => {
    setDetailOpen(false)
    setForm({ initial: selectedItem, reopenDetail: !regular })
  }
  const openAdd = () => {
    setDetailOpen(false)
    setForm({ initial: null, reopenDetail: false })
  }
  const closeForm = () => {
    if (form?.reopenDetail) setDetailOpen(true)
    setForm(null)
    formDirty.current = false
  }

  // Every way out of the form that isn't saving: Cancel, swipe, Esc, tap outside.
  const requestCloseForm = async () => {
    if (formDirty.current) {
      const discard = await confirm({
        title: 'Discard your changes?',
        confirmLabel: 'Discard',
      })
      if (!discard) return
    }
    closeForm()
  }

  const saveForm = async (values) => {
    const isNew = !form?.initial
    if (isNew) await addAsset(values)
    else await updateAsset(form.initial.id, values)
    await refresh()
    if (isNew) {
      setSelectedAsset(values.ticker)
      if (values.alert_mode === 'dip') setStageTicker(values.ticker)
    }
    toast.ok(isNew ? `${shortName(values.display_name)} added` : `${shortName(values.display_name)} saved`)
    closeForm()
  }

  const latest = (alerts ?? []).slice(0, 3)
  const head = (
    <header className="today-head">
      {dips.length > 1 ? (
        <div className="chips" role="group" aria-label="Dip assets">
          {dips.map((d) => (
            <button
              key={d.id}
              type="button"
              className="chip"
              aria-pressed={d.ticker === stage.ticker}
              onClick={() => {
                setStageTicker(d.ticker)
                if (regular) setSelectedAsset(d.ticker)
              }}
            >
              {shortName(d.display_name)} <span className="num">{d.drop_pct == null ? '' : fmtSigned(-d.drop_pct, 1)}</span>
            </button>
          ))}
        </div>
      ) : (
        <h1 className="t-title2">{stage ? shortName(stage.display_name) : 'Today'}</h1>
      )}
      <button type="button" className="gbtn quiet" aria-label="Add an asset" onClick={openAdd}>
        <Icon name="plus" weight={2.6} />
      </button>
    </header>
  )

  const updated = (
    <p className="updated t-foot c-2">{lastUpdated ? `Prices updated ${timeAgo(lastUpdated)}` : ' '}</p>
  )

  const tiles = moves.length > 0 && (
    <Moves items={moves} usdInr={usdInr} selected={regular ? selectedItem?.ticker : null} onOpen={openAsset} />
  )

  let content
  if (loading) {
    content = (
      <div className="home-main" aria-busy="true">
        <header className="today-head"><h1 className="t-title2">&nbsp;</h1></header>
        <div className="hero"><p className="hero-figure">&nbsp;</p><p className="hero-line">&nbsp;</p></div>
        <div className="pool pool-wait" />
        <span className="sr-only">Loading prices</span>
      </div>
    )
  } else if (error && items.length === 0) {
    content = <div className="home-main"><ErrorCard title="No prices" message={error} onRetry={refresh} /></div>
  } else if (items.length === 0) {
    content = (
      <div className="home-main">
        {head}
        <Unavailable
          icon="pool"
          title="Nothing to watch yet"
          message="Nifty 50, gold, or any Yahoo Finance symbol."
          action={<button type="button" className="btn btn-main" onClick={openAdd}>Add an asset</button>}
        />
      </div>
    )
  } else {
    content = (
      <>
        <div className="home-main">
          {needsSetup && <SetupNotice onSetup={onOpenSettings} />}
          {error && <p className="stale t-sub" role="status">{error} Showing prices from {timeAgo(lastUpdated)}.</p>}
          {head}
          {stage ? (
            <DipStage key={stage.ticker} item={stage} alerts={alerts} onOpen={() => openAsset(stage)} poolRef={poolRef} />
          ) : (
            <div className="solo">{tiles}</div>
          )}
        </div>
        <div className="home-side" data-scroller={regular ? '' : undefined}>
          {stage && tiles}
          {regular && selectedItem && (
            <AssetDetail
              key={selectedItem.ticker}
              item={selectedItem}
              usdInr={usdInr}
              inline
              onEdit={openEdit}
              onShowLevel={selectedItem.ticker === stage?.ticker ? (index) => (index ? poolRef.current?.show(index) : poolRef.current?.clear()) : null}
            />
          )}
          {!regular && latest.length > 0 && (
            <section aria-labelledby="latest-title">
              <div className="block-head">
                <h2 className="t-title3" id="latest-title">Latest alerts</h2>
                <button type="button" className="link" onClick={onOpenAlerts}>All</button>
              </div>
              <div className="lines">
                {latest.map((a) => <AlertLine key={a.id} alert={a} name={names[a.ticker]} withDate />)}
              </div>
            </section>
          )}
          {updated}
        </div>
      </>
    )
  }

  return (
    <>
      <div className="home screen" data-scroller={regular ? undefined : ''} data-stage={stage ? 'true' : 'false'}>
        {content}
      </div>

      {!regular && (
        <Sheet open={detailOpen && Boolean(selectedItem)} onClose={() => setDetailOpen(false)} label={selectedItem ? shortName(selectedItem.display_name) : 'Asset'}>
          {selectedItem && (
            <AssetDetail item={selectedItem} usdInr={usdInr} onClose={() => setDetailOpen(false)} onEdit={openEdit} />
          )}
        </Sheet>
      )}

      <Sheet open={Boolean(form)} onClose={requestCloseForm} label={form?.initial ? 'Edit alert' : 'Add an asset'} variant="form">
        {form && (
          <AssetForm
            key={form.initial?.id ?? 'new'}
            initial={form.initial}
            taken={items.map((i) => i.ticker)}
            onClose={requestCloseForm}
            onSave={saveForm}
            onDirtyChange={onFormDirty}
          />
        )}
      </Sheet>
    </>
  )
}

// Coming forward changes nothing in it, so a tab switch must not re-render the pool.
export default memo(TodayTab)
