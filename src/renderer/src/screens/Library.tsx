import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { LibraryResult, MusicItem, Track } from '@shared/music'
import type { DownloadsState, GenreShare, PlayCount } from '@shared/sections'
import { Card } from '../components/Card'
import { Icon } from '../components/Icon'
import { StateBox, Thumb, hueOf } from '../components/Section'
import { TrackList } from '../components/TrackList'
import { openItem, playItem } from '../lib/open'
import { isLinked, useAccounts } from '../store/accounts'
import { mergeLiked, useLikes } from '../store/likes'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'

const LIKED = new Set(['LM', 'sp:liked'])

type Tab = 'playlists' | 'albums' | 'artists' | 'songs' | 'genres'
type Sort = 'added' | 'name'
/** Accesos rápidos que abren una lista dentro de la biblioteca. */
type View = 'tabs' | 'top' | 'recent'

const TABS: { id: Tab; label: string }[] = [
  { id: 'playlists', label: 'Playlists' },
  { id: 'albums', label: 'Álbumes' },
  { id: 'artists', label: 'Artistas' },
  { id: 'songs', label: 'Canciones' },
  { id: 'genres', label: 'Géneros' },
]

const VIEW_KEY = 'dezzy.library.layout'

/** Canciones de «Me gusta» para la tarjeta grande; se piden una vez por sesión. */
let likedCache: { id: string; rev: number; tracks: Track[] } | null = null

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
  const [likedTracks, setLikedTracks] = useState<Track[]>([])
  const [busyLiked, setBusyLiked] = useState(false)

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
  const likedId = liked?.id ?? null

  // Tras dar o quitar un me gusta se vuelve a pedir la lista (con un respiro para que YouTube la actualice).
  const likesRev = useLikes((s) => s.rev)
  useEffect(() => {
    if (!likedId) return
    if (likedCache?.id === likedId) setLikedTracks(likedCache.tracks)
    if (likedCache?.id === likedId && likedCache.rev === likesRev) return
    let alive = true
    const rev = likesRev
    const timer = setTimeout(
      () => {
        void window.dezzy.music
          .collection('playlist', likedId)
          .then((r) => {
            if (!r.ok) return
            likedCache = { id: likedId, rev, tracks: r.tracks }
            if (alive) setLikedTracks(r.tracks)
          })
          .catch(() => {})
      },
      likedCache?.id === likedId ? 4000 : 0,
    )
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [likedId, likesRev])

  const shownLiked = useMemo(() => (likedId === 'LM' ? mergeLiked(likedTracks) : likedTracks), [likedId, likedTracks, likesRev])
  const likedPreview = shownLiked.slice(0, 8)

  async function playLiked() {
    if (shownLiked.length) {
      playTracks(shownLiked, 0, 'Me gusta')
      return
    }
    if (!liked) return
    setBusyLiked(true)
    await playItem(liked).finally(() => setBusyLiked(false))
  }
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
        <div className="scroll lib-a">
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

  const showLinkBox = tab !== 'songs' && tab !== 'genres'
  const grid = layout === 'grid'

  return (
    <div className="scroll lib-a">
      <header className="lib-head">
        <h1>Tu biblioteca</h1>
        <span className="grow" />
        <button className="lib-tool" onClick={() => useUi.getState().openPage('stats')} title="Estadísticas">
          <Icon name="insights" size={20} /> Estadísticas
        </button>
        <button className="lib-tool" onClick={() => useUi.getState().openPlaylistDialog([])} title="Nueva playlist">
          <Icon name="add" size={20} /> Nueva playlist
        </button>
        {tab !== 'genres' && (
          <button className="lib-tool" onClick={() => setSort(sort === 'added' ? 'name' : 'added')} aria-label="Cambiar orden">
            {sort === 'added' ? 'Recientes' : 'Alfabético'} <Icon name="swap_vert" size={20} />
          </button>
        )}
        {tab !== 'songs' && tab !== 'genres' && (
          <>
            <button className={`lib-icon${grid ? ' on' : ''}`} onClick={() => changeLayout('grid')} aria-label="Ver en cuadrícula" aria-pressed={grid} title="Cuadrícula">
              <Icon name="grid_view" size={22} />
            </button>
            <button className={`lib-icon${!grid ? ' on' : ''}`} onClick={() => changeLayout('list')} aria-label="Ver en lista" aria-pressed={!grid} title="Lista">
              <Icon name="view_list" size={22} />
            </button>
          </>
        )}
      </header>

      <div className="lib-chips" role="tablist" aria-label="Biblioteca">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`chip${tab === t.id ? ' on' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'playlists' && (
        <div className={grid ? 'libgrid lib-shortcuts' : 'lib-shortcuts list'}>
          <div className="lib-liked">
            <button
              className="lib-liked-open"
              onClick={() => (liked ? openItem(liked) : navigate('settings'))}
              title={liked ? 'Abrir Me gusta' : 'Vincula tu móvil para ver tus me gusta'}
            >
              <span className="lib-liked-songs">
                {likedPreview.length
                  ? likedPreview.map((t, i) => (
                      <span key={`${t.title}-${i}`}>
                        {t.artists} · <b>{t.title}</b>
                      </span>
                    ))
                  : liked
                    ? 'Tus canciones favoritas, en un solo sitio.'
                    : 'Vincula tu móvil y aquí tendrás tus canciones favoritas.'}
              </span>
              <b className="lib-liked-title">Me gusta</b>
              <small>{liked ? liked.subtitle || 'Tus canciones favoritas' : 'Vincula tu móvil'}</small>
            </button>
            {liked && (
              <button className="coll-play lib-liked-play" aria-label="Reproducir Me gusta" title="Reproducir" disabled={busyLiked} onClick={() => void playLiked()}>
                {busyLiked ? <span className="spinner" /> : <Icon name="play_arrow" filled size={30} />}
              </button>
            )}
          </div>
          <Shortcut icon="download_done" cls="s-dl" title="Descargas" sub={`${offline.length} ${offline.length === 1 ? 'canción' : 'canciones'}`} onClick={() => navigate('downloads')} />
          <Shortcut icon="trending_up" cls="s-top" title="Mi top 50" sub="Lo que más escuchas" onClick={() => setView('top')} />
          <Shortcut icon="history" cls="s-recent" title="En caché" sub="Escuchadas hace poco" onClick={() => setView('recent')} />
          {/* En cuadrícula, las playlists siguen en la misma rejilla que los accesos. */}
          {grid &&
            byTab
              .filter((item) => !LIKED.has(item.id))
              .map((item) => <Card key={item.id} item={item} icon="queue_music" />)}
        </div>
      )}

      {tab === 'songs' &&
        (sortedSongs.length ? (
          <TrackList tracks={sortedSongs} header onPlay={(i) => playTracks(sortedSongs, i)} />
        ) : (
          <StateBox icon="music_note" title="Todavía no hay canciones">
            Las que descargues o escuches en este ordenador aparecen aquí.
          </StateBox>
        ))}

      {tab === 'genres' &&
        (genres === null ? (
          <div className="loading-line" aria-label="Cargando" />
        ) : genres.length ? (
          <div className="explore-grid">
            {genres.map((g) => (
              <button
                key={g.genre}
                className="explore-tile"
                style={{ '--h': hueOf(g.genre) } as CSSProperties}
                onClick={() => {
                  useUi.getState().setSearchQuery(g.genre)
                  useUi.getState().openPage('search')
                }}
              >
                <span>
                  {g.genre}
                  <small className="lib-genre-share">{Math.round(g.share * 100)} % de lo que escuchas</small>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <StateBox icon="category" title="Aún no sé tus géneros">
            Escucha unas cuantas canciones y te los enseño.
          </StateBox>
        ))}

      {showLinkBox && (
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
            (grid ? (
              tab !== 'playlists' && <div className="libgrid lib-cards">
                {byTab
                  .filter((item) => !LIKED.has(item.id))
                  .map((item) => (
                    <Card key={item.id} item={item} icon={tab === 'artists' ? 'person' : 'queue_music'} />
                  ))}
              </div>
            ) : (
              <div className="lib-list">
                {byTab.map((item) => (
                  <button key={item.id} className="lib-row" onClick={() => openItem(item)}>
                    <Thumb src={item.thumbnail} icon={LIKED.has(item.id) ? 'favorite' : tab === 'artists' ? 'person' : 'queue_music'} round={item.type === 'artist'} />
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
  )
}

function Shortcut({ icon, cls, title, sub, onClick }: { icon: string; cls: string; title: string; sub: string; onClick(): void }) {
  return (
    <button className={`card lib-shortcut ${cls}`} onClick={onClick}>
      <span className="card-cover">
        <Icon name={icon} filled size={56} />
      </span>
      <b>{title}</b>
      <small>{sub}</small>
    </button>
  )
}
