import { fmtDayIST, fmtLevel, fmtPrice, fmtRupees, fmtSigned, levelRows, priceParts, waterAt } from './lib.js'

const quoteOf = (item) => {
  const p = priceParts(item.ticker, 1, null)
  return (n) => (n == null ? '—' : `${p.prefix}${fmtPrice(n)}`)
}

function Now({ children }) {
  return (
    <li className="level now">
      <span className="level-mark" aria-hidden="true" />
      <b className="level-pct">Now</b>
      {children}
    </li>
  )
}

/* Every alert level from the surface down, with the live price where it really is.
   A level that has done its job says when; one still to come says what it will ask for.
   Beside the pool, pointing at a level lights its step. */
export function DipLevels({ item, alerts, onShow = null }) {
  const money = quoteOf(item)
  const rows = levelRows(item, alerts)
  if (rows.length === 0) return null
  const spent = item.last_alerted_level > 0 && item.drop_pct < item.last_alerted_level * item.threshold_pct

  return (
    <section aria-labelledby="levels-title">
      <div className="block-head">
        <h2 className="t-title3" id="levels-title">Levels</h2>
        <span className="t-sub c-2 num">Every {fmtLevel(item.threshold_pct)}%</span>
      </div>
      <ol className="levels">
        {rows.map((row) => {
          if (row.kind === 'now') {
            return (
              <Now key="now">
                <span className="level-price num">{money(row.price)}</span>
                <span className="level-note num">{fmtSigned(-row.pct)}</span>
              </Now>
            )
          }
          const note = {
            sent: row.alert && `Sent ${fmtDayIST(row.alert.alerted_at)}`,
            covered: 'Fell past',
            missed: 'Not sent',
            next: item.active ? `Next · ${fmtRupees(item.invest_amount)}` : 'Paused',
            ahead: fmtRupees(item.invest_amount),
          }[row.state]
          const water = row.state === 'ahead' ? undefined : /** @type {import('react').CSSProperties} */ ({ '--w': waterAt(row.pct - item.threshold_pct) })
          const body = (
            <>
              <span className="level-mark" style={water} aria-hidden="true" />
              <b className="level-pct num">−{fmtLevel(row.pct)}%</b>
              <span className="level-price num">{money(row.price)}</span>
              <span className="level-note num">{note}</span>
            </>
          )
          return onShow && row.index * item.threshold_pct < item.next_alert_level ? (
            <li key={row.index} data-state={row.state}>
              <button
                type="button"
                className="level"
                data-state={row.state}
                aria-label={`−${fmtLevel(row.pct)}%, ${note}. Show in the pool`}
                onPointerEnter={() => onShow(row.index)}
                onPointerLeave={() => onShow(null)}
                onFocus={() => onShow(row.index)}
                onBlur={() => onShow(null)}
              >
                {body}
              </button>
            </li>
          ) : (
            <li key={row.index} className="level" data-state={row.state}>{body}</li>
          )
        })}
      </ol>
      {spent && (
        <p className="block-foot">
          Levels down to −{fmtLevel(item.last_alerted_level * item.threshold_pct)}% have been used in this fall. They start again once the price is within 0.5% of the high.
        </p>
      )}
    </section>
  )
}

/* A daily move has two alert prices, one each side of the last close. The backend
   sends that close, so both are exact; an older backend doesn't, and gets none. */
export function MoveLevels({ item, sentToday }) {
  const money = quoteOf(item)
  const close = item.prev_close
  const step = item.threshold_pct
  const price = item.current_price
  const sent = (direction) => sentToday.some((a) => a.alert_direction === direction)
  const level = (sign) => ({
    key: sign > 0 ? 'up' : 'down',
    value: close * (1 + (sign * step) / 100),
    label: `${sign > 0 ? '+' : '−'}${fmtLevel(step)}%`,
    note: sent(sign > 0 ? 'up' : 'down') ? 'Sent today' : item.active ? 'Alert' : 'Paused',
    state: sent(sign > 0 ? 'up' : 'down') ? 'sent' : 'next',
  })
  if (close == null || price == null) return null
  const rows = [
    level(1),
    { key: 'close', value: close, label: '0%', note: 'Last close', state: 'ahead' },
    level(-1),
    { key: 'now', value: price, label: 'Now', note: fmtSigned(item.daily_change_pct), now: true },
  ].sort((a, b) => b.value - a.value)

  return (
    <section aria-labelledby="levels-title">
      <div className="block-head">
        <h2 className="t-title3" id="levels-title">Levels</h2>
        <span className="t-sub c-2">Once a day each way</span>
      </div>
      <ol className="levels">
        {rows.map((row) => (row.now ? (
          <Now key={row.key}>
            <span className="level-price num">{money(row.value)}</span>
            <span className="level-note num">{row.note}</span>
          </Now>
        ) : (
          <li key={row.key} className="level" data-state={row.state}>
            <span className="level-mark" aria-hidden="true" />
            <b className="level-pct num">{row.label}</b>
            <span className="level-price num">{money(row.value)}</span>
            <span className="level-note num">{row.note}</span>
          </li>
        )))}
      </ol>
    </section>
  )
}
