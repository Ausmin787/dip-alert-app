import { useEffect, useId, useState } from 'react'
import { getAppToken, getSettings, sendTestAlert, setAppToken, updateSettings } from '../api.js'
import { useToast } from '../Toast.jsx'
import { useConfirm } from '../ConfirmDialog.jsx'
import { Screen } from '../ui.jsx'
import Icon from '../Icon.jsx'

const MIN_INTERVAL = 1
const MAX_INTERVAL = 60
const blankSecrets = { whatsapp_phone: '', callmebot_apikey: '' }

// CallMeBot's own procedure. Its number and phrase must be exact.
const SETUP_STEPS = [
  <>Save <b className="num">+34 644 59 89 29</b> as a contact.</>,
  <>Send it this on WhatsApp: <b>I allow callmebot to send me messages</b></>,
  <>Enter the API key it replies with, and your number.</>,
]

export default function SettingsTab({ active }) {
  const toast = useToast()
  const { confirm } = useConfirm()
  const formId = useId()
  const [loadState, setLoadState] = useState('loading')
  const [saved, setSaved] = useState(null)
  const [secrets, setSecrets] = useState(blankSecrets)
  const [interval, setCheckInterval] = useState(5)
  const [token, setToken] = useState(() => getAppToken())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!active) return
    getSettings()
      .then((s) => {
        setSaved(s)
        setCheckInterval(s.check_interval_min ?? 5)
        setLoadState('ready')
      })
      .catch(() => setLoadState('error'))
  }, [active])

  const ready = loadState === 'ready'
  const connected = Boolean(saved?.apikey_set && saved?.whatsapp_phone_masked)
  // Blank secrets mean "keep what's stored": the UI never receives the real values,
  // so a blank field can't be read as an instruction to erase them.
  const dirty = ready && (
    secrets.whatsapp_phone !== ''
    || secrets.callmebot_apikey !== ''
    || interval !== saved?.check_interval_min
    || (token ?? '').trim() !== getAppToken()
  )

  const setSecret = (key) => (e) => setSecrets((s) => ({ ...s, [key]: e.target.value }))

  const save = async (e) => {
    e?.preventDefault()
    if (!dirty || busy) return
    setBusy(true)
    const previousToken = getAppToken()
    setAppToken((token ?? '').trim())
    try {
      const s = await updateSettings({ ...secrets, check_interval_min: interval })
      setSaved(s)
      setSecrets(blankSecrets)
      setCheckInterval(s.check_interval_min)
      toast.ok('Settings saved')
    } catch (err) {
      setAppToken(previousToken)
      setToken(previousToken)
      toast.err(err.response?.data?.detail ?? 'Not saved.')
    } finally {
      setBusy(false)
    }
  }

  const clearCredentials = async () => {
    const ok = await confirm({
      title: 'Disconnect WhatsApp?',
      body: 'Alerts wait until a new number and key are saved.',
      confirmLabel: 'Disconnect',
    })
    if (!ok) return
    setBusy(true)
    const previousToken = getAppToken()
    setAppToken((token ?? '').trim())
    try {
      const s = await updateSettings({ check_interval_min: interval, clear_credentials: true })
      setSaved(s)
      setSecrets(blankSecrets)
      toast.ok('WhatsApp disconnected')
    } catch (err) {
      setAppToken(previousToken)
      setToken(previousToken)
      toast.err(err.response?.data?.detail ?? 'Not disconnected.')
    } finally {
      setBusy(false)
    }
  }

  const test = async () => {
    setBusy(true)
    try {
      await sendTestAlert()
      toast.ok('Test sent to WhatsApp')
    } catch (err) {
      toast.err(err.response?.data?.detail ?? 'Test not sent.')
    } finally {
      setBusy(false)
    }
  }

  const marketHours = '9:15 am to 3:30 pm IST'
  return (
    <Screen title="Settings">
      <form id={formId} onSubmit={save}>
        {loadState === 'error' && (
          <p className="form-error" role="alert">Saved settings didn’t load, so saving is off.</p>
        )}

        <section className="link-card" data-on={connected} aria-label="WhatsApp">
          <div>
            <span className="t-sub">WhatsApp</span>
            <b className="link-state num">{!ready ? ' ' : connected ? saved.whatsapp_phone_masked : 'Not connected'}</b>
          </div>
          {connected && (
            <div className="link-actions">
              <button type="button" className="btn btn-main" onClick={test} disabled={busy}>Send a test</button>
              <button type="button" className="btn btn-clear" onClick={clearCredentials} disabled={busy}>Disconnect</button>
            </div>
          )}
          {ready && !connected && (
            <ol className="setup">
              {SETUP_STEPS.map((step, i) => (
                <li key={i}><b className="num">{i + 1}</b><span>{step}</span></li>
              ))}
            </ol>
          )}
        </section>

        <h2 className="group-title">{connected ? 'Change number or key' : 'Your number and key'}</h2>
        <div className="group">
          <label className="frow">
            <span className="frow-label">Phone</span>
            <input
              className="frow-input num"
              type="tel"
              placeholder={saved?.whatsapp_phone_masked || '+91…'}
              value={secrets.whatsapp_phone}
              onChange={setSecret('whatsapp_phone')}
              disabled={!ready}
              autoComplete="off"
            />
          </label>
          <label className="frow">
            <span className="frow-label">CallMeBot API key</span>
            <input
              className="frow-input"
              type="password"
              placeholder={saved?.apikey_set ? 'Saved' : ''}
              value={secrets.callmebot_apikey}
              onChange={setSecret('callmebot_apikey')}
              disabled={!ready}
              autoComplete="off"
            />
          </label>
        </div>
        {connected && <p className="group-foot">A blank field keeps what is saved.</p>}

        <h2 className="group-title">Checks</h2>
        <div className="group">
          <div className="frow">
            <span className="frow-label">Every</span>
            <div className="dial" role="group" aria-label="Check interval in minutes">
              <button type="button" aria-label="One minute fewer" disabled={!ready || interval <= MIN_INTERVAL} onClick={() => setCheckInterval((v) => Math.max(MIN_INTERVAL, v - 1))}>
                <Icon name="minus" weight={2.8} />
              </button>
              <span className="dial-value num" aria-live="polite">{interval} min</span>
              <button type="button" aria-label="One minute more" disabled={!ready || interval >= MAX_INTERVAL} onClick={() => setCheckInterval((v) => Math.min(MAX_INTERVAL, v + 1))}>
                <Icon name="plus" weight={2.8} />
              </button>
            </div>
          </div>
          <div className="frow">
            <span className="frow-label">Dips</span>
            <span className="frow-value num">Mon to Fri, {marketHours}</span>
          </div>
          <div className="frow">
            <span className="frow-label">Daily moves</span>
            <span className="frow-value">Around the clock</span>
          </div>
        </div>

        {saved?.write_protected && (
          <>
            <h2 className="group-title">Access</h2>
            <div className="group">
              <label className="frow">
                <span className="frow-label">Access token</span>
                <input
                  className="frow-input"
                  type="password"
                  placeholder="Required"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  disabled={!ready}
                  autoComplete="off"
                />
              </label>
            </div>
            <p className="group-foot">The server’s APP_TOKEN. Kept in this browser only.</p>
          </>
        )}

        {/* Floats in only when there is something to save, so it never sits there idle. */}
        {dirty && (
          <div className="save-bar">
            <button type="submit" className="btn btn-main" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
          </div>
        )}
      </form>
    </Screen>
  )
}
