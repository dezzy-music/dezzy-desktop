import type { DisplaySyncInfo } from '@shared/desktop'

const DEFAULT_REFRESH_HZ = 60
const MAX_FRAME_GAP_MULTIPLIER = 4
const MAX_DELTA_SEC = 0.08
const AMBIENT_ANGULAR_SPEED_RAD_PER_SEC = 0.28
const PHASE_WRAP_RAD = Math.PI * 2000

export interface VsyncStepResult {
  vsyncSteps: number
  deltaSec: number
}

export function frameIntervalMsFor(refreshRateHz: number): number {
  const hz = Number.isFinite(refreshRateHz) && refreshRateHz >= 1 ? refreshRateHz : DEFAULT_REFRESH_HZ
  return 1000 / hz
}

/**
 * Cuantiza los deltas de `requestAnimationFrame` a pasos enteros del VSync real del monitor
 * (60/75/120/144/240 Hz) para mantener una velocidad óptica constante sin tirones.
 */
export function computeVsyncStep(nowMs: number, previousMs: number, frameIntervalMs: number): VsyncStepResult {
  if (previousMs <= 0 || nowMs <= previousMs) return { vsyncSteps: 0, deltaSec: 0 }
  const interval = Math.max(1, frameIntervalMs)
  const clampedElapsed = Math.min(nowMs - previousMs, interval * MAX_FRAME_GAP_MULTIPLIER)
  const vsyncSteps = Math.max(1, Math.round(clampedElapsed / interval))
  const deltaSec = Math.min(MAX_DELTA_SEC, (vsyncSteps * interval) / 1000)
  return { vsyncSteps, deltaSec }
}

const FALLBACK_DISPLAY_SYNC: DisplaySyncInfo = {
  refreshRateHz: DEFAULT_REFRESH_HZ,
  frameIntervalMs: frameIntervalMsFor(DEFAULT_REFRESH_HZ),
  hardwareAccelerated: typeof WebGL2RenderingContext !== 'undefined' || typeof WebGLRenderingContext !== 'undefined',
  compositorMode: typeof WebGL2RenderingContext !== 'undefined' ? 'WebGL2 GPU' : 'Chromium GPU',
}

/**
 * Sincroniza un bucle `requestAnimationFrame` con el VSync del monitor activo en Electron
 * usando la frecuencia real reportada por `screen.displayFrequency`.
 */
export function startLiquidGlassSync(opts: {
  animate: boolean
  onFrame: (phaseRad: number, info: DisplaySyncInfo) => void
  onInfo?: (info: DisplaySyncInfo) => void
}): () => void {
  let stopped = false
  let rafId = 0
  let prevMs = 0
  let phaseRad = 0
  let currentInfo: DisplaySyncInfo = FALLBACK_DISPLAY_SYNC

  const notifyInfo = (info: DisplaySyncInfo): void => {
    currentInfo = info
    opts.onInfo?.(info)
  }

  void window.dezzy?.desktop
    ?.displaySync?.()
    .then((info) => {
      if (!stopped && info) notifyInfo(info)
    })
    .catch(() => undefined)

  const offDisplay = window.dezzy?.desktop?.onDisplaySync?.((info) => {
    if (!stopped && info) notifyInfo(info)
  })

  if (!opts.animate) {
    opts.onFrame(0, currentInfo)
    return () => {
      stopped = true
      offDisplay?.()
    }
  }

  const tick = (nowMs: number): void => {
    rafId = 0
    if (stopped || document.hidden) {
      prevMs = 0
      return
    }
    const step = computeVsyncStep(nowMs, prevMs, currentInfo.frameIntervalMs || frameIntervalMsFor(currentInfo.refreshRateHz))
    prevMs = nowMs
    if (step.deltaSec > 0) {
      phaseRad = (phaseRad + step.deltaSec * AMBIENT_ANGULAR_SPEED_RAD_PER_SEC) % PHASE_WRAP_RAD
    }
    opts.onFrame(phaseRad, currentInfo)
    rafId = window.requestAnimationFrame(tick)
  }

  const startLoop = (): void => {
    if (stopped || document.hidden || rafId !== 0) return
    prevMs = 0
    rafId = window.requestAnimationFrame(tick)
  }

  const onVisibility = (): void => {
    if (document.hidden) {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
      prevMs = 0
    } else {
      startLoop()
    }
  }

  document.addEventListener('visibilitychange', onVisibility)
  startLoop()

  return () => {
    stopped = true
    document.removeEventListener('visibilitychange', onVisibility)
    offDisplay?.()
    if (rafId !== 0) window.cancelAnimationFrame(rafId)
  }
}
