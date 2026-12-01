import { net, session, type Session } from 'electron'
import { Platform } from 'youtubei.js'

type ShimFetch = typeof Platform.shim.fetch
type ShimFetchInput = Parameters<ShimFetch>[0]
type ShimFetchInit = Parameters<ShimFetch>[1]
type ElectronFetchInit = NonNullable<Parameters<typeof net.fetch>[1]>
type HeadersInput = ConstructorParameters<typeof Headers>[0]

const ANON_PARTITION = 'dezzy-innertube-anon'
let anonSession: Session | null = null

function getAnonSession(): Session {
  if (!anonSession) {
    anonSession = session.fromPartition(ANON_PARTITION, { cache: true })
  }
  return anonSession
}

function appendHeaders(target: Headers, source?: HeadersInput): void {
  if (!source) return
  const src = new Headers(source)
  src.forEach((value, key) => {
    target.set(key, value)
  })
}

async function normalizeFetchArgs(
  input: ShimFetchInput,
  init?: ShimFetchInit
): Promise<{ url: string; requestInit: ElectronFetchInit; hasExplicitCookie: boolean }> {
  const headers = new Headers()
  let url: string
  let method = init?.method
  let redirect = init?.redirect
  let signal = init?.signal
  let body = init?.body as ElectronFetchInit['body'] | undefined

  if (typeof input === 'string' || input instanceof URL) {
    url = input.toString()
  } else {
    url = input.url
    appendHeaders(headers, input.headers as HeadersInput)
    method = method ?? input.method
    redirect = redirect ?? input.redirect
    signal = signal ?? input.signal
    if (body === undefined && input.body !== null && method && method !== 'GET' && method !== 'HEAD') {
      body = Buffer.from(await input.arrayBuffer())
    }
  }

  appendHeaders(headers, init?.headers as HeadersInput)
  const hasExplicitCookie = headers.has('cookie')
  const credentials = hasExplicitCookie ? 'omit' : ((init?.credentials as ElectronFetchInit['credentials']) ?? 'omit')

  const requestInit: ElectronFetchInit = {
    method,
    headers,
    redirect: redirect as ElectronFetchInit['redirect'],
    signal: signal as ElectronFetchInit['signal'],
    credentials,
    ...(body !== undefined ? { body } : {})
  }

  return { url, requestInit, hasExplicitCookie }
}

/**
 * Fetch via Electron's Chromium network stack instead of Node's undici client.
 * Chromium handles large Set-Cookie / response headers without triggering
 * undici's 16 KB UND_ERR_HEADERS_OVERFLOW limit.
 */
export const innertubeFetch: ShimFetch = async (
  input: ShimFetchInput,
  init?: ShimFetchInit
): Promise<Response> => {
  const { url, requestInit, hasExplicitCookie } = await normalizeFetchArgs(input, init)
  if (hasExplicitCookie) {
    return net.fetch(url, requestInit)
  }
  return getAnonSession().fetch(url, requestInit)
}
