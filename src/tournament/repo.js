// Los torneos del usuario en el store: un documento por torneo en `padel.tournaments`
// y cuál está abierto en `padel.meta`. En memoria se trabaja sobre los mismos objetos;
// guardar agrupa los cambios seguidos (escribir un marcador dígito a dígito) en una
// sola escritura.
import { listDocs, putDoc, removeDoc } from '../storage.js'
import { migrateTournament, migrateSettings, checkSettings } from './engine.js'

/** @typedef {import('../types').Tournament} Tournament */
/** @typedef {import('../types').StoredTournament} StoredTournament */
/** @typedef {import('../types').UserRuleset} Ruleset */
/** @typedef {Omit<Ruleset, 'settings'> & { settings: import('../types').StoredSettings }} StoredRuleset */

const THREAD = 'padel.tournaments'
const META_THREAD = 'padel.meta'
// Los sets de reglas del usuario, para reutilizarlos en cualquier torneo:
// { id, name, createdAt, settings }. Los que trae la app están en engine.
const RULES_THREAD = 'padel.rulesets'
const SAVE_DELAY = 400

/**
 * @type {{
 *   status: 'idle' | 'loading' | 'ready' | 'error',
 *   error: Error | null,
 *   list: Tournament[],
 *   activeId: string | null,
 *   rulesets: Ruleset[]
 * }}
 */
export const state = {
  status: 'idle', // 'idle' | 'loading' | 'ready' | 'error'
  error: null,
  list: [],
  activeId: null,
  rulesets: []
}

/** @type {(e: Error) => void} */
let onError = e => { throw e }
/** @param {(e: Error) => void} fn */
export function onSaveError (fn) { onError = fn }

// Quien necesite enterarse de cada cambio de un torneo (compartir en vivo).
/** @type {Set<(t: Tournament) => void>} */
const savedListeners = new Set()
/** @param {(t: Tournament) => void} fn */
export function onSaved (fn) { savedListeners.add(fn); return () => savedListeners.delete(fn) }

export async function load () {
  state.status = 'loading'
  state.error = null
  try {
    const [rawDocs, rawMeta, rawRulesets] = await Promise.all([listDocs(THREAD), listDocs(META_THREAD), listDocs(RULES_THREAD)])
    const docs = /** @type {StoredTournament[]} */ (rawDocs)
    const meta = /** @type {Array<{ activeId: string | null }>} */ (rawMeta)
    const rulesets = /** @type {StoredRuleset[]} */ (rawRulesets)
    for (const r of rulesets) migrateSettings(r.settings)
    // Migrados en el sitio: ya son reglas completas.
    state.rulesets = /** @type {Ruleset[]} */ (rulesets)
    state.list = docs.map(migrateTournament)
    const activeId = meta.length ? meta[meta.length - 1].activeId : null
    state.activeId = docs.some(d => d.id === activeId) ? activeId : null
    state.status = 'ready'
  } catch (e) {
    console.error('[padel] could not load tournaments:', e)
    state.status = 'error'
    state.error = asError(e)
  }
}

export const active = () => state.list.find(x => x.id === state.activeId) || null

/** @type {Map<string, Tournament>} */
const pending = new Map()
/** @type {ReturnType<typeof setTimeout> | null} */
let timer = null

/**
 * Guarda el torneo (agrupando los cambios seguidos) y avisa a quien escucha.
 * @param {Tournament} tournament
 */
export function save (tournament) {
  if (state.status !== 'ready') throw new Error(`cannot save a tournament while the store is ${state.status}`)
  tournament.updatedAt = Date.now()
  if (!state.list.includes(tournament)) state.list.push(tournament)
  pending.set(tournament.id, tournament)
  if (timer) clearTimeout(timer)
  timer = setTimeout(flush, SAVE_DELAY)
  for (const fn of savedListeners) fn(tournament)
}

export async function flush () {
  if (timer) clearTimeout(timer)
  timer = null
  const batch = [...pending.values()]
  pending.clear()
  for (const doc of batch) {
    try {
      await putDoc(THREAD, doc.id, doc)
    } catch (e) {
      console.error(`[padel] could not save tournament ${doc.id}:`, e)
      pending.set(doc.id, doc) // se reintenta con el próximo guardado
      onError(asError(e))
    }
  }
}

// Guardar un set de reglas: se escribe primero y solo entonces entra en la lista, para
// que la lista nunca enseñe algo que no quedó guardado. Si falla, lanza.
/** @param {Ruleset} set */
export async function saveRuleset (set) {
  checkSettings(set.settings)
  await putDoc(RULES_THREAD, set.id, set)
  state.rulesets = [...state.rulesets.filter(x => x.id !== set.id), set]
}

/** @param {string} id */
export async function removeRuleset (id) {
  await removeDoc(RULES_THREAD, id)
  state.rulesets = state.rulesets.filter(x => x.id !== id)
}

/** @param {string | null} id */
export async function setActive (id) {
  state.activeId = id
  try {
    await putDoc(META_THREAD, 'meta', { activeId: id })
  } catch (e) {
    console.error('[padel] could not save the open tournament:', e)
    onError(asError(e))
  }
}

/** @param {string} id */
export async function remove (id) {
  pending.delete(id)
  state.list = state.list.filter(x => x.id !== id)
  if (state.activeId === id) await setActive(null)
  try {
    await removeDoc(THREAD, id)
  } catch (e) {
    console.error(`[padel] could not delete tournament ${id}:`, e)
    onError(asError(e))
  }
}

/**
 * Lo que se lanzó, como Error (quien escucha lee `message`).
 * @param {unknown} e
 */
function asError (e) {
  return e instanceof Error ? e : new Error(String(e))
}
