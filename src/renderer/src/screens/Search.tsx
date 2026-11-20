import { useEffect, useState, type CSSProperties } from 'react'
import type { MusicItem, SearchResult, Track } from '@shared/music'
import { Card } from '../components/Card'
import { Icon } from '../components/Icon'
import { hueOf } from '../components/Section'
import { TrackList } from '../components/TrackList'
import { hiRes } from '../lib/art'
import { openItem, playItem } from '../lib/open'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'

type Kind = 'all' | 'songs' | 'artists' | 'albums' | 'playlists'
const KINDS: { id: Kind; label: string }[] = [
  { id: 'all', label: 'Todo' },
  { id: 'songs', label: 'Canciones' },
  { id: 'artists', label: 'Artistas' },
  { id: 'albums', label: 'Álbumes' },
  { id: 'playlists', label: 'Playlists' },
]

/** Géneros de reserva si YouTube Music no da sus filtros de ánimo (sin cuenta o sin red). */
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
  const playTracks = usePlayer((s) => s.playTracks)
  const playRadio = usePlayer((s) => s.playRadio)
  const [busy, setBusy] = useState(false)
  const title = best.kind === 'song' ? best.track.title : best.item.title
  const thumb = best.kind === 'song' ? best.track.thumbnail : best.item.thumbnail
  const round = best.kind === 'item' && best.item.type === 'artist'
  const label = best.kind === 'song' ? 'Canción' : TYPE[best.item.type]
  const sub = best.kind === 'song' ? best.track.artists : best.item.type === 'artist' ? '' : best.item.subtitle
  return (
    <div className="search-best">
      <button className="search-best-open" onClick={() => (best.kind === 'song' ? playTracks([best.track], 0) : openItem(best.item))}>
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

let genreCache: string[] | null = null

/** «Explorar todo»: géneros y estados de ánimo como tarjetas de color con una portada inclinada. */
function Explore() {
  const exploreGenre = useUi((s) => s.exploreGenre)
  const setQuery = useUi((s) => s.setSearchQuery)
  const [genres, setGenres] = useState<string[] | null>(genreCache)
  const [covers, setCovers] = useState<string[]>([])

  useEffect(() => {
    let alive = true
    if (!genreCache) {
      void window.dezzy.music
        .home(null)
        .then((r) => {
          genreCache = r.ok && r.filters.length ? r.filters : null
          if (alive) setGenres(genreCache ?? [])
        })
        .catch(() => alive && setGenres([]))
    }
    void window.dezzy.history
      .recent(40)
      .then((list) => {
        if (!alive) return
        const seen = new Set<string>()
        const out: string[] = []
        for (const p of list) {
          const t = p.track.thumbnail
          if (t && !seen.has(t)) {
            seen.add(t)
            out.push(t)
          }
        }
        setCovers(out)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const yt = genres ?? []
  const plain = (g: string) => g.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const known = new Set(yt.map(plain))
  const list: [string, boolean][] = [...yt.map((g): [string, boolean] => [g, true]), ...MORE_GENRES.filter((g) => !known.has(plain(g))).map((g): [string, boolean] => [g, false])]
  return (
    <section className="shelf" aria-label="Explorar todo">
      <div className="shelf-head">
        <h2>Explorar todo</h2>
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
  )
}

export function SearchScreen() {
  const query = useUi((s) => s.searchQuery)
  const playTracks = usePlayer((s) => s.playTracks)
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
                      <TrackList tracks={ok.songs.slice(0, 4)} showAlbum={false} onPlay={(i) => playTracks(ok.songs, i)} />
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
              <TrackList tracks={ok.songs} header onPlay={(i) => playTracks(ok.songs, i)} />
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
