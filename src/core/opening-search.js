// Opening finder: 1 index over the selection and the full catalogue, filters and sorts. Pure.
import { pickNext } from './srs.js'

export const SITUATIONS = {
  white: (o) => o.side === 'white',
  e4: (o) => o.side === 'black' && o.moves[0] === 'e4',
  d4: (o) => o.side === 'black' && o.moves[0] === 'd4',
}
export const STYLES = ['all', 'classique', 'gambit', 'exotique']

export const normalize = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, '').toLowerCase()

// The selection carries a family. Elsewhere only the name speaks, and a gambit or an attack
// takes precedence over the defence it is played in. A declined gambit stays solid.
export function styleOf({ family, name }) {
  if (family) return family
  if (/gambit|attack/i.test(name.replace(/gambit declined/gi, ''))) return 'gambit'
  return /defen[cs]e|gambit declined/i.test(name) ? 'classique' : null
}

// A catalogue entry that replays a selected opening is folded into it: its name and ECO stay searchable.
export function buildIndex({ selection, openings, canonicalId = (id) => id }) {
  const entries = new Map(selection.map((o) => [o.id, { ...o, tier: 'selection', style: styleOf(o), words: [o.name, o.lichessName, o.eco, o.moves.join(' ')] }]))
  for (const o of openings) {
    const known = entries.get(canonicalId(o.id))
    if (known) known.words.push(o.name, o.eco)
    else entries.set(o.id, { ...o, tier: 'catalog', style: styleOf(o), words: [o.name, o.eco, o.moves.join(' ')] })
  }
  return [...entries.values()].map(({ words, ...o }) => ({ ...o, hay: normalize(words.join(' ')) }))
}

// `ids` limits the list (repertoire, most played), `tier` limits it to the selection.
// difficultyOf and categoryOf are read only when their filter is active.
export function filterOpenings(index, {
  q = '', tier = null, ids = null, situation = null, style = 'all', side = 'all', family = 'all',
  category = 'all', difficulty = 'all', difficultyOf = () => null, categoryOf = () => null,
} = {}) {
  const needle = normalize(q.trim())
  const allowed = ids && new Set(ids)
  return index.filter((o) => (!needle || o.hay.includes(needle))
    && (!tier || o.tier === tier)
    && (!allowed || allowed.has(o.id))
    && (!situation || SITUATIONS[situation](o))
    && (style === 'all' || o.style === style)
    && (side === 'all' || o.side === side)
    && (family === 'all' || o.family === family)
    && (category === 'all' || categoryOf(o) === category)
    && (difficulty === 'all' || String(difficultyOf(o)) === difficulty))
}

// Entries without a value always come last, whatever the direction.
export function sortOpenings(list, value, dir = 1, tie = () => 0) {
  return list.map((o) => [o, value(o)]).sort(([a, va], [b, vb]) => {
    if (va == null || vb == null) return (va == null) - (vb == null) || tie(a, b)
    return (va < vb ? -dir : va > vb ? dir : 0) || tie(a, b)
  }).map(([o]) => o)
}

// 'due' : a played line has reached its date, 'fresh' : nothing played yet, 'ok' otherwise.
// `lines` drops progress left by a tree that no longer contains those lines.
export function reviewState(progress = {}, now = Date.now(), lines = null) {
  const current = lines?.length ? lines.map((l) => progress[l.id]) : Object.values(progress)
  const played = current.filter(Boolean)
  if (!played.length) return 'fresh'
  return played.some((p) => p.due <= now) ? 'due' : 'ok'
}

// The next lines in the order the trainer proposes them.
export function nextLines(lines, progress, count, now = Date.now()) {
  const out = []
  let rest = lines
  while (out.length < count && rest.length) {
    const line = pickNext(rest, progress, { now })
    out.push(line)
    rest = rest.filter((l) => l !== line)
  }
  return out
}
