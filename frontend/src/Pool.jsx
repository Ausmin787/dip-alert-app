import { useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createSpring, prefersReducedMotion } from './spring.js'
import { fmtLevel, fmtPrice, fmtWhole, inkAt, levelRows, nextAlertPrice, waterAt } from './lib.js'

const LIP = 7 // The deck stands this far above the water.
const GROUND = 66 // Ground under the floor, for the next alert's label.
const MAX_RISE = 96 // One step, at most: a 1% dip must look shallow, not fill the screen.
const MAX_STEPS = 32 // Beyond this, steps are drawn in groups.
const DIVE_LIMIT = 2600 // ms. On a slow or hidden page the facts must not wait for the show.
const SCRUB_LOCK = 6 // px before a touch is judged a slide or a scroll.

const pts = (list) => list.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')
const shape = (list) => `M${pts(list)}Z`

/* The pool as a solid. The front is a clean cut, drawn flat and to scale, so depth can
   be read straight off it; everything else recedes from that cut along one vector. */
function layout(count, step, width, height) {
  const dx = Math.max(46, Math.min(128, width * 0.135))
  const dy = Math.max(38, Math.min(84, height * 0.12))
  const surface = 40 + dy + LIP // Headroom for the high's label, on the far deck.
  const every = Math.ceil(count / MAX_STEPS)
  const steps = Math.ceil(count / every)
  const rise = Math.min(MAX_RISE, (height - surface - GROUND) / steps)
  const k = rise / (every * step) // px per percent.
  const edge = Math.max(16, width * 0.035) // Deck to the left of the first step.
  const tread = steps > 1 ? Math.min(MAX_RISE, (width * 0.5 - edge) / (steps - 1)) : 0
  const x = (i) => edge + (i - 1) * tread // Front left corner of step i, from 1.
  const y = (depth) => surface + depth * k
  const deep = (i) => y(Math.min(count, i * every) * step)
  const back = ([px, py]) => [px + dx, py - dy]

  const treads = []
  const front = [[edge, surface - LIP]]
  for (let i = 1; i <= steps; i += 1) {
    const top = i === 1 ? surface - LIP : deep(i - 1)
    const left = x(i)
    const right = i === steps ? width + dx : x(i + 1)
    treads.push({
      index: Math.min(count, i * every),
      left,
      right,
      y: deep(i),
      depth: Math.min(count, i * every) * step,
      riser: shape([[left, top], back([left, top]), back([left, deep(i)]), [left, deep(i)]]),
      face: shape([[left, deep(i)], [right, deep(i)], back([right, deep(i)]), back([left, deep(i)])]),
    })
    front.push([left, deep(i)], [right, deep(i)])
  }
  const floor = treads[steps - 1]
  const far = front.map(back)
  const clear = floor.left + dx / 2 // Where the last step ends, on the ball's plane.
  return {
    width, height, dx, dy, surface, every, steps, tread, edge, k, y, treads, floor,
    ground: shape([[0, surface - LIP], ...front, [width + dx, height], [0, height]]),
    shell: `M${pts(front)}`,
    wall: shape([...far, [width + dx, surface - LIP - dy]]),
    body: shape([[edge, surface], ...front.slice(1), [width + dx, surface]]),
    top: shape([[edge, surface], [width + dx, surface], [width + 2 * dx, surface - dy], [edge + dx, surface - dy]]),
    deck: shape([[0, surface - LIP], [edge, surface - LIP], back([edge, surface - LIP]), [width, surface - LIP - dy], [width, surface - LIP - dy - 10], [edge + dx - 14, surface - LIP - dy - 10], [0, surface - LIP - 2]]),
    // The ball hangs halfway back, so everything it touches is on that plane.
    ball: {
      x: clear + Math.max(Math.min(36, width * 0.08), (width - clear) * 0.26),
      lift: dy / 2,
      size: Math.max(28, Math.min(46, width * 0.087, height * 0.088)),
    },
  }
}

// Which steps are lit: every one the ball has reached so far, or all of them.
const light = (group, reached = Infinity) => {
  for (const edge of group?.children ?? []) edge.style.opacity = Number(edge.dataset.depth) <= reached + 0.05 ? 1 : 0
}

const noteFor = (row) => ({ sent: 'Alert sent', covered: 'Fell past', missed: 'Not sent', next: 'Next alert' })[row.state]

/* The app's instrument. The water's surface is the all-time high. Every step down is one
   alert, coral on its edge once it has gone out. The ball is the price, hanging at its
   true depth, and the floor under it is the next alert. Slide along the steps to read one. */
export default function Pool({ item, alerts, prefix, label, onPick, onOpen = null, ref = null }) {
  const id = useId()
  const wrapRef = useRef(null)
  const ballRef = useRef(null)
  const cordRef = useRef(null)
  const dropRef = useRef(null)
  const shadowRef = useRef(null)
  const edgesRef = useRef(null)
  const depth = useRef(null) // Spring on the ball's depth, in percent.
  const dive = useRef(null) // Deepest step passed so far, while the first dive is running.
  const limit = useRef(0)
  const gesture = useRef(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [picked, setPicked] = useState(null)

  useLayoutEffect(() => {
    const el = wrapRef.current
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const step = item.threshold_pct
  const count = Math.max(1, Math.round(item.next_alert_level / step))
  const now = Math.max(0, item.drop_pct)
  const geo = useMemo(() => (size.width > 0 && size.height > 0 ? layout(count, step, size.width, size.height) : null), [count, step, size])
  const rows = useMemo(() => levelRows(item, alerts, { ahead: 0, all: true }).filter((r) => r.kind === 'level'), [item, alerts])
  const deepest = Math.min(count - 1, item.last_alerted_level || 0) * step

  const paint = useCallback(() => {
    if (!geo || !ballRef.current) return
    const d = depth.current?.value ?? now
    const y = geo.y(d) - geo.ball.lift
    const top = geo.surface - geo.ball.lift
    const bottom = geo.floor.y - geo.ball.lift
    const r = geo.ball.size / 2
    ballRef.current.style.transform = `translate3d(${geo.ball.x}px, ${y.toFixed(2)}px, 0)`
    cordRef.current.style.transform = `translate3d(${geo.ball.x}px, ${top}px, 0) scaleY(${Math.max(0, y - top - r).toFixed(2)})`
    dropRef.current.style.transform = `translate3d(${geo.ball.x}px, ${(y + r + 4).toFixed(2)}px, 0)`
    dropRef.current.style.height = `${Math.max(0, bottom - y - r - 8).toFixed(1)}px`
    // A shadow tightens and darkens as the thing above it comes down.
    const near = 1 - Math.min(1, (bottom - y) / Math.max(1, bottom - top))
    shadowRef.current.style.transform = `translate3d(${geo.ball.x}px, ${bottom}px, 0) scale(${(1.35 - near * 0.4).toFixed(3)})`
    shadowRef.current.style.opacity = (0.34 + near * 0.5).toFixed(3)
    if (dive.current != null && d > dive.current) {
      dive.current = d
      light(edgesRef.current, d)
    }
  }, [geo, now])

  // Springs outlive renders, so they paint through a ref to the current geometry.
  const paintRef = useRef(paint)
  useLayoutEffect(() => {
    paintRef.current = paint
  }, [paint])

  /* First sight only, the whole rule in one move: the ball sinks from the high, each step
     it passes lights up, and it floats back to where the price is today. */
  const introduced = useRef(false)
  useLayoutEffect(() => {
    if (!geo || !alerts) {
      paint()
      return
    }
    if (!depth.current) depth.current = createSpring(now, () => paintRef.current(), 0.6 / geo.k) // Within about half a pixel.
    if (!introduced.current) {
      introduced.current = true
      if (!prefersReducedMotion() && document.visibilityState === 'visible') {
        const settle = () => {
          clearTimeout(limit.current)
          dive.current = null
          delete wrapRef.current.dataset.diving
          light(edgesRef.current)
          depth.current.to(now, { damping: 0.78, response: 1.05 })
        }
        depth.current.set(0)
        dive.current = 0
        wrapRef.current.dataset.diving = 'true'
        light(edgesRef.current, 0)
        limit.current = setTimeout(() => {
          settle()
          depth.current.set(now)
        }, DIVE_LIMIT)
        if (deepest > now) depth.current.to(deepest, { damping: 1, response: 0.8, done: settle })
        else settle()
        return
      }
    }
    if (depth.current.value !== now && dive.current == null) {
      if (prefersReducedMotion()) depth.current.set(now)
      else depth.current.to(now, { damping: 1, response: 0.6 })
    }
    paint()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, now, alerts])

  useEffect(() => () => {
    clearTimeout(limit.current)
    dive.current = null
    depth.current?.stop()
    depth.current = null
    introduced.current = false
  }, [])

  const pick = useCallback((index) => {
    setPicked(index)
    onPick(index == null ? null : rows[index - 1] ?? null)
  }, [rows, onPick])

  // Lets the level list beside the pool point at a step.
  useImperativeHandle(ref, () => ({ show: pick, clear: () => pick(null) }), [pick])

  // Against the steps at rest, a little in from the cut, where the eye takes a step to be.
  const stepAt = (clientX) => {
    const px = clientX - wrapRef.current.getBoundingClientRect().left - geo.dx * 0.3
    if (geo.steps < 2 || px >= geo.floor.left) return null
    return geo.treads[Math.max(0, Math.min(geo.steps - 2, Math.floor((px - geo.edge) / geo.tread)))].index
  }

  const onPointerDown = (event) => {
    if (!geo || event.button > 0) return
    gesture.current = { x: event.clientX, y: event.clientY, sliding: false }
  }
  const onPointerMove = (event) => {
    if (!geo) return
    if (event.pointerType !== 'touch') {
      const at = stepAt(event.clientX)
      if (at !== picked) pick(at)
      return
    }
    const g = gesture.current
    if (!g || g.ignored) return
    if (!g.sliding) {
      const mx = Math.abs(event.clientX - g.x)
      const my = Math.abs(event.clientY - g.y)
      if (mx < SCRUB_LOCK && my < SCRUB_LOCK) return
      if (my > mx) {
        g.ignored = true
        return
      }
      g.sliding = true
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    const at = stepAt(event.clientX)
    if (at !== picked) pick(at)
  }
  const onPointerEnd = (event) => {
    if (gesture.current?.sliding && event.pointerType === 'touch') pick(null)
  }
  /* On click, not pointerup: a sheet that opens on pointerup is under the finger by the
     time the click lands, and the click closes it again. */
  const onClick = () => {
    const g = gesture.current
    gesture.current = null
    if (g && !g.sliding && !g.ignored) onOpen?.()
  }
  const onKeyDown = (event) => {
    const at = picked ?? count
    const moves = { ArrowLeft: at - 1, ArrowUp: at - 1, ArrowRight: at + 1, ArrowDown: at + 1, Home: 1, End: count }
    if (event.key in moves) {
      event.preventDefault()
      const to = Math.max(1, moves[event.key])
      pick(to >= count ? null : to)
    } else if (event.key === 'Escape' && picked != null) {
      event.stopPropagation()
      pick(null)
    } else if (event.key === 'Enter') onOpen?.()
  }

  const row = picked == null ? null : rows[picked - 1]
  const floorPrice = nextAlertPrice(item)
  const toGo = item.current_price - floorPrice
  const middle = geo ? geo.y((now + item.next_alert_level) / 2) - geo.ball.lift : 0
  const showGap = geo && toGo > 0 && geo.floor.y - geo.y(now) > 74

  /* Drawn once per layout. Only the ball, its cord and its shadow move, on layers of
     their own, so nothing here is repainted under a finger. */
  const solid = useMemo(() => geo && (
    <svg className="pool-layer" width={geo.width} height={geo.height} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-depth`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={geo.surface - geo.dy} y2={geo.floor.y - geo.dy}>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => <stop key={t} offset={t} style={{ stopColor: waterAt(t * count * step) }} />)}
        </linearGradient>
        <linearGradient id={`${id}-body`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={geo.surface} y2={geo.floor.y}>
          <stop offset="0" className="pool-body-top" />
          <stop offset="1" className="pool-body-foot" />
        </linearGradient>
        <linearGradient id={`${id}-top`} gradientUnits="userSpaceOnUse" x1="0" x2={geo.width} y1="0" y2="0">
          <stop offset="0" className="pool-top-near" />
          <stop offset="0.55" className="pool-top-far" />
          <stop offset="1" className="pool-top-near" />
        </linearGradient>
      </defs>
      <path className="pool-wall" d={geo.wall} fill={`url(#${id}-depth)`} />
      {geo.treads.map((t) => (
        <path key={`rule${t.index}`} className="pool-tile" d={`M${(t.left + geo.dx).toFixed(1)} ${(t.y - geo.dy).toFixed(1)}H${geo.width}`} />
      ))}
      {geo.treads.map((t) => (
        <g key={t.index} style={/** @type {import('react').CSSProperties} */ ({ '--w': waterAt(t.depth) })}>
          <path className="pool-riser" d={t.riser} />
          {t !== geo.floor && <path className="pool-face" d={t.face} />}
        </g>
      ))}
      <path className="pool-ground" d={geo.ground} />
      <path d={geo.body} fill={`url(#${id}-body)`} />
      <path className="pool-face next" d={geo.floor.face} />
      <path d={geo.top} fill={`url(#${id}-top)`} />
      <path className="pool-deck" d={geo.deck} />
      <path className="pool-shell" d={geo.shell} />
      {[[17, 5], [34, 10]].map(([rx, ry]) => (
        <ellipse key={rx} className="pool-ring" cx={geo.ball.x} cy={geo.surface - geo.ball.lift} rx={rx} ry={ry} />
      ))}
      <path className="pool-far" d={`M${geo.edge + geo.dx} ${geo.surface - geo.dy}H${geo.width}`} />
      <path className="pool-surface" d={`M${geo.edge} ${geo.surface}H${geo.width}`} />
      <path className="pool-floor" d={`M${geo.floor.left} ${geo.floor.y}H${geo.width}`} />
      {geo.treads.map((t, i) => (i + 1) % 5 === 0 && t.y + 26 < geo.floor.y && geo.every === 1 && (
        <text key={`n${t.index}`} className="pool-mark" x={t.right - 5} y={t.y + 17} textAnchor="end">−{fmtLevel(t.depth)}</text>
      ))}
    </svg>
  ), [geo, id, count, step])

  const edges = useMemo(() => geo && (
    <svg className="pool-layer" width={geo.width} height={geo.height} aria-hidden="true">
      <g ref={edgesRef}>
        {geo.treads.filter((t) => t !== geo.floor && rows.some((r) => r.state === 'sent' && r.index <= t.index && r.index > t.index - geo.every)).map((t) => (
          <path key={t.index} data-depth={t.depth} className="pool-sent" d={`M${t.left} ${t.y}H${t.right}`} />
        ))}
      </g>
    </svg>
  ), [geo, rows])

  const chosen = row && geo ? geo.treads.find((t) => t.index >= row.index) : null
  return (
    <div
      ref={wrapRef}
      className="pool"
      style={geo ? /** @type {import('react').CSSProperties} */ ({ '--ball': `${geo.ball.size}px` }) : undefined}
      role="slider"
      tabIndex={0}
      aria-label={`${label}. Next alert at ${fmtLevel(item.next_alert_level)}% below the high.`}
      aria-valuemin={1}
      aria-valuemax={count}
      aria-valuenow={picked ?? count}
      aria-valuetext={row
        ? `${fmtLevel(row.pct)}% below the high, ${prefix}${fmtPrice(row.price)}. ${noteFor(row)}`
        : `Now ${now.toFixed(2)}% below the high, ${prefix}${fmtWhole(toGo)} above the next alert`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onClick={onClick}
      onPointerLeave={(event) => {
        if (event.pointerType !== 'touch' && picked != null) pick(null)
      }}
      onBlur={() => {
        if (picked != null) pick(null)
      }}
      onKeyDown={onKeyDown}
    >
      {solid}
      {chosen && (
        <svg className="pool-layer" width={geo.width} height={geo.height} aria-hidden="true">
          <path className="pool-chosen" d={chosen.face} />
          <path className="pool-chosen riser" d={chosen.riser} />
          <path className="pool-level" d={`M${chosen.left + geo.dx} ${chosen.y - geo.dy}H${geo.ball.x - geo.ball.size / 2 - 5}`} />
        </svg>
      )}
      {edges}
      <i ref={shadowRef} className="pool-shadow" aria-hidden="true" />
      <i ref={cordRef} className="pool-cord" aria-hidden="true" />
      <i ref={dropRef} className="pool-drop" aria-hidden="true" />
      <i ref={ballRef} className="pool-ball" aria-hidden="true" />
      {geo && (
        <>
          <span className="pool-high num" style={{ left: geo.edge + geo.dx, top: geo.surface - LIP - geo.dy - 14 }} aria-hidden="true">
            High <b>{prefix}{fmtPrice(item.ath_price)}</b>
          </span>
          <span className="pool-now" style={{ left: geo.ball.x, top: geo.y(now) - geo.ball.lift, color: geo.y(now) - geo.ball.lift > geo.floor.y - geo.dy ? 'var(--on-coral)' : inkAt(now) }} aria-hidden="true">Now</span>
          {showGap && (
            <span className="pool-gap num" style={{ left: geo.ball.x + 12, top: middle, color: inkAt((now + item.next_alert_level) / 2) }} aria-hidden="true">
              {prefix}{fmtWhole(toGo)} to go
            </span>
          )}
          <span className="pool-each" style={{ left: geo.edge, top: geo.floor.y + 13 }} aria-hidden="true">
            <span>Each step</span>
            <b className="num">{fmtLevel(step)}%, {prefix}{fmtWhole(item.invest_amount)}</b>
          </span>
          <div className="pool-next" style={{ top: geo.floor.y + 13 }} aria-hidden="true">
            <b className="num">−{fmtLevel(item.next_alert_level)}%</b>
            <span>Next alert</span>
            <span className="num">{prefix}{fmtPrice(floorPrice)}</span>
          </div>
        </>
      )}
    </div>
  )
}
