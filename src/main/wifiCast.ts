/**
 * Servidor local Wi-Fi Cast de 4 modos (Música, Letra, Canvas y Video) + descubrimiento DLNA/UPnP.
 * - Levanta un servidor HTTP + SSE en la red Wi-Fi (`http://<ip>:47840`).
 * - Cualquier Smart TV, navegador, consola o PC escanea el QR o abre la URL y recibe el receptor
 *   en tiempo real con selector/sincronía de los 4 modos y proxy HTTP con rangos (`/media/:id`).
 * - Descubre teles DLNA (`urn:schemas-upnp-org:service:AVTransport:1`) por SSDP para enviar audio o video.
 */
import dgram from 'node:dgram'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import os from 'node:os'
import { Readable } from 'node:stream'
import QRCode from 'qrcode'
import type { CastDisplayMode, CastLoad, DlnaDevice, WifiCastState } from '@shared/cast'
import { VIDEO_ID_RE, type LyricLine } from '@shared/music'
import { getLyrics } from './lyrics'
import { serveVideo, streamMime, trackResponse } from './stream'

const DEFAULT_PORT = 47840
const SSDP_ADDR = '239.255.255.250'
const SSDP_PORT = 1900
const AV_TRANSPORT_URN = 'urn:schemas-upnp-org:service:AVTransport:1'

interface DlnaFound extends DlnaDevice {
  controlUrl: string
  seen: number
}

interface StagedTrack {
  videoId: string
  title: string
  artist: string
  album: string | null
  thumbnail: string | null
  lyrics: LyricLine[] | null
  plainLyrics: string | null
}

let server: http.Server | null = null
let activePort = DEFAULT_PORT
let running = false
let joinUrl: string | null = null
let qrDataUrl: string | null = null
let displayMode: CastDisplayMode = 'now_playing'
let showQr = true

let currentTrack: StagedTrack | null = null
let currentPlaying = false
let currentPos = 0
let currentAt = Date.now()
let lyricsLookupId: string | null = null

const sseClients = new Set<ServerResponse>()
const dlnaFound = new Map<string, DlnaFound>()
let activeDlnaId: string | null = null
let onStateChange: () => void = () => undefined

export function initWifiCast(listener: () => void): void {
  onStateChange = listener
}

export function wifiState(): WifiCastState {
  const cutoff = Date.now() - 10 * 60_000
  const dlnaDevices = [...dlnaFound.values()]
    .filter((d) => d.seen >= cutoff)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
    .map(({ id, name, ip }) => ({ id, name, ip }))
  return {
    running,
    joinUrl,
    qrDataUrl,
    clientCount: sseClients.size,
    mode: displayMode,
    showQr,
    dlnaDevices,
    activeDlnaId,
  }
}

function findLocalIpv4(): string | null {
  const nets = os.networkInterfaces()
  const candidates: string[] = []
  for (const [name, list] of Object.entries(nets)) {
    for (const info of list ?? []) {
      if (info.family !== 'IPv4' || info.internal) continue
      if (/virtual|vmware|vbox|wsl|hyper-v|vethernet|tailscale|zerotier/i.test(name)) continue
      candidates.push(info.address)
    }
  }
  return candidates.find((ip) => ip.startsWith('192.168.') || ip.startsWith('10.')) ?? candidates[0] ?? null
}

async function refreshJoinUrl(): Promise<void> {
  const ip = findLocalIpv4()
  joinUrl = ip ? `http://${ip}:${activePort}` : null
  qrDataUrl = joinUrl ? await QRCode.toDataURL(joinUrl, { margin: 1, width: 220 }).catch(() => null) : null
}

function statePayload() {
  return {
    mode: displayMode,
    showQr,
    qrUrl: joinUrl,
    playing: currentPlaying,
    pos: currentPos,
    at: currentAt,
    track: currentTrack
      ? {
          videoId: currentTrack.videoId,
          title: currentTrack.title,
          artist: currentTrack.artist,
          album: currentTrack.album,
          thumbnail: currentTrack.thumbnail,
          lyrics: currentTrack.lyrics,
          plainLyrics: currentTrack.plainLyrics,
          audioUrl: `/media/${currentTrack.videoId}`,
          videoUrl: `/media/${currentTrack.videoId}?v=1`,
        }
      : null,
  }
}

function broadcast(event: string, data: unknown): void {
  if (!sseClients.size) return
  const chunk = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
  for (const res of [...sseClients]) {
    try {
      res.write(chunk)
    } catch {
      sseClients.delete(res)
    }
  }
}

async function sendWebResponse(webRes: Response, res: ServerResponse): Promise<void> {
  const headers: Record<string, string> = {}
  webRes.headers.forEach((v, k) => {
    headers[k] = v
  })
  headers['access-control-allow-origin'] = '*'
  res.writeHead(webRes.status, headers)
  if (!webRes.body) {
    res.end()
    return
  }
  const nodeStream = Readable.fromWeb(webRes.body as unknown as import('node:stream/web').ReadableStream)
  nodeStream.on('error', () => res.destroy())
  nodeStream.pipe(res)
}

async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const u = new URL(req.url ?? '/', 'http://127.0.0.1')
  if (u.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
    res.end(RECEIVER_HTML)
    return
  }
  if (u.pathname === '/qr.svg') {
    const svg = joinUrl ? await QRCode.toString(joinUrl, { type: 'svg', margin: 1 }).catch(() => '') : ''
    res.writeHead(200, { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'no-store' })
    res.end(svg)
    return
  }
  if (u.pathname === '/state') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify(statePayload()))
    return
  }
  if (u.pathname === '/events') {
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
      'access-control-allow-origin': '*',
    })
    res.write(`event: state\ndata: ${JSON.stringify(statePayload())}\n\n`)
    sseClients.add(res)
    onStateChange()
    req.on('close', () => {
      sseClients.delete(res)
      onStateChange()
    })
    return
  }
  if (u.pathname.startsWith('/media/')) {
    const videoId = u.pathname.slice('/media/'.length)
    if (!VIDEO_ID_RE.test(videoId)) {
      res.writeHead(404)
      res.end()
      return
    }
    const range = typeof req.headers.range === 'string' ? req.headers.range : 'bytes=0-'
    const wantVideo = u.searchParams.get('v') === '1'
    try {
      const webRes = wantVideo ? await serveVideo(videoId, 720, range) : await trackResponse(videoId, range)
      await sendWebResponse(webRes, res)
    } catch {
      if (!res.headersSent) res.writeHead(502)
      res.end()
    }
    return
  }
  res.writeHead(404)
  res.end()
}

export async function startWifiServer(): Promise<WifiCastState> {
  if (server && running) {
    await refreshJoinUrl()
    onStateChange()
    return wifiState()
  }

  for (const port of [DEFAULT_PORT, DEFAULT_PORT + 1, DEFAULT_PORT + 2, 0]) {
    const ok = await new Promise<boolean>((resolve) => {
      const srv = http.createServer((req, res) => {
        void handleRequest(req, res)
      })
      srv.once('error', () => {
        srv.close()
        resolve(false)
      })
      srv.listen(port, '0.0.0.0', () => {
        const addr = srv.address()
        activePort = typeof addr === 'object' && addr ? addr.port : port
        server = srv
        running = true
        resolve(true)
      })
    })
    if (ok) break
  }

  await refreshJoinUrl()
  onStateChange()
  return wifiState()
}

export function stopWifiServer(): void {
  if (activeDlnaId) void stopDlna()
  for (const client of sseClients) client.end()
  sseClients.clear()
  server?.close()
  server = null
  running = false
  joinUrl = null
  qrDataUrl = null
  onStateChange()
}

export function setDisplayMode(mode: CastDisplayMode): void {
  displayMode = mode
  broadcast('ui_mode', { mode, showQr, qrUrl: joinUrl })
  if (activeDlnaId && currentTrack) void pushDlnaMedia(activeDlnaId, currentTrack)
  onStateChange()
}

export function setShowQr(show: boolean): void {
  showQr = show
  broadcast('ui_mode', { mode: displayMode, showQr, qrUrl: joinUrl })
  onStateChange()
}

export function syncPlayback(track: CastLoad | null, playing: boolean, pos: number): void {
  currentPlaying = playing
  currentPos = Math.max(0, pos)
  currentAt = Date.now()

  if (!track) {
    currentTrack = null
    broadcast('state', statePayload())
    return
  }

  const changedTrack = !currentTrack || currentTrack.videoId !== track.videoId
  if (changedTrack) {
    currentTrack = {
      videoId: track.videoId,
      title: track.title,
      artist: track.artist,
      album: track.album,
      thumbnail: track.thumbnail,
      lyrics: null,
      plainLyrics: null,
    }
    const lookupId = track.videoId
    lyricsLookupId = lookupId
    void getLyrics({
      videoId: track.videoId,
      title: track.title,
      artists: track.artist,
      album: track.album,
      duration: null,
    })
      .then((res) => {
        if (!res.ok || lyricsLookupId !== lookupId || !currentTrack || currentTrack.videoId !== lookupId) return
        currentTrack = { ...currentTrack, lyrics: res.synced, plainLyrics: res.plain }
        broadcast('state', statePayload())
      })
      .catch(() => undefined)
    if (activeDlnaId) void pushDlnaMedia(activeDlnaId, currentTrack)
  }

  broadcast('state', statePayload())
}

/* ── Descubrimiento y control básico DLNA/UPnP ── */

function extractXmlTag(xml: string, tag: string): string | null {
  const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(xml)
  return m?.[1]?.trim() ?? null
}

async function inspectDlnaLocation(location: string, ip: string): Promise<void> {
  try {
    const res = await fetch(location, { signal: AbortSignal.timeout(4000) })
    if (!res.ok) return
    const xml = await res.text()
    const svcIdx = xml.indexOf(AV_TRANSPORT_URN)
    if (svcIdx < 0) return
    const serviceBlock = xml.slice(svcIdx, svcIdx + 900)
    const ctrlPath = extractXmlTag(serviceBlock, 'controlURL')
    if (!ctrlPath) return
    const base = new URL(location)
    const controlUrl = new URL(ctrlPath, base.origin).toString()
    const name = extractXmlTag(xml, 'friendlyName') || `TV (${ip})`
    const id = `dlna:${ip}`
    dlnaFound.set(id, { id, name, ip, controlUrl, seen: Date.now() })
    onStateChange()
  } catch {
    // TV sin descripción válida o fuera de alcance.
  }
}

export function searchDlna(): void {
  try {
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    const packet = Buffer.from(
      [
        'M-SEARCH * HTTP/1.1',
        `HOST: ${SSDP_ADDR}:${SSDP_PORT}`,
        'MAN: "ssdp:discover"',
        'MX: 2',
        `ST: ${AV_TRANSPORT_URN}`,
        '',
        '',
      ].join('\r\n'),
    )
    sock.on('message', (msg, rinfo) => {
      const text = msg.toString('utf8')
      const loc = /^location:\s*(.+)$/im.exec(text)?.[1]?.trim()
      if (loc) void inspectDlnaLocation(loc, rinfo.address)
    })
    sock.bind(0, () => {
      sock.send(packet, SSDP_PORT, SSDP_ADDR)
    })
    setTimeout(() => {
      try {
        sock.close()
      } catch {
        // Ignorar.
      }
    }, 3500)
  } catch {
    // SSDP no disponible en este entorno.
  }
}

async function soapAction(controlUrl: string, action: string, bodyXml: string): Promise<boolean> {
  const envelope = `<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>${bodyXml}</s:Body></s:Envelope>`
  const res = await fetch(controlUrl, {
    method: 'POST',
    headers: {
      'content-type': 'text/xml; charset="utf-8"',
      soapaction: `"${AV_TRANSPORT_URN}#${action}"`,
    },
    body: envelope,
    signal: AbortSignal.timeout(6000),
  }).catch(() => null)
  return Boolean(res?.ok)
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

async function pushDlnaMedia(id: string, track: StagedTrack): Promise<boolean> {
  const dev = dlnaFound.get(id)
  if (!dev) return false
  if (!running || !joinUrl) await startWifiServer()
  if (!joinUrl) return false
  const isVideo = displayMode === 'video'
  const mediaUrl = `${joinUrl}/media/${track.videoId}${isVideo ? '?v=1' : ''}`
  const mime = isVideo ? 'video/mp4' : streamMime(track.videoId) ?? 'audio/mp4'
  const didl = `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="0" parentID="-1" restricted="1"><dc:title>${escapeXml(track.title)}</dc:title><dc:creator>${escapeXml(track.artist)}</dc:creator><upnp:class>${isVideo ? 'object.item.videoItem' : 'object.item.audioItem.musicTrack'}</upnp:class><res protocolInfo="http-get:*:${mime}:*">${escapeXml(mediaUrl)}</res></item></DIDL-Lite>`
  const setOk = await soapAction(
    dev.controlUrl,
    'SetAVTransportURI',
    `<u:SetAVTransportURI xmlns:u="${AV_TRANSPORT_URN}"><InstanceID>0</InstanceID><CurrentURI>${escapeXml(mediaUrl)}</CurrentURI><CurrentURIMetaData>${escapeXml(didl)}</CurrentURIMetaData></u:SetAVTransportURI>`,
  )
  if (!setOk) return false
  return soapAction(
    dev.controlUrl,
    'Play',
    `<u:Play xmlns:u="${AV_TRANSPORT_URN}"><InstanceID>0</InstanceID><Speed>1</Speed></u:Play>`,
  )
}

export async function connectDlna(id: string): Promise<{ ok: boolean; message?: string }> {
  const dev = dlnaFound.get(id)
  if (!dev) return { ok: false, message: 'Tele DLNA no encontrada' }
  await startWifiServer()
  activeDlnaId = id
  onStateChange()
  if (currentTrack) {
    const ok = await pushDlnaMedia(id, currentTrack)
    if (!ok) {
      activeDlnaId = null
      onStateChange()
      return { ok: false, message: `${dev.name} no aceptó la transmisión` }
    }
  }
  return { ok: true }
}

export async function stopDlna(): Promise<void> {
  const id = activeDlnaId
  activeDlnaId = null
  onStateChange()
  const dev = id ? dlnaFound.get(id) : null
  if (dev) {
    await soapAction(
      dev.controlUrl,
      'Stop',
      `<u:Stop xmlns:u="${AV_TRANSPORT_URN}"><InstanceID>0</InstanceID></u:Stop>`,
    ).catch(() => undefined)
  }
}

/* ── Receptor web responsive de 4 modos (Música, Letra, Canvas, Video) ── */

const RECEIVER_HTML = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Dezzy Wi-Fi Cast</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; background: #0a0b10; color: #fff; font-family: system-ui, -apple-system, sans-serif; overflow: hidden; }
    .bg-blur { position: fixed; inset: -10%; width: 120%; height: 120%; object-fit: cover; filter: blur(54px) saturate(1.4) brightness(0.45); z-index: 0; transition: opacity 0.6s; }
    .veil { position: fixed; inset: 0; background: radial-gradient(circle at 30% 40%, rgba(20,16,28,0.35), rgba(6,7,11,0.88)); z-index: 1; }
    .stage { position: relative; z-index: 2; width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: center; align-items: center; padding: clamp(20px, 5vw, 64px); }
    .idle { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 14px; }
    .idle h1 { font-size: clamp(28px, 5vw, 54px); font-weight: 800; }
    .idle p { color: rgba(255,255,255,0.68); font-size: clamp(14px, 2vw, 22px); }
    .mode-now { display: flex; align-items: center; gap: clamp(24px, 5vw, 64px); max-width: 1120px; width: 100%; }
    .art { width: clamp(180px, 34vmin, 380px); aspect-ratio: 1; border-radius: 22px; object-fit: cover; box-shadow: 0 28px 64px rgba(0,0,0,0.55); border: 1px solid rgba(255,255,255,0.18); flex: none; }
    .meta { min-width: 0; flex: 1; }
    .meta h2 { font-size: clamp(26px, 4.5vw, 56px); font-weight: 800; line-height: 1.1; margin-bottom: 10px; }
    .meta p { font-size: clamp(16px, 2.2vw, 28px); color: rgba(255,255,255,0.75); }
    .bar { margin-top: 24px; height: 6px; border-radius: 999px; background: rgba(255,255,255,0.2); overflow: hidden; }
    .bar > i { display: block; height: 100%; width: 0%; background: #fff; border-radius: 999px; }
    .mode-lyrics { max-width: 960px; width: 100%; text-align: center; display: flex; flex-direction: column; gap: 18px; }
    .ly-prev, .ly-next { font-size: clamp(18px, 2.5vw, 30px); color: rgba(255,255,255,0.38); font-weight: 600; }
    .ly-now { font-size: clamp(28px, 4.4vw, 54px); font-weight: 800; line-height: 1.22; text-shadow: 0 6px 24px rgba(0,0,0,0.45); }
    .mode-canvas { position: fixed; inset: 0; z-index: 2; }
    .canvas-img { width: 100%; height: 100%; object-fit: cover; animation: kenburns 22s ease-in-out infinite alternate; }
    @keyframes kenburns { from { transform: scale(1.02); } to { transform: scale(1.16) translate(-2%, -1%); } }
    .canvas-foot { position: fixed; left: 48px; bottom: 42px; z-index: 4; text-shadow: 0 4px 20px rgba(0,0,0,0.8); }
    .canvas-foot h2 { font-size: clamp(24px, 4vw, 48px); font-weight: 800; }
    .canvas-foot p { font-size: clamp(15px, 2vw, 24px); color: rgba(255,255,255,0.8); }
    #tv-video { position: fixed; inset: 0; width: 100vw; height: 100vh; object-fit: contain; background: #000; z-index: 3; display: none; }
    .qr-box { position: fixed; right: 24px; bottom: 24px; z-index: 10; background: rgba(16,18,26,0.78); backdrop-filter: blur(14px); border: 1px solid rgba(255,255,255,0.2); border-radius: 16px; padding: 10px; text-align: center; }
    .qr-box img { width: 92px; height: 92px; border-radius: 8px; background: #fff; padding: 4px; display: block; }
    .qr-box small { display: block; margin-top: 6px; font-size: 11px; color: rgba(255,255,255,0.75); }
    .sound-btn { position: fixed; left: 24px; top: 24px; z-index: 10; padding: 10px 16px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.24); background: rgba(18,20,28,0.75); color: #fff; font: 600 13px system-ui; cursor: pointer; }
    @media (max-width: 720px) { .mode-now { flex-direction: column; text-align: center; } }
  </style>
</head>
<body>
  <img id="bg" class="bg-blur" alt="">
  <div class="veil"></div>
  <video id="tv-video" playsinline></video>
  <audio id="tv-audio"></audio>
  <button id="sound-btn" class="sound-btn">Activar audio en esta pantalla</button>
  <div id="stage" class="stage">
    <div class="idle">
      <h1>Dezzy Wi-Fi Cast</h1>
      <p>Esperando música desde tu ordenador…</p>
    </div>
  </div>
  <div id="qr-box" class="qr-box" style="display:none">
    <img src="/qr.svg" alt="QR">
    <small id="qr-url"></small>
  </div>
  <script>
    let state = null, wantMedia = false, lastVideoId = null;
    const stage = document.getElementById('stage');
    const bg = document.getElementById('bg');
    const video = document.getElementById('tv-video');
    const audio = document.getElementById('tv-audio');
    const qrBox = document.getElementById('qr-box');
    const qrUrl = document.getElementById('qr-url');
    const soundBtn = document.getElementById('sound-btn');

    soundBtn.onclick = () => {
      wantMedia = !wantMedia;
      soundBtn.textContent = wantMedia ? 'Audio activado en esta pantalla' : 'Activar audio en esta pantalla';
      syncMedia(true);
    };

    function currentPos() {
      if (!state) return 0;
      return state.playing ? state.pos + Math.max(0, (Date.now() - state.at) / 1000) : state.pos;
    }

    function syncMedia(forceSrc) {
      if (!state || !state.track) { audio.pause(); video.pause(); return; }
      const isVid = state.mode === 'video';
      video.style.display = isVid ? 'block' : 'none';
      const el = isVid ? video : audio;
      const other = isVid ? audio : video;
      other.pause();
      if (!wantMedia && !isVid) { audio.pause(); return; }
      const src = isVid ? state.track.videoUrl : state.track.audioUrl;
      if (forceSrc || el.dataset.vid !== src) {
        el.dataset.vid = src;
        el.src = src;
        el.currentTime = currentPos();
      }
      if (Math.abs(el.currentTime - currentPos()) > 1.8) el.currentTime = currentPos();
      if (state.playing) el.play().catch(() => {}); else el.pause();
    }

    function esc(s) { const d = document.createElement('div'); d.textContent = s || ''; return d.innerHTML; }

    function render() {
      if (!state) return;
      qrBox.style.display = state.showQr && state.qrUrl ? 'block' : 'none';
      qrUrl.textContent = state.qrUrl || '';
      const t = state.track;
      if (!t) {
        bg.style.opacity = '0';
        stage.innerHTML = '<div class="idle"><h1>Dezzy Wi-Fi Cast</h1><p>Listo para reproducir desde Dezzy Desktop</p></div>';
        return;
      }
      if (t.thumbnail) { bg.src = t.thumbnail; bg.style.opacity = '1'; }
      if (state.mode === 'video') {
        stage.innerHTML = '';
        return;
      }
      if (state.mode === 'canvas') {
        stage.innerHTML = '<div class="mode-canvas">' + (t.thumbnail ? '<img class="canvas-img" src="' + esc(t.thumbnail) + '">' : '') + '<div class="canvas-foot"><h2>' + esc(t.title) + '</h2><p>' + esc(t.artist) + '</p></div></div>';
        return;
      }
      if (state.mode === 'lyrics') {
        const pos = currentPos();
        if (t.lyrics && t.lyrics.length) {
          let idx = 0;
          for (let i = 0; i < t.lyrics.length; i++) if (t.lyrics[i].time <= pos + 0.2) idx = i;
          const prev = t.lyrics[idx - 1]?.text || '';
          const now = t.lyrics[idx]?.text || '♪';
          const next = t.lyrics[idx + 1]?.text || '';
          stage.innerHTML = '<div class="mode-lyrics"><div class="ly-prev">' + esc(prev) + '</div><div class="ly-now">' + esc(now) + '</div><div class="ly-next">' + esc(next) + '</div></div>';
        } else {
          stage.innerHTML = '<div class="mode-lyrics"><div class="ly-now">' + esc(t.title) + '</div><div class="ly-next">' + esc(t.plainLyrics ? t.plainLyrics.split("\\n").slice(0, 4).join(" · ") : t.artist) + '</div></div>';
        }
        return;
      }
      stage.innerHTML = '<div class="mode-now">' + (t.thumbnail ? '<img class="art" src="' + esc(t.thumbnail) + '">' : '') + '<div class="meta"><h2>' + esc(t.title) + '</h2><p>' + esc(t.artist) + '</p></div></div>';
    }

    const es = new EventSource('/events');
    es.addEventListener('state', (e) => { state = JSON.parse(e.data); render(); syncMedia(state.track && state.track.videoId !== lastVideoId); lastVideoId = state.track ? state.track.videoId : null; });
    es.addEventListener('ui_mode', (e) => { const m = JSON.parse(e.data); if (state) { state.mode = m.mode; state.showQr = m.showQr; state.qrUrl = m.qrUrl; render(); syncMedia(true); } });
    setInterval(() => { if (state && state.mode === 'lyrics' && state.playing) render(); }, 300);
  </script>
</body>
</html>`
