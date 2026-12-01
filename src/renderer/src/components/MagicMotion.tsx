import { useEffect, useRef } from 'react'
import { useSettings } from '../store/settings'

/**
 * Motor global de física, spotlight, resplandor de borde, onda radial de clic
 * y entrada escalonada al estilo MagicBento / VanillaTilt, activo ÚNICAMENTE
 * cuando el tema de interfaz es Liquid Glass (`data-interface="apple"` sin Dezzy Style).
 */

const TILT_SELECTOR = [
  '.card',
  '.quick-tile',
  '.set-card',
  '.theme-pick',
  '.iface-pick',
  '.viz-pick',
  '.dj-vibe',
  '.dj-home',
  '.dj-lock-card',
  '.dj-prov',
  '.tm-hero',
  '.tm-polaroid',
  '.hero-main',
  '.hero-side-card',
  '.lg-preview-stage',
].join(', ')

const SURFACE_SELECTOR = [
  '.panel',
  '.player',
  '.appbar-search',
  '.dj-side',
  '.dj-ask',
  '.lg-home-dock',
  '.ctx-menu',
  '.device-menu-pop',
  '.dialog',
  '.sharesheet',
].join(', ')

const CONTROL_SELECTOR = [
  '.btn:not(.bx)',
  '.chip',
  '.lib-chip',
  '.pill-tab',
  '.nav-item',
  '.iconbtn',
  '.appbar-icon',
  '.appbar-home',
  '.controls-buttons button',
  '.player-extra button',
  '.tabs-m3 button',
  '.seg button',
  '.lib-row',
  '.track-row',
  '.dj-row',
  '.qrow',
  '.dl-row:not(.dl-head)',
].join(', ')

const REVEAL_SELECTOR = [
  '.card',
  '.quick-tile',
  '.set-card',
  '.theme-pick',
  '.iface-pick',
  '.viz-pick',
  '.dj-vibe',
  '.dj-home',
  '.dj-lock-card',
  '.dj-prov',
  '.tm-polaroid',
  '.shelf',
].join(', ')

const INTERACTIVE_SELECTOR = `${TILT_SELECTOR}, ${SURFACE_SELECTOR}`

const PROXIMITY_RADIUS = 260
const BASE_TILT = 5.5
const BASE_MAGNET = 5.5
const PRESS_SCALE_CARD = 0.978
const PRESS_SCALE_CONTROL = 0.96

interface NodeState {
  el: HTMLElement
  kind: 'tilt' | 'surface' | 'control'
  rect: DOMRect
  rx: number
  vrx: number
  ry: number
  vry: number
  tx: number
  vtx: number
  ty: number
  vty: number
  press: number
  vpress: number
  targetPress: number
  targetRx: number
  targetRy: number
  targetTx: number
  targetTy: number
  spotX: number
  spotY: number
  targetSpotX: number
  targetSpotY: number
  near: number
  hot: number
  waveX: number
  waveY: number
  waveR: number
  waveA: number
  waveActive: boolean
  waveStart: number
  waveMaxR: number
}

let colorProbeCtx: CanvasRenderingContext2D | null = null

function resolveColorRgb(cssColor: string, fallback: [number, number, number]): [number, number, number] {
  const clean = cssColor.trim()
  if (!clean) return fallback
  try {
    if (!colorProbeCtx) {
      const canvas = document.createElement('canvas')
      canvas.width = 1
      canvas.height = 1
      colorProbeCtx = canvas.getContext('2d', { willReadFrequently: true })
    }
    if (!colorProbeCtx) return fallback
    colorProbeCtx.clearRect(0, 0, 1, 1)
    colorProbeCtx.fillStyle = '#000000'
    colorProbeCtx.fillStyle = clean
    colorProbeCtx.fillRect(0, 0, 1, 1)
    const data = colorProbeCtx.getImageData(0, 0, 1, 1).data
    if (data[3] === 0) return fallback
    return [data[0], data[1], data[2]]
  } catch {
    return fallback
  }
}

function stepSpring(value: number, velocity: number, target: number, stiffness: number, damping: number, dt: number): [number, number] {
  const force = (target - value) * stiffness
  const nextVelocity = (velocity + force * dt) * Math.exp(-damping * dt)
  const nextValue = value + nextVelocity * dt
  if (Math.abs(target - nextValue) < 0.001 && Math.abs(nextVelocity) < 0.001) {
    return [target, 0]
  }
  return [nextValue, nextVelocity]
}

function clearElementVars(el: HTMLElement): void {
  const props = [
    '--mb-rx',
    '--mb-ry',
    '--mb-tx',
    '--mb-ty',
    '--mb-press',
    '--mb-x',
    '--mb-y',
    '--mb-near',
    '--mb-hot',
    '--mb-wx',
    '--mb-wy',
    '--mb-wr',
    '--mb-wa',
    '--mb-delay',
  ]
  for (const p of props) el.style.removeProperty(p)
  el.classList.remove('mb-reveal')
  delete el.dataset.mbSeen
}

function isLiquidGlassActive(): boolean {
  const root = document.documentElement
  return root.dataset.interface === 'apple' && root.dataset.dezzy !== 'true'
}

export function MagicMotion() {
  const interfaceTheme = useSettings((s) => s.interfaceTheme)
  const theme = useSettings((s) => s.theme)
  const palette = useSettings((s) => s.palette)
  const dynamicColor = useSettings((s) => s.dynamicColor)
  const rafRef = useRef<number>(0)

  const active = interfaceTheme === 'apple' && theme !== 'dezzy'

  // Sincroniza tokens globales de brillo/spotlight con --primary y tema claro/oscuro.
  useEffect(() => {
    const root = document.documentElement

    const syncThemeVars = (): void => {
      if (!active || !isLiquidGlassActive()) {
        root.style.removeProperty('--mb-glow-rgb')
        root.style.removeProperty('--mb-glow-alpha')
        root.style.removeProperty('--mb-spot-alpha')
        return
      }
      const isLight = root.dataset.theme === 'light'
      const primaryRaw = getComputedStyle(root).getPropertyValue('--primary')
      const [pr, pg, pb] = resolveColorRgb(primaryRaw, isLight ? [0, 122, 255] : [100, 210, 255])
      const mix = isLight ? 45 : 255
      const r = Math.round(pr * 0.72 + mix * 0.28)
      const g = Math.round(pg * 0.72 + mix * 0.28)
      const b = Math.round(pb * 0.72 + mix * 0.28)
      root.style.setProperty('--mb-glow-rgb', `${r}, ${g}, ${b}`)
      root.style.setProperty('--mb-glow-alpha', isLight ? '0.52' : '0.82')
      root.style.setProperty('--mb-spot-alpha', isLight ? '0.065' : '0.095')
    }

    syncThemeVars()
    const obs = new MutationObserver(() => syncThemeVars())
    obs.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-interface', 'data-dezzy', 'style'] })
    return () => {
      obs.disconnect()
      if (!isLiquidGlassActive()) {
        root.style.removeProperty('--mb-glow-rgb')
        root.style.removeProperty('--mb-glow-alpha')
        root.style.removeProperty('--mb-spot-alpha')
      }
    }
  }, [active, theme, palette, dynamicColor])

  // Motor principal de físicas, spotlight, proximidad, ondas de clic y reveal escalonado.
  useEffect(() => {
    if (!active || !isLiquidGlassActive()) return

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    let reducedMotion = motionQuery.matches
    const onMotionChange = (e: MediaQueryListEvent): void => {
      reducedMotion = e.matches
    }
    motionQuery.addEventListener('change', onMotionChange)

    const states = new Map<HTMLElement, NodeState>()
    const pointer = { x: -9999, y: -9999, inside: false }
    let pressedControl: HTMLElement | null = null
    let lastTs = 0
    let running = false

    const ensureState = (el: HTMLElement, kind: NodeState['kind']): NodeState => {
      const existing = states.get(el)
      if (existing) {
        existing.rect = el.getBoundingClientRect()
        return existing
      }
      const rect = el.getBoundingClientRect()
      const state: NodeState = {
        el,
        kind,
        rect,
        rx: 0,
        vrx: 0,
        ry: 0,
        vry: 0,
        tx: 0,
        vtx: 0,
        ty: 0,
        vty: 0,
        press: 1,
        vpress: 0,
        targetPress: 1,
        targetRx: 0,
        targetRy: 0,
        targetTx: 0,
        targetTy: 0,
        spotX: rect.width * 0.5,
        spotY: rect.height * 0.5,
        targetSpotX: rect.width * 0.5,
        targetSpotY: rect.height * 0.5,
        near: 0,
        hot: 0,
        waveX: 0,
        waveY: 0,
        waveR: 0,
        waveA: 0,
        waveActive: false,
        waveStart: 0,
        waveMaxR: 0,
      }
      states.set(el, state)
      return state
    }

    const collectVisibleTargets = (): HTMLElement[] => {
      const nodes = document.querySelectorAll<HTMLElement>(INTERACTIVE_SELECTOR)
      const list: HTMLElement[] = []
      const vh = window.innerHeight || 900
      const vw = window.innerWidth || 1400
      for (let i = 0; i < nodes.length; i += 1) {
        const el = nodes[i]
        const rect = el.getBoundingClientRect()
        if (rect.width === 0 || rect.height === 0) continue
        if (rect.bottom < -PROXIMITY_RADIUS || rect.top > vh + PROXIMITY_RADIUS) continue
        if (rect.right < -PROXIMITY_RADIUS || rect.left > vw + PROXIMITY_RADIUS) continue
        const existing = states.get(el)
        if (existing) {
          existing.rect = rect
        } else {
          const kind: NodeState['kind'] = el.matches(TILT_SELECTOR) ? 'tilt' : 'surface'
          ensureState(el, kind).rect = rect
        }
        list.push(el)
      }
      return list
    }

    const scheduleFrame = (): void => {
      if (running) return
      running = true
      lastTs = performance.now()
      rafRef.current = requestAnimationFrame(tick)
    }

    const tick = (now: number): void => {
      const dt = Math.min((now - lastTs) / 1000, 0.05) || 0.016
      lastTs = now

      if (!isLiquidGlassActive()) {
        running = false
        return
      }

      if (pointer.inside) {
        collectVisibleTargets()
      }

      let anyMoving = false
      const spotLerp = 1 - Math.exp(-dt * 14)

      for (const [el, s] of states) {
        if (!el.isConnected) {
          states.delete(el)
          continue
        }

        const r = s.rect
        let isHovered = false

        if (pointer.inside && r.width > 0 && r.height > 0 && s.kind !== 'control') {
          const lx = pointer.x - r.left
          const ly = pointer.y - r.top
          isHovered = lx >= 0 && lx <= r.width && ly >= 0 && ly <= r.height
          const dx = pointer.x < r.left ? r.left - pointer.x : pointer.x > r.right ? pointer.x - r.right : 0
          const dy = pointer.y < r.top ? r.top - pointer.y : pointer.y > r.bottom ? pointer.y - r.bottom : 0
          const dist = Math.hypot(dx, dy)
          s.near = Math.max(0, Math.min(1, 1 - dist / PROXIMITY_RADIUS))
          s.hot = isHovered ? 1 : 0
          s.targetSpotX = Math.max(0, Math.min(r.width, lx))
          s.targetSpotY = Math.max(0, Math.min(r.height, ly))

          if (!reducedMotion && s.kind === 'tilt' && isHovered) {
            const nx = Math.max(-1, Math.min(1, ((lx / r.width) - 0.5) * 2))
            const ny = Math.max(-1, Math.min(1, ((ly / r.height) - 0.5) * 2))
            // Atenúa inclinación en tarjetas anchas para que nunca maree.
            const sizeFactor = r.width > 420 ? 0.32 : r.width > 280 ? 0.62 : 1
            const tilt = BASE_TILT * sizeFactor
            const magnet = BASE_MAGNET * sizeFactor
            s.targetRx = -ny * tilt
            s.targetRy = nx * tilt
            s.targetTx = nx * magnet
            s.targetTy = ny * magnet
          } else {
            s.targetRx = 0
            s.targetRy = 0
            s.targetTx = 0
            s.targetTy = 0
          }
        } else {
          s.near = Math.max(0, s.near - dt * 4)
          s.hot = 0
          s.targetRx = 0
          s.targetRy = 0
          s.targetTx = 0
          s.targetTy = 0
        }

        s.spotX += (s.targetSpotX - s.spotX) * spotLerp
        s.spotY += (s.targetSpotY - s.spotY) * spotLerp

        if (reducedMotion) {
          s.rx = 0
          s.ry = 0
          s.tx = 0
          s.ty = 0
          s.press = s.targetPress
          s.vrx = 0
          s.vry = 0
          s.vtx = 0
          s.vty = 0
          s.vpress = 0
        } else {
          ;[s.rx, s.vrx] = stepSpring(s.rx, s.vrx, s.targetRx, 170, 20, dt)
          ;[s.ry, s.vry] = stepSpring(s.ry, s.vry, s.targetRy, 170, 20, dt)
          ;[s.tx, s.vtx] = stepSpring(s.tx, s.vtx, s.targetTx, 170, 20, dt)
          ;[s.ty, s.vty] = stepSpring(s.ty, s.vty, s.targetTy, 170, 20, dt)
          ;[s.press, s.vpress] = stepSpring(s.press, s.vpress, s.targetPress, 420, 28, dt)
        }

        if (s.waveActive) {
          const p = Math.min(1, (now - s.waveStart) / 440)
          s.waveR = p * s.waveMaxR
          s.waveA = Math.pow(1 - p, 2.1) * 0.42
          if (p >= 1) {
            s.waveActive = false
            s.waveA = 0
            s.waveR = 0
          }
        }

        const st = el.style
        if (s.kind === 'tilt') {
          st.setProperty('--mb-rx', `${s.rx.toFixed(2)}deg`)
          st.setProperty('--mb-ry', `${s.ry.toFixed(2)}deg`)
          st.setProperty('--mb-tx', `${s.tx.toFixed(2)}px`)
          st.setProperty('--mb-ty', `${s.ty.toFixed(2)}px`)
          st.setProperty('--mb-press', s.press.toFixed(4))
        } else if (s.kind === 'control') {
          st.setProperty('--mb-press', s.press.toFixed(4))
        }

        if (s.kind !== 'control') {
          st.setProperty('--mb-x', `${s.spotX.toFixed(1)}px`)
          st.setProperty('--mb-y', `${s.spotY.toFixed(1)}px`)
          st.setProperty('--mb-near', s.near.toFixed(3))
          st.setProperty('--mb-hot', s.hot ? '1' : '0')
          if (s.waveActive || s.waveA > 0) {
            st.setProperty('--mb-wx', `${s.waveX.toFixed(1)}px`)
            st.setProperty('--mb-wy', `${s.waveY.toFixed(1)}px`)
            st.setProperty('--mb-wr', `${s.waveR.toFixed(1)}px`)
            st.setProperty('--mb-wa', s.waveA.toFixed(3))
          } else if (st.getPropertyValue('--mb-wa')) {
            st.setProperty('--mb-wa', '0')
          }
        }

        const settled =
          s.vrx === 0 &&
          s.vry === 0 &&
          s.vtx === 0 &&
          s.vty === 0 &&
          s.vpress === 0 &&
          s.rx === 0 &&
          s.ry === 0 &&
          s.tx === 0 &&
          s.ty === 0 &&
          s.press === 1 &&
          s.near === 0 &&
          s.hot === 0 &&
          !s.waveActive

        if (settled) {
          if (!pointer.inside) {
            clearElementVarsRestOnly(el)
            states.delete(el)
          }
        } else {
          anyMoving = true
        }
      }

      if (pointer.inside || anyMoving) {
        rafRef.current = requestAnimationFrame(tick)
      } else {
        running = false
      }
    }

    const clearElementVarsRestOnly = (el: HTMLElement): void => {
      const props = [
        '--mb-rx',
        '--mb-ry',
        '--mb-tx',
        '--mb-ty',
        '--mb-press',
        '--mb-x',
        '--mb-y',
        '--mb-near',
        '--mb-hot',
        '--mb-wx',
        '--mb-wy',
        '--mb-wr',
        '--mb-wa',
      ]
      for (const p of props) el.style.removeProperty(p)
    }

    const triggerWave = (el: HTMLElement, clientX: number, clientY: number): void => {
      if (reducedMotion) return
      const kind: NodeState['kind'] = el.matches(TILT_SELECTOR) ? 'tilt' : 'surface'
      const s = ensureState(el, kind)
      const r = s.rect
      const lx = Math.max(0, Math.min(r.width, clientX - r.left))
      const ly = Math.max(0, Math.min(r.height, clientY - r.top))
      s.waveX = lx
      s.waveY = ly
      s.waveMaxR = Math.hypot(Math.max(lx, r.width - lx), Math.max(ly, r.height - ly)) * 1.1
      s.waveR = 0
      s.waveA = 0.42
      s.waveActive = true
      s.waveStart = performance.now()
    }

    const onPointerMove = (e: PointerEvent): void => {
      pointer.x = e.clientX
      pointer.y = e.clientY
      pointer.inside = true
      scheduleFrame()
    }

    const onPointerDown = (e: PointerEvent): void => {
      const target = e.target as HTMLElement | null
      if (!target) return
      pointer.x = e.clientX
      pointer.y = e.clientY
      pointer.inside = true

      const cardEl = target.closest<HTMLElement>(TILT_SELECTOR)
      if (cardEl && !cardEl.matches(':disabled')) {
        const s = ensureState(cardEl, 'tilt')
        s.targetPress = PRESS_SCALE_CARD
        triggerWave(cardEl, e.clientX, e.clientY)
      }

      const surfaceEl = target.closest<HTMLElement>(SURFACE_SELECTOR)
      if (surfaceEl) {
        triggerWave(surfaceEl, e.clientX, e.clientY)
      }

      const controlEl = target.closest<HTMLElement>(CONTROL_SELECTOR)
      if (controlEl && !controlEl.matches(':disabled') && controlEl !== cardEl) {
        pressedControl = controlEl
        const s = ensureState(controlEl, 'control')
        s.targetPress = PRESS_SCALE_CONTROL
      }

      scheduleFrame()
    }

    const releasePress = (): void => {
      for (const s of states.values()) {
        if (s.targetPress !== 1) s.targetPress = 1
      }
      if (pressedControl) {
        const s = states.get(pressedControl)
        if (s) s.targetPress = 1
        pressedControl = null
      }
      scheduleFrame()
    }

    const onPointerLeaveWindow = (e: MouseEvent): void => {
      if (e.relatedTarget === null) {
        pointer.inside = false
        releasePress()
      }
    }

    const onBlur = (): void => {
      pointer.inside = false
      releasePress()
    }

    // Reveal escalonado con IntersectionObserver + MutationObserver para navegación fluida.
    let batchQueue: HTMLElement[] = []
    let batchTimer = 0
    const flushBatch = (): void => {
      batchTimer = 0
      if (reducedMotion) {
        batchQueue = []
        return
      }
      const items = batchQueue
      batchQueue = []
      items.sort((a, b) => {
        const ra = a.getBoundingClientRect()
        const rb = b.getBoundingClientRect()
        return Math.abs(ra.top - rb.top) > 18 ? ra.top - rb.top : ra.left - rb.left
      })
      for (let i = 0; i < items.length; i += 1) {
        const el = items[i]
        if (!el.isConnected || el.dataset.mbSeen === '1') continue
        el.dataset.mbSeen = '1'
        el.style.setProperty('--mb-delay', `${Math.min(i, 8) * 42}ms`)
        el.classList.add('mb-reveal')
      }
    }

    const queueReveal = (el: HTMLElement): void => {
      if (reducedMotion || el.dataset.mbSeen === '1') return
      batchQueue.push(el)
      if (!batchTimer) {
        batchTimer = window.requestAnimationFrame(flushBatch)
      }
    }

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const el = entry.target as HTMLElement
            queueReveal(el)
            io.unobserve(el)
          }
        }
      },
      { threshold: 0.04 },
    )

    const observeSubtree = (rootNode: ParentNode): void => {
      const targets = rootNode.querySelectorAll<HTMLElement>(REVEAL_SELECTOR)
      for (let i = 0; i < targets.length; i += 1) {
        const el = targets[i]
        if (el.dataset.mbSeen !== '1') {
          io.observe(el)
        }
      }
      if (rootNode instanceof HTMLElement && rootNode.matches(REVEAL_SELECTOR) && rootNode.dataset.mbSeen !== '1') {
        io.observe(rootNode)
      }
    }

    observeSubtree(document)

    const mo = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (let i = 0; i < m.addedNodes.length; i += 1) {
          const node = m.addedNodes[i]
          if (node instanceof HTMLElement) {
            observeSubtree(node)
          }
        }
      }
    })
    const appRoot = document.getElementById('root')
    if (appRoot) {
      mo.observe(appRoot, { childList: true, subtree: true })
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('pointerdown', onPointerDown, { passive: true })
    window.addEventListener('pointerup', releasePress, { passive: true })
    window.addEventListener('pointercancel', releasePress, { passive: true })
    document.addEventListener('mouseout', onPointerLeaveWindow, { passive: true })
    window.addEventListener('blur', onBlur)

    return () => {
      cancelAnimationFrame(rafRef.current)
      if (batchTimer) cancelAnimationFrame(batchTimer)
      io.disconnect()
      mo.disconnect()
      motionQuery.removeEventListener('change', onMotionChange)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointerup', releasePress)
      window.removeEventListener('pointercancel', releasePress)
      document.removeEventListener('mouseout', onPointerLeaveWindow)
      window.removeEventListener('blur', onBlur)
      for (const s of states.values()) clearElementVars(s.el)
      states.clear()
      for (const el of document.querySelectorAll<HTMLElement>('[data-mb-seen]')) {
        clearElementVars(el)
      }
    }
  }, [active])

  return null
}
