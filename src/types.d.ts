// Las formas de datos de la app, en un sitio. El código es JS con JSDoc y las importa con
// `/** @typedef {import('../types').Tournament} Tournament */`. Ver el modelo en
// tournament/engine.js.

// ---------- torneo ----------

export type Partners = 'rotating' | 'fixed'
export type Pairing = 'random' | 'ranked'
export type CourtsMode = 'auto' | 'fixed'
export type LimitType = 'perPlayer' | 'rounds' | 'matches' | 'everyone'
export type MatchEnd = 'time' | 'games'
export type ScoreKind = 'games' | 'sets' | 'match'

export interface ScoringRule { on: boolean; points: number }

/** Las reglas de un torneo (o de un set de reglas). */
export interface Settings {
  partners: Partners
  pairing: Pairing
  courtsMode: CourtsMode
  courts: number
  limitType: LimitType
  limitValue: number
  scoring: Record<ScoreKind, ScoringRule>
  matchEnd: MatchEnd
  matchMinutes: number
  gamesPerMatch: number
}

/** Ajustes tal como pueden venir guardados de antes de alguna migración. */
export type StoredSettings = Omit<Settings, 'scoring' | 'matchEnd' | 'matchMinutes' | 'courtsMode'> & {
  scoring: Settings['scoring'] | 'games' | 'match'
  matchEnd?: MatchEnd
  matchMinutes?: number
  courtsMode?: CourtsMode
}

export interface Player { id: string; name: string; active: boolean }
export interface Team { id: string; players: string[]; active: boolean }

/** Juegos o sets de los dos lados. */
export interface Score { a: number | null; b: number | null }

export interface Match {
  id: string
  court: number
  a: string[]
  b: string[]
  /** Las dos parejas (solo con parejas fijas). */
  teams: string[] | null
  score: Score | null
  sets: Score | null
}

/** Un partido con resultado de juegos (ver `hasScore`). */
export type ScoredMatch = Match & { score: { a: number; b: number } }
/** Un partido con sets anotados (ver `hasSets`). */
export type SetMatch = Match & { sets: { a: number; b: number } }

/** El cronómetro de una ronda: instantes, no un contador. */
export interface Clock { minutes: number; runningSince: number | null; elapsedMs: number }

export interface Round { id: string; matches: Match[]; rest: string[]; clock: Clock | null }

/** La clave del enlace para mirar el torneo en vivo. */
export interface ShareRef { key: string; secret: string }

export interface Tournament {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  rulesetId: string | null
  settings: Settings
  players: Player[]
  teams: Team[]
  rounds: Round[]
  share?: ShareRef | null
}

/** Un torneo tal como puede venir guardado (o emitido por una versión anterior). */
export type StoredTournament = Omit<Tournament, 'settings' | 'rulesetId' | 'rounds'> & {
  settings: StoredSettings
  rulesetId?: string | null
  rounds: Array<Omit<Round, 'clock' | 'matches'> & { clock?: Clock | null; matches: Array<Omit<Match, 'sets'> & { sets?: Score | null }> }>
}

export interface Ruleset { id: string; name: string; settings: Settings; builtin?: boolean; createdAt?: number }
/** Un set de reglas del usuario (guardado en el store): siempre lleva cuándo se creó. */
export type UserRuleset = Ruleset & { createdAt: number }

export type ClockState = 'idle' | 'running' | 'paused' | 'done'
export interface ClockView { state: ClockState; remainingMs: number; minutes: number }

export interface StandingRow {
  id: string
  active: boolean
  played: number
  won: number
  drawn: number
  lost: number
  setsFor: number
  setsAgainst: number
  gamesFor: number
  gamesAgainst: number
  points: number
}

// ---------- marcador ----------

export type Side = 'left' | 'right'
/** Puntos del juego, juegos del set y sets ganados de un lado. */
export interface SideScore { p: number; g: number; s: number }
export interface SetResult { left: number; right: number }

/** El partido del torneo que se juega en el marcador. */
export interface MatchLink {
  tournamentId: string
  tournamentName: string
  matchId: string
  roundId: string
  round: number
  court: number
  /** Juegos a los que termina (0 = libre). */
  target: number
  timed: boolean
  /** Si el torneo cuenta sets. */
  sets: boolean
  left: string
  right: string
}

/** Lo que el marcador le devuelve al torneo al terminar. */
export interface LinkedResult { link: MatchLink; games: [number, number]; sets: [number, number] | null }

export interface ScoreboardHooks {
  saveLinked: (r: LinkedResult) => boolean
  linkedSaved: () => void
  linkedClock: (link: MatchLink, now: number) => ClockView | null
}

/** Un partido suelto guardado en «Resultados». */
export interface SavedResult {
  id: string
  date: number
  left: string
  right: string
  sets: SetResult[]
  setsLeft: number
  setsRight: number
}

// ---------- vistas del torneo ----------

/** Mirando un torneo ajeno (`#watch=…`): lo último que llegó y cómo va la conexión. */
export interface Watching {
  state: Tournament | null
  /** Un `BroadcastStatus` de @dotrino/lobby, o 'bad-link' / 'error' de la app. */
  status: string
  reason: string | null
}

/** Lo que las vistas del torneo le piden a la app (ver main.js). */
export interface TournamentUi {
  goTab: (name: string) => void
  linkedMatchId: () => string | null
  playMatch: (link: MatchLink) => Promise<void>
  openShare: (url: string, name: string) => void
  leaveWatch: () => void
}
