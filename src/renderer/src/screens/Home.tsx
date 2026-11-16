import { useCallback, useEffect, useState } from 'react'
import type { HomeResult, MusicSection } from '@shared/music'
import { Card } from '../components/Card'
import { Icon } from '../components/Icon'
import { openItem } from '../lib/open'
import { TopBar } from '../components/Layout'
import { isLinked, linkedProfile, useAccounts } from '../store/accounts'
import { useUi } from '../store/ui'

function greeting(date = new Date()): string {
  const h = date.getHours()
  if (h >= 6 && h < 14) return 'Buenos días'
  if (h >= 14 && h < 21) return 'Buenas tardes'
  return 'Buenas noches'
}

function Hero({ section }: { section: MusicSection }) {
  const [main, ...rest] = section.items
  return (
    <div className="hero">
      <button className="hero-main" onClick={() => openItem(main)}>
        {main.thumbnail && <img src={main.thumbnail} alt="" referrerPolicy="no-referrer" />}
        <span className="hero-shade" />
        <span className="hero-text">
          <span className="tag">{section.title}</span>
          <b>{main.title}</b>
          <small>{main.subtitle}</small>
        </span>
      </button>
      <div className="bento">
        {rest.slice(0, 4).map((item) => (
          <button key={item.id} className="bento-tile" title={item.title} onClick={() => openItem(item)}>
            {item.thumbnail && <img src={item.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" />}
            <span className="hero-shade" />
            <span className="bento-text">
              <b>{item.title}</b>
              <small>{item.subtitle}</small>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function HomeScreen() {
  const accounts = useAccounts((s) => s.accounts)
  const youtube = accounts.youtube
  const navigate = useUi((s) => s.navigate)
  const [home, setHome] = useState<HomeResult | null>(null)

  const load = useCallback(() => {
    setHome(null)
    let cancelled = false
    void window.dezzy.music.home().then((result) => {
      if (!cancelled) setHome(result)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Se recarga al vincular o desvincular el móvil.
  useEffect(load, [load, youtube?.connectedAt])

  const firstName = linkedProfile(accounts).name?.split(' ')[0]
  const sections = home?.ok ? home.sections : []
  const [heroSection, ...rows] = sections

  return (
    <>
      <TopBar />
      <div className="scroll">
        <div className="hello">
          <h1>
            {greeting()}
            {firstName ? `, ${firstName}` : ''}
          </h1>
        </div>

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

        {heroSection && heroSection.items.length >= 3 && <Hero section={heroSection} />}

        {(heroSection && heroSection.items.length < 3 ? sections : rows).map((section, i) => (
          <section key={`${section.title}-${i}`} className="shelf" aria-label={section.title}>
            <div className="shelf-head">
              {section.strapline && <small>{section.strapline}</small>}
              <h2>{section.title}</h2>
            </div>
            <div className="cards">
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
      <div className="hero">
        <span className="skeleton hero-main" />
        <div className="bento">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="skeleton bento-tile" />
          ))}
        </div>
      </div>
      <div className="cards">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <span key={i} className="skeleton card-cover" />
        ))}
      </div>
    </div>
  )
}
