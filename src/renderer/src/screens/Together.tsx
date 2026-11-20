import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { Track } from '@shared/music'
import { ROOM_THEMES, type PublicRoom, type RoomSettings, type RoomSuggestion, type RoomTheme, type TogetherState } from '@shared/sections'
import { Avatar } from '../components/Brand'
import { Icon } from '../components/Icon'
import { StateBox, Thumb } from '../components/Section'
import { linkedProfile, useAccounts } from '../store/accounts'
import { currentTrack, formatTime, usePlayer } from '../store/player'
import { addToRoom, roomTrack, useTogether } from '../store/together'

type InRoom = Extract<TogetherState, { status: 'in-room' }>

const NAME_KEY = 'dezzy.together.name'

function readName(fallback: string | null): string {
  try {
    return localStorage.getItem(NAME_KEY) || fallback || ''
  } catch {
    return fallback ?? ''
  }
}

function saveName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name)
  } catch {
    // Sin almacenamiento: se vuelve a pedir la próxima vez.
  }
}

export function TogetherScreen() {
  const state = useTogether((s) => s.state)
  if (state.status === 'in-room') return <Room s={state} />
  return (
    <div className="coll-scroll scroll jt-a" style={{ '--tint': '#c7404c' } as CSSProperties}>
      <div className="coll-hero">
        <header className="collection-head">
          <span className="collection-cover jt-cover lobby">
            <Icon name="groups" filled size={110} />
          </span>
          <div className="collection-info">
            <span className="tag">Escuchar juntos</span>
            <h1 className="long">Escuchar juntos</h1>
            <small>La misma canción, al mismo segundo • tú apruebas quién entra • sin cuentas</small>
          </div>
        </header>
      </div>
      <div className="coll-body">
        {state.status === 'idle' && <Lobby error={state.error} />}
        {state.status === 'connecting' && (
          <StateBox icon="sync" title="Conectando con la sala…">
            <span className="spinner" />
          </StateBox>
        )}
        {state.status === 'waiting' && (
          <StateBox
            icon="hourglass_top"
            title="Esperando a que el anfitrión te acepte"
            action={
              <button className="btn tonal" onClick={() => void window.dezzy.together.leave()}>
                Cancelar
              </button>
            }
          >
            Sala <b className="code" style={{ fontSize: 16 }}>{state.code}</b>
          </StateBox>
        )}
      </div>
    </div>
  )
}

const THEME_LABEL: Record<RoomTheme, string> = {
  MIXED: 'Variado',
  REGGAETON: 'Reguetón',
  POP: 'Pop',
  LATIN: 'Latino',
  LOFI: 'Lo-fi',
  ROCK: 'Rock',
  HIP_HOP: 'Hip hop',
  RNB: 'R&B',
  ELECTRONIC: 'Electrónica',
  KPOP: 'K-pop',
  JAZZ: 'Jazz',
  CLASSICAL: 'Clásica',
}

/** Vestíbulo: crear una sala, unirse con código y, debajo, las salas públicas de ahora. */
function Lobby({ error }: { error: string | null }) {
  const accounts = useAccounts((s) => s.accounts)
  const current = usePlayer(currentTrack)
  const [name, setName] = useState(() => readName(linkedProfile(accounts).name))
  const [code, setCode] = useState('')
  const [options, setOptions] = useState(false)
  const [isPublic, setIsPublic] = useState(false)
  const [theme, setTheme] = useState<RoomTheme>('MIXED')
  const [rooms, setRooms] = useState<PublicRoom[] | null | undefined>(undefined)
  const [filter, setFilter] = useState<RoomTheme | null>(null)
  const validName = name.trim().length > 0
  const validCode = /^[A-Z0-9]{4,12}$/.test(code)

  // La lista se refresca cada 15 s mientras el vestíbulo está abierto.
  useEffect(() => {
    let alive = true
    const load = () => {
      void window.dezzy.together.rooms().then((list) => {
        if (alive) setRooms(list)
      })
    }
    load()
    const id = setInterval(load, 15_000)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [])

  const create = () => {
    saveName(name.trim())
    void window.dezzy.together.create(name.trim(), isPublic, theme)
  }
  const join = (roomCode: string) => {
    if (!validName) return
    saveName(name.trim())
    void window.dezzy.together.join(roomCode, name.trim())
  }
  const themes = [...new Set((rooms ?? []).map((r) => r.theme))]
  const shown = (rooms ?? []).filter((r) => !filter || r.theme === filter)

  return (
    <div className="jlobby">
      {error && (
        <div className="banner" role="alert">
          <Icon name="error" />
          <span>{error}</span>
        </div>
      )}
      <div className="jhero">
        <div className="jcreate">
          <span className="ring" aria-hidden="true" />
          <span className="ring small" aria-hidden="true" />
          {current && (
            <span className="jbadge">
              <Icon name="bolt" size={16} /> Empieza con «{current.title}»
            </span>
          )}
          <h2>Crea una sala y que tus amigos escuchen contigo</h2>
          <label className="field jname">
            <Icon name="badge" size={20} />
            <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Tu nombre en la sala" aria-label="Tu nombre en la sala" />
          </label>
          {options && (
            <div className="jopts">
              <label>
                <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
                Sala pública: sale en «Salas públicas» del móvil y del ordenador
              </label>
              <label>
                Género
                <select className="select" value={theme} onChange={(e) => setTheme(e.target.value as RoomTheme)}>
                  {ROOM_THEMES.map((t) => (
                    <option key={t} value={t}>
                      {THEME_LABEL[t]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <div className="row-btns">
            <button className="btn filled" disabled={!validName} onClick={create}>
              <Icon name="add" /> Crear sala
            </button>
            <button className="btn outlined" aria-expanded={options} onClick={() => setOptions((o) => !o)}>
              <Icon name="tune" /> Opciones
            </button>
            <span className="muted jhint">
              {isPublic ? 'Pública' : 'Privada'} · {THEME_LABEL[theme]} · tú apruebas quién entra
            </span>
          </div>
        </div>
        <div className="jjoin">
          <b>Unirse con un código</b>
          <label className="field jcode">
            <Icon name="tag" size={20} />
            <input
              className="code-in"
              value={code}
              maxLength={12}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              placeholder="CÓDIGO"
              aria-label="Código de la sala"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && validCode) join(code)
              }}
            />
          </label>
          <div className="row-btns">
            <button className="btn tonal" disabled={!validCode || !validName} onClick={() => join(code)}>
              <Icon name="login" /> Entrar
            </button>
          </div>
          <small className="muted">El código se ve en el móvil o el ordenador de quien invita.</small>
        </div>
      </div>

      <div className="jrooms-head">
        <h2>Salas públicas ahora</h2>
        {rooms !== undefined && (
          <span className={`jserver ${rooms ? '' : 'off'}`}>
            <Icon name={rooms ? 'wifi_tethering' : 'wifi_tethering_off'} size={16} />
            {rooms ? 'Servidor en línea' : 'Servidor sin respuesta'}
          </span>
        )}
        <span className="grow" />
        {themes.length > 1 && (
          <div className="row-btns">
            <button className={`chip ${filter === null ? 'on' : ''}`} onClick={() => setFilter(null)}>
              Todas
            </button>
            {themes.map((t) => (
              <button key={t} className={`chip ${filter === t ? 'on' : ''}`} onClick={() => setFilter(filter === t ? null : t)}>
                {THEME_LABEL[t]}
              </button>
            ))}
          </div>
        )}
      </div>
      {rooms === undefined && <p className="muted">Buscando salas…</p>}
      {rooms && shown.length === 0 && <p className="muted">Ahora mismo no hay salas públicas. Crea una y márcala como pública en Opciones.</p>}
      {shown.length > 0 && (
        <div className="jrooms">
          {shown.map((r) => (
            <button
              key={r.code}
              className="jroom"
              disabled={!validName}
              title={validName ? `Entrar en la sala de ${r.hostName}` : 'Escribe tu nombre para entrar'}
              onClick={() => join(r.code)}
            >
              <span className="jroom-art">
                {r.thumbnail ? <img src={r.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <Icon name="groups" size={36} />}
                <span className="jlive">
                  <Icon name="radio_button_checked" size={14} filled /> {r.participants}
                </span>
              </span>
              <span className="jroom-t">
                <b>Sala de {r.hostName}</b>
                <small>{r.trackTitle ? `${r.trackArtist ? `${r.trackArtist} · ` : ''}${r.trackTitle}` : 'Aún no suena nada'}</small>
                <span className="jtheme">{THEME_LABEL[r.theme]}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function Room({ s }: { s: InRoom }) {
  const { room, isHost, me } = s
  const position = usePlayer((p) => p.position)
  const current = usePlayer((p) => p.queue[p.index]?.videoId ?? null)
  const localPlaying = usePlayer((p) => p.status === 'playing')
  const playTracks = usePlayer((p) => p.playTracks)
  const toggle = usePlayer((p) => p.toggle)
  const [panel, setPanel] = useState<'invite' | 'settings' | null>(null)
  const host = room.users.find((u) => u.id === room.hostId)
  const track = room.track
  const synced = !!track && current === track.id
  // Posición: la del reproductor si ya suena la de la sala; si no, la que dice la sala.
  const roomPos = track ? (room.playing ? room.position + (Date.now() - room.at) : room.position) / 1000 : 0
  const pos = synced ? position : roomPos
  const duration = track ? track.duration / 1000 : 0
  const canAdd = isHost || room.settings.allowGuestsToAddTracks || room.settings.djModeEnabled
  const canControl = isHost || room.settings.allowGuestsToControlPlayback
  const faces = room.users.slice(0, 4)
  const playing = synced ? localPlaying : room.playing

  return (
    <div className="coll-scroll scroll jt-a" style={{ '--tint': '#c7404c' } as CSSProperties}>
      <div className="coll-hero">
        <header className="collection-head">
          <span className={`collection-cover jt-cover n${faces.length}`} aria-hidden="true">
            {faces.map((u) => (
              <Avatar key={u.id} src={null} name={u.name} size={96} />
            ))}
          </span>
          <div className="collection-info">
            <span className="tag">
              {room.settings.isPublic ? 'Sala pública' : 'Sala privada'} · Escuchar juntos
              {room.settings.djModeEnabled && ' · Modo DJ'}
            </span>
            <h1 className={(host?.name ?? '').length > 7 ? 'long' : undefined}>Sala de {host?.name ?? 'Dezzy'}</h1>
            <small className="jt-meta">
              <span>Anfitrión: {host?.id === me ? 'tú' : host?.name ?? '—'}</span>
              <span>
                {room.users.length} {room.users.length === 1 ? 'persona' : 'personas'}
              </span>
              <span>
                código <b className="jt-code">{room.code}</b>
              </span>
              {track &&
                (synced ? (
                  <span className="jt-sync">
                    en sincronía <i aria-hidden="true" />
                  </span>
                ) : (
                  <button className="jt-resync" onClick={() => window.dezzy.together.requestSync()}>
                    <Icon name="sync" size={16} /> Sincronizar
                  </button>
                ))}
            </small>
          </div>
        </header>
      </div>

      <div className="coll-body">
        <div className="coll-actions">
          <button
            className="coll-play"
            disabled={!track || (!canControl && synced)}
            aria-label={!synced ? 'Sincronizar con la sala' : playing ? 'Pausar' : 'Reproducir'}
            title={!synced ? 'Sincronizar' : playing ? 'Pausar' : 'Reproducir'}
            onClick={() => (synced ? toggle() : window.dezzy.together.requestSync())}
          >
            <Icon name={synced && playing ? 'pause' : 'play_arrow'} filled size={32} />
          </button>
          <button className={`lib-tool${panel === 'invite' ? ' on' : ''}`} aria-expanded={panel === 'invite'} onClick={() => setPanel(panel === 'invite' ? null : 'invite')}>
            <Icon name="qr_code_2" size={20} /> Invitar
          </button>
          {isHost && (
            <button className={`coll-act${panel === 'settings' ? ' on' : ''}`} aria-expanded={panel === 'settings'} aria-label="Ajustes de la sala" title="Ajustes de la sala" onClick={() => setPanel(panel === 'settings' ? null : 'settings')}>
              <Icon name="tune" size={28} />
            </button>
          )}
          <span className="grow" />
          <button className="lib-tool jt-leave" onClick={() => void window.dezzy.together.leave()}>
            <Icon name="logout" size={20} /> Salir de la sala
          </button>
        </div>

        {panel === 'invite' && <RoomCode code={room.code} />}
        {panel === 'settings' && isHost && <Settings settings={room.settings} />}

        <div className="jt-cols">
          <div className="jt-main">
            {track ? (
              <div className="jt-now">
                <Thumb src={track.thumbnail} />
                <div className="jt-now-t">
                  <small>{room.playing ? 'Sonando en la sala' : 'En pausa'}</small>
                  <b>{track.title}</b>
                  <span>
                    {track.artist} · la puso {track.suggestedBy ?? host?.name ?? 'el anfitrión'}
                  </span>
                  <div className="jt-bar" aria-hidden="true">
                    <i style={{ width: `${duration ? Math.min(100, (pos / duration) * 100) : 0}%` }} />
                  </div>
                </div>
                <span className="jt-time">
                  {formatTime(pos)} / {formatTime(duration)}
                </span>
              </div>
            ) : (
              <StateBox icon="queue_music" title="Todavía no suena nada">
                {isHost ? 'Pon cualquier canción en Dezzy y sonará en la sala.' : 'Cuando el anfitrión ponga una canción, sonará aquí.'}
              </StateBox>
            )}

            <div className="jt-sec">
              <h2>A continuación</h2>
              {canAdd && <AddSong isHost={isHost} />}
            </div>
            {room.queue.length === 0 ? (
              <p className="muted">La cola está vacía.</p>
            ) : (
              <div className="jt-table" role="table" aria-label="A continuación">
                <div className="jt-row jt-head" role="row">
                  <span>#</span>
                  <span>Título</span>
                  <span>Propuesta por</span>
                  <span />
                </div>
                {room.queue.map((q, i) => (
                  <div className="jt-row" role="row" key={`${q.id}-${i}`}>
                    <span className="rk-n">
                      <em>{i + 1}</em>
                    </span>
                    <span className="dl-title">
                      <Thumb src={q.thumbnail} />
                      <span>
                        <b>{q.title}</b>
                        <small>{q.artist}</small>
                      </span>
                    </span>
                    <span className="jt-by">{q.suggestedBy ?? host?.name ?? '—'}</span>
                    <span className="jt-row-acts">
                      {canControl && (
                        <button className="icon-btn" onClick={() => playTracks([roomTrack(q), ...room.queue.slice(i + 1).map(roomTrack)], 0)} aria-label={`Poner ahora ${q.title}`} title="Poner ahora">
                          <Icon name="play_arrow" />
                        </button>
                      )}
                      {isHost && (
                        <button className="icon-btn" onClick={() => window.dezzy.together.playback('queue_remove', { trackId: q.id })} aria-label={`Quitar ${q.title} de la cola`} title="Quitar">
                          <Icon name="close" />
                        </button>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <Suggestions s={s} />
          </div>

          <aside className="jt-side" aria-label="Participantes y chat">
            <section className="jt-tile">
              <h3>Participantes · {room.users.length}</h3>
              {room.users.map((u) => (
                <div className="person" key={u.id}>
                  <Avatar src={null} name={u.name} size={32} />
                  <div className="t">
                    <b>
                      {u.name}
                      {u.id === me && ' (tú)'}
                    </b>
                    <small>
                      {u.isHost ? 'Anfitrión' : 'Invitado'}
                      {!u.connected && ' · desconectado'}
                    </small>
                  </div>
                  {isHost && u.id !== me && (
                    <>
                      <button className="icon-btn" onClick={() => window.dezzy.together.transferHost(u.id)} aria-label={`Hacer anfitrión a ${u.name}`} title="Hacer anfitrión">
                        <Icon name="star" size={20} />
                      </button>
                      <button className="icon-btn" onClick={() => window.dezzy.together.kick(u.id)} aria-label={`Echar a ${u.name}`} title="Echar de la sala">
                        <Icon name="person_remove" size={20} />
                      </button>
                    </>
                  )}
                </div>
              ))}
              {s.pending.map((p) => (
                <div className="person" key={p.id}>
                  <Avatar src={null} name={p.name} size={32} />
                  <div className="t">
                    <b>{p.name}</b>
                    <small>Pendiente de aprobación</small>
                  </div>
                  <button className="btn filled" onClick={() => window.dezzy.together.approve(p.id, true)}>
                    Aceptar
                  </button>
                  <button className="icon-btn" onClick={() => window.dezzy.together.approve(p.id, false)} aria-label={`Rechazar a ${p.name}`}>
                    <Icon name="close" />
                  </button>
                </div>
              ))}
            </section>
            <section className="jt-tile jt-chat">
              <h3>Chat de la sala</h3>
              <Chat s={s} />
            </section>
          </aside>
        </div>
      </div>
    </div>
  )
}

function Chat({ s }: { s: InRoom }) {
  const [text, setText] = useState('')
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [s.chat.length])
  const send = () => {
    const t = text.trim()
    if (!t) return
    window.dezzy.together.chat(t)
    setText('')
  }
  return (
    <>
      <div className="msgs" aria-live="polite">
        {s.chat.length === 0 && <p className="muted">Nadie ha escrito todavía.</p>}
        {s.chat.map((m) => (
          <div key={m.id} className={`msg${m.userId === s.me ? ' me' : ''}`}>
            {m.userId !== s.me && <b>{m.name}</b>}
            {m.text}
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="chatin">
        <input
          value={text}
          maxLength={1000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && send()}
          placeholder="Escribe en la sala…"
          aria-label="Mensaje para la sala"
        />
        <button className="iconbtn" onClick={send} disabled={!text.trim()} aria-label="Enviar">
          <Icon name="send" />
        </button>
      </div>
    </>
  )
}

/** Buscar y añadir a la cola; el invitado manda una sugerencia al anfitrión. */
function AddSong({ isHost }: { isHost: boolean }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Track[] | null>(null)
  const [added, setAdded] = useState<string | null>(null)

  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setResults(null)
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      void window.dezzy.music.search(q).then((r) => {
        if (!cancelled) setResults(r?.ok ? r.songs.slice(0, 8) : [])
      })
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query])

  return (
    <div className="add-song">
      <label className="field">
        <Icon name="add" size={20} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={isHost ? 'Añadir canción a la cola' : 'Proponer una canción'} aria-label="Añadir canción" />
      </label>
      {added && <p className="muted" style={{ fontSize: 13, marginTop: 6 }}>{isHost ? `«${added}» añadida a la cola` : `Has propuesto «${added}»`}</p>}
      {results && (
        <div className="map-results" role="listbox" aria-label="Canciones">
          {results.length === 0 && <p className="muted" style={{ padding: 10, fontSize: 13 }}>Sin resultados.</p>}
          {results.map((t) => (
            <button
              key={t.videoId ?? t.title}
              onClick={() => {
                addToRoom(t)
                setAdded(t.title)
                setQuery('')
              }}
            >
              <Thumb src={t.thumbnail} />
              <span style={{ minWidth: 0 }}>
                {t.title}
                <small className="muted" style={{ display: 'block' }}>{t.artists}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** QR y código para entrar desde el móvil (o escribiéndolo en otro Dezzy). */
function RoomCode({ code }: { code: string }) {
  const [qr, setQr] = useState('')
  const [copied, setCopied] = useState<'code' | 'link' | null>(null)
  useEffect(() => {
    let alive = true
    void window.dezzy.together.qr(code).then((src) => alive && setQr(src))
    return () => {
      alive = false
    }
  }, [code])
  const copy = (what: 'code' | 'link') => {
    void navigator.clipboard.writeText(what === 'code' ? code : `dezzy://together?code=${code}`).then(() => {
      setCopied(what)
      setTimeout(() => setCopied(null), 1500)
    })
  }
  return (
    <section className="room-code" aria-label="Código de la sala">
      <div className="room-qr">{qr ? <img src={qr} alt={`Código QR de la sala ${code}`} /> : <Icon name="qr_code_2" size={48} />}</div>
      <div className="grow">
        <small className="st-lab">Código de la sala</small>
        <div className="code" aria-label={`Código ${code.split('').join(' ')}`}>
          {code}
        </div>
        <p className="muted">Escanéalo con la cámara del móvil o escribe el código en Escuchar juntos.</p>
        <div className="row-btns">
          <button className="btn tonal" onClick={() => copy('code')}>
            <Icon name={copied === 'code' ? 'check' : 'content_copy'} /> {copied === 'code' ? 'Copiado' : 'Copiar código'}
          </button>
          <button className="btn outlined" onClick={() => copy('link')}>
            <Icon name={copied === 'link' ? 'check' : 'link'} /> {copied === 'link' ? 'Copiado' : 'Copiar enlace'}
          </button>
        </div>
      </div>
    </section>
  )
}

/** Propuestas de los invitados: se votan y el anfitrión decide (o entran solas con N votos). */
function Suggestions({ s }: { s: InRoom }) {
  const { isHost, me, room } = s
  const list = [...s.suggestions].sort((a, b) => b.votes - a.votes)
  if (!list.length && !room.settings.djModeEnabled) return null
  const auto = room.settings.autoQueueVotes
  const hint = auto > 0 ? `Entran solas en la cola con ${auto} ${auto === 1 ? 'voto' : 'votos'}` : isHost ? 'Tú decides cuáles suenan' : 'El anfitrión decide cuáles suenan'
  return (
    <section className="sugg jt-sugg" aria-label="Votaciones">
      <div className="sugg-head">
        <h2>Votaciones</h2>
        <small className="muted">{hint}</small>
      </div>
      {list.length === 0 && <p className="muted">Aún no hay propuestas. {isHost ? 'Los invitados pueden proponer desde su móvil.' : 'Propón una canción con el buscador de arriba.'}</p>}
      {list.map((x: RoomSuggestion) => {
        const mine = x.voters.includes(me)
        return (
          <div className="q" key={x.id}>
            <Thumb src={x.track.thumbnail} />
            <div className="t">
              <b>{x.track.title}</b>
              <small>
                {x.track.artist} · propuesta por {x.fromId === me ? 'ti' : x.fromName}
              </small>
            </div>
            {auto > 0 && (
              <span className="jt-votebar" title={`${x.votes} de ${auto} votos`}>
                {x.votes >= auto ? (
                  <em>entra ya ✓</em>
                ) : (
                  <>
                    <span>
                      <i style={{ width: `${Math.min(100, (x.votes / auto) * 100)}%` }} />
                    </span>
                    {x.votes}/{auto}
                  </>
                )}
              </span>
            )}
            <button
              className={`vote${mine ? ' on' : ''}`}
              aria-pressed={mine}
              onClick={() => window.dezzy.together.vote(x.id, !mine)}
              aria-label={`${mine ? 'Quitar tu voto a' : 'Votar'} ${x.track.title}, ${x.votes} ${x.votes === 1 ? 'voto' : 'votos'}`}
            >
              <Icon name="thumb_up" filled={mine} size={18} /> {x.votes}
            </button>
            {isHost && (
              <>
                <button className="iconbtn" onClick={() => window.dezzy.together.decide(x.id, true)} aria-label={`Añadir ${x.track.title} a la cola`} title="A la cola">
                  <Icon name="check" />
                </button>
                <button className="iconbtn" onClick={() => window.dezzy.together.decide(x.id, false)} aria-label={`Descartar ${x.track.title}`} title="Descartar">
                  <Icon name="close" />
                </button>
              </>
            )}
          </div>
        )
      })}
    </section>
  )
}

type BoolSetting = Exclude<keyof RoomSettings, 'autoQueueVotes'>

const SETTINGS: { key: BoolSetting; label: string }[] = [
  { key: 'djModeEnabled', label: 'Modo DJ: sólo tú decides lo que suena; los demás proponen y votan' },
  { key: 'allowGuestsToAddTracks', label: 'Los invitados pueden añadir canciones' },
  { key: 'allowGuestsToControlPlayback', label: 'Los invitados pueden controlar la reproducción' },
  { key: 'requireHostApprovalToJoin', label: 'Aprobar a cada persona antes de que entre' },
  { key: 'isPublic', label: 'Sala pública' },
]

function Settings({ settings }: { settings: RoomSettings }) {
  return (
    <div className="jt-tile jt-settings">
      <h3>Ajustes de la sala</h3>
      <div className="room-settings" style={{ marginTop: 8 }}>
        {SETTINGS.map((s) => (
          <label key={s.key}>
            <input type="checkbox" checked={settings[s.key]} onChange={(e) => window.dezzy.together.settings({ [s.key]: e.target.checked })} />
            {s.label}
          </label>
        ))}
        <label>
          <span className="grow">Una propuesta entra sola en la cola con</span>
          <select
            className="select"
            value={settings.autoQueueVotes}
            onChange={(e) => window.dezzy.together.settings({ autoQueueVotes: Number(e.target.value) })}
            aria-label="Votos para que una propuesta entre sola"
          >
            <option value={0}>Nunca, decido yo</option>
            {[2, 3, 5, 10].map((n) => (
              <option key={n} value={n}>
                {n} votos
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  )
}
