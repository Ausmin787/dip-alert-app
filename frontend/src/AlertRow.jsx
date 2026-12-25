import { fmtDayIST, fmtLevel, fmtPrice, fmtRupees, fmtSigned, fmtTimeIST, isTodayIST, priceParts, shortName } from './lib.js'

/* One alert, on one line where it can be. The mark is the pool's own language: a dip
   is a step down, a move is a ball above or below the line.

   usdInr is deliberately not passed to priceParts: this is the price at the moment the
   alert fired, and converting a past dollar figure at today's rate would invent a rupee
   number that was never true. */
export default function AlertLine({ alert, name, entering = false, withDate = false }) {
  const isMove = alert.alert_direction != null
  const p = priceParts(alert.ticker, alert.current_price, null)
  const price = `${p.prefix}${fmtPrice(p.value)}${p.unit ? ` ${p.unit}` : ''}`
  const amount = isMove ? null : alert.invest_amount == null ? 'Amount not recorded' : `Buy ${fmtRupees(alert.invest_amount)}`
  const when = withDate && !isTodayIST(alert.alerted_at) ? fmtDayIST(alert.alerted_at) : fmtTimeIST(alert.alerted_at)

  return (
    <div className={`line ${isMove ? '' : 'dip'} ${entering ? 'entering' : ''}`}>
      <i className={`line-mark ${isMove ? alert.alert_direction : 'dip'}`} aria-hidden="true" />
      <span className="line-name clip">{shortName(name ?? alert.ticker)}</span>
      <b className="line-move num">{isMove ? fmtSigned(alert.drop_pct) : `−${fmtLevel(alert.level_pct ?? alert.alert_level)}%`}</b>
      <span className="line-price num clip">{amount ? `${price} · ${amount}` : price}</span>
      <span className="line-when num">{alert.whatsapp_sent ? when : 'Not sent'}</span>
    </div>
  )
}
