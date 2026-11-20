/** IPC de Windows (bandeja, barra de tareas, atajos), integraciones y «Acerca de». */
import { app, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import type { DesktopIcons, DesktopPrefs, NowPlayingInfo } from '@shared/desktop'
import { cleanTrack } from './sectionsIpc'
import * as desktop from './desktop'
import * as integrations from './integrations'
import * as updates from './updates'
import * as appearance from './appearance'

const num = (v: unknown, max: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(v, max) : 0)

export function registerDesktopIpc(allowed: (event: IpcMainInvokeEvent | IpcMainEvent) => boolean): void {
  const handle = (channel: string, fn: (...args: unknown[]) => unknown, fallback: unknown = null): void => {
    ipcMain.handle(channel, (event, ...args) => (allowed(event) ? fn(...args) : fallback))
  }
  const listen = (channel: string, fn: (...args: unknown[]) => void): void => {
    ipcMain.on(channel, (event, ...args) => {
      if (allowed(event)) fn(...args)
    })
  }

  // Apariencia › Dezzy Style
  handle('appearance:pick', (kind) => appearance.pickBackground(kind === 'video' ? 'video' : 'image'))
  handle('appearance:fromUrl', (url) =>
    typeof url === 'string' && url.length < 4000 ? appearance.backgroundFromUrl(url) : { ok: false, error: 'Esa URL no es válida.' },
  )
  handle('appearance:clear', () => appearance.clearBackground())

  // Reinicia la app (p. ej. para que la barra de tareas tome el icono nuevo).
  handle('app:relaunch', async () => {
    await desktop.shortcutsReady()
    app.relaunch()
    app.exit(0)
  })

  // Windows
  handle('desktop:get', () => desktop.desktopState())
  handle('desktop:setPrefs', (patch) => desktop.setPrefs(patch && typeof patch === 'object' ? (patch as Partial<DesktopPrefs>) : {}))
  handle('desktop:resetShortcuts', () => desktop.resetShortcuts())
  listen('desktop:icons', (icons) => {
    if (icons && typeof icons === 'object') desktop.setIcons(icons as Partial<DesktopIcons>)
  })
  listen('desktop:nowPlaying', (raw, leader) => {
    const r = (raw ?? {}) as Partial<NowPlayingInfo>
    const info: NowPlayingInfo = {
      track: cleanTrack(r.track),
      playing: r.playing === true,
      position: num(r.position, 86_400),
      duration: num(r.duration, 86_400),
      liked: r.liked === true,
    }
    desktop.setNowPlaying(info)
    integrations.integrationsNowPlaying(info, leader !== false)
  })

  // Integraciones
  handle('integrations:get', () => integrations.integrationsState())
  handle('integrations:discord', (patch) => integrations.setDiscord(patch && typeof patch === 'object' ? (patch as { enabled?: boolean; showCover?: boolean }) : {}))
  handle('integrations:lastfmConnect', () => integrations.connectLastfm())
  handle('integrations:lastfmDisconnect', () => integrations.disconnectLastfm())
  handle('integrations:lbConnect', (token) => integrations.connectListenBrainz(typeof token === 'string' ? token.slice(0, 80) : ''))
  handle('integrations:lbDisconnect', () => integrations.disconnectListenBrainz())
  listen('integrations:scrobble', (track, startedAt, duration) => {
    const t = cleanTrack(track)
    const at = num(startedAt, Date.now() + 60_000)
    if (t && at > Date.now() - 86_400_000) void integrations.scrobble({ track: t, startedAt: at, duration: num(duration, 86_400) })
  })

  // Acerca de
  handle('about:get', () => updates.aboutInfo())
  handle('about:check', () => updates.checkUpdates())
  handle('about:checkOnStart', (on) => updates.setCheckOnStart(on === true))
  handle('about:notes', () => updates.releaseNotes(), [])
  listen('about:install', () => updates.installNow())
  listen('about:report', () => updates.reportProblem())
}
