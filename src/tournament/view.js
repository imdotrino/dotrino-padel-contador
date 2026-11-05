// Las tres pestañas del torneo: Partidos, Tabla y Torneo (la configuración).
// Pinta con plantillas y delega los eventos en cada página, como el marcador.
//
// Torneo es una pantalla ADMINISTRATIVA (§5.1): sin párrafos de presentación. Arriba el
// nombre y los jugadores, y después los sets de reglas para elegir uno.
//
// Las reglas tienen su propia pestaña, Reglas (los sets guardados y el formulario), y el
// mismo formulario se abre también en un modal desde cualquier pestaña (el botón «Reglas»
// del topbar, o el ✎ de cada set en Torneo). Cada regla se lee como texto y se edita aparte.
// El formulario se pinta en UN solo sitio a la vez: en el modal si está abierto, si no en la
// pestaña.
import { $, escapeHtml as esc, find, findAll, closest, attr, up, need, reason } from '../dom.js'
import { t, tn, getLang } from '../i18n.js'
import { ask, toast } from '../ui/dialog.js'
import { prepareAlarm, ring, keepAwake } from '../ui/alarm.js'
import * as engine from './engine.js'
import * as repo from './repo.js'
import * as live from './live.js'

/** @typedef {import('../types').Tournament} Tournament */
/** @typedef {import('../types').Settings} Settings */
/** @typedef {import('../types').Round} Round */
/** @typedef {import('../types').Match} Match */
/** @typedef {import('../types').Player} Player */
/** @typedef {import('../types').Team} Team */
/** @typedef {import('../types').UserRuleset} UserRuleset */
/** @typedef {import('../types').Watching} Watching */
/** @typedef {import('../types').TournamentUi} TournamentUi */
/** @typedef {import('../types').MatchLink} MatchLink */
/** @typedef {import('../types').LinkedResult} LinkedResult */
/** @typedef {import('../types').ClockView} ClockView */
/** @typedef {import('./engine.js').TourLike} TourLike */
/**
 * Un set de reglas tal como se lista: los de la app, los del usuario, o las reglas propias
 * del torneo (id '').
 * @typedef {{ id: string, name: string, settings: Settings, builtin?: boolean }} RulesetLike
 */
/**
 * El formulario de reglas: de dónde parte (`source`) y lo que se lleva escrito.
 * @typedef {{ source: 'own' | 'builtin' | 'set', baseId: string | null, baseName: string, name: string, settings: Settings }} RuleForm
 */

/** @type {TournamentUi | null} */
let ui = null // { goTab, playMatch, linkedMatchId, openShare, leaveWatch }
// Mirando un torneo ajeno (`#watch=…`): { state, status, reason }. Partidos y Tabla pintan
// el torneo que llegó, en solo lectura. null en la app normal.
/** @type {Watching | null} */
let watching = null
/** @type {Tournament | null} */
let draft = null // torneo que se está creando: no existe en el store hasta «Empezar»
/** @type {string | null} */
let openRule = null // la regla que se está editando, una a la vez
/** @type {RuleForm | null} */
let ruleForm = null // { source, baseId, name, settings }: el formulario del modal de reglas (editar un set o crear uno a partir de él)
/** @type {Tournament | null} */
let probe = null // sin torneo abierto, las reglas se miden contra uno vacío con «Default»

/** Lo que la app le pasó en `initTournamentViews`. */
const app = () => need(ui, 'tournament views (initTournamentViews was not called)')
/** Lo que llegó del torneo que se mira; solo se llama mirando. */
const watched = () => need(watching, 'watching state')
// Qué torneos enseña «Mis torneos»: los de hoy por defecto (dueño, 2026-09-15). Sobrevive a
// un refresco pero no a cerrar la pestaña, como la pestaña activa (CONVENCIONES §4).
const PERIOD_KEY = 'padel.historyPeriod'
let historyPeriod = readPeriod()

function readPeriod () {
  try {
    const v = sessionStorage.getItem(PERIOD_KEY)
    return v !== null && engine.HISTORY_PERIODS.includes(v) ? v : 'today'
  } catch {
    return 'today' // sin sessionStorage (modo privado): el de por defecto
  }
}

/** @type {Record<string, [number, number]>} */
const RANGES = { courts: [1, 20], limitValue: [1, 99], gamesPerMatch: [0, 20], matchMinutes: [5, 120], points: [1, 10] }
// Los minutos van de 1 en 1: el valor por defecto (12) no es múltiplo de 5, y de 5 en 5 no
// se podría volver a él.
/** @type {Record<string, number>} */
const STEPS = { matchMinutes: 1 }
/** @type {Record<string, string>} */
const LABELS = { name: 'name', rulesetName: 'rulesetName', partners: 'partners', pairing: 'pairing', courts: 'courts', limit: 'limit', scoring: 'scoring', matchEnd: 'matchEnd' }
const INFOS = new Set(['partners', 'pairing', 'courts', 'limit', 'scoring', 'matchEnd'])
/** @type {Record<string, string>} */
const PARTNER_LABELS = { rotating: 'partnersRotating', fixed: 'partnersFixed' }
/** @type {Record<string, string>} */
const PAIRING_LABELS = { random: 'pairingRandom', ranked: 'pairingRanked' }

// ---------- nombres ----------

/** @param {Pick<Tournament, 'players'>} tour @param {string} pid */
function playerName (tour, pid) {
  const p = tour.players.find(x => x.id === pid)
  if (!p) throw new Error(`unknown player ${pid}`)
  return p.name
}

/** @param {Tournament} tour @param {string[]} ids */
const sideName = (tour, ids) => ids.map(id => playerName(tour, id)).join(' / ')

/** @param {Tournament} tour @param {string} id */
function unitName (tour, id) {
  if (!engine.isFixed(tour)) return playerName(tour, id)
  const team = tour.teams.find(x => x.id === id)
  if (!team) throw new Error(`unknown team ${id}`)
  return sideName(tour, team.players)
}

/** @param {number} ts */
const formatDate = ts => new Intl.DateTimeFormat(getLang(), { day: '2-digit', month: '2-digit' }).format(ts)

/** El torneo que se está editando: el borrador, o el abierto. */
const current = () => draft || repo.active()

// El torneo contra el que se miden las reglas del modal (canchas que caben, duración). Sin
// torneo, uno vacío: las reglas se pueden editar igual, y guardarlas no toca ningún torneo.
function rulesTour () {
  const tour = current()
  if (tour) return tour
  if (!probe) {
    const base = engine.builtinRulesets()[0]
    probe = engine.createTournament({ settings: base.settings, rulesetId: base.id })
  }
  return probe
}

// ---------- piezas comunes ----------

// Mientras el store no está listo, las páginas del torneo solo dicen eso.
/** @param {HTMLElement} page */
function storeGate (page) {
  if (repo.state.status === 'ready') return false
  page.innerHTML = repo.state.status === 'error'
    ? `<div class="notice error"><p>${esc(t('storeFailed', { reason: reason(repo.state.error) }))}</p>
        <button type="button" class="btn" data-action="retry" data-testid="store-retry">${esc(t('retry'))}</button></div>`
    : `<div class="notice">${esc(t('storeLoading'))}</div>`
  return true
}

const emptyState = () => `<div class="empty-state">
  <p>${esc(t('noTournament'))}</p>
  <button type="button" class="btn-primary" data-action="new" data-testid="new-tournament">${esc(t('newTournament'))}</button>
</div>`

/** @param {string | undefined} action */
async function commonAction (action) {
  if (action === 'retry') {
    renderAll()
    await repo.load()
    renderAll()
    return true
  }
  if (action === 'new') { startDraft(); return true }
  if (action === 'go-setup') { app().goTab('setup'); return true }
  if (action === 'see-table') { app().goTab('table'); return true }
  return false
}

// Re-pintar reemplaza los inputs: se devuelve el foco al que lo tenía.
/** @param {HTMLElement} page @param {() => void} paint */
function withFocus (page, paint) {
  const el = document.activeElement
  const key = el instanceof HTMLElement && page.contains(el) ? el.dataset.focusKey : null
  const sel = key && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && typeof el.selectionStart === 'number' ? [el.selectionStart, el.selectionEnd] : null
  paint()
  if (!key) return
  const again = page.querySelector(`[data-focus-key="${CSS.escape(key)}"]`)
  if (!(again instanceof HTMLElement)) return
  again.focus()
  if (sel && again instanceof HTMLInputElement && again.type === 'text') again.setSelectionRange(sel[0], sel[1])
}

// ---------- Partidos ----------

/** @param {Tournament} tour @param {Match} m */
function matchHtml (tour, m) {
  const value = (/** @type {number | null | undefined} */ v) => (Number.isInteger(v) ? String(v) : '')
  const linked = app().linkedMatchId() === m.id
  const w = engine.outcome(m)
  // Con sets, cada lado anota sets y juegos; sin sets, solo juegos (y la fila entera es
  // la etiqueta de su casilla).
  const withSets = tour.settings.scoring.sets.on
  const tag = withSets ? 'div' : 'label'
  /** @param {'a' | 'b'} s @param {string} kind @param {number | null | undefined} v @param {string} label */
  const input = (s, kind, v, label) => `<input class="score" type="number" inputmode="numeric" min="0" max="99"
    data-kind="${kind}" data-testid="${kind === 'sets' ? 'sets' : 'score'}-${s}" value="${value(v)}" aria-label="${esc(label)}">`
  return `<div class="match${linked ? ' linked' : ''}" data-match="${m.id}" data-testid="match">
    <div class="match-head">
      <span class="court">${esc(t('court', { n: m.court }))}</span>
      ${linked ? `<span class="in-board">● ${esc(t('inScoreboard'))}</span>` : ''}
      <button type="button" class="btn-play" data-action="play" data-testid="play-match">${esc(t('play'))}</button>
    </div>
    ${withSets ? `<div class="score-cols" aria-hidden="true"><span>${esc(t('setsShort'))}</span><span>${esc(t('gamesShort'))}</span></div>` : ''}
    ${AB.map(s => `<${tag} class="side${w === s ? ' won' : ''}" data-side="${s}">
      <span class="side-name">${esc(sideName(tour, m[s]))}</span>
      ${withSets ? input(s, 'sets', m.sets?.[s], t('setsOf', { name: sideName(tour, m[s]) })) : ''}
      ${input(s, 'games', m.score?.[s], t('gamesOf', { name: sideName(tour, m[s]) }))}
    </${tag}>`).join('')}
  </div>`
}

/** @type {Array<'a' | 'b'>} */
const AB = ['a', 'b']

// El cronómetro de la ronda en juego. Los botones dependen del estado; el tic cambia
// solo el tiempo mientras el estado no cambie (ver `tick`).
/** @param {Tournament} tour @param {Round} r */
function clockHtml (tour, r) {
  const c = engine.clockOf(tour, r, Date.now())
  /** @param {string} action @param {string} label @param {{ primary?: boolean, disabled?: boolean }} [opts] */
  const btn = (action, label, { primary = false, disabled = false } = {}) =>
    `<button type="button" class="${primary ? 'btn-primary' : 'btn'}" data-action="${action}" data-testid="${action}"${disabled ? ' disabled' : ''}>${esc(t(label))}</button>`
  // Siempre dos botones: el principal cambia con el estado, y lo que no aplica se deshabilita.
  const main = {
    idle: btn('clock-start', 'clockStart', { primary: true }),
    running: btn('clock-pause', 'clockPause'),
    paused: btn('clock-resume', 'clockResume', { primary: true }),
    done: btn('clock-start', 'clockStart', { primary: true, disabled: true })
  }[c.state]
  if (!main) throw new Error(`unknown clock state: ${c.state}`)
  const actions = main + btn('clock-reset', 'clockReset', { disabled: c.state === 'idle' })
  return `<div class="clock ${c.state}" data-clock="${r.id}" data-state="${c.state}" role="timer" aria-label="${esc(t('clockAria'))}" data-testid="round-clock">
    <span class="clock-time" data-testid="clock-time">${esc(clockText(c))}</span>
    <span class="clock-actions">${actions}</span>
  </div>`
}

/** @param {ClockView} c */
const clockText = c => (c.state === 'done' ? t('clockDone') : engine.formatClock(c.remainingMs))

// Solo la última ronda se rehace o se quita, y solo sin resultados: con resultados, los
// botones se ven deshabilitados.
/** @param {Tournament} tour */
const roundActions = tour => {
  const off = engine.canRedoLastRound(tour) ? '' : ' disabled'
  return `<button type="button" class="btn-small" data-action="redo" data-testid="redo-round"${off}>${esc(t('redo'))}</button>
     <button type="button" class="btn-small" data-action="drop" data-testid="drop-round"${off}>${esc(t('dropRound'))}</button>`
}

/** @param {Tournament} tour @param {Round} r @param {number} i */
function roundHtml (tour, r, i) {
  const last = i === tour.rounds.length - 1
  const rest = r.rest.length
    ? `<p class="rest">${esc(t('resting', { names: r.rest.map(id => unitName(tour, id)).join(', ') }))}</p>`
    : ''
  return `<section class="round" data-round="${r.id}" data-testid="round">
    <div class="round-head">
      <h3>${esc(t('round', { n: i + 1 }))}</h3>
      <div class="round-actions" data-round-actions>${last ? roundActions(tour) : ''}</div>
    </div>
    ${last && (tour.settings.matchEnd === 'time' || r.clock) ? clockHtml(tour, r) : ''}
    <div class="round-matches">${r.matches.map(m => matchHtml(tour, m)).join('')}</div>
    ${rest}
  </section>`
}

/** @param {Tournament} tour */
function paintProgress (tour) {
  const st = engine.status(tour)
  const est = engine.estimate(tour)
  const total = Math.max(est ? est.matches : 0, st.scheduled)
  const approx = est && !est.exact && !st.reached
  $('matchesProgress').textContent = t(approx ? 'progressApprox' : 'progress', { scored: st.scored, total })
}

/** @param {Tournament} tour */
function paintNext (tour) {
  const box = $('nextBlock')
  const blocker = engine.nextRoundBlocker(tour)
  // «Armar ronda» siempre está; si no toca otra ronda, deshabilitado y con el porqué.
  const next = `<button type="button" class="btn-primary block" data-action="next" data-testid="next-round"${blocker ? ' disabled' : ''}>${esc(t('nextRound', { n: tour.rounds.length + 1 }))}</button>`
  if (blocker === 'players') {
    box.innerHTML = next + `<div class="notice"><p>${esc(t(engine.isFixed(tour) ? 'needTeams' : 'needPlayers', { n: engine.minUnits(tour) }))}</p>
      <button type="button" class="btn" data-action="go-setup">${esc(t('goSetup'))}</button></div>`
    return
  }
  if (blocker === 'finished') {
    box.innerHTML = (engine.status(tour).finished
      ? `<div class="finished" data-testid="finished"><strong>🏆 ${esc(t('finished'))}</strong>
          <button type="button" class="btn" data-action="see-table">${esc(t('seeTable'))}</button></div>`
      : '') + next
    return
  }
  const last = tour.rounds[tour.rounds.length - 1]
  const pending = tour.settings.pairing === 'ranked' && last && !last.matches.every(engine.hasScore)
  box.innerHTML = `${next}
    ${pending ? `<p class="hint">${esc(t('rankedPending', { n: tour.rounds.length }))}</p>` : ''}`
}

function renderMatches () {
  const page = $('matchesPage')
  if (watching) return renderWatched(page, paintMatches)
  if (storeGate(page)) return
  const tour = repo.active()
  if (!tour) { page.innerHTML = emptyState(); return }
  paintMatches(page, tour)
}

/** @param {HTMLElement} page @param {Tournament} tour */
function paintMatches (page, tour) {
  // Las rondas en orden y «Armar ronda» debajo: cada ronda nueva se suma al final.
  page.innerHTML = `
    ${watching ? watchBanner() : liveBar(tour)}
    <header class="t-head"><h2 class="t-name">${esc(tour.name)}</h2><p class="t-sub" id="matchesProgress"></p></header>
    <div class="rounds">${tour.rounds.map((r, i) => roundHtml(tour, r, i)).join('')}</div>
    <div id="nextBlock"></div>`
  paintProgress(tour)
  paintNext(tour)
}

// ---------- en vivo ----------

// El organizador: compartir el torneo para que otros lo miren. Los dos botones están
// siempre; «Dejar de compartir», deshabilitado mientras no se comparte.
/** @param {Tournament} tour */
function liveBar (tour) {
  const on = live.isSharing(tour)
  const n = live.viewersOf(tour)
  return `<div class="live-bar${on ? ' on' : ''}" data-testid="live-bar">
    <span class="live-state" data-testid="live-state">${esc(on ? t(n === 1 ? 'liveOn_one' : 'liveOn', { n }) : t('liveOff'))}</span>
    <button type="button" class="btn-small" data-action="live-share" data-testid="live-share">${esc(t('liveShare'))}</button>
    <button type="button" class="btn-small" data-action="live-stop" data-testid="live-stop"${on ? '' : ' disabled'}>${esc(t('liveStop'))}</button>
  </div>`
}

/** @param {Tournament} tour */
async function shareLive (tour) {
  let url
  try {
    url = await live.share(tour)
  } catch (e) {
    console.error('[padel] could not share the tournament:', e)
    toast(t('liveFailed', { reason: reason(e) }), 'error')
    return
  }
  // La clave del enlace se guarda con el torneo: así sobrevive a recargar.
  repo.save(tour)
  renderMatches()
  app().openShare(url, tour.name)
}

/** @param {Tournament} tour */
async function stopLive (tour) {
  const yes = await ask({ title: t('liveStopTitle'), text: t('liveStopText'), ok: t('liveStop'), danger: true })
  if (!yes) return
  await live.stop(tour)
  repo.save(tour)
  renderMatches()
}

/** @type {Record<string, string>} */
const WATCH_TEXT = { connecting: 'watchConnecting', live: 'watchLive', denied: 'watchDenied', 'bad-link': 'watchBadLink', error: 'watchFailed', closed: 'watchClosed' }

// Quien mira: en qué está la conexión, y la salida a la app normal.
function watchBanner () {
  const { status, reason, state } = watched()
  const key = status === 'host-offline' ? (state ? 'watchWaiting' : 'watchWaitingEmpty') : WATCH_TEXT[status]
  if (!key) throw new Error(`unknown watch status: ${status}`)
  return `<div class="notice watch-bar ${status}" data-testid="watch-status" data-status="${status}">
    <p>${esc(t(key, { reason: reason || '' }))}</p>
    <button type="button" class="btn-small" data-watch-action="leave" data-testid="watch-leave">${esc(t('watchLeave'))}</button>
  </div>`
}

// El torneo que llegó, con todo lo que se toca deshabilitado: es de otro, y solo se mira.
/**
 * @param {HTMLElement} page
 * @param {(page: HTMLElement, tour: Tournament) => void} paint
 */
function renderWatched (page, paint) {
  const state = watched().state
  if (!state) { page.innerHTML = watchBanner(); return }
  paint(page, state)
  for (const el of findAll(page, 'button:not([data-watch-action]), input')) {
    if (el instanceof HTMLButtonElement || el instanceof HTMLInputElement) el.disabled = true
  }
}

const correctionNoted = new Set() // torneos en los que ya se avisó, en esta sesión

/** @param {string} v */
function parseScore (v) {
  if (v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(99, Math.max(0, Math.trunc(n))) : null
}

// Escribir un resultado NO re-pinta la página (se perdería el foco del teclado en el
// móvil): se toca solo lo que cambia.
/** @param {HTMLInputElement} input */
function onScoreInput (input) {
  const tour = need(repo.active(), 'open tournament')
  const el = up(input, '[data-match]')
  const matchId = attr(el, 'data-match')
  const kind = input.dataset.kind
  const [a, b] = findAll(el, `input.score[data-kind="${kind}"]`, HTMLInputElement).map(x => parseScore(x.value))
  if (kind === 'sets') engine.setSets(tour, matchId, a, b)
  else if (kind === 'games') engine.setScore(tour, matchId, a, b)
  else throw new Error(`unknown score kind: ${kind}`)
  repo.save(tour)
  const m = need(engine.findMatch(tour, matchId), `match ${matchId}`)
  const w = engine.outcome(m)
  // Corregir una ronda que ya tiene otras después: esas no se vuelven a sortear, y se
  // dice una vez para que nadie espere que cambien.
  if (tour.rounds.findIndex(r => r.matches.includes(m)) < tour.rounds.length - 1 && !correctionNoted.has(tour.id)) {
    correctionNoted.add(tour.id)
    toast(t('correctionNote'))
  }
  for (const side of findAll(el, '.side')) side.classList.toggle('won', w === side.dataset.side)
  paintProgress(tour)
  paintNext(tour)
  const latest = $('matchesPage').querySelector('.rounds > .round:last-child [data-round-actions]')
  if (latest) latest.innerHTML = roundActions(tour)
  renderTable()
}

/** @param {Event} e */
async function onMatchesClick (e) {
  if (closest(e, '[data-watch-action]')) return app().leaveWatch()
  const b = closest(e, '[data-action]')
  if (!b || await commonAction(b.dataset.action)) return
  const tour = need(repo.active(), 'open tournament')
  const roundOf = () => attr(up(b, '[data-round]'), 'data-round')
  if (b.dataset.action === 'live-share') return shareLive(tour)
  if (b.dataset.action === 'live-stop') return stopLive(tour)
  switch (b.dataset.action) {
    case 'next': {
      const r = engine.generateRound(tour)
      if (!r) throw new Error(`no round to generate: ${engine.nextRoundBlocker(tour)}`)
      tour.rounds.push(r)
      break
    }
    case 'redo':
      engine.redoLastRound(tour)
      break
    case 'drop':
      engine.removeLastRound(tour)
      break
    case 'clock-start':
      prepareAlarm()
      engine.startClock(tour, roundOf(), Date.now())
      break
    case 'clock-resume':
      prepareAlarm()
      engine.resumeClock(tour, roundOf(), Date.now())
      break
    case 'clock-pause':
      engine.pauseClock(tour, roundOf(), Date.now())
      break
    case 'clock-reset': {
      const id = roundOf()
      if (engine.clockOf(tour, engine.findRound(tour, id), Date.now()).state === 'running') {
        const yes = await ask({ title: t('clockResetTitle'), text: t('clockResetText'), ok: t('clockResetOk'), danger: true })
        if (!yes) return
      }
      engine.resetClock(tour, id)
      break
    }
    case 'play': {
      const matchId = attr(up(b, '[data-match]'), 'data-match')
      const m = need(engine.findMatch(tour, matchId), `match ${matchId}`)
      const index = tour.rounds.findIndex(r => r.matches.includes(m))
      const s = tour.settings
      await app().playMatch({
        tournamentId: tour.id,
        tournamentName: tour.name,
        matchId: m.id,
        roundId: tour.rounds[index].id,
        round: index + 1,
        court: m.court,
        timed: s.matchEnd === 'time',
        target: s.matchEnd === 'games' ? s.gamesPerMatch : 0,
        sets: s.scoring.sets.on,
        left: sideName(tour, m.a),
        right: sideName(tour, m.b)
      })
      return
    }
    default:
      throw new Error(`unknown action: ${b.dataset.action}`)
  }
  repo.save(tour)
  renderAll()
  // La ronda nueva queda al final: se baja hasta ella.
  if (b.dataset.action === 'next') {
    find($('matchesPage'), '.rounds > .round:last-child').scrollIntoView({ block: 'start', behavior: 'smooth' })
  }
}

// ---------- Tabla ----------

/** @param {number} n */
const signed = n => (n > 0 ? '+' + n : n < 0 ? '−' + Math.abs(n) : '0')

function renderTable () {
  const page = $('tablePage')
  if (watching) return renderWatched(page, paintTable)
  if (storeGate(page)) return
  const tour = repo.active()
  if (!tour) { page.innerHTML = emptyState(); return }
  paintTable(page, tour)
}

/** @param {HTMLElement} page @param {Tournament} tour */
function paintTable (page, tour) {
  const rows = engine.standings(tour)
  const finished = engine.status(tour).finished
  const sets = tour.settings.scoring.sets.on
  const rank = (/** @type {number} */ i) => (finished && i < 3 ? ['🥇', '🥈', '🥉'][i] : String(i + 1))
  /** @param {string} label @param {string} title */
  const head = (label, title) => `<th scope="col"><abbr title="${esc(t(title))}">${esc(t(label))}</abbr></th>`
  page.innerHTML = `${watching ? watchBanner() : ''}
    <header class="t-head"><h2 class="t-name">${esc(tour.name)}</h2>
      <p class="t-sub" data-testid="scoring-summary">${esc(t('scoring'))}: ${esc(scoringSummary(tour.settings))}</p></header>
    <div class="table-wrap"><table class="standings" data-testid="standings">
      <thead><tr>
        <th scope="col">#</th>
        <th scope="col" class="col-name">${esc(t(engine.isFixed(tour) ? 'colTeam' : 'colPlayer'))}</th>
        ${head('colPlayed', 'colPlayedTitle')}${head('colWon', 'colWonTitle')}${sets ? head('colSetDiff', 'colSetDiffTitle') : ''}${head('colDiff', 'colDiffTitle')}${head('colPoints', 'colPointsTitle')}
      </tr></thead>
      <tbody>${rows.map((r, i) => `<tr class="${r.active ? '' : 'retired'}" data-unit="${r.id}">
        <td class="rank">${rank(i)}</td>
        <td class="col-name">${esc(unitName(tour, r.id))}${r.active ? '' : ` <span class="tag">${esc(t('retired'))}</span>`}</td>
        <td>${r.played}</td><td>${r.won}</td>${sets ? `<td>${signed(r.setsFor - r.setsAgainst)}</td>` : ''}<td>${signed(r.gamesFor - r.gamesAgainst)}</td>
        <td class="pts">${r.points}</td>
      </tr>`).join('')}</tbody>
    </table></div>`
}

// «1 por juego · 3 por partido ganado»: lo encendido, con sus puntos.
/** @param {Settings} s */
const scoringSummary = s => engine.SCORE_KINDS
  .filter(k => s.scoring[k].on)
  .map(k => t('pointsPer_' + k, { n: s.scoring[k].points }))
  .join(' · ')

/** @param {Event} e */
async function onTableClick (e) {
  if (closest(e, '[data-watch-action]')) return app().leaveWatch()
  const b = closest(e, '[data-action]')
  if (b && !(await commonAction(b.dataset.action))) throw new Error(`unknown action: ${b.dataset.action}`)
}

// ---------- Torneo (configuración) ----------

// Una regla del torneo se LEE como texto, con «Editar» al lado; al pulsarlo aparecen sus
// opciones y su explicación. `editor` es una función: solo se pinta la que está abierta.
// `warn`: la regla se puede guardar así, pero no se va a cumplir tal cual; va en rojo y
// `note` dice qué pasará.
/**
 * @param {string} key
 * @param {string} text
 * @param {() => string} editor
 * @param {{ editable?: boolean, note?: string, warn?: boolean }} [opts]
 */
function rule (key, text, editor, { editable = true, note = '', warn = false } = {}) {
  const open = editable && openRule === key
  const label = t(LABELS[key])
  return `<div class="rule${open ? ' open' : ''}${warn ? ' warn' : ''}" data-rule="${key}" data-testid="rule-${key}">
    <div class="rule-line">
      <div class="rule-main">
        <span class="label">${esc(label)}</span>
        <p class="rule-text" data-testid="rule-${key}-text">${esc(text)}</p>
        ${note ? `<p class="hint" data-testid="rule-${key}-note">${esc(note)}</p>` : ''}
      </div>
      <button type="button" class="btn-small rule-edit" data-edit="${key}" aria-expanded="${open}"
        aria-label="${esc(t(open ? 'ruleDoneAria' : 'ruleEditAria', { rule: label }))}" data-testid="edit-${key}"${editable ? '' : ' disabled'}>${esc(t(open ? 'ruleDone' : 'ruleEdit'))}</button>
    </div>
    ${open ? `<div class="rule-editor">${INFOS.has(key) ? `<p class="info-text">${esc(t('info_' + key))}</p>` : ''}${editor()}</div>` : ''}
  </div>`
}

/**
 * @param {string} name
 * @param {Array<[string, string]>} options [valor, clave del texto]
 * @param {string} value
 * @param {boolean} [disabled]
 */
const seg = (name, options, value, disabled = false) => `<div class="seg" role="group">${options.map(([v, label]) =>
  `<button type="button" class="seg-btn${v === value ? ' on' : ''}" data-seg="${name}" data-value="${v}"
    aria-pressed="${v === value}"${disabled ? ' disabled' : ''} data-testid="${name}-${v}">${esc(t(label))}</button>`).join('')}</div>`

// `disabled`: el contador se ve pero no se toca (su valor no aplica ahora).
/**
 * @param {string} name
 * @param {number} value
 * @param {string} shown
 * @param {[number, number]} [range]
 * @param {number} [step]
 * @param {boolean} [disabled]
 */
function stepper (name, value, shown, [min, max] = RANGES[name], step = STEPS[name] || 1, disabled = false) {
  return `<div class="stepper${disabled ? ' off' : ''}">
    <button type="button" class="step" data-step="${name}" data-delta="${-step}"${disabled || value <= min ? ' disabled' : ''} aria-label="−${step}" data-testid="${name}-minus">−</button>
    <output data-testid="${name}-value">${esc(shown)}</output>
    <button type="button" class="step" data-step="${name}" data-delta="${step}"${disabled || value >= max ? ' disabled' : ''} aria-label="+${step}" data-testid="${name}-plus">+</button>
  </div>`
}

// Lo que suma en la tabla: interruptores que se combinan, cada uno con sus puntos. La
// última encendida no se puede apagar (queda deshabilitada).
/** @param {Settings} s */
function scoringBody (s) {
  const on = engine.SCORE_KINDS.filter(k => s.scoring[k].on)
  return `<div class="scoring">${engine.SCORE_KINDS.map(k => {
    const x = s.scoring[k]
    const last = x.on && on.length === 1
    return `<div class="scoring-row">
      <button type="button" class="seg-btn toggle${x.on ? ' on' : ''}" data-toggle-scoring="${k}" aria-pressed="${x.on}"${last ? ' disabled' : ''} data-testid="scoring-${k}">${esc(t('scoring_' + k))}</button>
      <span class="scoring-amount">${stepper('points-' + k, x.points, String(x.points), RANGES.points, undefined, !x.on)}<span class="unit">${esc(t('unit_points'))}</span></span>
    </div>`
  }).join('')}</div>`
}

// Los dos valores a la vista; el del modo que no está elegido, deshabilitado.
/** @param {Settings} s */
function matchEndBody (s) {
  const time = s.matchEnd === 'time'
  return seg('matchEnd', [['time', 'matchEndTime'], ['games', 'matchEndGames']], s.matchEnd) +
    `<div class="row">${stepper('matchMinutes', s.matchMinutes, String(s.matchMinutes), undefined, undefined, !time)}<span class="unit">${esc(t('unit_minutes'))}</span></div>` +
    `<div class="row">${stepper('gamesPerMatch', s.gamesPerMatch, s.gamesPerMatch ? String(s.gamesPerMatch) : t('free'), undefined, undefined, time)}<span class="unit">${esc(tn('unit_games', s.gamesPerMatch))}</span></div>`
}

/** @param {Settings} s */
function matchEndSummary (s) {
  if (s.matchEnd === 'time') return t('matchEndSummaryTime', { n: s.matchMinutes })
  if (s.matchEnd === 'games') return s.gamesPerMatch ? tn('matchEndSummaryGames', s.gamesPerMatch) : t('matchEndSummaryFree')
  throw new Error(`unknown match end: ${s.matchEnd}`)
}

// Más canchas de las que llenan los jugadores se pueden poner (son las del club), pero
// se juega en las que caben: se marca en rojo y se dice. '' si no sobran. Con menos de
// una cancha llena no se avisa aquí: ya lo dice «Empezar».
/** @param {TourLike} tour @param {Settings} s */
function courtsOver (tour, s) {
  if (s.courtsMode === 'auto') return '' // en «Auto» salen justo las que caben
  const probe = { ...tour, settings: s }
  const max = engine.maxCourts(probe)
  if (max < 1 || s.courts <= max) return ''
  return tn(engine.isFixed(probe) ? 'courtsOverTeams' : 'courtsOverPlayers', max, { units: engine.activeUnits(probe).length, n: max })
}

// Las canchas en una frase: «Auto · jugadores/4 · 2 canchas», o «3 canchas» si son fijas.
/** @param {TourLike} tour @param {Settings} s */
function courtsSummary (tour, s) {
  if (s.courtsMode !== 'auto') return tn('courtsCount', s.courts)
  const probe = { ...tour, settings: s }
  const max = engine.maxCourts(probe)
  const base = t(engine.isFixed(probe) ? 'courtsAutoTeams' : 'courtsAutoPlayers')
  return max >= 1 ? `${base} · ${tn('courtsCount', max)}` : base
}

// «Auto» o «Fijo». En «Auto» el contador se ve deshabilitado con las canchas que salen.
/** @param {TourLike} tour @param {Settings} s */
function courtsEditor (tour, s) {
  const auto = s.courtsMode === 'auto'
  const max = engine.maxCourts({ ...tour, settings: s })
  const value = auto ? max : s.courts
  return seg('courtsMode', [['auto', 'courtsModeAuto'], ['fixed', 'courtsModeFixed']], s.courtsMode) +
    `<div class="row">${stepper('courts', value, auto && max < 1 ? '—' : String(value), undefined, undefined, auto)}<span class="unit">${esc(tn('unit_courts', value))}</span></div>`
}

// «≈ 7 partidos · 4 rondas · 80 min» con estas reglas y los jugadores de este torneo.
/** @param {TourLike} tour @param {Settings} s */
function estimateText (tour, s) {
  const est = engine.estimate({ ...tour, settings: s })
  if (!est) return ''
  return t(est.exact ? 'estimateExact' : 'estimate', est) + (s.matchEnd === 'time' ? ' · ' + t('estimateMinutes', { n: est.rounds * s.matchMinutes }) : '')
}

// «Juegan con todos» / «Todos contra todos» no lleva número: sale de los jugadores del torneo, así
// que el contador se ve deshabilitado con los partidos que le tocan a cada uno.
/** @param {TourLike} tour @param {Settings} s @param {string} estimateText */
function limitEditor (tour, s, estimateText) {
  const everyone = s.limitType === 'everyone'
  const each = everyone ? engine.everyoneMatchesEach({ ...tour, settings: s }) : null
  const value = everyone ? (each ?? 0) : s.limitValue
  return seg('limitType', [['perPlayer', 'limitPerPlayer'], ['rounds', 'limitRounds'], ['matches', 'limitMatches'], ['everyone', 'limitEveryone_' + s.partners]], s.limitType) +
    `<div class="row">${stepper('limitValue', value, everyone && each == null ? '—' : String(value), undefined, undefined, everyone)}<span class="unit">${esc(tn(everyone ? 'unit_perPlayer' : 'unit_' + s.limitType, value))}</span></div>` +
    `<p class="hint" data-testid="estimate">${esc(estimateText)}</p>`
}

// La duración en una frase: «3 partidos cada uno», «Juegan con todos · 7 partidos cada uno».
/** @param {TourLike} tour @param {Settings} s */
function limitSummary (tour, s) {
  if (s.limitType !== 'everyone') return `${s.limitValue} ${tn('unit_' + s.limitType, s.limitValue)}`
  const name = t('limitEveryone_' + s.partners)
  const each = engine.everyoneMatchesEach({ ...tour, settings: s })
  return each == null ? name : `${name} · ${each} ${tn('unit_perPlayer', each)}`
}

/** @param {Tournament} tour @param {string} pid */
const nameInput = (tour, pid) => `<input class="input roster-name" data-rename="${pid}" data-focus-key="rename-${pid}"
  maxlength="24" autocomplete="off" value="${esc(playerName(tour, pid))}" aria-label="${esc(t('playerPlaceholder'))}">`

/** @param {Player | Team} u @param {string} kind */
const unitButton = (u, kind) => u.active
  ? `<button type="button" class="icon-btn" data-action="remove-${kind}" aria-label="${esc(t('remove'))}" data-testid="remove-${kind}">✕</button>`
  : `<span class="tag">${esc(t('retired'))}</span>
     <button type="button" class="btn-small" data-action="restore" data-testid="restore">${esc(t('restore'))}</button>`

/** @param {Tournament} tour */
function rosterHtml (tour) {
  /** @param {string} name @param {string} key */
  const addInput = (name, key) => `<input class="input" name="${name}" data-focus-key="${key}" placeholder="${esc(t('playerPlaceholder'))}"
    maxlength="24" autocomplete="off" enterkeyhint="next" data-testid="${key}">`
  if (engine.isFixed(tour)) {
    return `<div class="field field-roster">
      <div class="field-head"><span class="label">${esc(t('teams', { n: tour.teams.filter(x => x.active).length }))}</span></div>
      <ul class="roster roster-teams">${tour.teams.map(team => `<li class="roster-row team${team.active ? '' : ' retired'}" data-team="${team.id}">
        ${team.players.map(pid => nameInput(tour, pid)).join('<span class="sep">/</span>')}
        ${unitButton(team, 'team')}
      </li>`).join('')}</ul>
      <form class="roster-add" data-form="team">
        ${addInput('a', 'add-team-a')}<span class="sep">/</span>${addInput('b', 'add-team-b')}
        <button type="submit" class="btn" data-testid="add-team">${esc(t('add'))}</button>
      </form>
    </div>`
  }
  return `<div class="field field-roster">
    <div class="field-head"><span class="label">${esc(t('players', { n: tour.players.filter(p => p.active).length }))}</span></div>
    <ul class="roster roster-players">${tour.players.map(p => `<li class="roster-row${p.active ? '' : ' retired'}" data-player="${p.id}">
      ${nameInput(tour, p.id)}${unitButton(p, 'player')}
    </li>`).join('')}</ul>
    <form class="roster-add" data-form="player">
      ${addInput('name', 'add-player')}
      <button type="submit" class="btn" data-testid="add-player">${esc(t('add'))}</button>
    </form>
  </div>`
}

// ---------- sets de reglas ----------

// Los de la app primero y después los del usuario, en el orden en que se crearon.
// Una sola regla de fábrica, «Default» (dueño, 2026-09-15), y después los sets del usuario
// en el orden en que se crearon.
/** @returns {RulesetLike[]} */
const rulesets = () => [...engine.builtinRulesets(), ...repo.state.rulesets.slice().sort((a, b) => a.createdAt - b.createdAt)]

// Lo que activa un set, en fichas cortas. La de canchas va en rojo si con los jugadores
// de este torneo sobran canchas.
/** @param {TourLike} tour @param {Settings} s */
function rulesChips (tour, s) {
  const over = Boolean(courtsOver(tour, s))
  /** @type {Array<[string, boolean?]>} */
  const chips = [
    [t('partnersSummary_' + s.partners)],
    [t('pairingSummary_' + s.pairing)],
    [courtsSummary(tour, s), over],
    [limitSummary(tour, s)],
    [scoringSummary(s)],
    [matchEndSummary(s)]
  ]
  return chips.map(([text, warn]) => `<span${warn ? ' class="warn-text"' : ''}>${esc(text)}</span>`).join('')
}

/** @param {TourLike} tour @param {RulesetLike} set @param {boolean} selected */
function rulesetOption (tour, set, selected) {
  const blocked = !selected && !engine.canApplyRules(tour, set.settings)
  const name = set.name
  return `<div class="ruleset-row">
    <button type="button" role="radio" class="ruleset${selected ? ' on' : ''}" aria-checked="${selected}"
      data-ruleset="${esc(set.id)}"${blocked ? ' disabled' : ''} data-testid="ruleset">
      <span class="ruleset-name">${esc(name)}</span>
      <span class="ruleset-rules">${rulesChips(tour, set.settings)}</span>
      ${blocked ? `<span class="hint">${esc(t('rulesetBlocked'))}</span>` : ''}
    </button>
    <button type="button" class="icon-btn" data-action="edit-ruleset" data-ruleset-id="${esc(set.id)}"
      aria-label="${esc(t('rulesetEditAria', { name }))}" data-testid="edit-ruleset">✎</button>
  </div>`
}

// Elegir uno solo. Un torneo cuyo set ya no existe (se borró, o es de antes de los sets)
// conserva sus reglas: aparecen como una opción más, la elegida.
/** @param {Tournament} tour */
function rulesChoiceHtml (tour) {
  const sets = rulesets()
  const own = sets.some(x => x.id === tour.rulesetId)
    ? ''
    : rulesetOption(tour, { id: '', name: t('rulesetOwn'), settings: tour.settings }, true)
  const over = courtsOver(tour, tour.settings)
  const est = estimateText(tour, tour.settings)
  return `<section class="field rules-choice" data-testid="rules-choice">
    <div class="field-head"><span class="label" id="rulesChoiceLabel">${esc(t('rulesH'))}</span></div>
    <div class="rulesets" role="radiogroup" aria-labelledby="rulesChoiceLabel">
      ${own}${sets.map(set => rulesetOption(tour, set, set.id === tour.rulesetId)).join('')}
    </div>
    ${est ? `<p class="hint" data-testid="estimate">${esc(est)}</p>` : ''}
    ${over ? `<p class="hint warn-text" data-testid="courts-warning">${esc(over)}</p>` : ''}
  </section>`
}

// El formulario parte de las reglas elegidas, y `source` dice de dónde salen:
//   'set'     un set del usuario: «Guardar» lo edita; lleva su nombre.
//   'own'     las reglas propias del torneo (su set se borró): «Guardar» las cambia en el
//             torneo.
//   'builtin' «Default», la de fábrica: no se edita ni se borra; se guarda como nueva.
// Borrar no es cosa del formulario: cada set guardado lleva su ✕ en la lista.
// «Guardar como nueva» sirve siempre. El nombre es el de las reglas elegidas, tal cual: lo
// que se está haciendo es editarlas. Solo al guardarlas como nueva, si el nombre no se
// cambió, se le añade «(copia)» (ver `saveRuleset`).
/**
 * @param {RulesetLike | null | undefined} set
 * @param {Settings} settings
 * @returns {RuleForm}
 */
function formFrom (set, settings) {
  /** @type {RuleForm['source']} */
  const source = !set ? 'own' : set.builtin ? 'builtin' : 'set'
  const name = set ? set.name : t('rulesetOwn')
  return {
    source,
    baseId: set ? set.id : null,
    baseName: name,
    name,
    settings: structuredClone(settings)
  }
}

// «Nombre (copia)», o «Nombre (copia 2)», «(copia 3)»… si esa ya existe.
/** @param {string} base */
function copyName (base) {
  const taken = (/** @type {string} */ n) => rulesets().some(x => x.name.toLowerCase() === n.toLowerCase())
  let name = t('rulesetCopyName', { name: base })
  for (let n = 2; taken(name); n++) name = t('rulesetCopyNameN', { name: base, n })
  return name
}

/** @param {Pick<Tournament, 'rulesetId' | 'settings'>} tour */
function formFor (tour) {
  if (!ruleForm) ruleForm = formFrom(rulesets().find(x => x.id === tour.rulesetId), tour.settings)
  return ruleForm
}

// Los OTROS torneos que usan el set del formulario. Guardarlo encima los dejaría apuntando a
// unas reglas que no son las que jugaron: con alguno, solo se guarda como nuevo.
/** @param {RuleForm} f */
const usedByOthers = f => (f.source === 'set'
  ? repo.state.list.filter(x => x.rulesetId === f.baseId && x !== current()).length
  : 0)

/** @param {Tournament} tour */
function rulesFormHtml (tour) {
  const f = formFor(tour)
  const s = f.settings
  const est = estimateText(tour, s)
  const over = courtsOver(tour, s)
  const builtin = f.source === 'builtin'
  const others = usedByOthers(f)
  // Reglas que chocan: se pueden elegir, pero se marcan en rojo con el porqué y no se guarda.
  const conflicts = engine.settingsConflicts(s)
  /** @param {string} key @returns {{ note?: string, warn?: boolean }} */
  const clash = key => (conflicts.includes(key)
    ? { note: t('conflictRankedEveryone', { limit: t('limitEveryone_' + s.partners) }), warn: true }
    : {})
  return `<section class="rules-form" data-testid="rules-form">
    ${rule('rulesetName', f.name, () => `<input id="rulesetName" class="input" data-field="rulesetName" data-focus-key="rulesetName"
        maxlength="40" autocomplete="off" value="${esc(f.name)}" aria-label="${esc(t('rulesetName'))}" data-testid="ruleset-name">`)}
    ${rule('partners', t(PARTNER_LABELS[s.partners]), () => seg('partners', [['rotating', 'partnersRotating'], ['fixed', 'partnersFixed']], s.partners))}
    ${rule('pairing', t(PAIRING_LABELS[s.pairing]), () => seg('pairing', [['random', 'pairingRandom'], ['ranked', 'pairingRanked']], s.pairing), clash('pairing'))}
    ${rule('courts', courtsSummary(tour, s), () => courtsEditor(tour, s), { note: over, warn: Boolean(over) })}
    ${rule('limit', `${limitSummary(tour, s)}${est ? ' · ' + est : ''}`, () => limitEditor(tour, s, est), clash('limit'))}
    ${rule('scoring', scoringSummary(s), () => scoringBody(s))}
    ${rule('matchEnd', matchEndSummary(s), () => matchEndBody(s))}
    ${conflicts.length ? `<p class="hint warn-text" data-testid="rules-conflict">${esc(t('rulesConflictSave'))}</p>` : ''}
    ${builtin ? `<p class="hint" data-testid="builtin-note">${esc(t('rulesetBuiltinNote'))}</p>` : ''}
    ${others ? `<p class="hint" data-testid="used-by-past">${esc(tn('rulesetUsedByPast', others))}</p>` : ''}
    <div class="actions">
      <button type="button" class="${others ? 'btn' : 'btn-primary'}" data-action="update-ruleset" data-testid="update-ruleset"${builtin || others || conflicts.length ? ' disabled' : ''}>${esc(t('rulesetUpdate'))}</button>
      <button type="button" class="${others ? 'btn-primary' : 'btn'}" data-action="save-ruleset" data-testid="save-ruleset"${conflicts.length ? ' disabled' : ''}>${esc(t('rulesetSaveNew'))}</button>
    </div>
  </section>`
}

/** @param {Tournament} tour */
function formHtml (tour) {
  const isDraft = tour === draft
  const blocker = engine.nextRoundBlocker(tour)
  return `
    <header class="t-head"><h2>${esc(t(isDraft ? 'newTournamentH' : 'tournamentH'))}</h2></header>
    <div class="setup-form">
    <div class="setup-col">
    ${rule('name', tour.name, () => `<input id="tourName" class="input" data-field="name" data-focus-key="name" maxlength="40"
        autocomplete="off" value="${esc(tour.name)}" aria-label="${esc(t('name'))}" data-testid="tournament-name">`)}
    ${rosterHtml(tour)}
    </div>
    <div class="setup-col">
    ${rulesChoiceHtml(tour)}
    ${isDraft
      ? `<div class="actions">
          <button type="button" class="btn-primary" data-action="start" data-testid="start-tournament"${blocker ? ' disabled' : ''}>${esc(t('start'))}</button>
          <button type="button" class="btn" data-action="cancel-draft" data-testid="cancel-draft">${esc(t('cancel'))}</button>
        </div>
        ${blocker === 'players' ? `<p class="hint">${esc(t(engine.isFixed(tour) ? 'needTeams' : 'needPlayers', { n: engine.minUnits(tour) }))}</p>` : ''}`
      : `<div class="actions">
          <button type="button" class="btn" data-action="new" data-testid="new-tournament">${esc(t('newTournament'))}</button>
          <button type="button" class="btn danger" data-action="delete" data-testid="delete-tournament">${esc(t('deleteTournament'))}</button>
        </div>`}
    </div>
    </div>`
}

function historyHtml () {
  if (!repo.state.list.length) return ''
  const since = engine.periodStart(historyPeriod)
  // El más nuevo primero, por cuándo se creó: jugar un partido viejo no lo sube (dueño, 2026-09-15).
  const list = repo.state.list.filter(x => x.createdAt >= since).sort((x, y) => y.createdAt - x.createdAt)
  const options = engine.HISTORY_PERIODS.map(p => `<option value="${p}"${p === historyPeriod ? ' selected' : ''}>${esc(t('period_' + p))}</option>`).join('')
  return `<section class="history">
    <div class="history-head">
      <h3>${esc(t('myTournaments'))}</h3>
      <select class="input history-period" data-history-period data-focus-key="historyPeriod" aria-label="${esc(t('periodAria'))}" data-testid="history-period">${options}</select>
    </div>
    ${list.length ? `<ul>${list.map(tour => {
    const st = engine.status(tour)
    const size = engine.isFixed(tour)
      ? t('teamsCount', { n: tour.teams.filter(x => x.active).length })
      : t('playersCount', { n: tour.players.filter(p => p.active).length })
    const phase = st.finished ? t('stateFinished') : tour.rounds.length ? t('stateRound', { n: tour.rounds.length }) : t('stateNotStarted')
    const isCurrent = tour.id === repo.state.activeId
    return `<li class="history-row${isCurrent ? ' current' : ''}" data-tournament="${tour.id}">
      <button type="button" class="history-open" data-action="open"${isCurrent ? ' aria-current="true"' : ''} data-testid="open-tournament">
        <span class="h-name">${esc(tour.name)}</span>
        <span class="h-meta">${esc(formatDate(tour.createdAt))} · ${esc(size)} · ${esc(phase)}</span>
      </button>
      <button type="button" class="icon-btn" data-action="delete-other" aria-label="${esc(t('deleteTournament'))}">✕</button>
    </li>`
  }).join('')}</ul>` : `<p class="hint" data-testid="history-empty">${esc(t('periodEmpty'))}</p>`}
  </section>`
}

function renderSetup () {
  const page = $('setupPage')
  if (watching) { page.innerHTML = watchBanner(); return }
  if (storeGate(page)) return
  const tour = current()
  // «Mis torneos» arriba de todo (dueño, 2026-09-15). Las reglas se editan en su modal.
  withFocus(page, () => { page.innerHTML = historyHtml() + (tour ? formHtml(tour) : emptyState()) })
}

const rulesOpen = () => $('modalRules').classList.contains('open')
// Donde está el formulario ahora: el modal si está abierto, si no la pestaña Reglas.
const formHost = () => $(rulesOpen() ? 'rulesPage' : 'rulesTabPage')

// ¿El formulario está sobre este set? ('' son las reglas propias del torneo.)
/** @param {string} id */
function editing (id) {
  const f = formFor(rulesTour())
  return id ? f.baseId === id : f.source === 'own'
}

// Los sets guardados, para elegir cuál se edita (no cuál usa el torneo: eso es Torneo), y
// el ✕ para borrar los del usuario.
/** @param {Tournament} tour */
function rulesListHtml (tour) {
  const sets = rulesets()
  /** @type {RulesetLike[]} */
  const withOwn = current() && !sets.some(x => x.id === tour.rulesetId)
    ? [{ id: '', name: t('rulesetOwn'), settings: tour.settings }, ...sets]
    : sets
  return `<div class="rulesets" data-testid="rules-list">${withOwn.map(set => {
    const on = editing(set.id)
    return `<div class="ruleset-row">
      <button type="button" class="ruleset${on ? ' on' : ''}" aria-pressed="${on}" data-pick-set="${esc(set.id)}" data-testid="rules-item">
        <span class="ruleset-name">${esc(set.name)}</span>
        <span class="ruleset-rules">${rulesChips(tour, set.settings)}</span>
      </button>
      <button type="button" class="icon-btn" data-action="delete-ruleset" data-ruleset-id="${esc(set.id)}"
        aria-label="${esc(t('rulesetDelete', { name: set.name }))}" data-testid="delete-ruleset"${set.builtin || !set.id ? ' disabled' : ''}>✕</button>
    </div>`
  }).join('')}</div>`
}

function renderRulesTab () {
  const page = $('rulesTabPage')
  if (watching) { page.innerHTML = watchBanner(); return }
  if (storeGate(page)) return
  const tour = rulesTour()
  withFocus(page, () => {
    page.innerHTML = `<header class="t-head"><h2>${esc(t('rulesH'))}</h2></header>
      <div class="setup-form">
        <div class="setup-col">${rulesListHtml(tour)}</div>
        <div class="setup-col">${rulesOpen() ? '' : rulesFormHtml(tour)}</div>
      </div>`
  })
}

function renderRules () {
  renderRulesTab()
  if (!rulesOpen()) return
  const page = $('rulesPage')
  if (storeGate(page)) return
  withFocus(page, () => { page.innerHTML = rulesFormHtml(rulesTour()) })
}

function closeRules () {
  $('modalRules').classList.remove('open')
}

// El borrador solo re-pinta su página (y el modal de reglas); un torneo abierto se guarda y
// re-pinta todo.
/** @param {Tournament} tour */
function commit (tour) {
  if (tour === draft) {
    renderSetup()
    renderRules()
    return
  }
  repo.save(tour)
  renderAll()
}

// Con «Mis torneos» encima, el torneo nuevo o el elegido puede quedar fuera de la vista.
const scrollToTournament = () => find($('setupPage'), '.t-head').scrollIntoView({ block: 'start', behavior: 'smooth' })

function startDraft () {
  // Arranca con «Default», la regla de fábrica.
  const base = engine.builtinRulesets()[0]
  draft = engine.createTournament({ name: t('defaultTournamentName', { date: formatDate(Date.now()) }), settings: base.settings, rulesetId: base.id })
  openRule = null
  ruleForm = null
  app().goTab('setup')
  scrollToTournament()
}

// Pone unas reglas en el torneo. Si cambian el tipo de parejas y ya hay rondas, se
// pregunta (se vuelven a sortear). false si no se aplicaron.
/**
 * @param {Tournament} tour
 * @param {Settings} settings
 * @param {string | null} rulesetId
 */
async function useRules (tour, settings, rulesetId) {
  if (!engine.canApplyRules(tour, settings)) return false
  if (settings.partners !== tour.settings.partners && tour.rounds.length) {
    const yes = await ask({ title: t('partnersChangeTitle'), text: t('partnersChangeText'), ok: t('change') })
    if (!yes) return false
  }
  engine.applyRules(tour, settings)
  tour.rulesetId = rulesetId
  return true
}

// Elegir un set: sus reglas se copian al torneo. Editarlo es el ✎ de su fila (el modal).
/** @param {Tournament} tour @param {string | undefined} id */
async function selectRuleset (tour, id) {
  const set = id ? rulesets().find(x => x.id === id) : null
  if (id && !set) throw new Error(`unknown ruleset ${id}`)
  if (set && set.id !== tour.rulesetId) await useRules(tour, set.settings, set.id)
  commit(tour)
}

// El nombre hace falta y no se repite: en la lista, dos opciones iguales no se distinguen.
/** @param {string} name @param {string | null} exceptId */
function nameProblem (name, exceptId) {
  if (!name) return 'rulesetNeedsName'
  const taken = rulesets().some(x => x.id !== exceptId && x.name.toLowerCase() === name.toLowerCase())
  return taken ? 'rulesetNameTaken' : null
}

/** @param {string} key */
function showNameProblem (key) {
  openRule = 'rulesetName'
  renderRules()
  $('rulesetName').focus()
  toast(t(key), 'error')
}

/** @param {UserRuleset} set */
async function storeRuleset (set) {
  try {
    await repo.saveRuleset(set)
    return true
  } catch (e) {
    console.error('[padel] could not save the rules:', e)
    toast(t('saveFailed', { reason: reason(e) }), 'error')
    return false
  }
}

// Guardar como set nuevo, y elegirlo para el torneo abierto si se puede. Sin torneo, solo
// se guarda.
async function saveRuleset () {
  const tour = current()
  const f = need(ruleForm, 'rules form')
  // Se clona ahora: si el nombre sigue siendo el de las reglas de las que partió, la nueva
  // lleva «(copia)» para no confundirse con ellas.
  const typed = f.name.trim()
  const name = typed === f.baseName ? copyName(f.baseName) : typed
  const problem = nameProblem(name, null)
  if (problem) return showNameProblem(problem)
  const set = { id: crypto.randomUUID(), name, createdAt: Date.now(), settings: structuredClone(f.settings) }
  if (!(await storeRuleset(set))) return
  ruleForm = formFrom(set, set.settings)
  openRule = null
  closeRules()
  if (!tour) {
    renderAll()
    return toast(t('rulesetSavedOnly', { name }))
  }
  const chosen = await useRules(tour, set.settings, set.id)
  commit(tour)
  toast(t(chosen ? 'rulesetSavedChosen' : 'rulesetSaved', { name }))
}

// Guardar los cambios en las reglas de las que partió el formulario. Si es un set y este
// torneo lo usa, sus reglas cambian con él; los demás torneos conservan su copia. Si son
// las reglas propias del torneo, cambian solo en el torneo. Un set que usan otros torneos
// no se guarda encima: el botón está deshabilitado y queda «Guardar nueva».
async function updateRuleset () {
  const tour = current()
  const f = need(ruleForm, 'rules form')
  if (f.source === 'builtin') throw new Error('the built-in rules cannot be changed')
  if (usedByOthers(f)) throw new Error(`ruleset ${f.baseId} is used by other tournaments`)
  if (f.source === 'own') {
    // Las reglas propias solo se ofrecen con un torneo abierto.
    const own = need(tour, 'tournament with its own rules')
    if (!engine.canApplyRules(own, f.settings)) return toast(t('rulesetBlocked'), 'error')
    if (!(await useRules(own, f.settings, own.rulesetId))) return
    openRule = null
    closeRules()
    commit(own)
    return toast(t('rulesetOwnUpdated'))
  }
  const set = repo.state.rulesets.find(x => x.id === f.baseId)
  if (!set) throw new Error(`unknown ruleset ${f.baseId}`)
  const name = f.name.trim()
  const problem = nameProblem(name, set.id)
  if (problem) return showNameProblem(problem)
  const next = { ...set, name, settings: structuredClone(f.settings) }
  const inUse = tour?.rulesetId === set.id
  if (tour && inUse && !engine.canApplyRules(tour, next.settings)) return toast(t('rulesetBlocked'), 'error')
  if (!(await storeRuleset(next))) return
  if (tour && inUse) await useRules(tour, next.settings, next.id)
  openRule = null
  closeRules()
  if (tour) commit(tour)
  else renderAll()
  toast(t('rulesetUpdated', { name }))
}

/** @param {string} id */
async function deleteRuleset (id) {
  const set = repo.state.rulesets.find(x => x.id === id)
  if (!set) throw new Error(`unknown ruleset ${id}`)
  const yes = await ask({ title: t('rulesetDeleteTitle'), text: t('rulesetDeleteText', { name: set.name }), ok: t('delete'), danger: true })
  if (!yes) return
  try {
    await repo.removeRuleset(id)
  } catch (e) {
    console.error('[padel] could not delete the rules:', e)
    toast(t('saveFailed', { reason: reason(e) }), 'error')
    return
  }
  // Si el formulario estaba sobre ese set, vuelve a partir de las reglas del torneo: si no,
  // «Guardar» apuntaría a un set que ya no existe.
  if (ruleForm?.baseId === id) ruleForm = null
  renderAll()
}

async function startTournament () {
  const tour = need(draft, 'tournament draft')
  const r = engine.generateRound(tour)
  if (!r) throw new Error(`cannot start the tournament: ${engine.nextRoundBlocker(tour)}`)
  tour.rounds.push(r)
  draft = null
  repo.save(tour)
  await repo.setActive(tour.id)
  renderAll()
  app().goTab('matches')
}

/** @param {Tournament} tour */
async function deleteTournament (tour) {
  const yes = await ask({
    title: t('deleteTournamentTitle'),
    text: t('deleteTournamentText', { name: tour.name }),
    ok: t('delete'),
    danger: true
  })
  if (!yes) return
  // Un torneo borrado no se sigue emitiendo.
  if (live.isSharing(tour)) await live.stop(tour)
  await repo.remove(tour.id)
  renderAll()
}

// Las opciones de las reglas editan el FORMULARIO (el set nuevo), nunca el torneo: al
// torneo solo llegan reglas guardándolas o eligiendo un set.
/** Las reglas que se eligen con botones (`seg`). */
const SEG_FIELDS = ['partners', 'pairing', 'courtsMode', 'limitType', 'matchEnd']
/** Las reglas que se cuentan con − / + (`stepper`). @type {ReadonlyArray<'courts' | 'limitValue' | 'gamesPerMatch' | 'matchMinutes'>} */
const STEP_FIELDS = ['courts', 'limitValue', 'gamesPerMatch', 'matchMinutes']

/** @param {string} name @param {string} value */
function onSeg (name, value) {
  if (!SEG_FIELDS.includes(name)) throw new Error(`unknown rule option: ${name}`)
  // Lo que no cuadre lo para checkSettings al guardar.
  Object.assign(formFor(rulesTour()).settings, { [name]: value })
  renderRules()
}

/** @param {string} name @param {number} delta */
function onStep (name, delta) {
  const s = formFor(rulesTour()).settings
  /** @param {number} v @param {[number, number]} range */
  const clamp = (v, [min, max]) => Math.min(max, Math.max(min, v))
  if (name.startsWith('points-')) {
    const kindName = name.slice('points-'.length)
    const k = need(engine.SCORE_KINDS.find(x => x === kindName), `scoring kind ${kindName}`)
    const kind = s.scoring[k]
    kind.points = clamp(kind.points + delta, RANGES.points)
  } else {
    const field = need(STEP_FIELDS.find(x => x === name), `rule counter ${name}`)
    s[field] = clamp(s[field] + delta, RANGES[field])
  }
  renderRules()
}

/**
 * El campo `name` del formulario.
 * @param {HTMLFormElement} form
 * @param {string} name
 */
function field (form, name) {
  const el = form.elements.namedItem(name)
  if (!(el instanceof HTMLInputElement)) throw new Error(`missing form field ${name}`)
  return el
}

/** @param {HTMLFormElement} form */
function onAdd (form) {
  const tour = need(current(), 'tournament being edited')
  const page = $('setupPage')
  if (form.dataset.form === 'player') {
    const input = field(form, 'name')
    const name = input.value.trim()
    if (!name) return input.focus()
    engine.addPlayer(tour, name)
    commit(tour)
    find(page, '[data-focus-key="add-player"]').focus()
    return
  }
  const inputA = field(form, 'a')
  const inputB = field(form, 'b')
  const a = inputA.value.trim()
  const b = inputB.value.trim()
  if (!a) return inputA.focus()
  if (!b) return inputB.focus()
  engine.addTeam(tour, a, b)
  commit(tour)
  find(page, '[data-focus-key="add-team-a"]').focus()
}

/** @param {Event} e */
async function onSetupClick (e) {
  const edit = closest(e, '[data-edit]')
  if (edit) {
    const which = attr(edit, 'data-edit')
    openRule = openRule === which ? null : which
    renderSetup()
    if (openRule === 'name') $('tourName').focus()
    return
  }
  const option = closest(e, '[data-ruleset]')
  if (option) return selectRuleset(need(current(), 'tournament being edited'), option.dataset.ruleset)
  const b = closest(e, '[data-action]')
  if (!b || await commonAction(b.dataset.action)) return
  const tour = current()
  switch (b.dataset.action) {
    case 'start': return startTournament()
    case 'cancel-draft':
      draft = null
      return renderSetup()
    case 'delete': return deleteTournament(need(repo.active(), 'open tournament'))
    case 'delete-other':
    {
      const id = attr(up(b, '[data-tournament]'), 'data-tournament')
      return deleteTournament(need(repo.state.list.find(x => x.id === id), `tournament ${id}`))
    }
    case 'edit-ruleset': return openRules(attr(b, 'data-ruleset-id'))
    case 'open':
      // Se queda en Torneo: el elegido se edita aquí mismo (dueño, 2026-09-15).
      draft = null
      openRule = null
      ruleForm = null
      await repo.setActive(attr(up(b, '[data-tournament]'), 'data-tournament'))
      resumeLive()
      renderAll()
      return scrollToTournament()
    case 'remove-player':
      engine.removePlayer(need(tour, 'tournament being edited'), attr(up(b, '[data-player]'), 'data-player'))
      return commit(need(tour, 'tournament being edited'))
    case 'remove-team':
      engine.removeTeam(need(tour, 'tournament being edited'), attr(up(b, '[data-team]'), 'data-team'))
      return commit(need(tour, 'tournament being edited'))
    case 'restore': {
      const row = up(b, '[data-player], [data-team]')
      const id = need(row.dataset.player || row.dataset.team, 'unit id of the row')
      engine.restoreUnit(need(tour, 'tournament being edited'), id)
      return commit(need(tour, 'tournament being edited'))
    }
    default:
      throw new Error(`unknown action: ${b.dataset.action}`)
  }
}

// La pestaña Reglas y el modal: cada regla se abre aparte, y las opciones cambian el
// formulario. En la pestaña, además, se elige qué set se edita y se borran.
/** @param {Event} e */
async function onRulesClick (e) {
  if (closest(e, '[data-watch-action]')) return app().leaveWatch()
  const pick = closest(e, '[data-pick-set]')
  if (pick) {
    const id = pick.dataset.pickSet
    const set = id ? rulesets().find(x => x.id === id) : null
    if (id && !set) throw new Error(`unknown ruleset ${id}`)
    ruleForm = formFrom(set, set ? set.settings : rulesTour().settings)
    openRule = null
    return renderRules()
  }
  const edit = closest(e, '[data-edit]')
  if (edit) {
    const which = attr(edit, 'data-edit')
    openRule = openRule === which ? null : which
    renderRules()
    if (openRule === 'rulesetName') $('rulesetName').focus()
    return
  }
  const toggle = closest(e, '[data-toggle-scoring]')
  if (toggle) {
    // toggleScoring trabaja sobre un torneo; el formulario tiene la misma forma de ajustes.
    const f = formFor(rulesTour())
    const kindName = toggle.dataset.toggleScoring
    const kind = need(engine.SCORE_KINDS.find(x => x === kindName), `scoring kind ${kindName}`)
    engine.toggleScoring({ settings: f.settings }, kind, !f.settings.scoring[kind].on)
    return renderRules()
  }
  const segBtn = closest(e, '[data-seg]')
  if (segBtn) return onSeg(attr(segBtn, 'data-seg'), attr(segBtn, 'data-value'))
  const step = closest(e, '[data-step]')
  if (step) return onStep(attr(step, 'data-step'), Number(step.dataset.delta))
  const b = closest(e, '[data-action]')
  if (!b || await commonAction(b.dataset.action)) return
  if (b.dataset.action === 'save-ruleset') return saveRuleset()
  if (b.dataset.action === 'update-ruleset') return updateRuleset()
  if (b.dataset.action === 'delete-ruleset') return deleteRuleset(attr(b, 'data-ruleset-id'))
  throw new Error(`unknown action: ${b.dataset.action}`)
}

// El nombre del set se guarda en el formulario al escribir, sin re-pintar (movería el foco).
/** @param {Event} e */
function onRulesInput (e) {
  const el = e.target
  if (!(el instanceof HTMLInputElement) || el.dataset.field !== 'rulesetName') return
  formFor(rulesTour()).name = el.value
  find(formHost(), '[data-testid="rule-rulesetName-text"]').textContent = el.value
}

// Nombres: se guardan al escribir, sin re-pintar (re-pintar movería el foco).
/** @param {Event} e */
function onSetupInput (e) {
  const el = e.target
  if (!(el instanceof HTMLInputElement)) return
  const tour = current()
  if (el.dataset.field === 'name') {
    need(tour, 'tournament being edited').name = el.value
    // Sin re-pintar (se perdería el foco): se actualiza a mano el texto de la regla.
    find($('setupPage'), '[data-testid="rule-name-text"]').textContent = el.value
  } else if (el.dataset.rename) {
    const name = el.value.trim()
    if (!name) return // vacío mientras se reescribe: se queda el nombre anterior
    const pid = el.dataset.rename
    need(need(tour, 'tournament being edited').players.find(p => p.id === pid), `player ${pid}`).name = name
  } else {
    return
  }
  if (tour && tour !== draft) repo.save(tour)
}

/** @param {Event} e */
function onSetupChange (e) {
  const el = e.target
  if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) return
  if (el.dataset.historyPeriod !== undefined) {
    historyPeriod = el.value
    try { sessionStorage.setItem(PERIOD_KEY, historyPeriod) } catch { /* modo privado */ }
    return renderSetup()
  }
  if (!el.dataset.rename) return
  if (!el.value.trim()) el.value = playerName(need(current(), 'tournament being edited'), el.dataset.rename)
}

// ---------- API ----------

/** Entrar en modo «mirar» (lo llama el arranque con un enlace `#watch=`). */
/** @param {Watching} w */
export function setWatching (w) { watching = w }

/**
 * El organizador: si el torneo abierto se estaba compartiendo, se vuelve a emitir con el
 * mismo enlace (tras recargar, o al abrirlo desde «Mis torneos»).
 */
export function resumeLive () {
  const tour = repo.active()
  if (watching || !tour || !live.isSharing(tour)) return
  live.share(tour).then(() => refreshLive()).catch(e => {
    console.error('[padel] could not resume sharing:', e)
    toast(t('liveFailed', { reason: reason(e) }), 'error')
  })
}

/** Cuántos miran cambió: se repinta solo la barra, sin tocar lo que se está escribiendo. */
export function refreshLive () {
  if (watching || repo.state.status !== 'ready') return
  const tour = repo.active()
  const el = $('matchesPage').querySelector('[data-testid="live-bar"]')
  if (tour && el) el.outerHTML = liveBar(tour)
}

export function renderAll () {
  renderMatches()
  renderTable()
  renderSetup()
  renderRules()
}

/**
 * Abrir el modal de reglas, desde cualquier pestaña. Sin `rulesetId`, con las reglas del
 * torneo abierto; con uno, con ese set ('' son las reglas propias del torneo).
 * @param {string} [rulesetId]
 */
export function openRules (rulesetId) {
  if (watching) throw new Error('the rules cannot be edited while watching')
  const tour = rulesTour()
  if (rulesetId === undefined) {
    ruleForm = null
  } else {
    const set = rulesetId ? rulesets().find(x => x.id === rulesetId) : null
    if (rulesetId && !set) throw new Error(`unknown ruleset ${rulesetId}`)
    ruleForm = formFrom(set, set ? set.settings : tour.settings)
  }
  openRule = null
  $('modalRules').classList.add('open')
  renderRules() // el formulario pasa de la pestaña al modal
  if (repo.state.status === 'ready') renderSetup() // se cierra la regla que hubiera abierta
}

// games: [izquierda, derecha]; sets: igual, o null si el partido no contaba sets.
/**
 * @param {LinkedResult} result
 * @returns {boolean} false si no se pudo (ya se dijo por qué)
 */
export function saveLinkedResult ({ link, games, sets }) {
  if (repo.state.status !== 'ready') {
    toast(t('storeNotReady'), 'error')
    return false
  }
  const tour = repo.state.list.find(x => x.id === link.tournamentId)
  const m = tour && engine.findMatch(tour, link.matchId)
  if (!tour || !m) {
    toast(t('linkedGone'), 'error')
    return false
  }
  engine.setScore(tour, m.id, games[0], games[1])
  if (sets) engine.setSets(tour, m.id, sets[0], sets[1])
  repo.save(tour)
  return true
}

// El cronómetro del partido que está en el marcador. null mientras el almacén no está
// listo o si la ronda ya no existe: el marcador no enseña cuenta atrás.
/**
 * @param {MatchLink} link
 * @param {number} now
 * @returns {ClockView | null}
 */
export function clockForLink (link, now) {
  if (repo.state.status !== 'ready') return null
  const tour = repo.state.list.find(x => x.id === link.tournamentId)
  const round = tour && tour.rounds.find(r => r.id === link.roundId)
  return tour && round ? engine.clockOf(tour, round, now) : null
}

// El tic de los cronómetros. Pinta el tiempo sin re-pintar la página (se perdería el foco
// de un resultado a medio escribir) y avisa UNA vez cuando uno llega a cero con la app
// abierta: si ya estaba a cero al abrirla, no suena.
/** @type {Map<string, import('../types').ClockState>} */
const seenClock = new Map() // round.id → último estado visto

/** @param {number} now */
export function tick (now) {
  // Quien mira ve correr el cronómetro del torneo que llegó, pero no le suena ni le deja
  // la pantalla encendida: eso es del organizador.
  const tour = watching ? watching.state : (repo.state.status === 'ready' ? repo.active() : null)
  let running = false
  tour?.rounds.forEach((r, i) => {
    if (!r.clock) return
    const c = engine.clockOf(tour, r, now)
    const before = seenClock.get(r.id)
    seenClock.set(r.id, c.state)
    if (c.state === 'running') running = true
    if (before === 'running' && c.state === 'done' && !watching) {
      ring()
      toast(t('timeUp', { n: i + 1 }))
    }
    const el = $('matchesPage').querySelector(`[data-clock="${CSS.escape(r.id)}"]`)
    if (!(el instanceof HTMLElement)) return
    if (el.dataset.state !== c.state) {
      el.outerHTML = clockHtml(tour, r)
      return
    }
    const time = find(el, '.clock-time')
    const text = clockText(c)
    if (time.textContent !== text) time.textContent = text
  })
  if (!watching) keepAwake(running)
}

/** @param {TournamentUi} options */
export function initTournamentViews (options) {
  ui = options
  $('matchesPage').addEventListener('click', onMatchesClick)
  $('matchesPage').addEventListener('input', e => {
    const target = e.target
    if (target instanceof HTMLInputElement && target.matches('input.score')) onScoreInput(target)
  })
  $('tablePage').addEventListener('click', onTableClick)
  $('setupPage').addEventListener('click', onSetupClick)
  $('setupPage').addEventListener('input', onSetupInput)
  $('setupPage').addEventListener('change', onSetupChange)
  for (const id of ['rulesPage', 'rulesTabPage']) {
    $(id).addEventListener('click', onRulesClick)
    $(id).addEventListener('input', onRulesInput)
  }
  // Al cerrarse el modal (✕, fuera, o «volver»), el formulario vuelve a la pestaña.
  new MutationObserver(() => { if (!rulesOpen()) renderRules() })
    .observe($('modalRules'), { attributes: true, attributeFilter: ['class'] })
  $('btnCloseRules').addEventListener('click', closeRules)
  $('modalRules').addEventListener('click', e => { if (e.target === $('modalRules')) closeRules() })
  $('setupPage').addEventListener('submit', e => {
    e.preventDefault()
    if (!(e.target instanceof HTMLFormElement)) throw new Error('submit from something that is not a form')
    onAdd(e.target)
  })
}
