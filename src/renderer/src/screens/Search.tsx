import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { MusicItem, SearchResult, Track } from '@shared/music'
import { Card } from '../components/Card'
import { Icon } from '../components/Icon'
import { hueOf } from '../components/Section'
import { TrackList } from '../components/TrackList'
import { hiRes } from '../lib/art'
import { openItem, playItem } from '../lib/open'
import { currentTrack, usePlayer } from '../store/player'
import { useUi, type Route } from '../store/ui'

type Kind = 'all' | 'songs' | 'artists' | 'albums' | 'playlists'
const KINDS: { id: Kind; label: string }[] = [
  { id: 'all', label: 'Todo' },
  { id: 'songs', label: 'Canciones' },
  { id: 'artists', label: 'Artistas' },
  { id: 'albums', label: 'Álbumes' },
  { id: 'playlists', label: 'Playlists' },
]

/** Géneros, épocas y momentos que se buscan al pulsarlos (detrás de los de YouTube Music). */
const MORE_GENRES = [
  'Pop', 'Urbano latino', 'Reguetón', 'Rock', 'Hip-hop', 'Rap', 'Trap', 'R&B',
  'Electrónica', 'House', 'Techno', 'Dance', 'Indie', 'Alternativa', 'Metal', 'Punk',
  'Jazz', 'Blues', 'Soul', 'Funk', 'Disco', 'Clásica', 'Bandas sonoras', 'Lo-fi',
  'Relax', 'Concentración', 'Para dormir', 'Para entrenar', 'Fiesta', 'Romance', 'Desamor', 'Tristeza',
  'Felicidad', 'Chill', 'En el coche', 'Para cocinar', 'Gaming', 'Anime', 'K-pop', 'J-pop',
  'Latino', 'Salsa', 'Bachata', 'Merengue', 'Cumbia', 'Regional mexicano', 'Corridos', 'Banda',
  'Mariachi', 'Flamenco', 'Pop en español', 'Rock en español', 'Baladas', 'Bolero', 'Tango', 'Bossa nova',
  'Samba', 'Afrobeats', 'Amapiano', 'Dancehall', 'Reggae', 'Country', 'Folk', 'Gospel',
  'Cristiana', 'Infantil', 'Navidad', 'Años 60', 'Años 70', 'Años 80', 'Años 90', 'Años 2000',
  'Años 2010', 'Éxitos de hoy', 'Virales', 'Acústico', 'Instrumental', 'Piano', 'Ópera', 'Drum and bass',
  'Dubstep', 'Synthwave', 'Phonk', 'Grunge', 'Emo', 'Ska', 'Trova', 'Cantautores',
  'Podcasts', 'Meditación', 'Yoga', 'Estudiar', 'Mañanas', 'Noche', 'Verano', 'Lluvia',
]

function Shelf({ title, items, onMore }: { title: string; items: MusicItem[]; onMore?: () => void }) {
  if (!items.length) return null
  return (
    <section className="shelf" aria-label={title}>
      <div className="shelf-head row">
        <h2>{title}</h2>
        {onMore && (
          <button className="search-more" onClick={onMore}>
            Mostrar todo
          </button>
        )}
      </div>
      <div className="cards">
        {items.map((item) => (
          <Card key={item.id} item={item} icon={item.type === 'artist' ? 'person' : 'album'} />
        ))}
      </div>
    </section>
  )
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()

type Best = { kind: 'item'; item: MusicItem } | { kind: 'song'; track: Track }

/** «Mejor resultado»: el artista si su nombre es lo buscado; si no, la canción que empieza igual; si no, lo primero que haya. */
function bestOf(query: string, r: Extract<SearchResult, { ok: true }>): Best | null {
  const q = norm(query)
  const artist = r.artists.find((a) => norm(a.title) === q)
  if (artist) return { kind: 'item', item: artist }
  const song = r.songs.find((s) => norm(s.title).startsWith(q))
  if (song) return { kind: 'song', track: song }
  if (r.artists[0]) return { kind: 'item', item: r.artists[0] }
  if (r.songs[0]) return { kind: 'song', track: r.songs[0] }
  const other = r.albums[0] ?? r.playlists[0]
  return other ? { kind: 'item', item: other } : null
}

const TYPE: Record<MusicItem['type'], string> = { song: 'Canción', video: 'Vídeo', album: 'Álbum', playlist: 'Playlist', artist: 'Artista', other: '' }

function BestCard({ best }: { best: Best }) {
  const playRadio = usePlayer((s) => s.playRadio)
  const [busy, setBusy] = useState(false)
  const title = best.kind === 'song' ? best.track.title : best.item.title
  const thumb = best.kind === 'song' ? best.track.thumbnail : best.item.thumbnail
  const round = best.kind === 'item' && best.item.type === 'artist'
  const label = best.kind === 'song' ? 'Canción' : TYPE[best.item.type]
  const sub = best.kind === 'song' ? best.track.artists : best.item.type === 'artist' ? '' : best.item.subtitle
  return (
    <div className="search-best">
      <button className="search-best-open" onClick={() => (best.kind === 'song' ? playRadio(best.track) : openItem(best.item))}>
        <span className={`search-best-art${round ? ' round' : ''}`}>
          {thumb ? <img src={hiRes(thumb, 240)} alt="" referrerPolicy="no-referrer" /> : <Icon name={round ? 'person' : 'music_note'} size={44} />}
        </span>
        <b>{title}</b>
        <span className="search-best-meta">
          {sub && <span>{sub}</span>}
          <span className="pill">{label}</span>
        </span>
      </button>
      <button
        className="coll-play search-best-play"
        aria-label={`Reproducir ${title}`}
        title="Reproducir"
        disabled={busy}
        onClick={() => {
          if (best.kind === 'song') {
            playRadio(best.track)
            return
          }
          setBusy(true)
          void playItem(best.item).finally(() => setBusy(false))
        }}
      >
        {busy ? <span className="spinner" /> : <Icon name="play_arrow" filled size={32} />}
      </button>
    </div>
  )
}

interface ShortItem {
  id: string
  badge: string
  track: Track
}

interface DynamicArtist {
  id: string
  name: string
  thumbnail: string | null
  badge: string
  subtitle: string
  highlighted: boolean
  item: MusicItem
}

interface MomentCase {
  key: string
  tag: string
  title: string
  subtitle: string
  icon: string
  grad: string
  action: () => void
}

let genreCache: string[] | null = null

/** Vista dinámica de «Buscar» estilo Spotify mejorado (Shorts, Artistas, Momentos y Géneros). */
function Explore() {
  const exploreGenre = useUi((s) => s.exploreGenre)
  const setQuery = useUi((s) => s.setSearchQuery)
  const openArtist = useUi((s) => s.openArtist)
  const navigate = useUi((s) => s.navigate)
  const activeTrack = usePlayer(currentTrack)
  const isPlaying = usePlayer((s) => s.status === 'playing')
  const playRadio = usePlayer((s) => s.playRadio)
  const toggle = usePlayer((s) => s.toggle)
  const addToQueue = usePlayer((s) => s.addToQueue)

  const [genres, setGenres] = useState<string[] | null>(genreCache)
  const [covers, setCovers] = useState<string[]>([])
  const [shorts, setShorts] = useState<ShortItem[]>([])
  const [artists, setArtists] = useState<DynamicArtist[]>([])

  useEffect(() => {
    let alive = true

    const homePromise = window.dezzy.music.home(null).catch(() => null)
    const historyPromise = window.dezzy.history.recent(40).catch(() => [])
    const libPromise = window.dezzy.music.library().catch(() => null)

    void homePromise.then((r) => {
      if (!alive || !r?.ok) return
      if (!genreCache && r.filters.length) {
        genreCache = r.filters
        setGenres(genreCache)
      } else if (genreCache === null) {
        setGenres([])
      }
    })

    void Promise.all([historyPromise, homePromise, libPromise]).then(([recentList, homeRes, libRes]) => {
      if (!alive) return

      // Portadas para las tarjetas inclinadas de géneros
      const coverSeen = new Set<string>()
      const coverUrls: string[] = []
      for (const p of recentList) {
        const t = p.track.thumbnail
        if (t && !coverSeen.has(t)) {
          coverSeen.add(t)
          coverUrls.push(t)
        }
      }
      setCovers(coverUrls)

      // 1. Shorts musicales (9:16): mezcla de inicio + historial reciente
      const shortMap = new Map<string, ShortItem>()
      const pushShort = (t: Track, badge: string) => {
        const id = t.videoId ?? `${t.title}|${t.artists}`
        if (!t.thumbnail || shortMap.has(id) || shortMap.size >= 14) return
        shortMap.set(id, { id, badge, track: t })
      }
      if (homeRes?.ok) {
        for (const sec of homeRes.sections) {
          for (const item of sec.items) {
            if (item.type === 'song') {
              pushShort(
                {
                  videoId: item.id,
                  title: item.title,
                  artists: item.subtitle.split('•')[0]?.trim() || 'Dezzy',
                  album: null,
                  thumbnail: item.thumbnail,
                  duration: null,
                },
                'PARA TI',
              )
            }
          }
        }
      }
      for (const p of recentList) {
        pushShort(p.track, 'TU TOP')
      }
      setShorts([...shortMap.values()])

      // 2. Tarjetas dinámicas de artistas: biblioteca + inicio
      const artMap = new Map<string, DynamicArtist>()
      if (libRes?.ok) {
        for (const sh of libRes.shelves) {
          for (const item of sh.items) {
            if (item.type === 'artist' && item.thumbnail && !artMap.has(item.id) && artMap.size < 12) {
              artMap.set(item.id, {
                id: item.id,
                name: item.title,
                thumbnail: item.thumbnail,
                badge: 'FAVORITO',
                subtitle: item.subtitle || 'En tu biblioteca',
                highlighted: true,
                item,
              })
            }
          }
        }
      }
      if (homeRes?.ok) {
        for (const sec of homeRes.sections) {
          for (const item of sec.items) {
            if (item.type === 'artist' && item.thumbnail && !artMap.has(item.id) && artMap.size < 12) {
              artMap.set(item.id, {
                id: item.id,
                name: item.title,
                thumbnail: item.thumbnail,
                badge: 'DESCUBRE',
                subtitle: item.subtitle || 'Artista',
                highlighted: false,
                item,
              })
            }
          }
        }
      }
      setArtists([...artMap.values()])
    })

    return () => {
      alive = false
    }
  }, [])

  const momentCases = useMemo<MomentCase[]>(() => {
    const hour = new Date().getHours()
    const [momentTitle, momentSub, momentGrad] =
      hour >= 5 && hour <= 11
        ? ['Mañana con ritmo', 'Energía para empezar', 'linear-gradient(135deg, #AA4B1B, #E07A2E)']
        : hour >= 12 && hour <= 18
          ? ['Tarde de flow', 'Para acompañar tu día', 'linear-gradient(135deg, #155E63, #2AA198)']
          : ['Noche de neón', 'Vibras nocturnas', 'linear-gradient(135deg, #6A1B4D, #C83E6B)']

    const go = (route: Route) => () => navigate(route)
    return [
      {
        key: 'moment',
        tag: 'PARA ESTE MOMENTO',
        title: momentTitle,
        subtitle: momentSub,
        icon: 'auto_awesome',
        grad: momentGrad,
        action: () => exploreGenre(hour >= 19 || hour < 5 ? 'Chill' : 'Energía'),
      },
      {
        key: 'dj',
        tag: 'DJ DEZZY',
        title: 'Mix con IA',
        subtitle: 'Basado en tus gustos',
        icon: 'graphic_eq',
        grad: 'linear-gradient(135deg, #124E57, #2A9D8F)',
        action: go('dj'),
      },
      {
        key: 'charts',
        tag: 'VIRAL HOY',
        title: 'Éxitos y Tops',
        subtitle: 'Lo más escuchado',
        icon: 'trending_up',
        grad: 'linear-gradient(135deg, #2B3A67, #5C6BC0)',
        action: go('rankings'),
      },
      {
        key: 'videos',
        tag: 'VIDEOCLIPS',
        title: 'Top Videos',
        subtitle: 'Los más vistos',
        icon: 'slow_motion_video',
        grad: 'linear-gradient(135deg, #4A2559, #9C47B0)',
        action: go('rankings'),
      },
      {
        key: 'new',
        tag: 'NOVEDADES',
        title: 'Estrenos',
        subtitle: 'Álbumes y sencillos',
        icon: 'new_release',
        grad: 'linear-gradient(135deg, #5F3711, #C67D24)',
        action: () => setQuery('Novedades'),
      },
      {
        key: 'map',
        tag: 'RADAR GLOBAL',
        title: 'Mapa musical',
        subtitle: 'Qué suena cerca',
        icon: 'public',
        grad: 'linear-gradient(135deg, #1E3A2F, #2E8B57)',
        action: go('map'),
      },
    ]
  }, [exploreGenre, navigate, setQuery])

  const yt = genres ?? []
  const plain = (g: string) => g.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const known = new Set(yt.map(plain))
  const list: [string, boolean][] = [
    ...yt.map((g): [string, boolean] => [g, true]),
    ...MORE_GENRES.filter((g) => !known.has(plain(g))).map((g): [string, boolean] => [g, false]),
  ]

  return (
    <div className="search-home">
      {shorts.length > 0 && (
        <section className="shelf" aria-label="Shorts para ti">
          <div className="shelf-head row">
            <h2>Shorts para ti</h2>
            <span className="sh-tag">Toca para escuchar</span>
          </div>
          <div className="sh-shorts-row">
            {shorts.map((s) => {
              const active = Boolean(activeTrack?.videoId && activeTrack.videoId === s.track.videoId)
              const playing = active && isPlaying
              return (
                <div
                  key={s.id}
                  className={`sh-short${active ? ' on' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => (active ? toggle() : playRadio(s.track))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      if (active) toggle()
                      else playRadio(s.track)
                    }
                  }}
                >
                  {s.track.thumbnail && <img src={hiRes(s.track.thumbnail, 544)} alt="" loading="lazy" referrerPolicy="no-referrer" />}
                  <div className="sh-short-veil" />
                  <div className="sh-short-bars" aria-hidden="true">
                    <span className={active ? 'on' : undefined} />
                    <span />
                    <span />
                  </div>
                  <span className="sh-short-badge">{s.badge}</span>
                  <span className="sh-short-play" aria-hidden="true">
                    <Icon name={playing ? 'pause' : 'play_arrow'} filled size={24} />
                  </span>
                  <div className="sh-short-foot">
                    <b>{s.track.title}</b>
                    <div>
                      <small>{s.track.artists}</small>
                      <button
                        type="button"
                        className="sh-short-add"
                        title="Añadir a la cola"
                        aria-label={`Añadir ${s.track.title} a la cola`}
                        onClick={(e) => {
                          e.stopPropagation()
                          addToQueue(s.track)
                          useUi.getState().showToast('Añadida a la cola')
                        }}
                      >
                        <Icon name="playlist_add" size={16} />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {artists.length > 0 && (
        <section className="shelf" aria-label="Artistas que te gustarán">
          <div className="shelf-head">
            <h2>Artistas que te gustarán</h2>
          </div>
          <div className="sh-artists-row">
            {artists.map((a) => (
              <div
                key={a.id}
                className={`sh-artist-card${a.highlighted ? ' hi' : ''}`}
                role="button"
                tabIndex={0}
                onClick={() => openArtist({ id: a.id, name: a.name, thumbnail: a.thumbnail })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') openArtist({ id: a.id, name: a.name, thumbnail: a.thumbnail })
                }}
              >
                <div className="sh-artist-pic">
                  {a.thumbnail ? (
                    <img src={hiRes(a.thumbnail, 320)} alt="" loading="lazy" referrerPolicy="no-referrer" />
                  ) : (
                    <Icon name="person" size={38} />
                  )}
                  <span className="sh-artist-badge">{a.badge}</span>
                </div>
                <b>{a.name}</b>
                <small>{a.subtitle}</small>
                <button
                  type="button"
                  className="sh-artist-mix"
                  onClick={(e) => {
                    e.stopPropagation()
                    void playItem(a.item)
                  }}
                >
                  <Icon name="play_arrow" filled size={15} />
                  Mix
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="shelf" aria-label="Descubre por momento">
        <div className="shelf-head row">
          <h2>Descubre por momento</h2>
          <span className="sh-tag">Explorar</span>
        </div>
        <div className="sh-moments-grid">
          {momentCases.map((m) => (
            <button key={m.key} type="button" className="sh-moment" style={{ background: m.grad }} onClick={m.action}>
              <span className="sh-moment-ico" aria-hidden="true">
                <Icon name={m.icon} size={26} />
              </span>
              <span className="sh-moment-tag">{m.tag}</span>
              <b>{m.title}</b>
              <small>{m.subtitle}</small>
            </button>
          ))}
        </div>
      </section>

      <section className="shelf" aria-label="Explorar todo">
        <div className="shelf-head">
          <h2>Estados de ánimo y géneros</h2>
        </div>
        <div className="explore-grid">
          {genres === null
            ? Array.from({ length: 10 }, (_, k) => <span key={k} className="explore-tile skeleton" aria-hidden="true" />)
            : list.map(([name, fromYt], i) => (
                <button
                  key={name}
                  className="explore-tile"
                  style={{ '--h': hueOf(name) } as CSSProperties}
                  onClick={() => (fromYt ? exploreGenre(name) : setQuery(name))}
                >
                  <span>{name}</span>
                  {covers.length > 0 && <img src={hiRes(covers[i % covers.length], 160)} alt="" loading="lazy" referrerPolicy="no-referrer" />}
                </button>
              ))}
        </div>
      </section>
    </div>
  )
}

export function SearchScreen() {
  const query = useUi((s) => s.searchQuery)
  const playRadio = usePlayer((s) => s.playRadio)
  const [result, setResult] = useState<SearchResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [kind, setKind] = useState<Kind>('all')

  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setResult(null)
      setLoading(false)
      setKind('all')
      return
    }
    setLoading(true)
    let cancelled = false
    const timer = setTimeout(() => {
      void window.dezzy.music.search(q).then((r) => {
        if (cancelled) return
        setResult(r)
        setLoading(false)
      })
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query])

  const q = query.trim()
  const ok = q && result?.ok ? result : null
  const nothing = ok && !ok.songs.length && !ok.albums.length && !ok.artists.length && !ok.playlists.length
  const best = ok ? bestOf(q, ok) : null
  const kindEmpty = ok && kind !== 'all' && !(kind === 'songs' ? ok.songs : ok[kind]).length

  return (
    <div className="scroll search-a">
      {!q && <Explore />}
      {q && (
        <div className="search-chips" role="tablist" aria-label="Tipo de resultado">
          {KINDS.map((k) => (
            <button key={k.id} role="tab" aria-selected={kind === k.id} className={`chip${kind === k.id ? ' on' : ''}`} onClick={() => setKind(k.id)}>
              {k.label}
            </button>
          ))}
        </div>
      )}
      {q && loading && !result && <div className="loading-line" aria-label="Buscando" />}
      {q && result && !result.ok && (
        <div className="empty">
          <Icon name="cloud_off" size={40} />
          <b>La búsqueda falló</b>
          <span>{result.message}</span>
        </div>
      )}
      {ok && (
        <div className={loading ? 'dim' : undefined}>
          {kind === 'all' && (
            <>
              {(best || ok.songs.length > 0) && (
                <div className="search-top">
                  {best && (
                    <section aria-label="Mejor resultado">
                      <div className="shelf-head">
                        <h2>Mejor resultado</h2>
                      </div>
                      <BestCard best={best} />
                    </section>
                  )}
                  {ok.songs.length > 0 && (
                    <section aria-label="Canciones">
                      <div className="shelf-head row">
                        <h2>Canciones</h2>
                        {ok.songs.length > 4 && (
                          <button className="search-more" onClick={() => setKind('songs')}>
                            Mostrar todo
                          </button>
                        )}
                      </div>
                      <TrackList tracks={ok.songs.slice(0, 4)} showAlbum={false} onPlay={(i) => playRadio(ok.songs[i])} />
                    </section>
                  )}
                </div>
              )}
              <Shelf title="Artistas" items={ok.artists} onMore={ok.artists.length > 6 ? () => setKind('artists') : undefined} />
              <Shelf title="Álbumes" items={ok.albums} onMore={ok.albums.length > 6 ? () => setKind('albums') : undefined} />
              <Shelf title="Playlists" items={ok.playlists} onMore={ok.playlists.length > 6 ? () => setKind('playlists') : undefined} />
            </>
          )}
          {kind === 'songs' && ok.songs.length > 0 && (
            <section className="shelf" aria-label="Canciones">
              <TrackList tracks={ok.songs} header onPlay={(i) => playRadio(ok.songs[i])} />
            </section>
          )}
          {(kind === 'artists' || kind === 'albums' || kind === 'playlists') && (
            <div className="libgrid search-grid">
              {ok[kind].map((item) => (
                <Card key={item.id} item={item} icon={item.type === 'artist' ? 'person' : 'album'} />
              ))}
            </div>
          )}
          {(nothing || kindEmpty) && (
            <div className="empty">
              <Icon name="search_off" size={40} />
              <b>Sin resultados</b>
              <span>Prueba con otras palabras.</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
