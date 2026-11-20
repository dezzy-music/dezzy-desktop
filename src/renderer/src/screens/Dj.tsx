import { useEffect, useState, type ReactNode } from 'react'
import { Icon } from '../components/Icon'
import { hiRes } from '../lib/art'
import { blockAt, DJ_SOURCE, KIND_ICON, KIND_LABEL, useDj } from '../store/dj'
import { usePlayer } from '../store/player'
import { useSettings } from '../store/settings'
import { useUi } from '../store/ui'
import type { DjBlock } from '../lib/djSet'

const TONES = ['dj-t1', 'dj-t2', 'dj-t3', 'dj-t4']

/** El orbe del DJ: late mientras habla. */
export function DjOrb({ size = 180 }: { size?: number }) {
  const speaking = useDj((s) => s.speaking)
  return (
    <span className={`dj-orb${speaking ? ' talking' : ''}`} style={{ width: size, height: size }} aria-hidden="true">
      {size >= 100 && (
        <span className="dj-wave">
          {[14, 30, 40, 22, 34, 16].map((h, i) => (
            <i key={i} style={{ height: h, animationDelay: `${i * 90}ms` }} />
          ))}
        </span>
      )}
    </span>
  )
}

/** Lista de bloques de la sesión con la canción que suena marcada. `compact`: panel lateral. */
export function DjSession({ compact = false, footer }: { compact?: boolean; footer?: ReactNode }) {
  const picks = useDj((s) => s.picks)
  const blocks = useDj((s) => s.blocks)
  const index = usePlayer((s) => (s.source === DJ_SOURCE ? s.index : -1))
  const playAt = usePlayer((s) => s.playAt)
  const now = blockAt(Math.max(index, 0), blocks)
  // Del bloque que suena en adelante; en el panel lateral, sólo el actual y el siguiente.
  const shown = blocks.filter((b) => b.start + b.size > index).slice(0, compact ? 2 : 5)

  return (
    <div className="dj-session">
      {shown.map((b: DjBlock) => (
        <section key={b.start}>
          <h4 className="dj-bhead">
            <Icon name={KIND_ICON[b.kind]} size={16} />
            {compact ? (b === now ? 'Ahora' : 'Después') : KIND_LABEL[b.kind]}
            <small>
              {b === now && !compact ? ' · ahora' : ''}
              {b.kind === 'discovery' && b.seed && !compact ? ` · porque escuchas «${b.seed}»` : ''}
            </small>
          </h4>
          {picks.slice(b.start, b.start + b.size).map((p, k) => {
            const i = b.start + k
            if (i < index) return null
            return (
              <button key={i} className={`dj-row${i === index ? ' on' : ''}`} onClick={() => playAt(i)} title={p.reason ?? undefined}>
                {p.track.thumbnail ? <img src={hiRes(p.track.thumbnail, 96)} alt="" referrerPolicy="no-referrer" /> : <i />}
                <span>
                  <b>{p.track.title}</b>
                  <small>{p.track.artists}</small>
                </span>
                {i === index && <Icon name="graphic_eq" size={18} />}
              </button>
            )
          })}
        </section>
      ))}
      {footer}
    </div>
  )
}

/** Pantalla del DJ (boceto A): orbe, «¿Qué te apetece?», vibras y la sesión a la derecha. */
export function DjScreen() {
  const status = useDj((s) => s.status)
  const line = useDj((s) => s.line)
  const vibes = useDj((s) => s.vibes)
  const setup = useDj((s) => s.setup)
  const error = useDj((s) => s.error)
  const picks = useDj((s) => s.picks)
  const blockCount = useDj((s) => s.blocks.length)
  const djName = useSettings((s) => s.djName) || 'Dezzy'
  const source = usePlayer((s) => s.source)
  const live = status === 'live' && source === DJ_SOURCE
  const [ask, setAsk] = useState('')

  useEffect(() => {
    const dj = useDj.getState()
    void dj.refreshSetup().then(() => dj.loadVibes())
  }, [])

  const asking = status === 'asking'
  const locked = !!setup && !setup.brain
  const start = (req?: string) => {
    const text = req ?? (ask.trim() || null)
    if (asking) {
      if (!text) return
      void useDj.getState().answerTaste(text)
    } else void useDj.getState().start(text)
    setAsk('')
  }
  const building = status === 'building'

  return (
    <div className={`scroll dj-screen${live ? ' live' : ''}`}>
      <div className="dj-top">
        {(live || asking) && (
          <button className="btn outlined sm" onClick={() => useDj.getState().stop()}>
            {asking ? 'Ahora no' : 'Terminar sesión'}
          </button>
        )}
        <button className="btn tonal sm" onClick={() => useUi.getState().openSettings('dj')}>
          <Icon name="tune" size={18} />
          Ajustes del DJ
        </button>
      </div>

      <div className="dj-grid">
        <div className="dj-center">
          <DjOrb />
          <div className="dj-title">
            <h1>DJ {djName}</h1>
            <p>
              {locked
                ? 'Mezcla tus favoritas con descubrimientos y te cuenta por qué suena cada una. Antes necesita tus claves.'
                : building
                ? 'Preparando tu sesión con lo que escuchas…'
                : line
                  ? `«${line}»`
                  : live
                    ? 'Escuchando contigo.'
                    : 'Mezcla tus favoritas con descubrimientos y te cuenta por qué suena cada una.'}
            </p>
          </div>

          {locked ? (
            <div className="dj-lock-card" role="status">
              <Icon name="key" size={28} />
              <div>
                <b>Primero, conecta tus claves</b>
                <small>
                  Tu DJ usa tu propia clave de Gemini (gratis) para elegir la música y hablarte. Sin ella no puede empezar a mezclar. Tarda un minuto.
                </small>
              </div>
              <button className="btn filled" onClick={() => useDj.getState().requireKeys()}>
                Configurar el DJ
              </button>
            </div>
          ) : (
            <>
              <form
                className="dj-ask"
                onSubmit={(e) => {
                  e.preventDefault()
                  start()
                }}
              >
                <Icon name={asking ? 'chat' : 'auto_awesome'} />
                <input
                  value={ask}
                  onChange={(e) => setAsk(e.target.value)}
                  placeholder={asking ? 'Cuéntame: artistas, géneros, para qué momento…' : '¿Qué te apetece? Ej.: algo tranquilo para trabajar'}
                  aria-label={asking ? 'Cuéntale al DJ qué te gusta' : 'Pídele algo al DJ'}
                  maxLength={asking ? 300 : 160}
                  autoFocus={asking}
                />
                <button className="btn filled" type="submit" disabled={building || (asking && !ask.trim())}>
                  {building ? 'Preparando…' : asking ? 'Crear mi estación' : ask.trim() ? 'Pedir' : live ? 'Nueva sesión' : 'Empezar'}
                </button>
              </form>

              {error && <p className="error-text">{error}</p>}

              {!asking && (
                <div className="dj-vibes">
                  {vibes.map((v, i) => (
                    <button key={v} className={`dj-vibe ${TONES[i % TONES.length]}`} disabled={building} onClick={() => start(v)}>
                      <span>{v}</span>
                      <Icon name="play_circle" filled size={28} />
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {live && picks.length > 0 && (
          <aside className="dj-side" aria-label="Tu sesión">
            <b>Tu sesión</b>
            <small>
              {blockCount} bloques · {picks.length} canciones
            </small>
            <DjSession
              footer={
                <div className="dj-steer">
                  <button className="btn tonal sm" onClick={() => useDj.getState().skipBlock()}>
                    <Icon name="skip_next" size={18} />
                    Saltar bloque
                  </button>
                </div>
              }
            />
          </aside>
        )}
      </div>
    </div>
  )
}

/** Pestaña «DJ» del panel derecho (boceto C): lo que dice, el bloque y lo que viene. */
export function DjSidePanel({ tabs }: { tabs: ReactNode }) {
  const status = useDj((s) => s.status)
  const line = useDj((s) => s.line)
  const blocks = useDj((s) => s.blocks)
  const djName = useSettings((s) => s.djName) || 'Dezzy'
  const index = usePlayer((s) => (s.source === DJ_SOURCE ? s.index : -1))
  const live = status === 'live' && index >= 0
  const block = live ? blockAt(index, blocks) : null
  const [steering, setSteering] = useState(false)
  const steer = (mood: 'calm' | 'energy') => {
    setSteering(true)
    void useDj
      .getState()
      .steer(mood)
      .finally(() => setSteering(false))
  }

  return (
    <aside className="panel now-panel dj-panel" aria-label="DJ">
      {tabs}
      <div className="scroll dj-panel-body">
        <div className="dj-panel-head">
          <DjOrb size={44} />
          <span>
            <b>DJ {djName}</b>
            <small>
              {status === 'building'
                ? 'Preparando la sesión…'
                : block
                  ? `Bloque ${blocks.indexOf(block) + 1} de ${blocks.length} · ${KIND_LABEL[block.kind]}`
                  : 'En pausa'}
            </small>
          </span>
        </div>
        {live ? (
          <>
            {line && <p className="dj-bubble">«{line}»</p>}
            <DjSession compact />
            <div className="dj-steer">
              <button className="btn tonal sm" disabled={steering} onClick={() => steer('calm')}>
                Más tranquilo
              </button>
              <button className="btn tonal sm" disabled={steering} onClick={() => steer('energy')}>
                Más movido
              </button>
            </div>
          </>
        ) : (
          <div className="dj-panel-idle">
            <p className="hint">
              {status === 'asking' && line ? `«${line}»` : 'Tu DJ mezcla tus favoritas con descubrimientos y te cuenta por qué suena cada una.'}
            </p>
            <button className="btn filled" disabled={status === 'building'} onClick={() => void useDj.getState().start()}>
              <Icon name="play_arrow" filled size={20} />
              Empezar
            </button>
            <button className="btn text" onClick={() => useUi.getState().navigate('dj')}>
              Abrir el DJ
            </button>
          </div>
        )}
      </div>
    </aside>
  )
}

/** Tarjeta grande del DJ en Inicio (boceto C). */
export function DjHomeCard() {
  const status = useDj((s) => s.status)
  const source = usePlayer((s) => s.source)
  const live = status === 'live' && source === DJ_SOURCE
  const start = () => {
    const dj = useDj.getState()
    void dj.start()
    // Sin claves abre Ajustes; la primera vez lleva a la pantalla del DJ a contarle qué te gusta.
    if (dj.setup?.brain && useSettings.getState().djTaste) useUi.getState().showDjPanel()
  }
  return (
    <section className="dj-home" aria-label="DJ Dezzy">
      <DjOrb size={110} />
      <div className="dj-home-text">
        <span className="dj-pill acc">DJ</span>
        <h2>{live ? 'Tu DJ está pinchando' : 'Tu DJ está listo'}</h2>
        <p>Mezcla tus favoritas con descubrimientos y te cuenta por qué.</p>
        <div className="dj-home-actions">
          {live ? (
            <button className="btn filled" onClick={() => useUi.getState().showDjPanel()}>
              <Icon name="graphic_eq" size={20} />
              Ver la sesión
            </button>
          ) : (
            <button className="btn filled" disabled={status === 'building'} onClick={start}>
              <Icon name="play_arrow" filled size={20} />
              {status === 'building' ? 'Preparando…' : 'Empezar'}
            </button>
          )}
          <button className="btn outlined" onClick={() => useUi.getState().navigate('dj')}>
            Pedirle algo…
          </button>
        </div>
      </div>
    </section>
  )
}
