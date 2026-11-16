import { app, BrowserWindow, ipcMain, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { join } from 'node:path'
import type { AccountProfile } from '@shared/accounts'
import { clearAccounts, getAccount, publicState, replaceAccounts, setAccount, type StoredAccount } from './accountStore'
import { cancel as cancelLink, initLink, linkState, start as startLink, type LinkedSessions } from './link'
import { youtubeProfile } from './providers/youtube'
import { findArtistId, getArtist, getCollection, getHome, getUpNext, matchTrack, search, setArtistSubscribed, youtubeLibrary } from './music'
import { getLyrics } from './lyrics'
import { clearHistory, setHistoryDuration } from './history'
import { spotifyCollection, spotifyLibrary, spotifyProfile } from './providers/spotifyApi'
import { handleMediaScheme, prefetchStream, registerMediaScheme, setLocalSource, setQuality, streamInfo } from './stream'
import { shutdownPoToken } from './potoken'
import { VIDEO_ID_RE, type CollectionResult, type LibraryResult, type Track } from '@shared/music'
import { closeMapPool } from './p2pmap'
import * as downloads from './downloads'
import * as social from './social'
import * as together from './together'
import { registerSectionsIpc } from './sectionsIpc'

const SURFACE = '#1A1112'
const ON_SURFACE_VARIANT = '#D7C1C2'

let mainWindow: BrowserWindow | null = null

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'Dezzy',
    backgroundColor: SURFACE,
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: { x: 14, y: 12 } }
      : { titleBarOverlay: { color: SURFACE, symbolColor: ON_SURFACE_VARIANT, height: 36 } }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())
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
  ipcMain.handle('accounts:get', (event) => (fromMainWindow(event) ? publicState() : null))

  ipcMain.handle('accounts:unlink', (event) => {
    if (!fromMainWindow(event)) return publicState()
    clearAccounts()
    social.setSocialKey(null)
    broadcastAccounts()
    return publicState()
  })

  ipcMain.handle('link:start', (event) => (fromMainWindow(event) ? startLink() : linkState()))
  ipcMain.handle('link:cancel', (event) => (fromMainWindow(event) ? cancelLink() : linkState()))

  ipcMain.handle('music:home', (event) => (fromMainWindow(event) ? getHome() : null))

  ipcMain.handle('music:search', (event, query: unknown) => {
    if (!fromMainWindow(event) || typeof query !== 'string' || !query.trim()) return null
    return search(query)
  })

  ipcMain.handle('music:collection', (event, kind: unknown, id: unknown): Promise<CollectionResult> | null => {
    if (!fromMainWindow(event) || typeof id !== 'string' || id.length > 200) return null
    if (id.startsWith('sp:')) return spotifyCollection(id)
    return getCollection(kind === 'album' ? 'album' : 'playlist', id)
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
    return matchTrack(track.title.slice(0, 200), artists.slice(0, 200), duration).catch(() => null)
  })

  ipcMain.on('music:prefetch', (event, videoId: unknown) => {
    if (fromMainWindow(event) && typeof videoId === 'string') prefetchStream(videoId)
  })

  ipcMain.handle('music:artist', (event, id: unknown) => {
    if (!fromMainWindow(event) || typeof id !== 'string' || !/^[A-Za-z0-9_-]{2,64}$/.test(id)) return null
    return getArtist(id)
  })

  ipcMain.handle('music:findArtist', (event, name: unknown) => {
    if (!fromMainWindow(event) || typeof name !== 'string' || !name.trim()) return null
    return findArtistId(name.slice(0, 200)).catch(() => null)
  })

  ipcMain.handle('music:follow', (event, id: unknown, follow: unknown) => {
    if (!fromMainWindow(event) || typeof id !== 'string' || !/^[A-Za-z0-9_-]{2,64}$/.test(id)) return false
    return setArtistSubscribed(id, follow === true).catch(() => false)
  })

  ipcMain.handle('music:lyrics', (event, track: Track | undefined) => {
    if (!fromMainWindow(event) || typeof track?.title !== 'string') return null
    return getLyrics({
      videoId: typeof track.videoId === 'string' && VIDEO_ID_RE.test(track.videoId) ? track.videoId : null,
      title: track.title.slice(0, 200),
      artists: typeof track.artists === 'string' ? track.artists.slice(0, 200) : '',
      album: typeof track.album === 'string' ? track.album.slice(0, 200) : null,
      duration: typeof track.duration === 'number' && Number.isFinite(track.duration) ? track.duration : null,
    })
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

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.setAppUserModelId('com.dezzy.desktop')
  hardenWebContents()
  registerMediaScheme()

  void app.whenReady().then(() => {
    handleMediaScheme()
    initLink({
      onState: (state) => mainWindow?.webContents.send('link:changed', state),
      onSessions: storeLinkedSessions,
    })
    const send = (channel: string, value: unknown): void => mainWindow?.webContents.send(channel, value)
    setLocalSource(downloads.localResponse)
    downloads.initDownloads((state) => send('downloads:changed', state))
    social.initSocial((state) => send('social:changed', state))
    together.initTogether((event) => send('together:event', event))
    registerIpc()
    createMainWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
    })
  })

  app.on('before-quit', () => {
    cancelLink()
    together.closeTogether()
    social.closeSocial()
    closeMapPool()
    shutdownPoToken()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
