/**
 * Preload de la ventana oculta de BotGuard. Ejecuta la máquina virtual de Google en un
 * Chromium real (mundo aislado, sin Node) y sólo habla con el proceso principal por IPC.
 * Las peticiones de red las hace el proceso principal.
 */
import { ipcRenderer } from 'electron'
import { BotGuardClient } from 'bgutils-js/botguard'
import { WebPoMinter } from 'bgutils-js/webpo'

type InitArgs = { interpreterJavascript: string; program: string; globalName: string }

let webPoSignalOutput: unknown[] = []
let minter: WebPoMinter | null = null

function reply(channel: string, id: number, data: unknown, error?: unknown): void {
  ipcRenderer.send(channel, { id, data, error: error ? String((error as Error)?.message ?? error) : undefined })
}

ipcRenderer.on('bg:snapshot', async (_event, { id, args }: { id: number; args: InitArgs }) => {
  try {
    minter = null
    new Function(args.interpreterJavascript)()
    const client = await BotGuardClient.create({
      program: args.program,
      globalName: args.globalName,
      globalObject: globalThis,
    })
    webPoSignalOutput = []
    const botguardResponse = await client.snapshot({ webPoSignalOutput: webPoSignalOutput as never })
    reply('bg:reply', id, botguardResponse)
  } catch (error) {
    reply('bg:reply', id, null, error)
  }
})

ipcRenderer.on('bg:minter', async (_event, { id, integrityToken }: { id: number; integrityToken: string }) => {
  try {
    minter = await WebPoMinter.create({ integrityToken }, webPoSignalOutput as never)
    reply('bg:reply', id, true)
  } catch (error) {
    reply('bg:reply', id, null, error)
  }
})

ipcRenderer.on('bg:mint', async (_event, { id, binding }: { id: number; binding: string }) => {
  try {
    if (!minter) throw new Error('minter no listo')
    reply('bg:reply', id, await minter.mintAsWebsafeString(binding))
  } catch (error) {
    reply('bg:reply', id, null, error)
  }
})
