import { useCallback, useState } from 'react'
import { AssetProvider } from './AssetContext.jsx'
import { ToastProvider, ToastViewport } from './Toast.jsx'
import { ConfirmProvider, ConfirmViewport } from './ConfirmDialog.jsx'
import TabBar, { Rail } from './TabBar.jsx'
import TodayTab from './tabs/TodayTab.jsx'
import AlertsTab from './tabs/AlertsTab.jsx'
import SettingsTab from './tabs/SettingsTab.jsx'
import { useAssets } from './useAssets.js'
import { useNeedsSetup, useSizeClass, useUnseenAlerts } from './hooks.js'

function AppShell() {
  const [tab, setTab] = useState('today')
  const { alerts } = useAssets()
  const unseen = useUnseenAlerts(alerts, tab === 'alerts')
  const needsSetup = useNeedsSetup(tab === 'today')
  const size = useSizeClass()
  const regular = size === 'regular'
  const openSettings = useCallback(() => setTab('settings'), [])
  const openAlerts = useCallback(() => setTab('alerts'), [])
  const tabs = [
    { id: 'today', label: 'Today', icon: 'pool' },
    { id: 'alerts', label: 'Alerts', icon: 'bell', badge: unseen },
    { id: 'settings', label: 'Settings', icon: 'gear' },
  ]

  /* All panels stay mounted and hidden tabs go inert: each keeps its scroll position
     and data, and switching is instant, with no remount flash. */
  const panel = (id, content) => (
    <section className={`panel ${tab === id ? 'active' : ''}`} inert={tab !== id}>
      {content}
    </section>
  )

  return (
    <div className="app" data-size={size}>
      {regular && <Rail tabs={tabs} active={tab} onSelect={setTab} />}
      {/* The stage is what recedes behind a page sheet. The tab bar lives inside it, so
          a sheet covers the bar, and the bar is never left floating over a modal. */}
      <main className="stage" id="stage">
        {panel('today', (
          <TodayTab
            needsSetup={needsSetup}
            regular={regular}
            onOpenSettings={openSettings}
            onOpenAlerts={openAlerts}
          />
        ))}
        {panel('alerts', <AlertsTab />)}
        {panel('settings', <SettingsTab active={tab === 'settings'} />)}
        {!regular && (
          <>
            <div className="tab-edge" aria-hidden="true" />
            <TabBar tabs={tabs} active={tab} onSelect={setTab} />
          </>
        )}
      </main>
      <ToastViewport />
      <ConfirmViewport />
    </div>
  )
}

export default function App() {
  return (
    <AssetProvider>
      <ToastProvider>
        <ConfirmProvider>
          <AppShell />
        </ConfirmProvider>
      </ToastProvider>
    </AssetProvider>
  )
}
