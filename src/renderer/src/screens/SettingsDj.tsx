import { createPortal } from 'react-dom'
import { useEffect, useRef, useState } from 'react'
import { DJ_KEY_URL, DJ_PROVIDER_NAME, type DjKeyCheck, type DjProvider, type DjVoiceOption } from '@shared/dj'
import { Icon } from '../components/Icon'
import { hush, playPreview, say, systemVoices, useDj } from '../store/dj'
import { useSettings, type Settings } from '../store/settings'

/** Lo que dice el DJ al probar la voz. */
export function sampleLine(djName: string, language: string): string {
  const name = djName || 'Dezzy'
  return language === 'en' ? `Hi, I'm ${name}, your DJ. This is how I'll sound between your songs.` : `Hola, soy ${name}, tu DJ. Así sonaré entre tus canciones.`
}

function Seg<K extends 'djLanguage' | 'djStyle' | 'djTalk'>({ k, options, label }: { k: K; options: [Settings[K], string][]; label: string }) {
  const value = useSettings((s) => s[k])
  const set = useSettings((s) => s.set)
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={String(v)} role="radio" aria-checked={v === value} className={v === value ? 'on' : undefined} onClick={() => set(k, v)}>
          {v === value && <Icon name="check" size={16} />}
          {text}
        </button>
      ))}
    </div>
  )
}

function Confirm({ text, action, onYes, onNo }: { text: string; action: string; onYes(): void; onNo(): void }) {
  return createPortal(
    <div className="dialog-scrim" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onNo()}>
      <div className="dialog" role="alertdialog" aria-modal="true">
        <h2>{action}</h2>
        <p className="dialog-text">{text}</p>
        <footer>
          <button className="btn text" onClick={onNo}>
            Cancelar
          </button>
          <button className="btn filled" onClick={onYes}>
            Borrar
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}

/** Ajustes › DJ: cerebro, voz y personalidad (boceto A). */
export function DjPanel() {
  const setup = useDj((s) => s.setup)
  const speaking = useDj((s) => s.speaking)
  const djName = useSettings((s) => s.djName)
  const djLanguage = useSettings((s) => s.djLanguage)
  const set = useSettings((s) => s.set)
  const [wizard, setWizard] = useState<1 | 2 | null>(null)
  const [confirm, setConfirm] = useState<'voice' | 'brain' | null>(null)

  useEffect(() => {
    const dj = useDj.getState()
    void dj.refreshSetup().then(() => {
      // Vienes de «Configurar el DJ»: abre directamente el asistente de claves.
      if (useDj.getState().wizardRequest) {
        useDj.setState({ wizardRequest: false })
        setWizard(useDj.getState().setup?.brain ? 2 : 1)
      }
    })
    return () => hush()
  }, [])

  if (!setup) return <div className="loading-line" aria-label="Cargando" />
  const paidVoice = setup.provider !== 'free'
  const banner = !setup.brain && !paidVoice ? 'Completa tu DJ' : !setup.brain ? 'Dale un cerebro a tu DJ' : !paidVoice ? 'Dale una voz de verdad a tu DJ' : null
  const bannerSub = !setup.brain
    ? 'Con Gemini (gratis) cuenta curiosidades de cada canción. Tarda un minuto.'
    : 'Con ElevenLabs u OpenAI suena como un locutor de verdad.'
  const voiceText =
    setup.provider === 'free'
      ? `Voz del sistema${setup.voiceName ? ` · ${setup.voiceName}` : ''}`
      : `${DJ_PROVIDER_NAME[setup.provider]} · ${setup.voiceName || 'voz predeterminada'}`

  return (
    <div className="set-col">
      <h2>DJ</h2>
      <p className="hint">Lo que dice, cómo suena y cada cuánto habla.</p>

      {banner && (
        <div className="dj-banner">
          <Icon name="auto_awesome" size={30} />
          <div>
            <b>{banner}</b>
            <small>{bannerSub}</small>
          </div>
          <button className="btn filled" onClick={() => setWizard(setup.brain ? 2 : 1)}>
            Configurar
          </button>
        </div>
      )}

      <h3 className="set-group">Tu DJ</h3>
      <div className="set-row">
        <Icon name="auto_awesome" />
        <div className="set-text">
          <b>Cerebro</b>
          <small>{setup.brain ? 'Gemini · clave guardada' : 'Sin clave: el DJ usa frases fijas'}</small>
        </div>
        {setup.brain && <span className="dj-pill ok">LISTO</span>}
        <button className="btn outlined" onClick={() => setWizard(1)}>
          {setup.brain ? 'Cambiar' : 'Conectar'}
        </button>
      </div>
      <div className="set-row">
        <Icon name="mic" />
        <div className="set-text">
          <b>Voz</b>
          <small>{voiceText}</small>
        </div>
        {paidVoice && <span className="dj-pill ok">LISTA</span>}
        <button className="btn outlined" onClick={() => setWizard(2)}>
          {paidVoice ? 'Cambiar' : 'Configurar'}
        </button>
      </div>
      <div className="set-row">
        <Icon name="play_arrow" />
        <div className="set-text">
          <b>Probar voz</b>
          <small>Escucha cómo suena tu DJ</small>
        </div>
        <button className="btn tonal" onClick={() => (speaking ? hush() : void say(sampleLine(djName, djLanguage)))}>
          {speaking ? 'Parar' : 'Probar'}
        </button>
      </div>
      {paidVoice && (
        <button className="set-row dj-danger" onClick={() => setConfirm('voice')}>
          <Icon name="delete" />
          <span className="set-text">
            <b>Borrar clave de voz</b>
            <small>El DJ vuelve a la voz del sistema</small>
          </span>
        </button>
      )}
      {setup.brain && (
        <button className="set-row dj-danger" onClick={() => setConfirm('brain')}>
          <Icon name="delete" />
          <span className="set-text">
            <b>Borrar clave de Gemini</b>
            <small>El DJ vuelve a las frases fijas</small>
          </span>
        </button>
      )}

      <h3 className="set-group">Personalidad</h3>
      <div className="set-row">
        <Icon name="person" />
        <div className="set-text">
          <b>Nombre del DJ</b>
          <small>Cómo se presenta</small>
        </div>
        <input className="dj-input" value={djName} maxLength={24} onChange={(e) => set('djName', e.target.value)} aria-label="Nombre del DJ" placeholder="Dezzy" />
      </div>
      <div className="set-row">
        <Icon name="translate" />
        <div className="set-text">
          <b>Idioma</b>
        </div>
        <Seg
          k="djLanguage"
          label="Idioma del DJ"
          options={[
            ['auto', 'Automático'],
            ['es', 'Español'],
            ['en', 'English'],
          ]}
        />
      </div>
      <div className="set-row">
        <Icon name="mood" />
        <div className="set-text">
          <b>Estilo</b>
          <small>Cómo habla y con cuánta energía</small>
        </div>
        <Seg
          k="djStyle"
          label="Estilo del DJ"
          options={[
            ['radio', 'Radio'],
            ['party', 'Fiesta'],
            ['chill', 'Tranquilo'],
          ]}
        />
      </div>
      <div className="set-row">
        <Icon name="timer" />
        <div className="set-text">
          <b>Cada cuánto habla</b>
        </div>
        <Seg
          k="djTalk"
          label="Cada cuánto habla el DJ"
          options={[
            ['start', 'Al empezar'],
            ['blocks', 'Por bloques'],
            ['often', 'A menudo'],
          ]}
        />
      </div>

      <p className="hint dj-lock">
        <Icon name="lock" size={18} />
        {setup.secure
          ? 'Tus claves se guardan cifradas en este ordenador y sólo se envían a Google y al proveedor de voz que elijas.'
          : 'Este sistema no ofrece cifrado: las claves sólo duran hasta cerrar Dezzy.'}
      </p>

      {wizard && <DjWizard first={wizard} onClose={() => setWizard(null)} />}
      {confirm && (
        <Confirm
          action={confirm === 'voice' ? 'Borrar clave de voz' : 'Borrar clave de Gemini'}
          text={confirm === 'voice' ? 'El DJ volverá a hablar con la voz del sistema.' : 'El DJ volverá a decir frases fijas en vez de curiosidades.'}
          onNo={() => setConfirm(null)}
          onYes={() => {
            const dj = window.dezzy.dj
            void (confirm === 'voice' ? dj.forgetVoice() : dj.forgetGemini()).then((setup) => useDj.setState({ setup }))
            setConfirm(null)
          }}
        />
      )}
    </div>
  )
}

/* ── Asistente de 4 pasos: Cerebro → Proveedor → Clave → Voz ── */

function useKeyCheck(key: string, run: (key: string) => Promise<DjKeyCheck>): [DjKeyCheck | null, boolean] {
  const [check, setCheck] = useState<DjKeyCheck | null>(null)
  const [busy, setBusy] = useState(false)
  const runRef = useRef(run)
  runRef.current = run
  useEffect(() => {
    setCheck(null)
    if (key.trim().length < 20) return
    let alive = true
    const t = window.setTimeout(() => {
      setBusy(true)
      void runRef.current(key).then((c) => {
        if (!alive) return
        setCheck(c)
        setBusy(false)
      })
    }, 600)
    return () => {
      alive = false
      window.clearTimeout(t)
      setBusy(false)
    }
  }, [key])
  return [check, busy]
}

function KeyField({
  label,
  placeholder,
  value,
  onChange,
  check,
  busy,
}: {
  label: string
  placeholder: string
  value: string
  onChange(v: string): void
  check: DjKeyCheck | null
  busy: boolean
}) {
  const [show, setShow] = useState(false)
  return (
    <>
      <label className={`dj-key${check && !check.ok ? ' bad' : ''}`}>
        <Icon name="key" />
        <span className="dj-key-in">
          <small>{label}</small>
          <input
            type={show ? 'text' : 'password'}
            value={value}
            placeholder={placeholder}
            onChange={(e) => onChange(e.target.value.trim())}
            spellCheck={false}
            autoComplete="off"
            autoFocus
          />
        </span>
        <button type="button" className="icon-btn" aria-label={show ? 'Ocultar' : 'Mostrar'} title={show ? 'Ocultar' : 'Mostrar'} onClick={() => setShow(!show)}>
          <Icon name={show ? 'visibility_off' : 'visibility'} size={20} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Pegar"
          title="Pegar"
          onClick={() =>
            void navigator.clipboard.readText().then(
              (t) => onChange(t.trim()),
              () => undefined,
            )
          }
        >
          <Icon name="content_paste" size={20} />
        </button>
      </label>
      <p className={`dj-check${check ? (check.ok ? ' ok' : ' bad') : ''}`}>
        {busy ? (
          'Comprobando…'
        ) : check ? (
          <>
            <Icon name={check.ok ? 'check_circle' : 'error'} size={16} />
            {check.message}
          </>
        ) : value ? (
          'Pega la clave completa'
        ) : (
          ' '
        )}
      </p>
    </>
  )
}

function Guide({ title, steps, button, url }: { title: string; steps: string[]; button: string; url: string }) {
  return (
    <div className="dj-guide">
      <b>
        <Icon name="lightbulb" size={18} />
        {title}
      </b>
      <ol>
        {steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <button type="button" className="btn tonal" onClick={() => void window.dezzy.openExternal(url)}>
        <Icon name="open_in_new" size={18} />
        {button}
      </button>
    </div>
  )
}

const PROVIDERS: {
  id: DjProvider
  badge: string
  tone: string
  text: string
}[] = [
  {
    id: 'elevenlabs',
    badge: 'RECOMENDADA',
    tone: 'acc',
    text: 'Las voces más naturales. Plan gratuito con unos 10.000 caracteres al mes.',
  },
  {
    id: 'openai',
    badge: 'TU CLAVE',
    tone: 'no',
    text: 'Voces claras y rápidas. Necesita saldo en tu cuenta.',
  },
  {
    id: 'free',
    badge: 'GRATIS',
    tone: 'ok',
    text: 'La voz de tu sistema. Sin clave ni cuenta; suena más básica.',
  },
]

function DjWizard({ first, onClose }: { first: 1 | 2; onClose(): void }) {
  const setup = useDj((s) => s.setup)
  const speaking = useDj((s) => s.speaking)
  const djName = useSettings((s) => s.djName)
  const djLanguage = useSettings((s) => s.djLanguage)
  const [step, setStep] = useState<number>(first)
  const [gemini, setGemini] = useState('')
  const [provider, setProvider] = useState<DjProvider>(setup?.provider === 'free' ? 'elevenlabs' : (setup?.provider ?? 'elevenlabs'))
  const [key, setKey] = useState('')
  const [voice, setVoice] = useState<DjVoiceOption | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [geminiCheck, checkingGemini] = useKeyCheck(gemini, (k) => window.dezzy.dj.checkGemini(k))
  const [voiceCheck, checkingVoice] = useKeyCheck(key, (k) => window.dezzy.dj.checkVoice(provider, k))

  useEffect(() => () => hush(), [])
  // Las voces del sistema llegan un poco después de abrir la app.
  const [, bump] = useState(0)
  useEffect(() => {
    const synth = window.speechSynthesis
    if (!synth) return
    const changed = () => bump((n) => n + 1)
    synth.addEventListener('voiceschanged', changed)
    synth.getVoices()
    return () => synth.removeEventListener('voiceschanged', changed)
  }, [])
  useEffect(() => {
    if (!speaking) setPlaying(null)
  }, [speaking])

  const free = provider === 'free'
  const voices: DjVoiceOption[] = free
    ? systemVoices().map((v) => ({
        id: v.voiceURI,
        name: v.name.replace(/^Microsoft /, '').replace(/ - .*$/, ''),
        description: v.lang,
        previewUrl: null,
      }))
    : (voiceCheck?.voices ?? [])
  const name = DJ_PROVIDER_NAME[provider]

  const listen = (v: DjVoiceOption) => {
    if (playing === v.id) {
      hush()
      setPlaying(null)
      return
    }
    setPlaying(v.id)
    const line = sampleLine(djName, djLanguage)
    if (free) void say(line, null, v.id)
    else if (v.previewUrl)
      void playPreview(v.previewUrl).then((ok) => {
        if (!ok) void say(line, { provider, key, voice: v.id })
      })
    else void say(line, { provider, key, voice: v.id })
  }

  const save = async () => {
    setSaving(true)
    const v = voice
    const setup = await window.dezzy.dj.saveVoice(provider, free ? '' : key, v?.id ?? '', v?.name ?? '')
    useDj.setState({ setup })
    setSaving(false)
    onClose()
  }

  const next = async () => {
    if (step === 1) {
      const setup = await window.dezzy.dj.saveGemini(gemini)
      useDj.setState({ setup })
      void useDj.getState().loadVibes()
      setStep(2)
    } else if (step === 2) {
      setVoice(null)
      setStep(free ? 4 : 3)
    } else if (step === 3) {
      setVoice(null)
      setStep(4)
    } else void save()
  }
  const back = () => setStep(step === 4 && free ? 2 : step - 1)
  const canGo = step === 1 ? geminiCheck?.ok === true : step === 2 ? true : step === 3 ? voiceCheck?.ok === true : !!voice || (free && voices.length === 0)
  const stepName = ['Cerebro', 'Proveedor de voz', 'Tu clave', 'Elige la voz'][step - 1]

  return createPortal(
    <div className="dialog-scrim" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog dj-wizard" role="dialog" aria-modal="true" aria-labelledby="dj-wiz-title">
        <header className="pl-head">
          <h2 id="dj-wiz-title">Configurar DJ</h2>
          <button type="button" className="icon-btn" aria-label="Cerrar" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <div className="dj-steps" aria-hidden="true">
          {[1, 2, 3, 4].map((i) => (
            <i key={i} className={i <= step ? 'on' : undefined} />
          ))}
        </div>
        <small className="dj-stepn">
          Paso {step} de 4 · {stepName}
        </small>

        <div className="dj-wiz-body scroll">
          {step === 1 && (
            <>
              <h3>Primero, el cerebro del DJ</h3>
              <p className="hint">Gemini escribe lo que dice entre canciones. Es gratis con tu cuenta de Google. Si lo saltas, el DJ usa frases fijas.</p>
              <KeyField label="Clave de Gemini" placeholder="AIza…" value={gemini} onChange={setGemini} check={geminiCheck} busy={checkingGemini} />
              <Guide
                title="Cómo conseguirla gratis (1 minuto)"
                steps={['Entra en Google AI Studio con tu cuenta de Google.', 'Pulsa «Create API key».', 'Cópiala y vuelve aquí: pégala con el botón.']}
                button="Abrir Google AI Studio"
                url={DJ_KEY_URL.gemini}
              />
            </>
          )}

          {step === 2 && (
            <>
              <h3>¿Qué voz quieres para tu DJ?</h3>
              {PROVIDERS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`dj-prov${provider === p.id ? ' on' : ''}`}
                  role="radio"
                  aria-checked={provider === p.id}
                  onClick={() => setProvider(p.id)}
                >
                  <span className="dj-radio" />
                  <span>
                    <b>
                      {DJ_PROVIDER_NAME[p.id]} <span className={`dj-pill ${p.tone}`}>{p.badge}</span>
                    </b>
                    <small>{p.text}</small>
                  </span>
                </button>
              ))}
            </>
          )}

          {step === 3 && (
            <>
              <h3>Tu clave de {name}</h3>
              <p className="hint">Se guarda cifrada en este ordenador y sólo se envía a {name}.</p>
              <KeyField
                label="Clave de API"
                placeholder={provider === 'openai' ? 'sk-…' : 'sk_…'}
                value={key}
                onChange={setKey}
                check={voiceCheck}
                busy={checkingVoice}
              />
              <Guide
                title="Cómo conseguirla (1 minuto)"
                steps={
                  provider === 'openai'
                    ? ['Entra en platform.openai.com con tu cuenta.', 'Ve a «API keys» y pulsa «Create new secret key».', 'Cópiala y vuelve aquí: pégala con el botón.']
                    : ['Crea una cuenta gratis en elevenlabs.io.', 'Abre «API Keys» y pulsa «Create API Key».', 'Cópiala y vuelve aquí: pégala con el botón.']
                }
                button={`Abrir ${name}`}
                url={provider === 'openai' ? DJ_KEY_URL.openai : DJ_KEY_URL.elevenlabs}
              />
            </>
          )}

          {step === 4 && (
            <>
              <h3>Elige la voz</h3>
              {voices.length === 0 && <p className="hint">{free ? 'Tu sistema usará su voz predeterminada.' : 'No hay voces en tu cuenta.'}</p>}
              <div className="dj-voices">
                {voices.map((v) => (
                  <div key={v.id} className={`dj-voice${voice?.id === v.id ? ' on' : ''}`}>
                    <button type="button" className="dj-voice-pick" role="radio" aria-checked={voice?.id === v.id} onClick={() => setVoice(v)}>
                      <span className="dj-radio" />
                      <span>
                        <b>{v.name}</b>
                        <small>{v.description}</small>
                      </span>
                    </button>
                    <button type="button" className="btn text" onClick={() => listen(v)}>
                      <Icon name={playing === v.id ? 'stop' : 'play_arrow'} size={18} />
                      {playing === v.id ? 'Parar' : 'Escuchar'}
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <footer className="dj-wiz-foot">
          {step === 1 ? (
            <button type="button" className="btn outlined" onClick={() => setStep(2)}>
              Saltar
            </button>
          ) : step > first || first === 1 ? (
            <button type="button" className="btn outlined" onClick={back}>
              Atrás
            </button>
          ) : (
            <span />
          )}
          <span className="grow" />
          <button type="button" className="btn filled" disabled={!canGo || saving} onClick={() => void next()}>
            {step === 4 ? (saving ? 'Guardando…' : 'Guardar') : 'Siguiente'}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}
