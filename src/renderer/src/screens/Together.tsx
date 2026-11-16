import { useEffect, useRef, useState } from 'react'
import type { Track } from '@shared/music'
import type { RoomSettings, TogetherState } from '@shared/sections'
import { Avatar } from '../components/Brand'
import { Icon } from '../components/Icon'
import { TopBar } from '../components/Layout'
import { StateBox, Thumb } from '../components/Section'
import { linkedProfile, useAccounts } from '../store/accounts'
import { formatTime, usePlayer } from '../store/player'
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
  return (
    <>
      <TopBar />
      {state.status === 'in-room' ? (
        <Room s={state} />
      ) : (
        <div className="scroll">
          <div className="sec-head">
            <h1>Escuchar juntos</h1>
          </div>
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
      )}
    </>
  )
}

function Lobby({ error }: { error: string | null }) {
  const accounts = useAccounts((s) => s.accounts)
  const [name, setName] = useState(() => readName(linkedProfile(accounts).name))
  const [code, setCode] = useState('')
  const validName = name.trim().length > 0
  const validCode = /^[A-Z0-9]{4,12}$/.test(code)

  return (
    <>
      <p className="muted" style={{ marginBottom: 16 }}>
        Escucha la misma música a la vez con quien quieras, en el móvil o en el ordenador. Una persona organiza la sesión y las demás se unen con el código.
      </p>
      {error && (
        <div className="banner" role="alert">
          <Icon name="error" />
          <span>{error}</span>
        </div>
      )}
      <label className="field" style={{ maxWidth: 420, marginBottom: 14 }}>
        <Icon name="badge" size={20} />
        <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Tu nombre en la sala" aria-label="Tu nombre en la sala" />
      </label>
      <div className="lobby">
        <div className="lobbycard">
          <Icon name="podcasts" />
          <b>Organizar una sesión</b>
          <span className="muted">Tú eliges la música y decides quién entra y quién puede poner canciones.</span>
          <button
            className="btn filled"
            disabled={!validName}
            onClick={() => {
              saveName(name.trim())
              void window.dezzy.together.create(name.trim())
            }}
            style={{ alignSelf: 'flex-start' }}
          >
            <Icon name="add" /> Crear sala
          </button>
        </div>
        <div className="lobbycard">
          <Icon name="group_add" />
          <b>Unirse a la sesión</b>
          <span className="muted">Escribe el código que te ha pasado el anfitrión.</span>
          <label className="field">
            <Icon name="key" size={20} />
            <input
              className="code-in"
              value={code}
              maxLength={12}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              placeholder="CÓDIGO"
              aria-label="Código de la sala"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && validCode && validName) {
                  saveName(name.trim())
                  void window.dezzy.together.join(code, name.trim())
                }
              }}
            />
          </label>
          <button
            className="btn tonal"
            disabled={!validCode || !validName}
            onClick={() => {
              saveName(name.trim())
              void window.dezzy.together.join(code, name.trim())
            }}
            style={{ alignSelf: 'flex-start' }}
          >
            <Icon name="login" /> Unirse
          </button>
        </div>
      </div>
    </>
  )
}

function Room({ s }: { s: InRoom }) {
  const { room, isHost, me } = s
  const position = usePlayer((p) => p.position)
  const current = usePlayer((p) => p.queue[p.index]?.videoId ?? null)
  const playTracks = usePlayer((p) => p.playTracks)
  const [copied, setCopied] = useState(false)
  const host = room.users.find((u) => u.id === room.hostId)
  const track = room.track
  const synced = !!track && current === track.id
  // Posición: la del reproductor si ya suena la de la sala; si no, la que dice la sala.
  const roomPos = track ? (room.playing ? room.position + (Date.now() - room.at) : room.position) / 1000 : 0
  const pos = synced ? position : roomPos
  const duration = track ? track.duration / 1000 : 0
  const canAdd = isHost || room.settings.allowGuestsToAddTracks
  const canControl = isHost || room.settings.allowGuestsToControlPlayback

  return (
    <div className="room">
      <div className="stagecol">
        <div className="roomhead">
          <h1>Escuchar juntos</h1>
          <span className={`badge ${isHost ? 'new' : ''}`}>
            <Icon name={isHost ? 'star' : 'person'} /> {isHost ? 'Anfitrión' : 'Invitado'}
          </span>
          <span className="badge">
            <Icon name="group" /> {room.users.length}
          </span>
          {room.settings.isPublic && (
            <span className="badge">
              <Icon name="public" /> Pública
            </span>
          )}
          <span className="grow" />
          <span className="code" aria-label={`Código de la sala ${room.code}`}>{room.code}</span>
          <button
            className="iconbtn"
            onClick={() => {
              void navigator.clipboard.writeText(room.code).then(() => {
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              })
            }}
            aria-label="Copiar código"
            title="Copiar código"
          >
            <Icon name={copied ? 'check' : 'content_copy'} />
          </button>
        </div>

        {track ? (
          <div className="nowroom">
            <Thumb src={track.thumbnail} />
            <div style={{ minWidth: 0 }}>
              {synced ? (
                <span className="sync">
                  <Icon name="sync" size={16} /> Sincronizado con la sala
                </span>
              ) : (
                <button className="btn tonal" onClick={() => window.dezzy.together.requestSync()}>
                  <Icon name="sync" /> Sincronizar
                </button>
              )}
              <h5>{track.title}</h5>
              <div className="muted">
                {track.artist} · la puso {track.suggestedBy ?? host?.name ?? 'el anfitrión'}
              </div>
              <div className="bar" aria-hidden="true">
                <i style={{ width: `${duration ? Math.min(100, (pos / duration) * 100) : 0}%` }} />
              </div>
              <div className="times">
                <span>{formatTime(pos)}</span>
                <span>{room.playing ? 'Sonando' : 'En pausa'}</span>
                <span>{formatTime(duration)}</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="nowroom" style={{ gridTemplateColumns: '1fr' }}>
            <StateBox icon="queue_music" title="Todavía no suena nada">
              {isHost ? 'Pon cualquier canción en Dezzy y sonará en la sala.' : 'Cuando el anfitrión ponga una canción, sonará aquí.'}
            </StateBox>
          </div>
        )}

        <div className="sec-head" style={{ margin: '6px 0 0' }}>
          <b style={{ fontSize: 18, fontWeight: 500, flex: 1 }}>A continuación</b>
        </div>
        {canAdd && <AddSong isHost={isHost} />}
        {room.queue.length === 0 ? (
          <p className="muted">La cola está vacía.</p>
        ) : (
          room.queue.map((q, i) => (
            <div className="q" key={`${q.id}-${i}`}>
              <Thumb src={q.thumbnail} />
              <div className="t">
                <b>{q.title}</b>
                <small>
                  {q.artist}
                  {q.suggestedBy && ` · propuesta por ${q.suggestedBy}`}
                </small>
              </div>
              {canControl && (
                <button
                  className="iconbtn"
                  onClick={() => playTracks([roomTrack(q), ...room.queue.slice(i + 1).map(roomTrack)], 0)}
                  aria-label={`Poner ahora ${q.title}`}
                  title="Poner ahora"
                >
                  <Icon name="play_arrow" />
                </button>
              )}
              {isHost && (
                <button
                  className="iconbtn"
                  onClick={() => window.dezzy.together.playback('queue_remove', { trackId: q.id })}
                  aria-label={`Quitar ${q.title} de la cola`}
                  title="Quitar"
                >
                  <Icon name="close" />
                </button>
              )}
            </div>
          ))
        )}

        {isHost && <Settings settings={room.settings} />}
      </div>

      <aside className="surface people" aria-label="Participantes y chat">
        <h6>Participantes · {room.users.length}</h6>
        {room.users.map((u) => (
          <div className="person" key={u.id}>
            <Avatar src={null} name={u.name} size={34} />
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
                <button className="iconbtn" onClick={() => window.dezzy.together.transferHost(u.id)} aria-label={`Hacer anfitrión a ${u.name}`} title="Hacer anfitrión">
                  <Icon name="star" />
                </button>
                <button className="iconbtn" onClick={() => window.dezzy.together.kick(u.id)} aria-label={`Echar a ${u.name}`} title="Echar de la sala">
                  <Icon name="person_remove" />
                </button>
              </>
            )}
          </div>
        ))}
        {s.pending.map((p) => (
          <div className="person" key={p.id}>
            <Avatar src={null} name={p.name} size={34} />
            <div className="t">
              <b>{p.name}</b>
              <small>Pendiente de aprobación</small>
            </div>
            <button className="btn filled" onClick={() => window.dezzy.together.approve(p.id, true)}>
              Aceptar
            </button>
            <button className="iconbtn" onClick={() => window.dezzy.together.approve(p.id, false)} aria-label={`Rechazar a ${p.name}`}>
              <Icon name="close" />
            </button>
          </div>
        ))}
        <h6>Chat de la sala</h6>
        <Chat s={s} />
        <button className="btn outlined" onClick={() => void window.dezzy.together.leave()}>
          <Icon name="logout" /> Dejar la sala
        </button>
      </aside>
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

const SETTINGS: { key: keyof RoomSettings; label: string }[] = [
  { key: 'allowGuestsToAddTracks', label: 'Los invitados pueden añadir canciones' },
  { key: 'allowGuestsToControlPlayback', label: 'Los invitados pueden controlar la reproducción' },
  { key: 'requireHostApprovalToJoin', label: 'Aprobar a cada persona antes de que entre' },
  { key: 'isPublic', label: 'Sala pública' },
]

function Settings({ settings }: { settings: RoomSettings }) {
  return (
    <div className="surface" style={{ padding: 14, marginTop: 8 }}>
      <b style={{ fontWeight: 500 }}>Ajustes de la sala</b>
      <div className="room-settings" style={{ marginTop: 8 }}>
        {SETTINGS.map((s) => (
          <label key={s.key}>
            <input type="checkbox" checked={settings[s.key]} onChange={(e) => window.dezzy.together.settings({ [s.key]: e.target.checked })} />
            {s.label}
          </label>
        ))}
      </div>
    </div>
  )
}
