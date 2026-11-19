import { useCallback, useEffect, useMemo, useState } from 'react'
import type { LibraryResult, MusicItem, Track } from '@shared/music'
import type { DownloadsState, GenreShare, PlayCount } from '@shared/sections'
import { Card } from '../components/Card'
import { Icon } from '../components/Icon'
import { TopBar } from '../components/Layout'
import { StateBox, Tabs, Thumb, hueOf } from '../components/Section'
import { TrackList } from '../components/TrackList'
import { openItem } from '../lib/open'
import { isLinked, useAccounts } from '../store/accounts'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'

const LIKED = new Set(['LM', 'sp:liked'])

type Tab = 'playlists' | 'albums' | 'artists' | 'songs' | 'genres'
type Sort = 'added' | 'name'
/** Accesos rápidos que abren una lista dentro de la biblioteca. */
type View = 'tabs' | 'top' | 'recent'

const TABS: { id: Tab; label: string }[] = [
  { id: 'playlists', label: 'Listas de reproducción' },
  { id: 'albums', label: 'Álbumes' },
  { id: 'artists', label: 'Artistas' },
  { id: 'songs', label: 'Canciones' },
  { id: 'genres', label: 'Géneros' },
]

const VIEW_KEY = 'dezzy.library.layout'

function readLayout(): 'grid' | 'list' {
  try {
    return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'
  } catch {
    return 'grid'
  }
}

/** Una sola biblioteca: primero los me gusta, después todo lo demás, sin decir de dónde viene. */
function merge(library: LibraryResult | null): { items: MusicItem[]; error: string | null } {
  if (!library?.ok) return { items: [], error: null }
  const all = library.shelves.flatMap((s) => s.items)
  const seen = new Set<string>()
  const items = [...all.filter((i) => LIKED.has(i.id)), ...all.filter((i) => !LIKED.has(i.id))].filter((i) => {
    if (seen.has(i.id)) return false
    seen.add(i.id)
    return true
  })
  return { items, error: library.shelves.find((s) => s.error)?.error ?? null }
}

function dedupe(tracks: Track[]): Track[] {
  const seen = new Set<string>()
  return tracks.filter((t) => {
    const key = t.videoId ?? `${t.title}|${t.artists}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function LibraryScreen() {
  const accounts = useAccounts((s) => s.accounts)
  const navigate = useUi((s) => s.navigate)
  const playTracks = usePlayer((s) => s.playTracks)
  const linked = isLinked(accounts)
  const [library, setLibrary] = useState<LibraryResult | null>(null)
  const [top, setTop] = useState<PlayCount[]>([])
  const [recent, setRecent] = useState<PlayCount[]>([])
  const [downloads, setDownloads] = useState<DownloadsState | null>(null)
  const [genres, setGenres] = useState<GenreShare[] | null>(null)
  const [tab, setTab] = useState<Tab>('playlists')
  const [sort, setSort] = useState<Sort>('added')
  const [layout, setLayout] = useState<'grid' | 'list'>(readLayout)
  const [view, setView] = useState<View>('tabs')

  const load = useCallback(() => {
    setLibrary(null)
    let cancelled = false
    void window.dezzy.music.library().then((r) => {
      if (!cancelled) setLibrary(r)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Se recarga al vincular o desvincular el móvil.
  useEffect(load, [load, accounts.youtube?.connectedAt, accounts.spotify?.connectedAt])

  useEffect(() => {
    void window.dezzy.history.top(50).then(setTop)
    void window.dezzy.history.recent(50).then(setRecent)
    void window.dezzy.downloads.get().then(setDownloads)
    return window.dezzy.downloads.onChange(setDownloads)
  }, [])

  // Géneros: los de lo que más escuchas, calculados como en el móvil.
  useEffect(() => {
    if (tab !== 'genres' || genres !== null) return
    void window.dezzy.charts.genres(top.map((p) => p.track)).then(setGenres)
  }, [tab, genres, top])

  const { items, error } = merge(library)
  const liked = items.find((i) => LIKED.has(i.id)) ?? null
  const offline = useMemo(() => (downloads?.items ?? []).filter((d) => d.state === 'done').map((d) => d.track), [downloads])
  const songs = useMemo(() => dedupe([...offline, ...recent.map((p) => p.track), ...top.map((p) => p.track)]), [offline, recent, top])

  const byTab = useMemo(() => {
    const pick = (types: MusicItem['type'][]) => items.filter((i) => types.includes(i.type))
    const list = tab === 'playlists' ? pick(['playlist']) : tab === 'albums' ? pick(['album']) : tab === 'artists' ? pick(['artist']) : []
    return sort === 'name' ? [...list].sort((a, b) => a.title.localeCompare(b.title, 'es')) : list
  }, [items, tab, sort])

  const sortedSongs = useMemo(
    () => (sort === 'name' ? [...songs].sort((a, b) => a.title.localeCompare(b.title, 'es')) : songs),
    [songs, sort],
  )

  const changeLayout = (next: 'grid' | 'list') => {
    setLayout(next)
    try {
      localStorage.setItem(VIEW_KEY, next)
    } catch {
      // Sin almacenamiento: se recuerda sólo en esta sesión.
    }
  }

  if (view !== 'tabs') {
    const list = view === 'top' ? top : recent
    const tracks = list.map((p) => p.track)
    return (
      <>
        <TopBar />
        <div className="scroll">
          <div className="sec-head">
            <button className="iconbtn" onClick={() => setView('tabs')} aria-label="Volver a la biblioteca">
              <Icon name="arrow_back" />
            </button>
            <h1>{view === 'top' ? 'Mi top 50' : 'En caché'}</h1>
            {tracks.length > 0 && (
              <button className="btn filled" onClick={() => playTracks(tracks, 0)}>
                <Icon name="play_arrow" filled /> Reproducir
              </button>
            )}
          </div>
          <p className="muted" style={{ marginBottom: 14 }}>
            {view === 'top' ? 'Lo que más escuchas en este ordenador.' : 'Escuchadas hace poco: vuelven a sonar al momento.'}
          </p>
          {tracks.length ? (
            <TrackList tracks={tracks} onPlay={(i) => playTracks(tracks, i)} numbered={view === 'top'} />
          ) : (
            <StateBox icon="headphones" title="Aún no hay nada aquí">
              Escucha algo y aparecerá en esta lista.
            </StateBox>
          )}
        </div>
      </>
    )
  }

  return (
    <>
      <TopBar />
      <div className="scroll">
        <div className="sec-head">
          <h1>Biblioteca</h1>
          <button className="btn outlined" onClick={() => useUi.getState().openPage('stats')}>
            <Icon name="insights" /> Estadísticas
          </button>
          <button className="btn tonal" onClick={() => useUi.getState().openPlaylistDialog([])}>
            <Icon name="add" /> Nueva playlist
          </button>
        </div>

        <div className="lpills">
          <button
            className="lpill lp1"
            onClick={() => (liked ? openItem(liked) : navigate('settings'))}
            title={liked ? undefined : 'Vincula tu móvil para ver tus me gusta'}
          >
            <Icon name="favorite" filled />
            <span>
              Me gusta<small>{liked ? liked.subtitle || 'Tus canciones favoritas' : 'Vincula tu móvil'}</small>
            </span>
          </button>
          <button className="lpill lp2" onClick={() => navigate('downloads')}>
            <Icon name="offline_pin" />
            <span>
              Sin conexión<small>{offline.length} {offline.length === 1 ? 'canción' : 'canciones'}</small>
            </span>
          </button>
          <button className="lpill lp3" onClick={() => setView('top')}>
            <Icon name="trending_up" />
            <span>
              Mi top 50<small>Lo que más escuchas</small>
            </span>
          </button>
          <button className="lpill lp4" onClick={() => setView('recent')}>
            <Icon name="cached" />
            <span>
              En caché<small>Escuchadas hace poco</small>
            </span>
          </button>
        </div>

        <Tabs<Tab> tabs={TABS} value={tab} onChange={setTab} label="Biblioteca" />

        {tab !== 'genres' && (
          <div className="lib-tools">
            <button className="chip" onClick={() => setSort(sort === 'added' ? 'name' : 'added')} aria-label="Cambiar orden">
              <Icon name="swap_vert" size={18} /> {sort === 'added' ? 'Fecha añadida' : 'Nombre'}
            </button>
            <span className="grow" />
            {tab !== 'songs' && (
              <>
                <button className={`iconbtn${layout === 'grid' ? ' on' : ''}`} onClick={() => changeLayout('grid')} aria-label="Ver en cuadrícula" aria-pressed={layout === 'grid'}>
                  <Icon name="grid_view" />
                </button>
                <button className={`iconbtn${layout === 'list' ? ' on' : ''}`} onClick={() => changeLayout('list')} aria-label="Ver en lista" aria-pressed={layout === 'list'}>
                  <Icon name="view_list" />
                </button>
              </>
            )}
          </div>
        )}

        {tab === 'songs' &&
          (sortedSongs.length ? (
            <TrackList tracks={sortedSongs} onPlay={(i) => playTracks(sortedSongs, i)} />
          ) : (
            <StateBox icon="music_note" title="Todavía no hay canciones">
              Las que descargues o escuches en este ordenador aparecen aquí.
            </StateBox>
          ))}

        {tab === 'genres' &&
          (genres === null ? (
            <div className="loading-line" aria-label="Cargando" />
          ) : genres.length ? (
            <div className="libgrid">
              {genres.map((g) => (
                <button
                  key={g.genre}
                  className="genre-tile"
                  style={{ background: `linear-gradient(135deg, hsl(${hueOf(g.genre)} 45% 38%), hsl(${(hueOf(g.genre) + 40) % 360} 50% 18%))` }}
                  onClick={() => {
                    useUi.getState().setSearchQuery(g.genre)
                    navigate('search')
                  }}
                >
                  {g.genre}
                  <small>{Math.round(g.share * 100)} % de lo que escuchas</small>
                </button>
              ))}
            </div>
          ) : (
            <StateBox icon="category" title="Aún no sé tus géneros">
              Escucha unas cuantas canciones y te los enseño.
            </StateBox>
          ))}

        {tab !== 'songs' && tab !== 'genres' && (
          <>
            {!linked && (
              <StateBox
                icon="phonelink"
                title="Vincula tu móvil para ver tu biblioteca"
                action={
                  <button className="btn filled" onClick={() => navigate('settings')}>
                    Vincular
                  </button>
                }
              >
                Tus playlists, tus álbumes y tus artistas llegan desde Dezzy en el móvil.
              </StateBox>
            )}
            {linked && library === null && <div className="loading-line" aria-label="Cargando" />}
            {linked && library && !library.ok && (
              <StateBox icon="cloud_off" title="No he podido cargar tu biblioteca" action={<button className="btn tonal" onClick={load}>Reintentar</button>}>
                {library.message}
              </StateBox>
            )}
            {linked && error && (
              <div className="banner">
                <Icon name="error" />
                <span>Falta una parte de tu biblioteca. {error}</span>
                <button className="btn tonal" onClick={load}>
                  Reintentar
                </button>
              </div>
            )}
            {linked && library?.ok && byTab.length === 0 && (
              <StateBox icon="library_music" title="Nada por aquí">
                Guarda {tab === 'albums' ? 'álbumes' : tab === 'artists' ? 'artistas' : 'playlists'} en el móvil y aparecerán aquí.
              </StateBox>
            )}
            {byTab.length > 0 &&
              (layout === 'grid' ? (
                <div className="libgrid">
                  {byTab.map((item) => (
                    <Card key={item.id} item={item} icon={LIKED.has(item.id) ? 'favorite' : tab === 'artists' ? 'person' : 'queue_music'} />
                  ))}
                </div>
              ) : (
                <div>
                  {byTab.map((item) => (
                    <button key={item.id} className="lib-row" onClick={() => openItem(item)}>
                      <Thumb src={item.thumbnail} icon={tab === 'artists' ? 'person' : 'queue_music'} round={item.type === 'artist'} />
                      <span className="grow">
                        <b>{item.title}</b>
                        <small>{item.subtitle}</small>
                      </span>
                    </button>
                  ))}
                </div>
              ))}
          </>
        )}
      </div>
    </>
  )
}
