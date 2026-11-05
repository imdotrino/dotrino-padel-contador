// Identidad = vault id.dotrino.com (@dotrino/identity), única fuente de identidad del
// ecosistema. Solo se cachea la conexión para no abrir dos iframes. El marcador y el
// torneo funcionan igual sin ella: lo único que se pierde es el avatar del topbar.
import { Identity } from '@dotrino/identity'

/** @type {import('@dotrino/identity').Identity | null} */
let identity = null

/** La identidad del vault, o null si no cargó (el marcador funciona igual). */
export async function getIdentity () {
  if (identity) return identity
  try {
    identity = await Identity.connect()
  } catch (e) {
    console.warn('[padel] vault unreachable:', e instanceof Error ? e.message : e)
    identity = null
  }
  return identity
}
