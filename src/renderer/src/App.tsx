import { useEffect } from 'react'
import { PlayerBar, Sidebar, TitleBar } from './components/Layout'
import { ArtistScreen } from './screens/Artist'
import { CollectionScreen } from './screens/Collection'
import { NowPlaying } from './components/NowPlaying'
import { QueuePanel } from './components/QueuePanel'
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
import { useAccounts } from './store/accounts'
import { useUi } from './store/ui'
import { useTogether } from './store/together'

export function App() {
  const init = useAccounts((s) => s.init)
  const loaded = useAccounts((s) => s.loaded)
  const onboardingDone = useUi((s) => s.onboardingDone)
  const route = useUi((s) => s.route)
  const navigate = useUi((s) => s.navigate)
  const queueOpen = useUi((s) => s.queueOpen)
  const nowPlaying = useUi((s) => s.nowPlaying)

  useEffect(() => init(), [init])
  const initTogether = useTogether((s) => s.init)
  useEffect(() => initTogether(), [initTogether])

  // Ctrl/Cmd + K abre la búsqueda desde cualquier pantalla.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        navigate('search')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate])

  if (!loaded) return <TitleBar />

  if (!onboardingDone) {
    return (
      <div className="app">
        <TitleBar />
        <WelcomeScreen />
      </div>
    )
  }

  return (
    <div className="app">
      <TitleBar title={route === 'settings' ? 'Dezzy, Ajustes' : 'Dezzy'} />
      <div className="app-body">
        <Sidebar />
        <main className="panel main">
          {route === 'home' && <HomeScreen />}
          {route === 'search' && <SearchScreen />}
          {route === 'library' && <LibraryScreen />}
          {route === 'collection' && <CollectionScreen />}
          {route === 'artist' && <ArtistScreen />}
          {route === 'settings' && <SettingsScreen />}
          {route === 'map' && <MapScreen />}
          {route === 'rankings' && <RankingsScreen />}
          {route === 'social' && <SocialScreen />}
          {route === 'together' && <TogetherScreen />}
          {route === 'downloads' && <DownloadsScreen />}
        </main>
        {queueOpen && <QueuePanel />}
      </div>
      <PlayerBar />
      {nowPlaying && <NowPlaying />}
    </div>
  )
}
