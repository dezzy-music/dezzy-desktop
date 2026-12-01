import { Innertube, YTNodes } from 'youtubei.js'
import { innertubeFetch } from '../innertubeFetch'
import type { AccountProfile } from '@shared/accounts'

/**
 * Nombre, @usuario y foto de la cuenta que manda el móvil. Si YouTube no responde, la sesión
 * queda vinculada con los datos que trajo el móvil.
 */
export async function youtubeProfile(
  cookie: string,
  fallback: { name: string | null; handle: string | null; device: string | null },
): Promise<AccountProfile> {
  const profile: AccountProfile = {
    provider: 'youtube',
    name: fallback.name,
    handle: fallback.handle,
    avatar: null,
    device: fallback.device,
    connectedAt: Date.now(),
  }
  try {
    const yt = await Innertube.create({ cookie, retrieve_player: false, fetch: innertubeFetch })
    const info = await yt.account.getInfo()
    const active = info.contents?.contents.filterType(YTNodes.AccountItem).find((item) => item.is_selected)
    if (active) {
      profile.name = active.account_name.toString() || profile.name
      profile.handle = active.channel_handle?.toString() || profile.handle
      profile.avatar = active.account_photo.at(-1)?.url ?? active.account_photo[0]?.url ?? null
    }
  } catch {
    // Sin perfil: la sesión sigue siendo válida.
  }
  return profile
}
