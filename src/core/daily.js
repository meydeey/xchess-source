// Daily challenge: 1 fixed theme per weekday. Pure, derived from the activity events like the quests:
// no XP event is ever written, so 2 devices cannot earn the same challenge twice.

// Earlier days never count: an existing journal keeps its exact XP and level.
export const DAILY_START = '2026-11-30'

const clean = (d) => !d.errors && !d.aided
// Sunday first, as in Date.getDay(). `counts` reads the data of a solved puzzle.
export const DAILIES = [
  { id: 'king', target: 5, xp: 120, scene: 'daily', href: '#/exercises/mate1', counts: (d) => clean(d) && (d.mode === 'mate1' || d.theme === 'mateIn1') },
  { id: 'clock', target: 8, xp: 60, scene: 'timed', href: '#/exercises/mate1-timed', counts: (d) => clean(d) && d.mode === 'mate1-timed' },
  { id: 'forks', target: 5, xp: 60, scene: 'tactics', href: '#/exercises/theme/fork', counts: (d) => d.theme === 'fork' },
  // Finishing a line of an opening never played before that day; the screen links to a suggestion.
  { id: 'opening', target: 1, xp: 90, scene: 'opening', href: null, counts: null },
  { id: 'duel', target: 10, xp: 70, scene: 'arena', href: '#/exercises/mate1-series', counts: (d) => clean(d) && d.mode === 'mate1-series' },
  { id: 'hold', target: 5, xp: 60, scene: 'defense', href: '#/exercises/defense', counts: (d) => d.cat === 'defense' },
  { id: 'endings', target: 5, xp: 70, scene: 'technique', href: '#/exercises/theme/endgame', counts: (d) => d.theme === 'endgame' },
]
// A local day is already resolved: its weekday must not depend on the current time zone.
export const dailyOf = (day) => DAILIES[new Date(`${day}T12:00:00Z`).getUTCDay()]

// Map day -> distinct successes. Independent of the order of events.
export function dailyCounts(events) {
  const firstDay = new Map()
  for (const e of events) {
    const played = e.kind === 'line' ? [e.data?.o] : e.kind === 'history' ? e.data?.openings || [] : []
    for (const id of played) if (id && !(firstDay.get(id) <= e.day)) firstDay.set(id, e.day)
  }
  const byDay = new Map()
  for (const e of events) {
    if (!(e.day >= DAILY_START)) continue
    const d = e.data || {}
    const daily = dailyOf(e.day)
    if (!daily) continue // a corrupted day must never stop the game from loading
    const { counts } = daily
    const key = counts
      ? e.kind === 'puzzle' && d.ref && d.mode && d.result === 'solved' && counts(d) && d.ref
      : e.kind === 'line' && firstDay.get(d.o) === e.day && d.o
    if (!key) continue
    if (!byDay.has(e.day)) byDay.set(e.day, new Set())
    byDay.get(e.day).add(key)
  }
  return new Map([...byDay].map(([day, keys]) => [day, keys.size]))
}

export function msToMidnight(now) {
  const d = new Date(now)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - now
}
