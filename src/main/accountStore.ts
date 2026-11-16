import { app, safeStorage } from 'electron'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AccountProfile, AccountsState, Provider } from '@shared/accounts'

/** Datos secretos de una cuenta: sólo viven en el proceso principal. */
export interface StoredAccount {
  profile: AccountProfile
  /** Cabecera Cookie completa (YouTube) o valor de sp_dc (Spotify), tal como los manda el móvil. */
  secret: string
}

type Stored = Partial<Record<Provider, StoredAccount>>

const file = () => join(app.getPath('userData'), 'accounts.bin')

let cache: Stored | null = null

/**
 * Guarda las sesiones cifradas con el llavero del sistema (DPAPI en Windows, Keychain en macOS,
 * libsecret en Linux). Si el sistema no ofrece cifrado, no se guarda nada en disco.
 */
function load(): Stored {
  if (cache) return cache
  cache = {}
  try {
    if (existsSync(file()) && safeStorage.isEncryptionAvailable()) {
      cache = JSON.parse(safeStorage.decryptString(readFileSync(file()))) as Stored
    }
  } catch {
    cache = {}
  }
  return cache
}

function persist(): void {
  const data = load()
  if (!safeStorage.isEncryptionAvailable()) return
  if (Object.keys(data).length === 0) {
    rmSync(file(), { force: true })
    return
  }
  writeFileSync(file(), safeStorage.encryptString(JSON.stringify(data)))
}

export function getAccount(provider: Provider): StoredAccount | null {
  return load()[provider] ?? null
}

export function setAccount(account: StoredAccount): void {
  load()[account.profile.provider] = account
  persist()
}

export function removeAccount(provider: Provider): void {
  delete load()[provider]
  persist()
}

/** Deja en este ordenador exactamente las sesiones que ha mandado el móvil. */
export function replaceAccounts(accounts: StoredAccount[]): void {
  cache = Object.fromEntries(accounts.map((a) => [a.profile.provider, a])) as Stored
  persist()
}

export function clearAccounts(): void {
  cache = {}
  persist()
}

export function publicState(): AccountsState {
  const data = load()
  const pub = (a: StoredAccount | undefined) => (a ? { ...a.profile, device: a.profile.device ?? null } : null)
  return { youtube: pub(data.youtube), spotify: pub(data.spotify) }
}
