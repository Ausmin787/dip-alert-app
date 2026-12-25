import { useEffect, useLayoutEffect, useRef } from 'react'
import { createVelocityTracker, prefersReducedMotion, project, rubberband, stepSpring } from './spring.js'
import Icon from './Icon.jsx'

const HYSTERESIS = 8
const BAR_INSET = 4 // The lens is concentric with the bar: inset 4, radius 31 - 4.
const MAX_SHIFT = 14 // From scripts/glass-maps.mjs: a map value of 0 or 255 means this many px.
const LIFT = { x: 0.12, y: 0.34 } // Lens at full lift, from WWDC25 219.
const MAGNIFY = 0.12 // How much bigger a tab looks right under the lens.
const CATCH_UP = 0.045 // Seconds for the lens to close most of the gap to a finger that lands away from it.
const FRAME = 1 / 60

/* Bending live page content takes backdrop-filter: url(), which only Chromium renders
   (WebKit bug 245510). Elsewhere everything else here still runs: lens, light and gel. */
const refracts = () => Boolean(/** @type {any} */ (navigator).userAgentData?.brands?.some((b) => b.brand === 'Chromium'))

/* The floating tab bar, in Liquid Glass. Built from what Apple shows in WWDC25 219:
   at rest the selection is a quiet fill; touched, it lifts into a clear lens that
   stands proud of the bar and flexes with its speed, the tabs swell as it passes
   under them, and light spreads from the fingertip.

   It has to be as quick as the real one, so two rules hold here:
   - Only transform and opacity ever change. No clip-path, no custom property that
     repaints, one copy of each tab. (A cut-out in a second copy of the tabs is what
     used to erase the icons: Chromium didn't repaint what a moving clip uncovered.)
   - Under the finger it is driven by hand, 1:1. Let go, and the rest of the flight is
     worked out at once and handed to the browser as keyframes, so it stays smooth
     while React puts up the next screen. */
export default function TabBar({ tabs, active, onSelect }) {
  const barRef = useRef(null)
  const lensRef = useRef(null)
  const fillRef = useRef(null)
  const clearRef = useRef(null)
  const glowRef = useRef(null)
  const faceRefs = useRef([])
  const size = useRef({ tab: 0, bar: 0 })
  const live = useRef({ x: 0, v: 0, lift: 0, liftV: 0 })
  const flight = useRef(null) // { frames, target, animations } while the browser is flying the lens.
  const drag = useRef(null)
  const raf = useRef(0)

  const activeIndex = tabs.findIndex((t) => t.id === active)
  const xFor = (index) => BAR_INSET + index * size.current.tab
  const indexFromX = (x) => Math.max(0, Math.min(tabs.length - 1, Math.round((x - BAR_INSET) / size.current.tab)))

  // Everything the bar shows, for one state. Used for both live frames and keyframes.
  const pose = ({ x, v, lift }) => {
    const { tab } = size.current
    const shape = prefersReducedMotion() ? 0 : lift
    const speed = prefersReducedMotion() ? 0 : Math.min(Math.abs(v) / 3000, 0.2)
    const sx = (1 + LIFT.x * shape) * (1 + speed)
    const sy = (1 + LIFT.y * shape) * (1 - speed * 0.55)
    return {
      lens: `translate3d(${x.toFixed(2)}px, 0, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`,
      lift: Math.max(0, Math.min(1, lift)),
      faces: tabs.map((_, i) => {
        const near = Math.max(0, 1 - Math.abs(x - xFor(i)) / tab)
        return `scale(${(1 + MAGNIFY * shape * near).toFixed(4)})`
      }),
    }
  }

  const paint = () => {
    const p = pose(live.current)
    lensRef.current.style.transform = p.lens
    fillRef.current.style.opacity = 1 - p.lift
    clearRef.current.style.opacity = p.lift
    p.faces.forEach((transform, i) => {
      faceRefs.current[i].style.transform = transform
    })
  }

  // Take the lens back from the browser, exactly where it is on screen.
  const land = () => {
    const f = flight.current
    if (!f) return
    flight.current = null
    const time = Number(f.animations[0].currentTime ?? 0) / 1000
    live.current = { ...f.frames[Math.min(f.frames.length - 1, Math.round(time / FRAME))] }
    for (const animation of f.animations) animation.cancel()
    paint()
  }

  /* Fly to a tab and settle back into a fill. `rise` lifts the lens on the way first,
     for a selection that changed without a touch. */
  const fly = (target, { velocity = live.current.v, bounce = false, rise = false } = {}) => {
    cancelAnimationFrame(raf.current)
    if (flight.current?.target === target) return
    land()
    const end = { x: target, v: 0, lift: 0, liftV: 0 }
    if (prefersReducedMotion() || typeof lensRef.current.animate !== 'function') {
      live.current = end
      paint()
      return
    }
    const x = { x: live.current.x, v: velocity }
    const lift = { x: live.current.lift, v: live.current.liftV }
    const frames = [{ x: x.x, v: x.v, lift: lift.x, liftV: lift.v }]
    for (let t = 0; t < 1.2; t += FRAME) {
      for (let i = 0; i < 4; i += 1) {
        stepSpring(x, target, { damping: bounce ? 0.8 : 0.9, response: 0.32 }, FRAME / 4)
        stepSpring(lift, rise && t < 0.12 ? 0.85 : 0, { damping: 0.78, response: rise && t < 0.12 ? 0.16 : 0.36 }, FRAME / 4)
      }
      frames.push({ x: x.x, v: x.v, lift: lift.x, liftV: lift.v })
      if (t > 0.14 && Math.abs(x.x - target) < 0.2 && Math.abs(x.v) < 6 && Math.abs(lift.x) < 0.004) break
    }
    frames.push(end)
    const poses = frames.map(pose)
    const timing = { duration: (frames.length - 1) * FRAME * 1000 }
    live.current = end // What is left once the animations are gone.
    paint()
    const animations = [
      lensRef.current.animate(poses.map((p) => ({ transform: p.lens })), timing),
      fillRef.current.animate(poses.map((p) => ({ opacity: 1 - p.lift })), timing),
      clearRef.current.animate(poses.map((p) => ({ opacity: p.lift })), timing),
      ...faceRefs.current.slice(0, tabs.length).map((el, i) => el.animate(poses.map((p) => ({ transform: p.faces[i] })), timing)),
    ]
    const mine = { frames, target, animations }
    flight.current = mine
    animations[0].onfinish = () => {
      if (flight.current === mine) flight.current = null
    }
  }

  useLayoutEffect(() => {
    const bar = barRef.current
    bar.dataset.refract = refracts()
    const measure = () => {
      size.current = { tab: bar.querySelector('.tab')?.offsetWidth ?? 0, bar: bar.offsetWidth }
      const image = bar.querySelector('#lg-bar feImage')
      image?.setAttribute('width', size.current.bar)
      image?.setAttribute('height', 62)
      land()
      live.current = { x: xFor(tabs.findIndex((t) => t.id === bar.dataset.active)), v: 0, lift: 0, liftV: 0 }
      paint()
    }
    measure()
    window.addEventListener('resize', measure)
    return () => {
      window.removeEventListener('resize', measure)
      cancelAnimationFrame(raf.current)
      land()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A tab chosen by keyboard, or from inside a screen. A touch has already set off.
  useEffect(() => {
    if (drag.current) return
    const target = xFor(activeIndex)
    if (!flight.current && Math.abs(live.current.x - target) < 0.5) return
    fly(target, { rise: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex])

  const follow = (now) => {
    const d = drag.current
    if (!d) return
    const dt = Math.min(0.05, Math.max(0.001, (now - d.last) / 1000))
    d.last = now
    const s = live.current
    d.gap *= Math.exp(-dt / CATCH_UP)
    const x = d.target + d.gap
    s.v += ((x - s.x) / dt - s.v) * 0.4 // Smoothed: it only drives the stretch.
    s.x = x
    if (prefersReducedMotion()) s.lift = 1
    else {
      const lift = { x: s.lift, v: s.liftV }
      for (let left = dt; left > 0; left -= 1 / 240) stepSpring(lift, 1, { damping: 0.75, response: 0.2 }, Math.min(left, 1 / 240))
      s.lift = lift.x
      s.liftV = lift.v
    }
    paint()
    raf.current = requestAnimationFrame(follow)
  }

  const moveLight = (event, rect) => {
    glowRef.current.style.transform = `translate3d(${event.clientX - rect.left}px, ${event.clientY - rect.top}px, 0)`
  }

  const onPointerDown = (event) => {
    if (event.button !== 0 || drag.current) return
    const rect = barRef.current.getBoundingClientRect()
    land()
    const pressed = indexFromX(event.clientX - rect.left - size.current.tab / 2)
    const target = xFor(pressed)
    drag.current = {
      id: event.pointerId,
      startX: event.clientX,
      rect,
      pressed,
      target,
      gap: live.current.x - target,
      dragging: false,
      last: performance.now(),
      tracker: createVelocityTracker(),
    }
    moveLight(event, rect)
    glowRef.current.style.opacity = 1
    raf.current = requestAnimationFrame(follow)
  }

  const onPointerMove = (event) => {
    const d = drag.current
    if (!d || event.pointerId !== d.id) return
    moveLight(event, d.rect)
    if (!d.dragging) {
      if (Math.abs(event.clientX - d.startX) < HYSTERESIS) return
      d.dragging = true
      barRef.current.setPointerCapture(d.id)
    }
    const min = xFor(0)
    const max = xFor(tabs.length - 1)
    const raw = event.clientX - d.rect.left - size.current.tab / 2
    let next = raw
    if (raw < min) next = min + rubberband(raw - min, size.current.tab)
    else if (raw > max) next = max + rubberband(raw - max, size.current.tab)
    if (d.tracked) d.target = next
    else {
      // From the pressed tab to the fingertip, without a jump.
      d.tracked = true
      d.gap += d.target - next
      d.target = next
    }
    d.tracker.push(raw, performance.now())
  }

  const finish = (event) => {
    const d = drag.current
    if (!d || event.pointerId !== d.id) return
    drag.current = null
    cancelAnimationFrame(raf.current)
    glowRef.current.style.opacity = 0
    const cancelled = event.type === 'pointercancel'
    const velocity = d.dragging ? d.tracker.velocity() : 0
    let landing = d.pressed
    if (cancelled) landing = activeIndex
    else if (d.dragging) landing = indexFromX(live.current.x + project(velocity, 0.99))
    fly(xFor(landing), { velocity, bounce: Math.abs(velocity) > 300 })
    if (!cancelled) onSelect(tabs[landing].id)
  }

  return (
    <nav
      ref={barRef}
      className="tabbar"
      aria-label="Main"
      data-active={active}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
    >
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <filter id="lg-bar" x="0" y="0" width="1" height="1" primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feImage href="/glass-bar.png" x="0" y="0" preserveAspectRatio="none" result="map" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale={MAX_SHIFT * 2} xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      <div className="tab-glass" />
      <div className="tab-light"><i ref={glowRef} /></div>
      <div className="tab-lens" ref={lensRef}>
        <i className="tab-fill" ref={fillRef} />
        <i className="tab-clear" ref={clearRef} />
      </div>
      {tabs.map((tab, i) => (
        <button
          key={tab.id}
          type="button"
          className="tab"
          aria-label={tab.badge > 0 ? `${tab.label}, ${tab.badge} new` : tab.label}
          aria-current={tab.id === active ? 'page' : undefined}
          onClick={(event) => {
            if (event.detail === 0) onSelect(tab.id) // Keyboard and assistive tech; a touch was handled on release.
          }}
        >
          <span
            className="tab-face"
            ref={(el) => {
              faceRefs.current[i] = el
            }}
          >
            <Icon name={tab.icon} filled />
            <span>{tab.label}</span>
            {tab.badge > 0 && <span className="tab-badge">{tab.badge > 99 ? '99+' : tab.badge}</span>}
          </span>
        </button>
      ))}
    </nav>
  )
}

/* The same three destinations on a wide screen, as a narrow rail: the pool needs the
   width more than three words do. */
export function Rail({ tabs, active, onSelect }) {
  return (
    <nav className="rail" aria-label="Main">
      <img src="/favicon.svg" alt="Dip Alert" width="40" height="40" />
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          className="rail-item"
          aria-label={tab.badge > 0 ? `${tab.label}, ${tab.badge} new` : tab.label}
          aria-current={tab.id === active ? 'page' : undefined}
          onClick={() => onSelect(tab.id)}
        >
          <Icon name={tab.icon} filled />
          <span>{tab.label}</span>
          {tab.badge > 0 && <span className="tab-badge">{tab.badge > 99 ? '99+' : tab.badge}</span>}
        </button>
      ))}
    </nav>
  )
}
