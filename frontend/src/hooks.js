import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { getSettings } from './api.js'

const SEEN_KEY = 'alerts_seen_at'

// Re-render on an interval so relative timestamps stay honest between polls.
export function useTick(ms) {
  const [, setTick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), ms)
    return () => clearInterval(id)
  }, [ms])
}

/* Apple's size classes, read as width (HIG Layout: "determine layout based on size
   classes, not device type or orientation"). Regular is where a list and its detail
   fit side by side. */
const REGULAR = '(min-width: 1000px)'
const subscribeSize = (callback) => {
  const query = window.matchMedia(REGULAR)
  query.addEventListener('change', callback)
  return () => query.removeEventListener('change', callback)
}
export const useSizeClass = () =>
  useSyncExternalStore(subscribeSize, () => (window.matchMedia(REGULAR).matches ? 'regular' : 'compact'))

/* How many alerts arrived since the Alerts tab was last open. Reading it clears the count,
   and keeps clearing it while it stays open. A first run starts from now, so it can't
   greet someone with "100". */
export function useUnseenAlerts(alerts, reading) {
  const [seenAt, setSeenAt] = useState(() => {
    const stored = localStorage.getItem(SEEN_KEY)
    if (stored) return stored
    const now = new Date().toISOString()
    localStorage.setItem(SEEN_KEY, now)
    return now
  })
  useEffect(() => {
    if (!reading || !alerts) return
    const now = new Date().toISOString()
    localStorage.setItem(SEEN_KEY, now)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSeenAt(now)
  }, [reading, alerts])
  return useMemo(() => {
    if (!alerts || reading) return 0
    const seen = Date.parse(seenAt)
    return alerts.filter((a) => Date.parse(`${a.alerted_at}${a.alerted_at.endsWith('Z') ? '' : 'Z'}`) > seen).length
  }, [alerts, seenAt, reading])
}

/* Until CallMeBot credentials are saved, no alert can go out. Asked again each time Today
   comes forward, because Settings is where it gets fixed. */
export function useNeedsSetup(asking) {
  const [needsSetup, setNeedsSetup] = useState(false)
  useEffect(() => {
    if (!asking) return
    getSettings()
      .then((s) => setNeedsSetup(!(s?.apikey_set && s?.whatsapp_phone_masked)))
      .catch(() => setNeedsSetup(false)) // Never nag on a failed settings read.
  }, [asking])
  return needsSetup
}

/* Scroll position as the navigation bar needs it: 'rest' at the top (no edge effect,
   HIG: never where nothing overlaps), 'edge' once content runs under the bar, 'title'
   once the large title has gone and the small one should take over. */
export function useScrollState(anchorRef, titleRef) {
  const [state, setState] = useState('rest')
  useEffect(() => {
    const scroller = anchorRef.current?.closest('[data-scroller]')
    if (!scroller) return undefined
    const read = () => {
      const top = scroller.scrollTop
      if (top <= 2) {
        setState('rest')
        return
      }
      const title = titleRef.current
      const gone = title && title.getBoundingClientRect().bottom < scroller.getBoundingClientRect().top + 34
      setState(gone ? 'title' : 'edge')
    }
    read()
    scroller.addEventListener('scroll', read, { passive: true })
    return () => scroller.removeEventListener('scroll', read)
  }, [anchorRef, titleRef])
  return state
}
