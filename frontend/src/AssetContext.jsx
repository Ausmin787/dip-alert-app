import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getAlerts, getHistory, getStatus } from './api'
import { AssetContext } from './useAssets.js'

const HISTORY_TTL_MS = 5 * 60_000
const ALERT_PAGE = 100 // The API's own maximum.

/* Global asset state: polls /api/status and /api/alerts every 60 s. Price history
   is fetched on demand and cached per ticker and period, never on the poll: that is
   the Yahoo traffic this module exists to avoid. */
export function AssetProvider({ children }) {
  const [items, setItems] = useState([])
  const [selectedAsset, setSelectedAssetState] = useState(
    () => localStorage.getItem('selected_asset') || '',
  )
  const [histories, setHistories] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  // Client-side: /api/status carries no server timestamp (prices are fetched
  // live per request), so freshness is measured from the successful response.
  const [lastUpdated, setLastUpdated] = useState(null)
  // Display-only USD->INR spot from /api/status; null when Yahoo didn't return
  // one, in which case the rupee lines are omitted rather than guessed.
  const [usdInr, setUsdInr] = useState(null)
  const [alerts, setAlerts] = useState(null)
  const [alertsError, setAlertsError] = useState(null)

  const selectedRef = useRef(selectedAsset)
  const statusInFlight = useRef(false)
  const historyMeta = useRef({}) // key -> { at, inFlight }

  const setSelectedAsset = useCallback((ticker) => {
    selectedRef.current = ticker
    setSelectedAssetState(ticker)
    localStorage.setItem('selected_asset', ticker)
  }, [])

  const loadData = useCallback(async () => {
    if (statusInFlight.current) return
    statusInFlight.current = true
    try {
      const data = await getStatus()
      const fetched = data?.items || []
      setItems(fetched)
      setUsdInr(data?.usd_inr ?? null)
      setError(null)
      setLastUpdated(Date.now())

      // Auto-select the first asset only when nothing valid is selected. Reads
      // selectedRef (not a stale closure), so a poll never snaps the user's own
      // selection back to the first asset.
      const current = selectedRef.current
      if (!current || !fetched.some((i) => i.ticker === current)) {
        const firstActive = fetched.find((i) => i.active) ?? fetched[0]
        if (firstActive) setSelectedAsset(firstActive.ticker)
      }
    } catch (err) {
      console.error('Failed to load asset status', err)
      setError('The price server isn’t responding.')
    } finally {
      statusInFlight.current = false
      setLoading(false)
    }
  }, [setSelectedAsset])

  /* The whole log, not its newest page: daily moves outnumber dips so heavily that one
     page can hold no dips at all, and the pool's steps are drawn from them. After the
     first load a poll normally costs one page, because the rest is already here. */
  const alertsById = useRef(new Map())
  const alertsInFlight = useRef(false)
  const loadAlerts = useCallback(async () => {
    if (alertsInFlight.current) return
    alertsInFlight.current = true
    try {
      const known = alertsById.current
      const before = known.size
      let total = Infinity
      for (let page = 1; known.size < total && (page - 1) * ALERT_PAGE < total; page += 1) {
        const data = await getAlerts(page, ALERT_PAGE)
        total = data.total
        for (const alert of data.alerts) known.set(alert.id, alert)
      }
      if (known.size !== before || before === 0) {
        setAlerts([...known.values()].sort((a, b) => (a.alerted_at < b.alerted_at ? 1 : a.alerted_at > b.alerted_at ? -1 : b.id - a.id)))
      }
      setAlertsError(null)
    } catch (err) {
      console.error('Failed to load alerts', err)
      setAlertsError('The alert history didn’t load. The server may be down.')
    } finally {
      alertsInFlight.current = false
    }
  }, [])

  // A loaded key is reused until `ttl` passes, so two views of one period share a request.
  const ensureHistory = useCallback((ticker, days, ttl = HISTORY_TTL_MS) => {
    const key = `${ticker}|${days}`
    const meta = historyMeta.current[key]
    if (meta?.inFlight || (meta?.at && Date.now() - meta.at < ttl)) return
    historyMeta.current[key] = { ...meta, inFlight: true }
    getHistory(ticker, days)
      .then((data) => {
        historyMeta.current[key] = { at: Date.now(), inFlight: false }
        setHistories((prev) => ({ ...prev, [key]: data }))
      })
      .catch((err) => {
        historyMeta.current[key] = { ...historyMeta.current[key], inFlight: false }
        console.error(`Failed to fetch history for ${ticker}`, err)
      })
  }, [])

  const historyFor = useCallback((ticker, days) => histories[`${ticker}|${days}`], [histories])

  /* Public refresh (retry buttons, post-mutation reloads): marks cached history
     stale, so recovering from an outage doesn't leave charts empty for minutes. */
  const refresh = useCallback(async () => {
    historyMeta.current = {}
    await Promise.all([loadData(), loadAlerts()])
  }, [loadData, loadAlerts])

  useEffect(() => {
    // Fetch on mount + 60s poll. Both only setState after their awaits (async
    // continuations, never a synchronous cascade), so this is safe.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadData()
    loadAlerts()
    const interval = setInterval(() => {
      loadData()
      loadAlerts()
    }, 60_000)
    return () => clearInterval(interval)
  }, [loadData, loadAlerts])

  // One object until something in it changes, or every screen re-renders with the provider.
  const value = useMemo(() => ({
    items,
    selectedAsset,
    setSelectedAsset,
    selectedItem: items.find((i) => i.ticker === selectedAsset),
    historyFor,
    ensureHistory,
    loading,
    error,
    lastUpdated,
    usdInr,
    alerts,
    alertsError,
    refresh,
  }), [items, selectedAsset, setSelectedAsset, historyFor, ensureHistory, loading, error, lastUpdated, usdInr, alerts, alertsError, refresh])

  return <AssetContext.Provider value={value}>{children}</AssetContext.Provider>
}
