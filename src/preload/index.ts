import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { AccountsState, DezzyApi, LinkState } from '../shared/accounts'

/** Suscripción a un aviso del proceso principal; devuelve cómo darse de baja. */
function on<T>(channel: string, listener: (value: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, value: T) => listener(value)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api: DezzyApi = {
  platform: process.platform,
  accounts: {
    get: () => ipcRenderer.invoke('accounts:get'),
    unlink: () => ipcRenderer.invoke('accounts:unlink'),
    onChange: (listener) => {
      const handler = (_event: IpcRendererEvent, state: AccountsState) => listener(state)
      ipcRenderer.on('accounts:changed', handler)
      return () => ipcRenderer.removeListener('accounts:changed', handler)
    },
  },
  link: {
    start: () => ipcRenderer.invoke('link:start'),
    cancel: () => ipcRenderer.invoke('link:cancel'),
    onChange: (listener) => {
      const handler = (_event: IpcRendererEvent, state: LinkState) => listener(state)
      ipcRenderer.on('link:changed', handler)
      return () => ipcRenderer.removeListener('link:changed', handler)
    },
  },
  music: {
    home: () => ipcRenderer.invoke('music:home'),
    search: (query) => ipcRenderer.invoke('music:search', query),
    collection: (kind, id) => ipcRenderer.invoke('music:collection', kind, id),
    library: () => ipcRenderer.invoke('music:library'),
    upNext: (videoId) => ipcRenderer.invoke('music:upNext', videoId),
    match: (track) => ipcRenderer.invoke('music:match', track),
    prefetch: (videoId) => ipcRenderer.send('music:prefetch', videoId),
    artist: (id) => ipcRenderer.invoke('music:artist', id),
    findArtist: (name) => ipcRenderer.invoke('music:findArtist', name),
    follow: (id, follow) => ipcRenderer.invoke('music:follow', id, follow),
    lyrics: (track) => ipcRenderer.invoke('music:lyrics', track),
    streamInfo: (videoId) => ipcRenderer.invoke('music:streamInfo', videoId),
  },
  prefs: {
    player: (prefs) => ipcRenderer.send('prefs:player', prefs),
  },
  history: {
    record: (track) => ipcRenderer.send('history:record', track),
    top: (limit) => ipcRenderer.invoke('history:top', limit),
    recent: (limit) => ipcRenderer.invoke('history:recent', limit),
    clear: () => ipcRenderer.invoke('history:clear'),
  },
  charts: {
    country: (code, force) => ipcRenderer.invoke('charts:country', code, force),
    songStats: (title, artist) => ipcRenderer.invoke('charts:songStats', title, artist),
    genres: (tracks) => ipcRenderer.invoke('charts:genres', tracks),
    mapListeners: () => ipcRenderer.invoke('charts:mapListeners'),
  },
  downloads: {
    get: () => ipcRenderer.invoke('downloads:get'),
    add: (tracks) => ipcRenderer.invoke('downloads:add', tracks),
    remove: (videoId) => ipcRenderer.invoke('downloads:remove', videoId),
    clearFinished: () => ipcRenderer.invoke('downloads:clearFinished'),
    openFolder: () => ipcRenderer.invoke('downloads:openFolder'),
    onChange: (listener) => on('downloads:changed', listener),
  },
  social: {
    get: () => ipcRenderer.invoke('social:get'),
    feed: (mode, until, author) => ipcRenderer.invoke('social:feed', mode, until, author),
    listening: () => ipcRenderer.invoke('social:listening'),
    post: (text, track) => ipcRenderer.invoke('social:post', text, track),
    like: (postId, author, liked) => ipcRenderer.invoke('social:like', postId, author, liked),
    comments: (postId) => ipcRenderer.invoke('social:comments', postId),
    comment: (postId, author, text) => ipcRenderer.invoke('social:comment', postId, author, text),
    follow: (pubkey, follow) => ipcRenderer.invoke('social:follow', pubkey, follow),
    messages: (peer) => ipcRenderer.invoke('social:messages', peer),
    send: (peer, text, track) => ipcRenderer.invoke('social:send', peer, text, track),
    markRead: (peer) => ipcRenderer.send('social:markRead', peer),
    onChange: (listener) => on('social:changed', listener),
  },
  together: {
    get: () => ipcRenderer.invoke('together:get'),
    create: (name) => ipcRenderer.invoke('together:create', name),
    join: (code, name) => ipcRenderer.invoke('together:join', code, name),
    leave: () => ipcRenderer.invoke('together:leave'),
    approve: (userId, ok) => ipcRenderer.send('together:approve', userId, ok),
    kick: (userId) => ipcRenderer.send('together:kick', userId),
    transferHost: (userId) => ipcRenderer.send('together:transferHost', userId),
    chat: (text) => ipcRenderer.send('together:chat', text),
    settings: (settings) => ipcRenderer.send('together:settings', settings),
    playback: (action, data) => ipcRenderer.send('together:playback', action, data),
    bufferReady: (trackId) => ipcRenderer.send('together:bufferReady', trackId),
    requestSync: () => ipcRenderer.send('together:requestSync'),
    onEvent: (listener) => on('together:event', listener),
  },
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
}

contextBridge.exposeInMainWorld('dezzy', api)
