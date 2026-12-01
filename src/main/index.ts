import { app, BrowserWindow, ipcMain, screen, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import type { AccountProfile } from '@shared/accounts'
import type { ConnectMessage } from '@shared/connect'
import { clearAccounts, getAccount, publicState, replaceAccounts, setAccount, type StoredAccount } from './accountStore'
import { cancel as cancelLink, initLink, linkState, start as startLink, type LinkedSessions } from './link'
import { youtubeProfile } from './providers/youtube'
import { artistsByName, findArtistId, findMusicVideo, getArtist, getCollection, getCollectionMore, getHome, getUpNext, likedIds, matchTrack, search, setArtistSubscribed, setLiked, youtubeLibrary } from './music'
import { translateLines } from './translate'
import * as mini from './mini'
import { clearLyricsCache, getLyrics, searchLyricsCandidates } from './lyrics'
import { clearHistory, setHistoryDuration } from './history'
import { spotifyCollection, spotifyCollectionMore, spotifyLibrary, spotifyProfile } from './providers/spotifyApi'
import { handleMediaScheme, prefetchStream, registerMediaScheme, setLocalSource, setQuality, streamInfo, warmUpStreaming } from './stream'
import { shutdownPoToken } from './potoken'
import { VIDEO_ID_RE, type CollectionResult, type LibraryResult, type Track } from '@shared/music'
import { closeMapPool } from './p2pmap'
import * as downloads from './downloads'
import * as social from './social'
import * as together from './together'
import * as connect from './connect'
import * as cast from './cast'
import * as wifiCast from './wifiCast'
import type { CastDisplayMode, CastLoad } from '@shared/cast'
import { registerSectionsIpc } from './sectionsIpc'
import { registerDesktopIpc } from './desktopIpc'
import * as desktop from './desktop'
import * as integrations from './integrations'
import * as updates from './updates'
import type { DesktopCommand, DisplaySyncInfo } from '@shared/desktop'
import { initLogs, registerLogsIpc } from './logs'

const SURFACE = '#000000'
const ON_SURFACE_VARIANT = '#B3B3B3'

let mainWindow: BrowserWindow | null = null

function getDisplaySyncInfo(): DisplaySyncInfo {
  const display = mainWindow && !mainWindow.isDestroyed() ? screen.getDisplayMatching(mainWindow.getBounds()) : screen.getPrimaryDisplay()
  const rawHz = display.displayFrequency
  const refreshRateHz = Number.isFinite(rawHz) && rawHz >= 1 ? rawHz : 60
  const gpu = app.getGPUFeatureStatus()
  const compositing = gpu.gpu_compositing === 'enabled' || gpu.gpu_compositing === 'enabled_force'
  const webgl = gpu.webgl2 === 'enabled' || gpu.webgl === 'enabled' || gpu.webgl2 === 'enabled_force' || gpu.webgl === 'enabled_force'
  const raster = gpu.rasterization === 'enabled' || gpu.rasterization === 'enabled_force'
  const hardwareAccelerated = compositing || raster
  const compositorMode = webgl && compositing ? 'WebGL2 GPU' : compositing ? 'Chromium GPU' : 'Estándar'
  return {
    refreshRateHz,
    frameIntervalMs: Math.round((1000 / refreshRateHz) * 100) / 100,
    hardwareAccelerated,
    compositorMode,
  }
}

function pushDisplaySync(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.webContents.send('desktop:displaySync', getDisplaySyncInfo())
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'Dezzy',
    icon: desktop.savedAppIcon(),
    backgroundColor: SURFACE,
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: { x: 16, y: 24 } }
      : { titleBarOverlay: { color: SURFACE, symbolColor: ON_SURFACE_VARIANT, height: 64 } }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // Con el mini reproductor la ventana está oculta y debe seguir mandando el estado.
      backgroundThrottling: false,
    },
  })

  // Arrancado con Windows: se queda en la bandeja hasta que lo abras.
  mainWindow.once('ready-to-show', () => {
    if (!desktop.START_HIDDEN) mainWindow?.show()
    pushDisplaySync()
  })
  mainWindow.on('moved', pushDisplaySync)
  desktop.attachWindow(mainWindow)
  mainWindow.on('closed', () => {
    mainWindow = null
    // Las ventanas ocultas (BotGuard, token de Spotify) no deben mantener viva la app.
    shutdownPoToken()
    if (process.platform !== 'darwin') app.quit()
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) {
    void mainWindow.loadURL(devUrl)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

/** Muestra la ventana principal (desde la bandeja, un aviso o un atajo global). */
function showMainWindow(): void {
  if (!mainWindow) return
  if (mini.isMiniOpen()) mini.closeMini()
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

/** Sólo la ventana principal puede usar la API de Dezzy. */
function fromMainWindow(event: IpcMainInvokeEvent | IpcMainEvent): boolean {
  return mainWindow !== null && event.sender === mainWindow.webContents
}

function broadcastAccounts(): void {
  mainWindow?.webContents.send('accounts:changed', publicState())
}

/** Guarda lo que ha mandado el móvil: este ordenador queda con sus mismas sesiones. */
async function storeLinkedSessions(sessions: LinkedSessions): Promise<void> {
  const accounts: StoredAccount[] = []
  if (sessions.youtube) {
    const { cookie, name, handle } = sessions.youtube
    accounts.push({ secret: cookie, profile: await youtubeProfile(cookie, { name, handle, device: sessions.device }) })
  }
  if (sessions.spotify) {
    const profile: AccountProfile = {
      provider: 'spotify',
      name: null,
      handle: null,
      avatar: null,
      device: sessions.device,
      connectedAt: Date.now(),
    }
    accounts.push({ secret: sessions.spotify.spDc, profile })
  }
  replaceAccounts(accounts)
  social.setSocialKey(sessions.social?.sk ?? null)
  connect.setConnectKey(sessions.connect?.key ?? null)
  broadcastAccounts()
  // El perfil de Spotify necesita la sesión ya guardada para pedir el token.
  const spotify = getAccount('spotify')
  if (spotify) {
    void spotifyProfile().then((info) => {
      const current = getAccount('spotify')
      if (!info || current?.secret !== spotify.secret) return
      setAccount({ ...current, profile: { ...current.profile, name: info.name, avatar: info.avatar } })
      broadcastAccounts()
    })
  }
}

function registerIpc(): void {
  registerSectionsIpc(fromMainWindow)
  registerDesktopIpc(fromMainWindow, getDisplaySyncInfo)
  registerLogsIpc(fromMainWindow)
  ipcMain.handle('accounts:get', (event) => (fromMainWindow(event) ? publicState() : null))

  ipcMain.handle('accounts:unlink', (event) => {
    if (!fromMainWindow(event)) return publicState()
    clearAccounts()
    social.setSocialKey(null)
    connect.setConnectKey(null)
    broadcastAccounts()
    return publicState()
  })

  ipcMain.handle('link:start', (event) => (fromMainWindow(event) ? startLink() : linkState()))
  ipcMain.handle('link:cancel', (event) => (fromMainWindow(event) ? cancelLink() : linkState()))

  ipcMain.handle('music:home', (event, filter: unknown) =>
    fromMainWindow(event) ? getHome(typeof filter === 'string' ? filter.slice(0, 80) : null) : null,
  )

  ipcMain.handle('music:search', (event, query: unknown) => {
    if (!fromMainWindow(event) || typeof query !== 'string' || !query.trim()) return null
    return search(query)
  })

  ipcMain.handle('music:collection', (event, kind: unknown, id: unknown): Promise<CollectionResult> | null => {
    if (!fromMainWindow(event) || typeof id !== 'string' || id.length > 200) return null
    if (id.startsWith('sp:')) return spotifyCollection(id)
    return getCollection(kind === 'album' ? 'album' : 'playlist', id)
  })

  ipcMain.handle('music:collectionMore', (event, cursor: unknown) => {
    if (!fromMainWindow(event) || typeof cursor !== 'string' || !cursor || cursor.length > 200) {
      return { ok: false as const, message: 'Cursor no válido' }
    }
    if (cursor.startsWith('sp:')) return spotifyCollectionMore(cursor)
    if (cursor.startsWith('ytc:')) return getCollectionMore(cursor)
    return { ok: false as const, message: 'Cursor no válido' }
  })

  ipcMain.handle('music:library', async (event): Promise<LibraryResult | null> => {
    if (!fromMainWindow(event)) return null
    const shelves = await Promise.all([youtubeLibrary(), spotifyLibrary()])
    return { ok: true, shelves }
  })

  ipcMain.handle('music:upNext', async (event, videoId: unknown) => {
    if (!fromMainWindow(event) || typeof videoId !== 'string' || !VIDEO_ID_RE.test(videoId)) return []
    return getUpNext(videoId).catch(() => [])
  })

  ipcMain.handle('music:match', async (event, track: Track | undefined) => {
    if (!fromMainWindow(event) || typeof track?.title !== 'string') return null
    const artists = typeof track.artists === 'string' ? track.artists : ''
    const duration = typeof track.duration === 'number' ? track.duration : null
    // Con plazo: una búsqueda colgada dejaba la canción importada cargando para siempre.
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 12_000))
    return Promise.race([matchTrack(track.title.slice(0, 200), artists.slice(0, 200), duration).catch(() => null), timeout])
  })

  ipcMain.on('music:prefetch', (event, videoId: unknown) => {
    if (fromMainWindow(event) && typeof videoId === 'string') prefetchStream(videoId)
  })

  ipcMain.handle('music:artist', (event, id: unknown) => {
    if (!fromMainWindow(event) || typeof id !== 'string' || !/^[A-Za-z0-9_-]{2,64}$/.test(id)) return null
    return getArtist(id)
  })

  ipcMain.handle('music:artistsByName', (event, names: unknown) => {
    if (!fromMainWindow(event) || !Array.isArray(names)) return []
    const list = names.filter((n): n is string => typeof n === 'string' && n.trim().length > 0).slice(0, 16)
    return artistsByName(list.map((n) => n.trim().slice(0, 120))).catch(() => [])
  })

  ipcMain.handle('music:findArtist', (event, name: unknown) => {
    if (!fromMainWindow(event) || typeof name !== 'string' || !name.trim()) return null
    return findArtistId(name.slice(0, 200)).catch(() => null)
  })

  ipcMain.handle('music:follow', (event, id: unknown, follow: unknown) => {
    if (!fromMainWindow(event) || typeof id !== 'string' || !/^[A-Za-z0-9_-]{2,64}$/.test(id)) return false
    return setArtistSubscribed(id, follow === true).catch(() => false)
  })

  ipcMain.handle('music:lyrics', (event, track: Track | undefined, opts?: { force?: boolean; provider?: string }) => {
    if (!fromMainWindow(event) || typeof track?.title !== 'string') return null
    return getLyrics({
      videoId: typeof track.videoId === 'string' && VIDEO_ID_RE.test(track.videoId) ? track.videoId : null,
      title: track.title.slice(0, 200),
      artists: typeof track.artists === 'string' ? track.artists.slice(0, 200) : '',
      album: typeof track.album === 'string' ? track.album.slice(0, 200) : null,
      duration: typeof track.duration === 'number' && Number.isFinite(track.duration) ? track.duration : null,
      force: opts?.force === true,
      provider: typeof opts?.provider === 'string' ? opts.provider : undefined,
    })
  })

  ipcMain.handle(
    'music:searchLyrics',
    (event, q: { title?: unknown; artist?: unknown; album?: unknown; duration?: unknown; videoId?: unknown } | undefined) => {
      if (!fromMainWindow(event) || typeof q?.title !== 'string' || !q.title.trim()) return []
      return searchLyricsCandidates({
        videoId: typeof q.videoId === 'string' && VIDEO_ID_RE.test(q.videoId) ? q.videoId : null,
        title: q.title.slice(0, 200),
        artist: typeof q.artist === 'string' ? q.artist.slice(0, 200) : '',
        album: typeof q.album === 'string' ? q.album.slice(0, 200) : null,
        duration: typeof q.duration === 'number' && Number.isFinite(q.duration) ? q.duration : null,
      })
    },
  )

  ipcMain.handle('music:clearLyricsCache', (event, key: unknown) => {
    if (!fromMainWindow(event)) return
    clearLyricsCache(typeof key === 'string' ? key : undefined)
  })

  ipcMain.handle('music:like', (event, videoId: unknown, liked: unknown) => {
    if (!fromMainWindow(event) || typeof videoId !== 'string' || !VIDEO_ID_RE.test(videoId)) return false
    return setLiked(videoId, liked === true).catch(() => false)
  })

  ipcMain.handle('music:likedIds', (event) => {
    if (!fromMainWindow(event)) return null
    return likedIds().catch(() => null)
  })

  ipcMain.handle('music:findVideo', (event, track: Track | undefined) => {
    if (!fromMainWindow(event) || typeof track?.title !== 'string') return null
    const duration = typeof track.duration === 'number' && Number.isFinite(track.duration) ? track.duration : null
    const artists = typeof track.artists === 'string' ? track.artists.slice(0, 200) : ''
    return findMusicVideo(track.title.slice(0, 200), artists, duration).catch(() => null)
  })

  ipcMain.handle('music:translate', async (event, lines: unknown, lang: unknown) => {
    if (!fromMainWindow(event) || !Array.isArray(lines) || typeof lang !== 'string' || !/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(lang)) {
      return null
    }
    const clean = lines.slice(0, 400).map((l) => (typeof l === 'string' ? l.slice(0, 500) : ''))
    return translateLines(clean, lang).catch(() => null)
  })

  // Mini reproductor: la ventana principal manda el estado; la mini, las órdenes.
  ipcMain.on('mini:open', (event) => {
    if (fromMainWindow(event)) mini.openMini()
  })
  ipcMain.on('mini:state', (event, state: unknown) => {
    if (fromMainWindow(event) && state && typeof state === 'object') mini.sendToMini('mini:state', state)
  })
  ipcMain.on('mini:command', (event, command: unknown, arg: unknown) => {
    if (!mini.isMiniSender(event.sender) || typeof command !== 'string') return
    if (command === 'expand') mini.closeMini()
    else if (command === 'size') mini.setMiniSize(arg === 'card' ? 'card' : 'bar')
    else if (/^(toggle|next|prev|seek|like|ready)$/.test(command)) {
      mainWindow?.webContents.send('mini:command', { command, arg: typeof arg === 'number' ? arg : null })
    }
  })

  ipcMain.handle('music:streamInfo', (event, videoId: unknown) => {
    if (!fromMainWindow(event) || typeof videoId !== 'string' || !VIDEO_ID_RE.test(videoId)) return null
    return streamInfo(videoId)
  })

  ipcMain.on('prefs:player', (event, prefs: unknown) => {
    if (!fromMainWindow(event) || !prefs || typeof prefs !== 'object') return
    const p = prefs as { quality?: unknown; historyDays?: unknown }
    if (p.quality === 'auto' || p.quality === 'high' || p.quality === 'low' || p.quality === 'max') setQuality(p.quality)
    if (typeof p.historyDays === 'number' && p.historyDays >= 0 && p.historyDays <= 3650) setHistoryDuration(p.historyDays)
  })

  ipcMain.handle('history:clear', (event) => {
    if (fromMainWindow(event)) clearHistory()
  })

  ipcMain.handle('connect:get', (event) => (fromMainWindow(event) ? connect.connectState() : null))
  ipcMain.on('connect:search', (event) => {
    if (fromMainWindow(event)) connect.search()
  })
  ipcMain.handle('connect:open', (event, id: unknown) => {
    if (!fromMainWindow(event) || typeof id !== 'string' || !/^[0-9a-f]{16}$/.test(id)) {
      return { ok: false, message: 'Dispositivo no válido' }
    }
    return connect.open(id)
  })
  const deviceId = (v: unknown): string | undefined =>
    typeof v === 'string' && /^[0-9a-f]{16}$/.test(v) ? v : undefined
  ipcMain.on('connect:send', (event, message: unknown, to: unknown, except: unknown) => {
    if (!fromMainWindow(event) || !message || typeof message !== 'object') return
    if (JSON.stringify(message).length > 400_000) return
    connect.send(message as ConnectMessage, deviceId(to), deviceId(except))
  })
  ipcMain.on('connect:close', (event, id: unknown) => {
    if (fromMainWindow(event)) connect.close(deviceId(id))
  })
  ipcMain.on('connect:forget', (event, id: unknown) => {
    if (fromMainWindow(event) && typeof id === 'string' && /^[0-9a-f]{16}$/.test(id)) connect.forget(id)
  })
  ipcMain.on('connect:now', (event, now: unknown) => {
    if (fromMainWindow(event)) connect.setNow(now)
  })

  // Google Cast (Chromecast, teles y altavoces).
  ipcMain.handle('cast:get', (event) => (fromMainWindow(event) ? cast.castState() : null))
  ipcMain.on('cast:search', (event) => {
    if (fromMainWindow(event)) cast.search()
  })
  ipcMain.handle('cast:connect', (event, id: unknown) => {
    if (!fromMainWindow(event) || typeof id !== 'string' || id.length > 200) return { ok: false, message: 'Dispositivo no válido' }
    return cast.connectTo(id)
  })
  ipcMain.on('cast:load', (event, item: unknown) => {
    if (!fromMainWindow(event) || !item || typeof item !== 'object') return
    const l = item as Partial<CastLoad>
    if (typeof l.videoId !== 'string' || !VIDEO_ID_RE.test(l.videoId)) return
    void cast.load({
      videoId: l.videoId,
      title: String(l.title ?? '').slice(0, 300),
      artist: String(l.artist ?? '').slice(0, 300),
      album: typeof l.album === 'string' ? l.album.slice(0, 300) : null,
      thumbnail: typeof l.thumbnail === 'string' && l.thumbnail.startsWith('https://') ? l.thumbnail : null,
      at: Number(l.at) || 0,
      playing: l.playing !== false,
    })
  })
  ipcMain.on('cast:play', (event) => {
    if (fromMainWindow(event)) cast.play()
  })
  ipcMain.on('cast:pause', (event) => {
    if (fromMainWindow(event)) cast.pause()
  })
  ipcMain.on('cast:seek', (event, seconds: unknown) => {
    if (fromMainWindow(event) && typeof seconds === 'number') cast.seek(seconds)
  })
  ipcMain.on('cast:volume', (event, level: unknown) => {
    if (fromMainWindow(event) && typeof level === 'number') cast.volume(level)
  })
  ipcMain.on('cast:stop', (event) => {
    if (fromMainWindow(event)) cast.stop()
  })
  ipcMain.handle('cast:wifiStart', (event) => (fromMainWindow(event) ? wifiCast.startWifiServer() : null))
  ipcMain.on('cast:wifiStop', (event) => {
    if (fromMainWindow(event)) wifiCast.stopWifiServer()
  })
  ipcMain.on('cast:displayMode', (event, mode: unknown) => {
    if (!fromMainWindow(event)) return
    if (mode === 'now_playing' || mode === 'lyrics' || mode === 'canvas' || mode === 'video') {
      wifiCast.setDisplayMode(mode as CastDisplayMode)
    }
  })
  ipcMain.on('cast:showQr', (event, show: unknown) => {
    if (fromMainWindow(event)) wifiCast.setShowQr(show === true)
  })
  ipcMain.handle('cast:dlnaConnect', (event, id: unknown) => {
    if (!fromMainWindow(event) || typeof id !== 'string' || id.length > 200) return { ok: false, message: 'Tele no válida' }
    return wifiCast.connectDlna(id)
  })
  ipcMain.on('cast:dlnaStop', (event) => {
    if (fromMainWindow(event)) void wifiCast.stopDlna()
  })
  ipcMain.on('cast:wifiSync', (event, payload: unknown) => {
    if (!fromMainWindow(event) || !payload || typeof payload !== 'object') return
    const p = payload as { track?: Partial<CastLoad> | null; playing?: unknown; pos?: unknown }
    const t = p.track
    const validTrack: CastLoad | null =
      t && typeof t.videoId === 'string' && VIDEO_ID_RE.test(t.videoId)
        ? {
            videoId: t.videoId,
            title: String(t.title ?? '').slice(0, 300),
            artist: String(t.artist ?? '').slice(0, 300),
            album: typeof t.album === 'string' ? t.album.slice(0, 300) : null,
            thumbnail: typeof t.thumbnail === 'string' && t.thumbnail.startsWith('https://') ? t.thumbnail : null,
            at: Number(t.at) || 0,
            playing: p.playing === true,
          }
        : null
    wifiCast.syncPlayback(validTrack, p.playing === true, typeof p.pos === 'number' ? p.pos : 0)
  })

  ipcMain.handle('shell:openExternal', async (event, url: unknown) => {
    if (!fromMainWindow(event) || typeof url !== 'string') return
    if (url.startsWith('https://')) await shell.openExternal(url)
  })
}

/** Ninguna ventana abre otras ni navega fuera de la app; los enlaces van al navegador. */
function hardenWebContents(): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) void shell.openExternal(url)
      return { action: 'deny' }
    })
    contents.on('will-navigate', (event, url) => {
      if (mainWindow && contents === mainWindow.webContents) {
        const devUrl = process.env['ELECTRON_RENDERER_URL']
        if (!(devUrl && url.startsWith(devUrl))) event.preventDefault()
      }
    })
  })
}

// Sólo en desarrollo: DEZZY_PROFILE=b abre otra copia con sus propios datos (para probar Dispositivos).
const profile = process.env['DEZZY_PROFILE']
if (!app.isPackaged && profile && /^[a-z0-9-]{1,20}$/.test(profile)) {
  app.setPath('userData', `${app.getPath('userData')}-${profile}`)
}

/** El instalador (elevado) lanza «Dezzy.exe --dezzy-firewall=add|remove» para crear o quitar la regla
 *  del cortafuegos de Dezzy Connect. Dezzy.exe es una app de ventana, y netsh se ejecuta con
 *  windowsHide: así no aparece ninguna consola (ni de PowerShell ni de cmd) en ningún momento. */
function firewallMode(): 'add' | 'remove' | null {
  if (process.platform !== 'win32') return null
  const arg = process.argv.find((a) => a.startsWith('--dezzy-firewall='))
  const mode = arg?.slice('--dezzy-firewall='.length)
  return mode === 'add' || mode === 'remove' ? mode : null
}

function runFirewallHelper(mode: 'add' | 'remove'): void {
  const exe = process.execPath
  const netsh = (args: string[]): Promise<void> =>
    new Promise((resolve) => {
      // Comillas a mano (verbatim): netsh espera name="…" y program="…", no el argumento entero entre comillas.
      execFile('netsh', ['advfirewall', 'firewall', ...args], { windowsHide: true, windowsVerbatimArguments: true, timeout: 15_000 }, () => resolve())
    })
  void (async () => {
    // Quita también los bloqueos que crea Windows si se cerró su aviso.
    await netsh(['delete', 'rule', 'name=all', `program="${exe}"`])
    await netsh(['delete', 'rule', 'name="Dezzy Connect"'])
    if (mode === 'add') {
      await netsh(['add', 'rule', 'name="Dezzy Connect"', 'dir=in', 'action=allow', `program="${exe}"`, 'enable=yes', 'profile=any'])
    }
    app.exit(0)
  })()
}

const fwMode = firewallMode()
if (fwMode) {
  runFirewallHelper(fwMode)
} else if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showMainWindow())

  // Fuerza rasterización y composición GPU para Liquid Glass (WebGL2 + backdrop-filter a VSync del monitor).
  app.commandLine.appendSwitch('enable-gpu-rasterization')
  app.commandLine.appendSwitch('enable-zero-copy')
  app.commandLine.appendSwitch('ignore-gpu-blocklist')
  app.commandLine.appendSwitch('enable-accelerated-2d-canvas')
  app.commandLine.appendSwitch('enable-features', 'CanvasOopRasterization')

  app.setAppUserModelId('com.dezzy.desktop')
  initLogs()
  hardenWebContents()
  registerMediaScheme()

  void app.whenReady().then(() => {
    screen.on('display-metrics-changed', pushDisplaySync)
    screen.on('display-added', pushDisplaySync)
    screen.on('display-removed', pushDisplaySync)
    handleMediaScheme()
    // Sesión de streaming y PoToken listos antes de la primera canción.
    setTimeout(warmUpStreaming, 2_500)
    initLink({
      onState: (state) => mainWindow?.webContents.send('link:changed', state),
      onSessions: storeLinkedSessions,
    })
    const send = (channel: string, value: unknown): void => mainWindow?.webContents.send(channel, value)
    setLocalSource(downloads.localResponse)
    downloads.initDownloads((state) => send('downloads:changed', state))
    social.initSocial((state) => send('social:changed', state))
    together.initTogether((event) => send('together:event', event))
    connect.initConnect((event) => send('connect:event', event))
    cast.initCast((state) => send('cast:state', state))
    registerIpc()
    createMainWindow()
    mini.initMini(() => mainWindow)
    const command = (c: DesktopCommand): void => send('desktop:command', c)
    desktop.initDesktop({ main: () => mainWindow, command, openMini: () => command('mini'), show: showMainWindow, onTrack: () => undefined })
    integrations.initIntegrations((state) => send('integrations:changed', state))
    updates.initUpdates((info) => send('about:changed', info))
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
    })
  })

  app.on('before-quit', () => {
    desktop.markQuitting()
    desktop.closeDesktop()
    integrations.closeIntegrations()
    updates.installOnExit()
    cancelLink()
    together.closeTogether()
    connect.closeConnect()
    cast.closeCast()
    social.closeSocial()
    closeMapPool()
    shutdownPoToken()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
