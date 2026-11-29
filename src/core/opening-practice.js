import { BANDS } from './metrics.js'
import { DAY, localDateStr } from './srs.js'
import { practiceStats } from './stats.js'

export const OPENING_CATEGORIES = ['attack', 'defense', 'other']
export const OPENING_GUIDES = {
  classics: ['systeme-de-londres', 'partie-italienne', 'gambit-dame', 'partie-espagnole', 'defense-caro-kann', 'defense-francaise', 'defense-slave', 'sicilienne-najdorf'],
  attack: ['attaque-jobava-londres', 'gambit-danois', 'gambit-du-roi', 'gambit-evans'],
  solidBlack: ['defense-caro-kann', 'defense-francaise', 'defense-slave', 'defense-nimzo-indienne'],
}
const BAND_ORDER = Object.keys(BANDS)

export function openingCategory({ name, lichessName }) {
  const english = lichessName || name
  const namedStyles = [...english.matchAll(/\bgambit declined\b|\b(?:counter[- ]?)?(attack|gambit)\b|\bdefen[cs]e\b/gi)]
  const lastStyle = namedStyles.at(-1)
  if (lastStyle) return lastStyle[1] ? 'attack' : 'defense'
  if (/^(?:contre[- ])?(?:attaque|gambit)\b/i.test(name)) return 'attack'
  if (/^défense\b/i.test(name)) return 'defense'
  return 'other'
}

export function suggestedOpening({ selection, band, progress, repertoire, day = localDateStr(Date.now()) }) {
  const saved = new Set(repertoire)
  const unplayed = selection.filter(({ id }) => !saved.has(id) && !practiceStats(progress[id]).runs)
  if (!unplayed.length) return null
  const level = BAND_ORDER.indexOf(band)
  const distance = ({ provisionalLevel }) => Math.abs(BAND_ORDER.indexOf(provisionalLevel) - level)
  const nearest = Math.min(...unplayed.map(distance))
  const atLevel = unplayed.filter((opening) => distance(opening) === nearest)
  const short = atLevel.filter(({ moves }) => moves.length <= 6)
  const pool = short.length >= 2 ? short : atLevel
  const dayIndex = Math.floor(Date.parse(day) / DAY)
  return pool[dayIndex % pool.length]
}
