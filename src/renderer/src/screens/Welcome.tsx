import { useEffect, useState, type ReactNode } from 'react'
import type { MusicItem } from '@shared/music'
import { Avatar } from '../components/Brand'
import {
  AppleMusicIcon,
  DeezerIcon,
  SoundCloudIcon,
  SpotifyIcon,
  TidalIcon,
  YouTubeMusicIcon,
} from '../components/BrandIcons'
import { Icon } from '../components/Icon'
import { LinkPanel } from '../components/LinkPanel'
import { isLinked, linkedProfile, useAccounts } from '../store/accounts'
import { useUi } from '../store/ui'

interface WelcomePlatformSpec {
  id: 'yt' | 'sp' | 'dz' | 'sc' | 'am' | 'td'
  name: string
  subtitle: string
  gradient: string
  accent: string
  icon: ReactNode
}

const PLATFORMS: WelcomePlatformSpec[] = [
  {
    id: 'yt',
    name: 'YouTube Music',
    subtitle: 'Tu inicio, mixes y videoclips',
    gradient: 'linear-gradient(135deg, #4A1010 0%, #2E1414 55%, #1C1A1A 100%)',
    accent: '#FFFFFF',
    icon: <YouTubeMusicIcon size={18} />,
  },
  {
    id: 'sp',
    name: 'Spotify',
    subtitle: 'Playlists, me gusta y artistas',
    gradient: 'linear-gradient(135deg, #0F3D22 0%, #162B1D 55%, #1C1A1A 100%)',
    accent: '#1ED760',
    icon: <SpotifyIcon size={18} />,
  },
  {
    id: 'dz',
    name: 'Deezer',
    subtitle: 'Favoritas, playlists e ISRC preciso',
    gradient: 'linear-gradient(135deg, #3A1554 0%, #241333 55%, #1C1A1A 100%)',
    accent: '#A238FF',
    icon: <DeezerIcon size={18} />,
  },
  {
    id: 'sc',
    name: 'SoundCloud',
    subtitle: 'Tus Me gusta, remixes y sets',
    gradient: 'linear-gradient(135deg, #4F2009 0%, #2E180F 55%, #1C1A1A 100%)',
    accent: '#FF5500',
    icon: <SoundCloudIcon size={18} />,
  },
  {
    id: 'am',
    name: 'Apple Music',
    subtitle: 'Canciones y listas de tu cuenta Apple',
    gradient: 'linear-gradient(135deg, #4E0E1D 0%, #2D121A 55%, #1C1A1A 100%)',
    accent: '#FA243C',
    icon: <AppleMusicIcon size={18} />,
  },
  {
    id: 'td',
    name: 'Tidal',
    subtitle: 'Pistas favoritas, playlists y álbumes',
    gradient: 'linear-gradient(135deg, #0D2F3B 0%, #132127 55%, #1C1A1A 100%)',
    accent: '#00FFFF',
    icon: <TidalIcon size={18} />,
  },
]

interface Tile {
  key: string
  name: string
  sub: string
  thumb: string | null
  round: boolean
}

/** Artistas y portadas del inicio de YouTube Music: los de tu cuenta o, sin ella, los generales del país. */
function tilesFrom(items: MusicItem[]): Tile[] {
  const seen = new Set<string>()
  const artists: Tile[] = []
  const covers: Tile[] = []
  for (const item of items) {
    if (!item.thumbnail || seen.has(item.id)) continue
    seen.add(item.id)
    if (item.type === 'artist') {
      artists.push({ key: item.id, name: item.title, sub: 'Artista', thumb: item.thumbnail, round: true })
    } else if (item.type === 'album' || item.type === 'song') {
      covers.push({ key: item.id, name: item.title, sub: item.subtitle.split('•')[0]?.trim() ?? '', thumb: item.thumbnail, round: false })
    }
  }
  // Artistas en círculo con alguna portada cuadrada entre medias.
  const out: Tile[] = []
  let a = 0
  let c = 0
  while (out.length < 18 && (a < artists.length || c < covers.length)) {
    const coverTurn = out.length % 4 === 3 || a >= artists.length
    if (coverTurn && c < covers.length) out.push(covers[c++])
    else if (a < artists.length) out.push(artists[a++])
    else out.push(covers[c++])
  }
  return out
}

/** Sin conexión: los degradados de siempre. */
const FALLBACK: Tile[] = Array.from({ length: 18 }, (_, i) => ({
  key: `g${i}`,
  name: '',
  sub: '',
  thumb: null,
  round: i % 4 !== 3,
}))

function Ribbon({ tiles, className }: { tiles: Tile[]; className: string }) {
  // Se duplica la fila para que el desplazamiento no tenga cortes.
  return (
    <div className={`wb-row ${className}`}>
      {[...tiles, ...tiles].map((t, i) => (
        <span
          key={`${t.key}-${i}`}
          className={`wb-art ${t.round ? '' : 'sq'} ${t.thumb ? '' : `grad grad-${(i % 8) + 1}`}`}
          style={t.thumb ? { backgroundImage: `url("${t.thumb}")` } : undefined}
        >
          {t.name && (
            <span>
              {t.name}
              {!t.round && t.sub && <small>{t.sub}</small>}
            </span>
          )}
        </span>
      ))}
    </div>
  )
}

export function WelcomeScreen() {
  const finish = useUi((s) => s.finishOnboarding)
  const accounts = useAccounts((s) => s.accounts)
  const linked = isLinked(accounts)
  const profile = linkedProfile(accounts)
  const [tiles, setTiles] = useState<Tile[]>(FALLBACK)
  const [song, setSong] = useState<MusicItem | null>(null)

  // Al vincular, el inicio pasa a ser el de la cuenta y las cintas cambian con él.
  useEffect(() => {
    let alive = true
    void window.dezzy.music.home().then((res) => {
      if (!alive || !res?.ok) return
      const items = res.sections.flatMap((s) => s.items)
      setSong(items.find((i) => i.type === 'song') ?? null)
      const list = tilesFrom(items)
      if (list.length >= 6) setTiles(list)
      // Sin cuenta el inicio casi no trae artistas: se buscan los de sus canciones.
      if (items.filter((i) => i.type === 'artist').length >= 8) return
      const names = [
        ...new Set(
          items
            .filter((i) => i.type === 'song' || i.type === 'album')
            .map((i) => i.subtitle.split('•')[0]?.split(/,| & | feat\. | y /i)[0]?.trim() ?? '')
            .filter((n) => n && !/^(canción|song|álbum|album|sencillo|single|ep)$/i.test(n)),
        ),
      ].slice(0, 14)
      void window.dezzy.music.artistsByName(names).then((artists) => {
        if (!alive || !artists.length) return
        const more = tilesFrom([...artists, ...items])
        if (more.length >= 6) setTiles(more)
      })
    })
    return () => {
      alive = false
    }
  }, [linked])

  const third = Math.ceil(tiles.length / 3)
  const rows = [tiles.slice(0, third), tiles.slice(third, third * 2), tiles.slice(third * 2)]
  // Una fila corta se rellena con las demás para que las tres ocupen el ancho.
  const filled = rows.map((r, i) => (r.length >= 5 ? r : [...r, ...rows[(i + 1) % 3], ...rows[(i + 2) % 3]].slice(0, 6)))

  return (
    <div className="welcome">
      <section className="welcome-hero wb" aria-hidden="true">
        <div className="wb-rows">
          <Ribbon tiles={filled[0]} className="r1" />
          <Ribbon tiles={filled[1]} className="r2" />
          <Ribbon tiles={filled[2]} className="r3" />
        </div>
        <div className="wb-lyric">
          <small>{song ? `${song.subtitle.split('•')[0]?.trim() || 'Letras'} · ${song.title}` : 'Letras sincronizadas'}</small>
          «Cada verso a su tiempo, como en el móvil»
        </div>
        <div className="wb-like">
          <Icon name="favorite" filled size={18} /> Tus me gusta, en los dos
        </div>
        <h1>Tu música, ahora también en el ordenador</h1>
        <p>Tu biblioteca, tus letras y tus me gusta, igual que en el móvil.</p>
      </section>

      <section className="panel welcome-accounts" aria-labelledby="welcome-title">
        <div className="welcome-platforms" aria-label="Plataformas compatibles en el ecosistema Dezzy">
          {PLATFORMS.map((pl) => {
            const connected =
              (pl.id === 'yt' && accounts.youtube !== null) ||
              (pl.id === 'sp' && accounts.spotify !== null)
            return (
              <div
                key={pl.id}
                className={`wpl-card${connected ? ' connected' : ''}`}
                style={{ background: pl.gradient, borderColor: connected ? pl.accent : undefined }}
              >
                <span className="wpl-ico" style={{ color: pl.accent }}>
                  {pl.icon}
                </span>
                <div className="wpl-text">
                  <b>{pl.name}</b>
                  <small>{pl.subtitle}</small>
                </div>
                <span className={`wpl-pill${connected ? ' on' : ''}`}>
                  {connected ? 'Conectada' : 'Ecosistema'}
                </span>
              </div>
            )
          })}
        </div>

        {linked ? (
          <>
            <h2 id="welcome-title">Todo listo</h2>
            <div className="linked-who">
              <Avatar src={profile.avatar} name={profile.name} size={48} />
              <div>
                <b>{profile.name ?? 'Tu cuenta'}</b>
                <small>
                  <Icon name="check_circle" filled size={16} /> Sincronizado
                  {profile.device ? ` con ${profile.device}` : ' con tu móvil'}
                </small>
              </div>
            </div>
            <p className="hint">Tu catálogo y tu biblioteca ya están en este ordenador.</p>
          </>
        ) : (
          <>
            <h2 id="welcome-title">Vincula tu móvil</h2>
            <p className="hint">
              Dezzy en el ordenador usa las cuentas que ya tienes en el móvil. Aquí no hace falta iniciar sesión.
            </p>
            <LinkPanel />
          </>
        )}
        <div className="welcome-footer">
          <span>{linked ? '' : 'Sin vincular puedes buscar y escuchar, pero no verás tu biblioteca.'}</span>
          <button className={`btn ${linked ? 'filled' : 'text'}`} onClick={finish}>
            {linked ? 'Empezar' : 'Ahora no'}
          </button>
        </div>
      </section>
    </div>
  )
}
