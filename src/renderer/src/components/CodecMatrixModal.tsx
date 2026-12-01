import { useEffect, useRef, useState } from 'react'
import { useCast } from '@renderer/store/cast'
import { EQ_FREQUENCIES, EQ_PRESETS, useDsp } from '@renderer/store/dsp'
import { getAnalyser, getLimiterReductionDb, usePlayer } from '@renderer/store/player'
import { useUi } from '@renderer/store/ui'
import { Icon } from './Icon'

const FREQ_LABELS = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k']
const BAR_COUNT = 14

function MatrixSpectrum({ playing }: { playing: boolean }) {
  const [levels, setLevels] = useState<number[]>(() => new Array(BAR_COUNT).fill(0.18))
  const rafRef = useRef(0)

  useEffect(() => {
    let alive = true
    const buf = new Uint8Array(64)
    let phase = 0
    const tick = () => {
      if (!alive) return
      const analyser = getAnalyser()
      const next: number[] = []
      if (analyser && playing) {
        analyser.getByteFrequencyData(buf)
        const usable = Math.min(buf.length, 42)
        for (let i = 0; i < BAR_COUNT; i++) {
          const idx = Math.min(usable - 1, Math.floor((i / BAR_COUNT) * usable))
          const raw = buf[idx] / 255
          next.push(Math.max(0.12, Math.min(1, raw * 1.12)))
        }
      } else {
        phase += 0.045
        for (let i = 0; i < BAR_COUNT; i++) {
          const base = playing ? 0.35 + 0.35 * Math.sin(phase + i * 0.55) : 0.14 + 0.05 * Math.sin(phase * 0.5 + i * 0.6)
          next.push(Math.max(0.1, Math.min(0.95, base)))
        }
      }
      setLevels(next)
      rafRef.current = window.requestAnimationFrame(tick)
    }
    rafRef.current = window.requestAnimationFrame(tick)
    return () => {
      alive = false
      window.cancelAnimationFrame(rafRef.current)
    }
  }, [playing])

  return (
    <div className="cmx-bars" aria-hidden="true">
      {levels.map((lv, idx) => (
        <span
          key={idx}
          className="cmx-bar"
          style={{
            height: `${Math.round(lv * 100)}%`,
            opacity: 0.45 + lv * 0.55,
          }}
        />
      ))}
    </div>
  )
}

export function DspControlsSection({ compact = false }: { compact?: boolean }) {
  const dsp = useDsp()
  const activePreset = EQ_PRESETS.find((p) => p.id === dsp.presetId)

  return (
    <div className={`dsp-panel${compact ? ' compact' : ''}`}>
      <div className="dsp-top-row">
        <label className="dsp-toggle-pill">
          <input
            type="checkbox"
            role="switch"
            className="switch"
            checked={dsp.eqEnabled}
            onChange={(e) => dsp.setEqEnabled(e.target.checked)}
          />
          <span>Ecualizador de 10 bandas</span>
        </label>
        <button type="button" className="btn text sm" onClick={dsp.reset}>
          Restablecer
        </button>
      </div>

      <div className="dsp-presets" role="group" aria-label="Perfiles de ecualización">
        {EQ_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`chip${dsp.presetId === p.id ? ' on' : ''}`}
            onClick={() => dsp.applyPreset(p.id)}
          >
            {p.name}
          </button>
        ))}
        {!activePreset && <span className="chip on">Personalizado</span>}
      </div>

      <div className={`dsp-bands${dsp.eqEnabled ? '' : ' muted'}`}>
        {EQ_FREQUENCIES.map((_, i) => {
          const val = dsp.bands[i] ?? 0
          return (
            <div key={i} className="dsp-band">
              <span className="dsp-band-val">{val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}</span>
              <input
                type="range"
                min={-12}
                max={12}
                step={0.5}
                value={val}
                aria-label={`Banda ${FREQ_LABELS[i]} Hz`}
                onChange={(e) => dsp.setBand(i, Number(e.target.value))}
              />
              <span className="dsp-band-freq">{FREQ_LABELS[i]}</span>
            </div>
          )
        })}
      </div>

      <div className="dsp-knobs">
        <label className="dsp-slider-row">
          <span className="dsp-slider-head">
            <span>Bass Boost</span>
            <b>{Math.round(dsp.bassBoost * 100)} %</b>
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={dsp.bassBoost}
            onChange={(e) => dsp.setBassBoost(Number(e.target.value))}
          />
        </label>

        <label className="dsp-slider-row">
          <span className="dsp-slider-head">
            <span>Ganancia de salida</span>
            <b>{dsp.outputGainDb > 0 ? `+${dsp.outputGainDb.toFixed(1)}` : dsp.outputGainDb.toFixed(1)} dB</b>
          </span>
          <input
            type="range"
            min={-12}
            max={12}
            step={0.5}
            value={dsp.outputGainDb}
            onChange={(e) => dsp.setOutputGainDb(Number(e.target.value))}
          />
        </label>

        <label className="dsp-slider-row">
          <span className="dsp-slider-head">
            <span>Atmósfera · Filtro Muffled</span>
            <b>{Math.round(dsp.muffledAmount * 100)} %</b>
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={dsp.muffledAmount}
            onChange={(e) => dsp.setMuffledAmount(Number(e.target.value))}
          />
        </label>

        <label className="dsp-slider-row">
          <span className="dsp-slider-head">
            <span>Atmósfera · Reverberación espacial</span>
            <b>{Math.round(dsp.reverbMix * 100)} %</b>
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={dsp.reverbMix}
            onChange={(e) => dsp.setReverbMix(Number(e.target.value))}
          />
        </label>
      </div>

      <label className="dsp-limiter-row">
        <div>
          <b>Limitador anti-clipping (DSP)</b>
          <small>Protege los picos por encima de -1.2 dBFS cuando subes graves o ganancia</small>
        </div>
        <input
          type="checkbox"
          role="switch"
          className="switch"
          checked={dsp.limiterEnabled}
          onChange={(e) => dsp.setLimiterEnabled(e.target.checked)}
        />
      </label>
    </div>
  )
}

export function CodecMatrixModal() {
  const open = useUi((s) => s.codecMatrix)
  const close = () => useUi.getState().setCodecMatrix(false)
  const stream = usePlayer((s) => s.stream)
  const status = usePlayer((s) => s.status)
  const cast = useCast()
  const dsp = useDsp()
  const [grDb, setGrDb] = useState(0)
  const [showEq, setShowEq] = useState(true)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    const id = window.setInterval(() => setGrDb(getLimiterReductionDb()), 220)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.clearInterval(id)
    }
  }, [open])

  if (!open) return null

  const activePreset = EQ_PRESETS.find((p) => p.id === dsp.presetId)?.name ?? 'Personalizado'
  const outputLabel = cast.session
    ? `Google Cast · ${cast.session.name}`
    : cast.wifi.activeDlnaId
      ? `Smart TV DLNA`
      : cast.wifi.running
        ? `Wi-Fi Cast (${cast.wifi.clientCount})`
        : 'Audio local del equipo'

  const sampleRateKhz = ((getAnalyser()?.context.sampleRate ?? 48000) / 1000).toFixed(1)
  const atmosphereActive = dsp.muffledAmount > 0.02 || dsp.reverbMix > 0.02
  const vocalMode = dsp.vocalMix <= -0.5 ? 'karaoke' : dsp.vocalMix >= 0.5 ? 'acapella' : 'normal'

  return (
    <div className="dialog-bg" role="presentation" onClick={close}>
      <section
        className="dialog cmx-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cmx-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="cmx-head">
          <div>
            <span className="cmx-eyebrow">TELEMETRÍA DE AUDIO · WEBAUDIO DSP</span>
            <h2 id="cmx-title">Matrix de Códec y DSP</h2>
          </div>
          <button type="button" className="icon-btn" aria-label="Cerrar" onClick={close}>
            <Icon name="close" />
          </button>
        </header>

        <div className="cmx-spectrum-card">
          <div className="cmx-spectrum-top">
            <span className="cmx-codec-pill">
              <Icon name="graphic_eq" size={16} />
              {stream ? `${stream.codec.toUpperCase()} · ${stream.kbps} kbps` : 'SIN FLUJO ACTIVO'}
            </span>
            <span className="cmx-rate-pill">
              {sampleRateKhz} kHz · 32-bit float
            </span>
          </div>
          <MatrixSpectrum playing={status === 'playing'} />
        </div>

        <div className="cmx-telemetry">
          <div className="cmx-row">
            <span>Códec y flujo</span>
            <b>{stream ? `${stream.codec} · ${stream.kbps} kbps` : 'Sin canción cargada'}</b>
          </div>
          <div className="cmx-row">
            <span>Motor DSP</span>
            <b>
              {sampleRateKhz} kHz · WebAudio{atmosphereActive ? ' · Atmósfera activa' : ''}
            </b>
          </div>
          <div className="cmx-row">
            <span>Limitador DSP</span>
            <b>{dsp.limiterEnabled ? (grDb > 0.1 ? `Activo · -${grDb.toFixed(1)} dB GR` : 'Activo · En espera') : 'Desactivado'}</b>
          </div>
          <div className="cmx-row">
            <span>Ecualizador</span>
            <b>{dsp.eqEnabled ? activePreset : 'Desactivado (Bypass)'}</b>
          </div>
          <div className="cmx-row">
            <span>Salida activa</span>
            <b>{outputLabel}</b>
          </div>
        </div>

        <div className="cmx-chips" role="group" aria-label="Modos rápidos de voz y ecualizador">
          <button type="button" className={`chip${vocalMode === 'normal' ? ' on' : ''}`} onClick={() => dsp.setVocalMix(0)}>
            <Icon name="headphones" size={16} />
            Normal
          </button>
          <button type="button" className={`chip${vocalMode === 'karaoke' ? ' on' : ''}`} onClick={() => dsp.setVocalMix(-1)}>
            <Icon name="mic_off" size={16} />
            Karaoke
          </button>
          <button type="button" className={`chip${vocalMode === 'acapella' ? ' on' : ''}`} onClick={() => dsp.setVocalMix(1)}>
            <Icon name="record_voice_over" size={16} />
            Acapella
          </button>
          <button
            type="button"
            className={`chip${dsp.eqEnabled ? ' on' : ''}`}
            onClick={() => dsp.setEqEnabled(!dsp.eqEnabled)}
          >
            <Icon name="equalizer" size={16} />
            EQ · {dsp.eqEnabled ? 'ON' : 'OFF'}
          </button>
          <button type="button" className="chip" onClick={() => setShowEq((v) => !v)}>
            <Icon name={showEq ? 'expand_less' : 'expand_more'} size={16} />
            {showEq ? 'Ocultar controles' : 'Ajustar DSP'}
          </button>
        </div>

        {showEq && (
          <div className="cmx-eq-wrap scroll">
            <DspControlsSection compact />
          </div>
        )}
      </section>
    </div>
  )
}
