/**
 * El elemento con ese id, del tipo pedido. Lo pinta la propia app: si falta (o no es de
 * ese tipo) es un fallo, y se dice.
 * @template {typeof HTMLElement} [C=typeof HTMLElement]
 * @param {string} id
 * @param {C} [type]
 * @returns {InstanceType<C>}
 */
export const $ = (id, type) => {
  const el = document.getElementById(id)
  if (!el) throw new Error(`missing element #${id}`)
  if (!(el instanceof (type ?? HTMLElement))) throw new Error(`element #${id} is not a ${type?.name}`)
  return /** @type {InstanceType<C>} */ (el)
}

/**
 * Como `$`, pero con un selector dentro de `root`.
 * @template {typeof HTMLElement} [C=typeof HTMLElement]
 * @param {ParentNode} root
 * @param {string} sel
 * @param {C} [type]
 * @returns {InstanceType<C>}
 */
export function find (root, sel, type) {
  const el = root.querySelector(sel)
  if (!el) throw new Error(`missing element ${sel}`)
  if (!(el instanceof (type ?? HTMLElement))) throw new Error(`element ${sel} is not a ${type?.name}`)
  return /** @type {InstanceType<C>} */ (el)
}

/**
 * Los elementos de `sel` dentro de `root` (del tipo pedido; por defecto, HTMLElement).
 * @template {typeof HTMLElement} [C=typeof HTMLElement]
 * @param {ParentNode} root
 * @param {string} sel
 * @param {C} [type]
 * @returns {InstanceType<C>[]}
 */
export function findAll (root, sel, type) {
  const T = type ?? HTMLElement
  return /** @type {InstanceType<C>[]} */ ([...root.querySelectorAll(sel)].filter(el => el instanceof T))
}

/**
 * El elemento más cercano al objetivo del evento que casa con `sel`, o null.
 * @param {Event} e
 * @param {string} sel
 * @returns {HTMLElement | null}
 */
export function closest (e, sel) {
  const target = e.target
  if (!(target instanceof Element)) return null
  const el = target.closest(sel)
  return el instanceof HTMLElement ? el : null
}

/** @param {string} s */
export const cap = s => s.charAt(0).toUpperCase() + s.slice(1)

/** @type {Record<string, string>} */
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

/** @param {unknown} s */
export function escapeHtml (s) {
  return String(s).replace(/[&<>"']/g, c => ENTITIES[c])
}

/**
 * El valor de un atributo que el selector ya garantiza que está.
 * @param {Element} el
 * @param {string} name
 */
export function attr (el, name) {
  const v = el.getAttribute(name)
  if (v === null) throw new Error(`missing attribute ${name}`)
  return v
}

/**
 * El texto de un error para enseñarlo (lo que se lanza puede no ser un Error).
 * @param {unknown} e
 */
export function reason (e) {
  return e instanceof Error ? e.message : String(e)
}

/**
 * El antepasado de `el` (o él mismo) que casa con `sel`; lo pinta la propia app, así que si
 * falta se para.
 * @param {Element} el
 * @param {string} sel
 * @returns {HTMLElement}
 */
export function up (el, sel) {
  const found = el.closest(sel)
  if (!(found instanceof HTMLElement)) throw new Error(`missing ancestor ${sel}`)
  return found
}

/**
 * Lo que no puede faltar: si falta, se para y se dice.
 * @template T
 * @param {T | null | undefined} x
 * @param {string} what
 * @returns {T}
 */
export function need (x, what) {
  if (x == null) throw new Error(`missing ${what}`)
  return x
}
