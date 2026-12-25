import { useEffect, useId, useState } from 'react'
import { Segmented } from './ui.jsx'
import Icon from './Icon.jsx'
import { fmtLakh, fmtLevel } from './lib.js'

const emptyForm = {
  ticker: '',
  display_name: '',
  threshold_pct: 1,
  invest_amount: 100000,
  broker_url: '',
  active: true,
  alert_mode: 'dip',
}

const MODES = [
  { id: 'dip', label: 'Dips from the high' },
  { id: 'momentum', label: 'Daily moves' },
]

// Yahoo Finance symbols, each checked for a live price on 2026-12-25.
const PRESETS = [
  { ticker: '^NSEI', display_name: 'Nifty 50', alert_mode: 'dip', threshold_pct: 1 },
  { ticker: 'NIFTYBEES.NS', display_name: 'Nifty BeES', alert_mode: 'dip', threshold_pct: 1 },
  { ticker: '^BSESN', display_name: 'Sensex', alert_mode: 'dip', threshold_pct: 1 },
  { ticker: '^NSEBANK', display_name: 'Bank Nifty', alert_mode: 'dip', threshold_pct: 1 },
  { ticker: 'GC=F', display_name: 'Gold', alert_mode: 'momentum', threshold_pct: 2 },
  { ticker: 'SI=F', display_name: 'Silver', alert_mode: 'momentum', threshold_pct: 2 },
  { ticker: '^GSPC', display_name: 'S&P 500', alert_mode: 'momentum', threshold_pct: 2 },
  { ticker: '^NDX', display_name: 'Nasdaq 100', alert_mode: 'momentum', threshold_pct: 2 },
  { ticker: '^DJI', display_name: 'Dow Jones', alert_mode: 'momentum', threshold_pct: 2 },
]

const STEP = 0.5
const MIN = 0.1
const MAX = 50

/* What the chosen numbers will do: the first five steps down, to one fixed scale, so a
   2% step is visibly twice a 1% one, with the running total each step asks for. */
function StepsPreview({ step, amount }) {
  return (
    <div className="preview steps-preview" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i}>
          <i style={{ height: `${20 + (1 - Math.exp((-i * step) / 4)) * 78}px` }} />
          <b className="num">−{fmtLevel(Number((i * step).toFixed(1)))}%</b>
          <small className="num">{fmtLakh(i * amount)}</small>
        </span>
      ))}
    </div>
  )
}

function MovePreview({ step }) {
  const reach = 8 + (1 - Math.exp(-step / 4)) * 40
  return (
    <div className="preview move-preview" aria-hidden="true">
      <i style={{ top: `${50 - reach}%` }} />
      <i style={{ top: `${50 + reach}%` }} />
      <b className="num" style={{ top: `${50 - reach}%` }}>+{fmtLevel(step)}%</b>
      <b className="num" style={{ top: `${50 + reach}%` }}>−{fmtLevel(step)}%</b>
      <span>Last close</span>
    </div>
  )
}

/* Add or edit an asset, as a form sheet: Cancel leads, Save trails. */
export default function AssetForm({ initial, taken = [], onClose, onSave, onDirtyChange }) {
  const [form, setForm] = useState(initial ?? emptyForm)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const formId = useId()
  const isEdit = Boolean(initial?.id)
  const isDip = form.alert_mode === 'dip'
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const step = Number(form.threshold_pct)
  const validStep = step >= MIN && step <= MAX
  const nudge = (by) => setForm((f) => ({
    ...f,
    threshold_pct: Math.min(MAX, Math.max(STEP, Math.round((Number(f.threshold_pct || 0) + by) / STEP) * STEP)),
  }))
  const presets = isEdit ? [] : PRESETS.filter((p) => !taken.includes(p.ticker))

  // Lets the sheet ask before a swipe throws away unsaved edits.
  const dirty = JSON.stringify(form) !== JSON.stringify(initial ?? emptyForm)
  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  const submit = async (e) => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await onSave({
        ticker: form.ticker,
        display_name: form.display_name,
        broker_url: form.broker_url,
        active: form.active,
        alert_mode: form.alert_mode,
        threshold_pct: parseFloat(form.threshold_pct),
        invest_amount: isDip ? parseInt(form.invest_amount, 10) : 0,
      })
    } catch (err) {
      const detail = err.response?.data?.detail
      setError(typeof detail === 'string' ? detail : detail?.[0]?.msg ?? 'Not saved. The server didn’t answer.')
      setSaving(false)
    }
  }

  return (
    <>
      <div className="form-toolbar">
        <button type="button" className="gbtn quiet" aria-label="Cancel" onClick={onClose}>
          <Icon name="x" weight={2.6} />
        </button>
        <h2 className="t-head clip">{isEdit ? form.display_name || 'Edit alert' : 'Add an asset'}</h2>
        <button type="submit" form={formId} className="btn btn-main" disabled={saving}>
          {isEdit ? 'Save' : 'Add'}
        </button>
      </div>

      <form id={formId} className="form-body" onSubmit={submit}>
        {presets.length > 0 && (
          <div className="picks" role="group" aria-label="Common assets">
            {presets.map((p) => (
              <button
                key={p.ticker}
                type="button"
                className="chip"
                aria-pressed={form.ticker === p.ticker}
                onClick={() => setForm({ ...form, ...p })}
              >
                {p.display_name}
              </button>
            ))}
          </div>
        )}

        <div className="group">
          <label className="frow">
            <span className="frow-label">Yahoo symbol</span>
            <input
              className="frow-input"
              name="ticker"
              autoComplete="off"
              placeholder="NIFTYBEES.NS"
              value={form.ticker}
              onChange={set('ticker')}
              required
              disabled={isEdit}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
            />
          </label>
          <label className="frow">
            <span className="frow-label">Name</span>
            <input className="frow-input" name="display_name" autoComplete="off" value={form.display_name} onChange={set('display_name')} required />
          </label>
        </div>

        <h3 className="group-title">Alert on</h3>
        <Segmented
          label="Alert on"
          options={MODES}
          value={form.alert_mode}
          onChange={(alert_mode) => setForm({ ...form, alert_mode })}
        />

        {validStep && (isDip
          ? <StepsPreview step={step} amount={Number(form.invest_amount) || 0} />
          : <MovePreview step={step} />)}

        <div className="group">
          <div className="frow">
            <label className="frow-label" htmlFor={`${formId}-step`}>{isDip ? 'Every' : 'Past'}</label>
            <div className="dial">
              <button type="button" aria-label="Smaller" onClick={() => nudge(-STEP)} disabled={step <= STEP}><Icon name="minus" weight={2.8} /></button>
              <label className="dial-value num" htmlFor={`${formId}-step`}>
                <input
                  style={{ width: `${Math.max(1, String(form.threshold_pct).length) + 0.4}ch` }}
                  id={`${formId}-step`}
                  name="threshold_pct"
                  autoComplete="off"
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  min={MIN}
                  max={MAX}
                  value={form.threshold_pct}
                  onChange={set('threshold_pct')}
                  required
                />%
              </label>
              <button type="button" aria-label="Larger" onClick={() => nudge(STEP)} disabled={step >= MAX}><Icon name="plus" weight={2.8} /></button>
            </div>
          </div>
          {isDip && (
            <label className="frow">
              <span className="frow-label">Buy each time (₹)</span>
              <input className="frow-input num" name="invest_amount" autoComplete="off" type="number" inputMode="numeric" step="1" min="0" max="1000000000" value={form.invest_amount} onChange={set('invest_amount')} required />
            </label>
          )}
          <label className="frow">
            <span className="frow-label">Broker link</span>
            <input className="frow-input" name="broker_url" autoComplete="off" type="url" inputMode="url" placeholder="https://groww.in/…" value={form.broker_url} onChange={set('broker_url')} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          </label>
        </div>
        <p className="group-foot">
          {isDip
            ? 'Checked 9:15 am to 3:30 pm IST, Monday to Friday. The broker link goes in the WhatsApp message.'
            : 'Checked around the clock, once a day each way.'}
        </p>

        {error && <p className="form-error" role="alert">{error}</p>}
      </form>
    </>
  )
}
