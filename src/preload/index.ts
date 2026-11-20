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
    home: (filter?: string | null) => ipcRenderer.invoke('music:home', filter ?? null),
    search: (query) => ipcRenderer.invoke('music:search', query),
    collection: (kind, id) => ipcRenderer.invoke('music:collection', kind, id),
    library: () => ipcRenderer.invoke('music:library'),
    upNext: (videoId) => ipcRenderer.invoke('music:upNext', videoId),
    match: (track) => ipcRenderer.invoke('music:match', track),
    prefetch: (videoId) => ipcRenderer.send('music:prefetch', videoId),
    artist: (id) => ipcRenderer.invoke('music:artist', id),
    findArtist: (name) => ipcRenderer.invoke('music:findArtist', name),
    artistsByName: (names) => ipcRenderer.invoke('music:artistsByName', names),
    follow: (id, follow) => ipcRenderer.invoke('music:follow', id, follow),
    lyrics: (track) => ipcRenderer.invoke('music:lyrics', track),
    streamInfo: (videoId) => ipcRenderer.invoke('music:streamInfo', videoId),
    like: (videoId, liked) => ipcRenderer.invoke('music:like', videoId, liked),
    likedIds: () => ipcRenderer.invoke('music:likedIds'),
    findVideo: (track) => ipcRenderer.invoke('music:findVideo', track),
    translate: (lines, lang) => ipcRenderer.invoke('music:translate', lines, lang),
  },
  mini: {
    open: () => ipcRenderer.send('mini:open'),
    state: (state) => ipcRenderer.send('mini:state', state),
    command: (command, arg) => ipcRenderer.send('mini:command', command, arg),
    onState: (listener) => on('mini:state', listener),
    onCommand: (listener) => on('mini:command', listener),
    onClosed: (listener) => on('mini:closed', listener),
  },
  prefs: {
    player: (prefs) => ipcRenderer.send('prefs:player', prefs),
  },
  history: {
    record: (track) => ipcRenderer.send('history:record', track),
    top: (limit) => ipcRenderer.invoke('history:top', limit),
    recent: (limit) => ipcRenderer.invoke('history:recent', limit),
    clear: () => ipcRenderer.invoke('history:clear'),
    listen: (track, seconds) => ipcRenderer.send('history:listen', track, seconds),
    stats: (period) => ipcRenderer.invoke('history:stats', period),
    day: (daysAgo) => ipcRenderer.invoke('history:day', daysAgo),
    timeMachine: (year) => ipcRenderer.invoke('history:timeMachine', year),
  },
  playlists: {
    create: (title, videoIds, privacy, description) => ipcRenderer.invoke('playlists:create', title, videoIds, privacy, description),
    add: (playlistId, videoIds) => ipcRenderer.invoke('playlists:add', playlistId, videoIds),
    mine: () => ipcRenderer.invoke('playlists:mine'),
  },
  charts: {
    country: (code, force) => ipcRenderer.invoke('charts:country', code, force),
    genre: (code, genre, force) => ipcRenderer.invoke('charts:genre', code, genre, force),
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
    setPaused: (paused) => ipcRenderer.invoke('downloads:setPaused', paused),
    retryFailed: () => ipcRenderer.invoke('downloads:retryFailed'),
    setPrefs: (prefs) => ipcRenderer.invoke('downloads:setPrefs', prefs),
    chooseFolder: () => ipcRenderer.invoke('downloads:chooseFolder'),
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
    stats: (pubkey) => ipcRenderer.invoke('social:stats', pubkey),
    upload: (bytes, mime) => ipcRenderer.invoke('social:upload', bytes, mime),
    setBanner: (banner, video) => ipcRenderer.invoke('social:banner', banner, video),
    onChange: (listener) => on('social:changed', listener),
  },
  together: {
    get: () => ipcRenderer.invoke('together:get'),
    create: (name, isPublic, theme) => ipcRenderer.invoke('together:create', name, isPublic === true, theme ?? 'MIXED'),
    rooms: () => ipcRenderer.invoke('together:rooms'),
    join: (code, name) => ipcRenderer.invoke('together:join', code, name),
    leave: () => ipcRenderer.invoke('together:leave'),
    approve: (userId, ok) => ipcRenderer.send('together:approve', userId, ok),
    kick: (userId) => ipcRenderer.send('together:kick', userId),
    transferHost: (userId) => ipcRenderer.send('together:transferHost', userId),
    chat: (text) => ipcRenderer.send('together:chat', text),
    settings: (settings) => ipcRenderer.send('together:settings', settings),
    playback: (action, data) => ipcRenderer.send('together:playback', action, data),
    bufferReady: (trackId) => ipcRenderer.send('together:bufferReady', trackId),
    report: (r) => ipcRenderer.send('together:report', r),
    requestSync: () => ipcRenderer.send('together:requestSync'),
    qr: (code) => ipcRenderer.invoke('together:qr', code),
    vote: (id, vote) => ipcRenderer.send('together:vote', id, vote),
    decide: (id, ok) => ipcRenderer.send('together:decide', id, ok),
    onEvent: (listener) => on('together:event', listener),
  },
  connect: {
    get: () => ipcRenderer.invoke('connect:get'),
    search: () => ipcRenderer.send('connect:search'),
    open: (id) => ipcRenderer.invoke('connect:open', id),
    send: (message, to, except) => ipcRenderer.send('connect:send', message, to ?? null, except ?? null),
    close: (id) => ipcRenderer.send('connect:close', id ?? null),
    forget: (id) => ipcRenderer.send('connect:forget', id),
    onEvent: (listener) => on('connect:event', listener),
  },
  cast: {
    get: () => ipcRenderer.invoke('cast:get'),
    search: () => ipcRenderer.send('cast:search'),
    connect: (id) => ipcRenderer.invoke('cast:connect', id),
    load: (item) => ipcRenderer.send('cast:load', item),
    play: () => ipcRenderer.send('cast:play'),
    pause: () => ipcRenderer.send('cast:pause'),
    seek: (seconds) => ipcRenderer.send('cast:seek', seconds),
    volume: (level) => ipcRenderer.send('cast:volume', level),
    stop: () => ipcRenderer.send('cast:stop'),
    onState: (listener) => on('cast:state', listener),
  },
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
  desktop: {
    get: () => ipcRenderer.invoke('desktop:get'),
    setPrefs: (patch) => ipcRenderer.invoke('desktop:setPrefs', patch),
    resetShortcuts: () => ipcRenderer.invoke('desktop:resetShortcuts'),
    relaunch: () => ipcRenderer.invoke('app:relaunch'),
    icons: (icons) => ipcRenderer.send('desktop:icons', icons),
    nowPlaying: (info, leader) => ipcRenderer.send('desktop:nowPlaying', info, leader),
    onCommand: (listener) => on('desktop:command', listener),
  },
  appearance: {
    pickBackground: (kind) => ipcRenderer.invoke('appearance:pick', kind),
    backgroundFromUrl: (url) => ipcRenderer.invoke('appearance:fromUrl', url),
    clearBackground: () => ipcRenderer.invoke('appearance:clear'),
  },
  integrations: {
    get: () => ipcRenderer.invoke('integrations:get'),
    discord: (patch) => ipcRenderer.invoke('integrations:discord', patch),
    lastfmConnect: () => ipcRenderer.invoke('integrations:lastfmConnect'),
    lastfmDisconnect: () => ipcRenderer.invoke('integrations:lastfmDisconnect'),
    lbConnect: (token) => ipcRenderer.invoke('integrations:lbConnect', token),
    lbDisconnect: () => ipcRenderer.invoke('integrations:lbDisconnect'),
    scrobble: (track, startedAt, duration) => ipcRenderer.send('integrations:scrobble', track, startedAt, duration),
    onChange: (listener) => on('integrations:changed', listener),
  },
  dj: {
    get: () => ipcRenderer.invoke('dj:get'),
    checkGemini: (key) => ipcRenderer.invoke('dj:checkGemini', key),
    checkVoice: (provider, key) => ipcRenderer.invoke('dj:checkVoice', provider, key),
    saveGemini: (key) => ipcRenderer.invoke('dj:saveGemini', key),
    saveVoice: (provider, key, voice, voiceName) => ipcRenderer.invoke('dj:saveVoice', provider, key, voice, voiceName),
    forgetVoice: () => ipcRenderer.invoke('dj:forgetVoice'),
    forgetGemini: () => ipcRenderer.invoke('dj:forgetGemini'),
    write: (prompt, json, maxTokens) => ipcRenderer.invoke('dj:write', prompt, json === true, maxTokens ?? 120),
    speak: (text, style, trial) => ipcRenderer.invoke('dj:speak', text, style, trial ?? null),
    preview: (url) => ipcRenderer.invoke('dj:preview', url),
  },
  about: {
    get: () => ipcRenderer.invoke('about:get'),
    check: () => ipcRenderer.invoke('about:check'),
    setCheckOnStart: (on) => ipcRenderer.invoke('about:checkOnStart', on),
    notes: () => ipcRenderer.invoke('about:notes'),
    install: () => ipcRenderer.send('about:install'),
    report: () => ipcRenderer.send('about:report'),
    onChange: (listener) => on('about:changed', listener),
  },
}

contextBridge.exposeInMainWorld('dezzy', api)
