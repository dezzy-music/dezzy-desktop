import type { DezzyApi } from '../shared/accounts'

declare global {
  interface Window {
    dezzy: DezzyApi
  }
}

export {}
