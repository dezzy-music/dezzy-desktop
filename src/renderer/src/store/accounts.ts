import { create } from 'zustand'
import type { AccountsState, LinkState } from '@shared/accounts'

interface AccountsStore {
  loaded: boolean
  accounts: AccountsState
  link: LinkState
  init(): () => void
  /** Muestra un código y un QR y espera a que el móvil mande sus sesiones. */
  startLink(): Promise<void>
  cancelLink(): Promise<void>
  /** Borra de este ordenador las sesiones vinculadas. */
  unlink(): Promise<void>
}

export const useAccounts = create<AccountsStore>((set) => ({
  loaded: false,
  accounts: { youtube: null, spotify: null },
  link: { status: 'idle' },

  init() {
    void window.dezzy.accounts.get().then((accounts) => set({ accounts, loaded: true }))
    const offAccounts = window.dezzy.accounts.onChange((accounts) => set({ accounts }))
    const offLink = window.dezzy.link.onChange((link) => set({ link }))
    return () => {
      offAccounts()
      offLink()
    }
  },

  async startLink() {
    set({ link: await window.dezzy.link.start() })
  },

  async cancelLink() {
    set({ link: await window.dezzy.link.cancel() })
  },

  async unlink() {
    set({ accounts: await window.dezzy.accounts.unlink(), link: { status: 'idle' } })
  },
}))

/** Hay al menos una sesión vinculada desde el móvil. */
export const isLinked = (accounts: AccountsState) => accounts.youtube !== null || accounts.spotify !== null

/** Nombre y foto para mostrar, venga de la sesión que venga. */
export function linkedProfile(accounts: AccountsState) {
  const main = accounts.youtube ?? accounts.spotify
  return {
    name: accounts.youtube?.name ?? accounts.spotify?.name ?? null,
    avatar: accounts.youtube?.avatar ?? accounts.spotify?.avatar ?? null,
    device: main?.device ?? null,
    connectedAt: main?.connectedAt ?? null,
  }
}
