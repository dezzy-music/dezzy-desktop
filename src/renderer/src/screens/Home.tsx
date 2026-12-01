import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { dominantColor } from '../lib/palette'
import { hiRes } from '../lib/art'
import type { HomeResult, MusicSection } from '@shared/music'
import { Card } from '../components/Card'
import GlassIcons from '../components/GlassIcons'
import { Icon } from '../components/Icon'
import { openItem, playItem } from '../lib/open'
import { isLinked, linkedProfile, useAccounts } from '../store/accounts'
import { useSettings } from '../store/settings'
import { DjHomeCard } from './Dj'
import { useUi } from '../store/ui'

function greeting(date = new Date()): string {
  const h = date.getHours()
  if (h >= 6 && h < 14) return 'Buenos días'
  if (h >= 14 && h < 21) return 'Buenas tardes'
  return 'Buenas noches'
}

/** Tarjeta de una página de Dezzy (Máquina del tiempo, Estadísticas) con la misma forma que las de música. */
function PageCard({ icon, title, sub, tone, onOpen }: { icon: string; title: string; sub: string; tone: string; onOpen(): void }) {
  return (
    <div className="card">
      <button className="card-open" title={title} onClick={onOpen}>
        <span className={`card-cover page-cover ${tone}`}>
          <Icon name={icon} filled size={64} />
        </span>
        <b>{title}</b>
        <small>{sub}</small>
      </button>
    </div>
  )
}

/** Accesos rápidos de la primera sección del inicio, en dos filas como en YouTube Music. */
function QuickPicks({ section }: { section: MusicSection }) {
  return (
    <section className="shelf" aria-label={section.title}>
      <div className="shelf-head">
        {section.strapline && <small>{section.strapline}</small>}
        <h2>{section.title}</h2>
      </div>
      <div className="quick">
        {section.items.slice(0, 8).map((item) => (
          <div key={item.id} className="quick-item">
            <button className="quick-tile" title={item.title} onClick={() => openItem(item)}>
              {item.thumbnail ? (
                <img src={hiRes(item.thumbnail, 120)} alt="" loading="lazy" referrerPolicy="no-referrer" />
              ) : (
                <i />
              )}
              <span>
                <b>{item.title}</b>
                <small>{item.subtitle}</small>
              </span>
            </button>
            {item.type !== 'other' && (
              <button className="quick-play" aria-label={`Reproducir ${item.title}`} title="Reproducir" onClick={() => void playItem(item)}>
                <Icon name="play_arrow" filled size={22} />
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}

export function HomeScreen() {
  const accounts = useAccounts((s) => s.accounts)
  const youtube = accounts.youtube
  const navigate = useUi((s) => s.navigate)
  const [home, setHome] = useState<HomeResult | null>(null)
  const [filter, setFilter] = useState<string | null>(() => useUi.getState().homeFilter)
  const lastLink = useRef(youtube?.connectedAt)
  // Los filtros se guardan aparte para que la fila no desaparezca mientras carga otro.
  const [filters, setFilters] = useState<string[]>([])
  const [reload, setReload] = useState(0)
  const load = useCallback(() => setReload((n) => n + 1), [])

  // Al vincular o desvincular el móvil los filtros cambian: se vuelve a «Todo».
  useEffect(() => {
    if (lastLink.current === youtube?.connectedAt) return
    lastLink.current = youtube?.connectedAt
    setFilter(null)
  }, [youtube?.connectedAt])

  // Otro género elegido en Buscar con Inicio ya montado.
  const pending = useUi((s) => s.homeFilter)
  useEffect(() => {
    if (!pending) return
    setFilter(pending)
    useUi.setState({ homeFilter: null })
  }, [pending])

  useEffect(() => {
    setHome(null)
    let cancelled = false
    void window.dezzy.music.home(filter).then((result) => {
      if (cancelled) return
      setHome(result)
      if (result.ok && result.filters.length) setFilters(result.filters)
    })
    return () => {
      cancelled = true
    }
  }, [filter, reload, youtube?.connectedAt])

  const firstName = linkedProfile(accounts).name?.split(' ')[0]
  const sections = home?.ok ? home.sections : []
  const [quickSection, ...rows] = sections
  const showQuick = !!quickSection && quickSection.items.length >= 4
  // El lavado de arriba toma el color de la primera portada, como las cabeceras de Spotify.
  const washArt = sections[0]?.items.find((i) => i.thumbnail)?.thumbnail ?? null
  const [wash, setWash] = useState<string | null>(null)
  useEffect(() => {
    if (!washArt) return
    let alive = true
    void dominantColor(washArt).then((c) => alive && setWash(c))
    return () => {
      alive = false
    }
  }, [washArt])

  const interfaceTheme = useSettings((s) => s.interfaceTheme)
  const theme = useSettings((s) => s.theme)
  const isLiquidGlass = interfaceTheme === 'apple' && theme !== 'dezzy'
  const isLightGlass =
    theme === 'light' ||
    (theme === 'system' && typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches)

  const openPage = useUi((s) => s.openPage)
  const pages = (
    <>
      <PageCard icon="history_toggle_off" tone="tm" title="Máquina del tiempo" sub={`Lo que sonaba en ${new Date().getFullYear() - 10}`} onOpen={() => openPage('timemachine')} />
      <PageCard icon="insights" tone="st" title="Estadísticas" sub="Tus escuchas y tu racha" onOpen={() => openPage('stats')} />
    </>
  )

  return (
    <>
      <div className="home-wash" aria-hidden="true" style={wash ? ({ '--wash': wash } as CSSProperties) : undefined} />
      <div className="scroll home-a">
        {filters.length > 0 && (
          <div className="home-chips" role="toolbar" aria-label="Filtros de YouTube Music">
            <button className={`chip ${filter === null ? 'on' : ''}`} aria-pressed={filter === null} onClick={() => setFilter(null)}>
              Todo
            </button>
            {filters.map((name) => (
              <button
                key={name}
                className={`chip ${filter === name ? 'on' : ''}`}
                aria-pressed={filter === name}
                onClick={() => setFilter(filter === name ? null : name)}
              >
                {name}
              </button>
            ))}
          </div>
        )}

        <div className="hello hello-row">
          <h1>
            {greeting()}
            {firstName ? `, ${firstName}` : ''}
          </h1>
          {home?.ok && (
            <span className="home-src" title="De dónde sale el inicio">
              <i className={home.signedIn ? '' : 'anon'} />
              {home.signedIn ? 'De tu cuenta' : 'Sin cuenta · general'}
            </span>
          )}
        </div>

        <DjHomeCard />

        {isLiquidGlass && (
          <section className="lg-home-dock" aria-label="Herramientas de Dezzy">
            <div className="lg-home-dock-head">
              <b>Herramientas</b>
              <small>Liquid Glass · Acceso directo</small>
            </div>
            <GlassIcons
              items={[
                { icon: <Icon name="auto_awesome" filled />, color: 'purple', label: 'DJ Dezzy', onClick: () => openPage('dj') },
                { icon: <Icon name="public" filled />, color: 'teal', label: 'Mapa musical', onClick: () => openPage('map') },
                { icon: <Icon name="leaderboard" filled />, color: 'orange', label: 'Rankings', onClick: () => openPage('rankings') },
                { icon: <Icon name="insights" filled />, color: 'green', label: 'Estadísticas', onClick: () => openPage('stats') },
                { icon: <Icon name="history_toggle_off" filled />, color: 'indigo', label: 'Tiempo', onClick: () => openPage('timemachine') },
                { icon: <Icon name="download" filled />, color: 'blue', label: 'Descargas', onClick: () => openPage('downloads') },
              ]}
              size={64}
              gap={44}
              columns={6}
              roundness={0.6}
              refraction={0.8}
              bevel={0.6}
              dispersion={0}
              frost={0.2}
              shine={0.85}
              tint="#dfdfdf"
              tintOpacity={0.2}
              iconColor="#ffffff"
              plate="tilt"
              tilt={30}
              spread={0.5}
              hover="press"
              parallax={1}
              labels="always"
              intro
              theme={isLightGlass ? 'light' : 'dark'}
            />
          </section>
        )}

        {!isLinked(accounts) && (
          <div className="banner">
            <Icon name="phonelink" />
            <span>Vincula Dezzy en tu móvil para ver aquí tus mixes, tu biblioteca y tus recomendaciones.</span>
            <button className="btn tonal" onClick={() => navigate('settings')}>
              Vincular
            </button>
          </div>
        )}

        {home === null && <HomeSkeleton />}

        {home && !home.ok && (
          <div className="empty">
            <Icon name="cloud_off" size={40} />
            <b>No he podido cargar el inicio</b>
            <span>Comprueba tu conexión y vuelve a intentarlo.</span>
            <button className="btn tonal" onClick={load}>
              Reintentar
            </button>
          </div>
        )}

        {home?.ok && sections.length === 0 && (
          <div className="empty">
            <Icon name="library_music" size={40} />
            <b>Todavía no hay recomendaciones</b>
            <span>Escucha algo y empezarán a aparecer tus mixes.</span>
          </div>
        )}

        {showQuick && <QuickPicks section={quickSection} />}

        {home?.ok && (showQuick ? rows : sections).length === 0 && (
          <section className="shelf" aria-label="Para ti">
            <div className="shelf-head">
              <h2>Para ti</h2>
            </div>
            <div className="cards">{pages}</div>
          </section>
        )}

        {(showQuick ? rows : sections).map((section, i) => (
          <section key={`${section.title}-${i}`} className="shelf" aria-label={section.title}>
            <div className="shelf-head">
              {section.strapline && <small>{section.strapline}</small>}
              <h2>{section.title}</h2>
            </div>
            <div className="cards">
              {i === 0 && pages}
              {section.items.map((item) => (
                <Card key={item.id} item={item} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  )
}

function HomeSkeleton() {
  return (
    <div aria-busy="true" aria-label="Cargando">
      <div className="quick">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <span key={i} className="skeleton quick-tile" />
        ))}
      </div>
      <div className="cards">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <span key={i} className="skeleton card-cover" />
        ))}
      </div>
    </div>
  )
}
