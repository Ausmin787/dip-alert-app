import Icon from './Icon.jsx'
import { fmtLevel, fmtPrice, fmtSigned, fmtWhole, moveRatio, priceParts, shortName, unitWords } from './lib.js'

/* One small widget per daily-move asset: name, move, price. The bar starts at the last
   close in the middle and fills towards the side the price has gone; a full side is an
   alert. When that happens the whole tile turns coral, so it is seen before it is read. */
export default function Moves({ items, usdInr, selected = null, onOpen }) {
  const sizes = new Set(items.map((i) => i.threshold_pct))
  const shared = sizes.size === 1 ? `±${fmtLevel(items[0].threshold_pct)}%` : null

  return (
    <section aria-labelledby="moves-title">
      <div className="block-head">
        <h2 className="t-title3" id="moves-title">Since last close</h2>
        {shared && <span className="t-sub c-2 num">Alerts at {shared}</span>}
      </div>
      <div className="moves">
        {items.map((item) => {
          const ratio = item.active ? moveRatio(item) : null
          const past = ratio != null && Math.abs(ratio) >= 1
          const p = priceParts(item.ticker, item.current_price, usdInr)
          const price = p.value == null ? '—' : `${p.prefix}${p.value >= 10_000 ? fmtWhole(p.value) : fmtPrice(p.value)}`
          const unit = unitWords(p.unit)
          const name = shortName(item.display_name)
          return (
            <button
              key={item.id}
              type="button"
              className="move"
              data-past={past}
              data-off={ratio == null}
              aria-current={item.ticker === selected ? 'true' : undefined}
              aria-label={`${name}, ${item.active ? `${fmtSigned(item.daily_change_pct)} since last close${past ? ', past its alert' : ''}` : 'paused'}, ${price}${unit ? ` ${unit}` : ''}. Alert at plus or minus ${fmtLevel(item.threshold_pct)} percent.`}
              onClick={() => onOpen(item)}
            >
              <span className="move-name">
                <span className="clip">{name}</span>
                {past && <Icon name="bell" filled />}
                {!past && !shared && <span className="c-2 num">±{fmtLevel(item.threshold_pct)}%</span>}
              </span>
              <b className="move-figure num">{ratio == null ? (item.active ? 'No price' : 'Paused') : fmtSigned(item.daily_change_pct)}</b>
              <span className="move-price num clip">{price}{unit ? ` ${unit}` : ''}</span>
              <span className="move-bar"><i style={{ transform: `scaleX(${Math.max(-1, Math.min(1, ratio ?? 0)).toFixed(3)})` }} /></span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
