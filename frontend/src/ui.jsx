import { useRef, useState } from 'react'
import { useScrollState } from './hooks.js'

/* A top-level screen: a large title that hands off to a small inline one. Owns its
   own scroll, so a tab keeps its place when you switch away and back. */
export function Screen({ title, actions = null, children }) {
  const barRef = useRef(null)
  const titleRef = useRef(null)
  const scroll = useScrollState(barRef, titleRef)
  return (
    <div className="screen" data-scroller>
      <div className="navbar" ref={barRef} data-scroll={scroll}>
        <div className="scroll-edge" aria-hidden="true" />
        <div className="nav-inline-title t-head clip" aria-hidden="true">{title}</div>
        {actions}
      </div>
      <div className="screen-body">
        <div className="large-title">
          <h1 className="t-large" ref={titleRef}>{title}</h1>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Segmented({ label, options, value, onChange }) {
  const index = Math.max(0, options.findIndex((o) => o.id === value))
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      <div
        className="seg-thumb"
        aria-hidden="true"
        style={{
          width: `calc((100% - 4px) / ${options.length})`,
          transform: `translateX(${index * 100}%)`,
        }}
      />
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          className="seg-item"
          role="radio"
          aria-checked={o.id === value}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/* Characters that changed since the last render roll in, like SwiftUI's numericText
   transition. Only on a real value change; first paint and scrubbing stay still. */
export function RollingText({ text, still = false, className = undefined }) {
  const [track, setTrack] = useState({ current: text, before: null })
  if (track.current !== text) setTrack({ current: text, before: track.current })
  const before = track.before
  const chars = String(text).split('')
  const offset = before == null ? 0 : before.length - chars.length
  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      {chars.map((ch, i) => {
        const changed = !still && before != null && before[i + offset] !== ch
        return (
          <span key={`${i}-${changed ? ch : ''}`} className={changed ? 'roll' : undefined} aria-hidden="true">
            {ch}
          </span>
        )
      })}
    </span>
  )
}
