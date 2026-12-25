import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useAssets } from '../useAssets.js'
import { Screen, Segmented } from '../ui.jsx'
import AlertLine from '../AlertRow.jsx'
import ErrorCard, { Unavailable } from '../ErrorCard.jsx'
import { ListSkeleton } from '../Skeleton.jsx'
import { alertMonths, fmtLakh, fmtRupees, groupAlerts } from '../lib.js'

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'dip', label: 'Dips' },
  { id: 'move', label: 'Daily moves' },
]
const EMPTY = { all: 'No alerts yet', dip: 'No dip alerts yet', move: 'No daily moves yet' }
const FIRST_MONTHS = 3

const dayNumber = (day) => Number(day.slice(8))
const weekday = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short' })

/* A year in the pool's own terms: daily moves stand above the line, dip alerts hang
   below it, one block each. Two scales, because one busy year of silver is two hundred
   moves and the eight dips are the ones that asked for money. */
function Year({ alerts, filter, onPick }) {
  const months = useMemo(() => alertMonths(alerts), [alerts])
  const mostMoves = Math.max(1, ...months.map((m) => m.moves))
  const mostDips = Math.max(4, ...months.map((m) => m.dips))
  const dips = months.reduce((sum, m) => sum + m.dips, 0)
  const moves = months.reduce((sum, m) => sum + m.moves, 0)
  const amount = months.reduce((sum, m) => sum + m.amount, 0)

  return (
    <section className="year" aria-label="Last 12 months">
      <div className="year-sum">
        {filter === 'move' ? (
          <>
            <b className="year-figure num">{moves}</b>
            <span className="t-sub">{moves === 1 ? 'daily move' : 'daily moves'} in 12 months</span>
          </>
        ) : (
          <>
            <b className="year-figure num">{fmtRupees(amount)}</b>
            <span className="t-sub">across {dips} dip {dips === 1 ? 'alert' : 'alerts'} in 12 months</span>
          </>
        )}
      </div>
      <div className="year-plot" data-filter={filter}>
        {months.map((m) => {
          const total = (filter !== 'move' ? m.dips : 0) + (filter !== 'dip' ? m.moves : 0)
          return (
            <button
              key={m.key}
              type="button"
              className="year-month"
              disabled={total === 0}
              aria-label={`${m.title}: ${m.dips} dip ${m.dips === 1 ? 'alert' : 'alerts'}${m.amount ? `, ${fmtRupees(m.amount)}` : ''}, ${m.moves} daily ${m.moves === 1 ? 'move' : 'moves'}`}
              onClick={() => onPick(m.key)}
            >
              <span className="year-air">
                {filter !== 'dip' && m.moves > 0 && <i style={{ height: `${(m.moves / mostMoves) * 100}%` }} />}
              </span>
              <span className="year-water" style={/** @type {import('react').CSSProperties} */ ({ '--slots': mostDips })}>
                {filter !== 'move' && Array.from({ length: m.dips }, (_, i) => <i key={i} />)}
              </span>
              <span className="year-label">{m.label.slice(0, 3)}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

function AlertsTab() {
  const { items, alerts, alertsError, refresh } = useAssets()
  const [filter, setFilter] = useState('all')
  const [monthsShown, setMonthsShown] = useState(FIRST_MONTHS)
  const listRef = useRef(null)
  const goTo = useRef(null)

  const names = useMemo(() => Object.fromEntries(items.map((i) => [i.ticker, i.display_name])), [items])
  const groups = useMemo(() => groupAlerts((alerts ?? []).filter((a) => (
    filter === 'all' || (filter === 'dip') === (a.alert_direction == null)
  ))), [alerts, filter])

  /* A new arrival while the tab is open settles in from above. Only then: this must
     not run on load or on the 60-second poll when nothing changed. */
  const topId = alerts?.[0]?.id
  const prevTopId = useRef(topId)
  const [enteringId, setEnteringId] = useState(null)
  useEffect(() => {
    if (prevTopId.current != null && topId != null && topId !== prevTopId.current) setEnteringId(topId)
    prevTopId.current = topId
  }, [topId])

  const reveal = (key) => listRef.current?.querySelector(`[data-month="${key}"]`)?.scrollIntoView({ block: 'start' })
  const pick = (key) => {
    const at = groups.findIndex((g) => g.key === key)
    if (at < 0) return
    if (at < monthsShown) reveal(key)
    else {
      goTo.current = key
      setMonthsShown(at + 1)
    }
  }
  useEffect(() => {
    if (!goTo.current) return
    reveal(goTo.current)
    goTo.current = null
  }, [monthsShown])

  let content
  if (alertsError && alerts === null) {
    content = <ErrorCard title="No alert history" message={alertsError} onRetry={refresh} />
  } else if (alerts === null) {
    content = <ListSkeleton label="Loading alerts" />
  } else if (alerts.length === 0) {
    content = <Unavailable icon="bell" title={EMPTY.all} message="Each one is kept here after it goes out on WhatsApp." />
  } else {
    content = (
      <>
        <Segmented label="Filter alerts" options={FILTERS} value={filter} onChange={setFilter} />
        <Year alerts={alerts} filter={filter} onPick={pick} />
        {groups.length === 0 && <Unavailable icon="bell" title={EMPTY[filter]} message={null} />}
        <div ref={listRef}>
          {groups.slice(0, monthsShown).map((month) => (
            <section key={month.key} data-month={month.key} className="month" aria-label={month.title}>
              <div className="block-head">
                <h2 className="t-title3">{month.title}</h2>
                {month.amount > 0 && <span className="t-sub c-2 num">{fmtLakh(month.amount)}</span>}
              </div>
              {month.days.map((day) => (
                <div key={day.day} className="day">
                  <div className="day-date">
                    <b className="num">{dayNumber(day.day)}</b>
                    <span>{weekday(day.day)}</span>
                  </div>
                  <div className="lines">
                    {day.rows.map((a) => <AlertLine key={a.id} alert={a} name={names[a.ticker]} entering={a.id === enteringId} />)}
                  </div>
                </div>
              ))}
            </section>
          ))}
        </div>
        {groups.length > monthsShown && (
          <button type="button" className="btn btn-soft btn-block" onClick={() => setMonthsShown((n) => n + FIRST_MONTHS)}>
            Earlier
          </button>
        )}
      </>
    )
  }

  return <Screen title="Alerts">{content}</Screen>
}

// Coming forward changes nothing in it, so a tab switch must not re-render the log.
export default memo(AlertsTab)
