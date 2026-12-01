import { SOCIAL_ENABLED } from '@shared/features'
import { useEffect } from 'react'
import { AppBar, LibraryPanel, PlayerBar, TitleBar } from './components/Layout'
import { ArtistScreen } from './screens/Artist'
import { CollectionScreen } from './screens/Collection'
import { NowPlaying, PlayerOverlays } from './components/NowPlaying'
import { SidePanel } from './components/SidePanel'
import { HomeScreen } from './screens/Home'
import { LibraryScreen } from './screens/Library'
import { SearchScreen } from './screens/Search'
import { MapScreen } from './screens/Map'
import { RankingsScreen } from './screens/Rankings'
import { SocialScreen } from './screens/Social'
import { TogetherScreen } from './screens/Together'
import { DownloadsScreen } from './screens/Downloads'
import { SettingsScreen } from './screens/Settings'
import { WelcomeScreen } from './screens/Welcome'
import { StatsScreen } from './screens/Stats'
import { TimeMachineScreen } from './screens/TimeMachine'
import { DjScreen } from './screens/Dj'
import { PlaylistDialog, Toast } from './components/PlaylistDialog'
import { useAccounts } from './store/accounts'
import { useUi } from './store/ui'
import { useTogether } from './store/together'
import { useConnect } from './store/connect'
import { ConnectStrip } from './components/DevicesPanel'
import { startDesktopBridge } from './lib/desktopBridge'
import { DezzyBackdrop } from './components/DezzyBackdrop'
import { LiquidGlassLayer } from './components/LiquidGlassLayer'
import { MagicMotion } from './components/MagicMotion'
import { UpdateBanner } from './components/UpdateBanner'

export function App() {
  const init = useAccounts((s) => s.init)
  const loaded = useAccounts((s) => s.loaded)
  const onboardingDone = useUi((s) => s.onboardingDone)
  const route = useUi((s) => s.route)
  const queueOpen = useUi((s) => s.queueOpen)
  const nowPanelOpen = useUi((s) => s.nowPanelOpen)
  const nowPlaying = useUi((s) => s.nowPlaying)
  const libCollapsed = useUi((s) => s.libCollapsed)

  useEffect(() => init(), [init])
  const initTogether = useTogether((s) => s.init)
  useEffect(() => initTogether(), [initTogether])
  const initConnect = useConnect((s) => s.init)
  useEffect(() => initConnect(), [initConnect])

  // Bandeja, barra de tareas, atajos (Ctrl+K busca…) y lo que suena para Windows y Discord.
  useEffect(() => startDesktopBridge(), [])

  if (!loaded) return <TitleBar />

  if (!onboardingDone) {
    return (
      <div className="app">
        <MagicMotion />
        <TitleBar />
        <WelcomeScreen />
      </div>
    )
  }

  return (
    <div className={`app${libCollapsed ? ' lib-collapsed' : ''}`}>
      <MagicMotion />
      <DezzyBackdrop />
      <AppBar />
      <div className="app-body">
        <LibraryPanel />
        <main className="panel main">
          <LiquidGlassLayer borderRadius={20} subtle />
          <UpdateBanner />
          {route === 'home' && <HomeScreen />}
          {route === 'search' && <SearchScreen />}
          {route === 'library' && <LibraryScreen />}
          {route === 'collection' && <CollectionScreen />}
          {route === 'artist' && <ArtistScreen />}
          {route === 'settings' && <SettingsScreen />}
          {route === 'map' && <MapScreen />}
          {route === 'rankings' && <RankingsScreen />}
          {SOCIAL_ENABLED && route === 'social' && <SocialScreen />}
          {route === 'together' && <TogetherScreen />}
          {route === 'downloads' && <DownloadsScreen />}
          {route === 'stats' && <StatsScreen />}
          {route === 'timemachine' && <TimeMachineScreen />}
          {route === 'dj' && <DjScreen />}
        </main>
        {(queueOpen || nowPanelOpen) && <SidePanel />}
      </div>
      <ConnectStrip />
      <PlayerBar />
      {nowPlaying && <NowPlaying />}
      <PlayerOverlays />
      <PlaylistDialog />
      <Toast />
    </div>
  )
}
