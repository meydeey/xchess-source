// Usage: bun tools/build-puzzles-coverage.mjs [path to lichess_db_puzzle.csv.zst]
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { Chess } from 'chess.js'
import { playUci, puzzleIdentity } from '../src/core/puzzles.js'

const VERSION = '2026-12'
const FILE = `puzzles-coverage-${VERSION}.json`
const INDEX = 'public/packs/index.json'
const SOURCE = process.argv[2] || 'tools/data/lichess_db_puzzle.csv.zst'
const CATEGORIES = ['attack', 'tactics', 'defense', 'technique']
const THEMES = ['fork', 'pin', 'hangingPiece', 'defensiveMove', 'mateIn2', 'promotion', 'endgame', 'skewer', 'discoveredAttack']
const BANDS = [
  [400, 699], [700, 999], [1000, 1299], [1300, 1599], [1600, 1899],
  [1900, 2199], [2200, 2499], [2500, 2799], [2800, 3000],
]
const CATEGORY_MIN = [280, 650, 1650, 1650, 1450, 1050, 850, 700, 700]
const THEME_MIN = [150, 360, 560, 570, 460, 330, 260, 210, 160]
const windows = [
  { range: [540, 660], target: 130 },
  { range: [2940, 3000], target: 75 },
]
const csvHeader = 'PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags,DailyDate'
const index = JSON.parse(readFileSync(INDEX))
const previous = index.packs.filter(({ file }) => file !== FILE)
const existing = previous.flatMap(({ file }) => JSON.parse(readFileSync(`public/packs/${file}`)).puzzles)
const ids = new Set(existing.map((puzzle) => puzzleIdentity(puzzle.id)))
const positions = new Set()
const boardKey = (chess) => chess.fen().split(' ', 4).join(' ')

function categoryOf(themes) {
  if (themes.some((tag) => tag === 'mate' || /^mateIn\d+$/.test(tag) || /Attack$/.test(tag) || tag === 'exposedKing' || tag === 'doubleCheck')) return 'attack'
  if (themes.includes('defensiveMove') || themes.includes('equality')) return 'defense'
  if (themes.some((tag) => tag === 'endgame' || /Endgame$/.test(tag) || ['promotion', 'zugzwang'].includes(tag))) return 'technique'
  return 'tactics'
}

const groups = new Map()
const addGroup = (kind, key, [min, max], target, prioritized = false) => {
  const id = `${kind}:${key}:${min}-${max}`
  groups.set(id, { id, min, max, target, prioritized, count: 0, available: 0, candidates: [] })
}
for (const [index, band] of BANDS.entries()) {
  for (const cat of CATEGORIES) addGroup('category', cat, band, CATEGORY_MIN[index])
  for (const theme of THEMES) addGroup('theme', theme, band, THEME_MIN[index])
}
for (const { range, target } of windows) {
  for (const cat of CATEGORIES) addGroup('category', cat, range, target, true)
  for (const theme of THEMES) addGroup('theme', theme, range, target, true)
}

// Prepare the bucket lookups once. Millions of rows share the same rating bands.
const rangesByRating = Array.from({ length: 3001 }, (_, rating) =>
  [...BANDS, ...windows.map(({ range }) => range)].filter(([min, max]) => rating >= min && rating <= max)
    .map(([min, max]) => `${min}-${max}`))
function groupsFor({ rating, cat, themes }) {
  const result = []
  for (const range of rangesByRating[rating] ?? []) {
    result.push(groups.get(`category:${cat}:${range}`))
    for (const tag of themes) {
      const group = groups.get(`theme:${tag}:${range}`)
      if (group) result.push(group)
    }
  }
  return result
}

const counted = new Set()
for (const puzzle of existing) {
  const chess = new Chess(puzzle.fen)
  if (playUci(chess, puzzle.moves[0])) positions.add(boardKey(chess))
  const id = puzzleIdentity(puzzle.id)
  if (puzzle.themes.includes('mateIn1') || counted.has(id)) continue
  counted.add(id)
  for (const group of groupsFor(puzzle)) group.count++
}
for (const group of groups.values()) {
  group.before = group.count
  group.capacity = (group.target - group.count) * 2
}

const sourceHash = createHash('sha256')
for await (const chunk of createReadStream(SOURCE)) sourceHash.update(chunk)
const decoder = spawn('zstd', ['-dc', SOURCE], { stdio: ['ignore', 'pipe', 'inherit'] })
const exit = new Promise((resolve, reject) => {
  decoder.on('error', reject)
  decoder.on('close', resolve)
})
const byScore = (a, b) => a.score - b.score || a.id.localeCompare(b.id, 'en')
const byDifficulty = (a, b) => b.rating - a.rating || byScore(a, b)
let first = true
for await (const line of createInterface({ input: decoder.stdout, crlfDelay: Infinity })) {
  if (first) {
    if (line !== csvHeader) throw new Error('Unexpected Lichess CSV header')
    first = false
    continue
  }
  const [id, fen, rawMoves, rawRating, deviation, popularity, plays, rawThemes, , openings] = line.split(',')
  const rating = Number(rawRating)
  if (rating < 400 || rating > 3000 || Number(deviation) > 110 || Number(popularity) < 75 || Number(plays) < 100) continue
  const tags = rawThemes.split(' ')
  if (tags.includes('mateIn1') || ids.has(`lichess:${id}`)) continue
  const cat = categoryOf(tags)
  const themes = tags.filter((tag) => THEMES.includes(tag))
  const eligible = groupsFor({ rating, cat, themes }).filter(({ capacity }) => capacity > 0)
  if (!eligible.length) continue
  const score = createHash('sha1').update(id).digest().readUInt32BE(0)
  const row = { id, rating, score, cat, tags, fen, rawMoves, openings }
  for (const group of eligible) {
    group.available++
    const list = group.candidates
    list.push(row)
    if (list.length > group.capacity * 3) {
      list.sort(group.min === 2940 ? byDifficulty : byScore)
      list.length = group.capacity
    }
  }
}
if (await exit !== 0 || first) throw new Error('Unable to read the Lichess puzzle export')

const puzzles = []
const invalid = new Set()
const priority = (a, b) => Number(b.prioritized) - Number(a.prioritized) || a.available - b.available
for (const group of [...groups.values()].sort(priority)) {
  for (const row of group.candidates.sort(group.min === 2940 ? byDifficulty : byScore)) {
    if (group.count >= group.target) break
    const id = `lichess:${row.id}`
    if (ids.has(id) || invalid.has(id)) continue
    const { fen, rawMoves, rating, tags: themes, cat } = row
    const chess = new Chess(fen)
    const moves = rawMoves.split(' ')
    const start = playUci(chess, moves[0])
    const key = start && boardKey(chess)
    if (!key || positions.has(key) || moves.length < 2 || !moves.slice(1).every((uci) => playUci(chess, uci))) {
      invalid.add(id)
      continue
    }
    positions.add(key)
    ids.add(id)
    const puzzle = { id: `${id}@${VERSION}`, fen, moves, rating, themes, openings: row.openings.split(' ').filter(Boolean), cat }
    puzzles.push(puzzle)
    for (const bucket of groupsFor(puzzle)) bucket.count++
  }
}
if (puzzles.length < 12000) throw new Error(`Insufficient new positions: ${puzzles.length}`)

const coverage = Object.fromEntries([...groups].map(([id, { before, count, target, available }]) => [id, { before, count, target, available }]))
const header = { version: VERSION, source: 'lichess_db_puzzle.csv.zst', sourceSha256: sourceHash.digest('hex'), coverage }
const content = JSON.stringify({ header, puzzles: puzzles.sort((a, b) => a.id.localeCompare(b.id, 'en')) })
writeFileSync(`public/packs/${FILE}`, content)
const manifest = { file: FILE, bytes: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex'), count: puzzles.length, mode: 'general' }
index.packs = [...previous, manifest]
writeFileSync(INDEX, JSON.stringify(index))
console.log(JSON.stringify(manifest))
