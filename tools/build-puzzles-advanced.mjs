// Kit complémentaire haut niveau, sans changer les identifiants du pack historique.
// Usage: bun tools/build-puzzles-advanced.mjs [--expert] [Lichess .csv.zst export]
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { resolve } from 'node:path'
import { Chess } from 'chess.js'
import { playUci } from '../src/core/puzzles.js'

const args = process.argv.slice(2)
const expert = args.includes('--expert')
const SOURCE = resolve(args.find((arg) => arg !== '--expert') || 'tools/data/lichess_db_puzzle.csv.zst')
const INDEX = resolve('public/packs/index.json')
const VERSION = expert ? '2026-12' : '2026-10'
const FILE = expert ? `puzzles-expert-${VERSION}.json` : `puzzles-advanced-${VERSION}.json`
const OUTPUT = resolve(`public/packs/${FILE}`)
const CATEGORIES = ['attack', 'defense', 'technique', 'tactics']
const BANDS = expert ? [[2800, 2849], [2850, 2899], [2900, 2949], [2950, 3000]] : [[1700, 1899], [1900, 2199], [2200, 2499], [2500, 2799]]
const TARGET = expert ? 100 : 180
const index = JSON.parse(readFileSync(INDEX))
const references = expert ? index.packs.filter((pack) => pack.file !== FILE) : [index.packs[0]]
const oldIds = new Set(references.flatMap(({ file }) => JSON.parse(readFileSync(`public/packs/${file}`)).puzzles.map((p) => p.id.split('@')[0])))
const scoreOf = (id) => createHash('sha1').update(id).digest().readUInt32BE(0)
const bucket = new Map(CATEGORIES.flatMap((cat) => BANDS.map(([min]) => [`${cat}:${min}`, []])))
const sourceHash = createHash('sha256')
for await (const chunk of createReadStream(SOURCE)) sourceHash.update(chunk)

function category(themes) {
  if (themes.some((t) => t === 'mate' || /^mateIn\d+$/.test(t) || /Attack$/.test(t) || t === 'exposedKing' || t === 'doubleCheck')) return 'attack'
  if (themes.includes('defensiveMove') || themes.includes('equality')) return 'defense'
  if (themes.some((t) => t === 'endgame' || /Endgame$/.test(t) || ['promotion', 'zugzwang'].includes(t))) return 'technique'
  return 'tactics'
}

function valid(puzzle) {
  try {
    const chess = new Chess(puzzle.fen)
    return puzzle.moves.every((uci) => playUci(chess, uci))
  } catch { return false }
}

const decoder = spawn('zstd', ['-dc', SOURCE], { stdio: ['ignore', 'pipe', 'pipe'] })
const exit = new Promise((resolveExit) => decoder.on('close', resolveExit))
let error = ''
decoder.stderr.on('data', (chunk) => { error += chunk.toString() })
let first = true
for await (const line of createInterface({ input: decoder.stdout, crlfDelay: Infinity })) {
  if (first) { first = false; continue }
  const fields = line.split(',')
  if (fields.length !== 11) continue
  const [id, fen, rawMoves, rawRating, rawDeviation, rawPopularity, rawPlays, rawThemes, , rawOpenings] = fields
  const rating = Number(rawRating)
  const band = BANDS.find(([min, max]) => rating >= min && rating <= max)
  if (!band || Number(rawDeviation) > (expert ? 110 : 90) || Number(rawPopularity) < (expert ? 75 : 85) ||
    Number(rawPlays) < (expert ? 100 : 500) || oldIds.has(`lichess:${id}`)) continue
  const themes = rawThemes.split(' ').filter(Boolean)
  const cat = category(themes)
  const list = bucket.get(`${cat}:${band[0]}`)
  list.push({ score: scoreOf(id), puzzle: { id: `lichess:${id}@${VERSION}`, fen, moves: rawMoves.split(' '), rating, themes, openings: rawOpenings.split(' ').filter(Boolean), cat } })
  if (list.length > TARGET * 3) { list.sort((a, b) => a.score - b.score || a.puzzle.id.localeCompare(b.puzzle.id)); list.length = TARGET }
}
if (await exit !== 0) throw new Error(`Décompression échouée : ${error}`)
const puzzles = []
for (const [key, list] of bucket) {
  const selected = list.sort((a, b) => a.score - b.score || a.puzzle.id.localeCompare(b.puzzle.id)).slice(0, TARGET).map((x) => x.puzzle).filter(valid)
  if (selected.length < 100) throw new Error(`Couverture insuffisante : ${key} (${selected.length})`)
  puzzles.push(...selected)
}
puzzles.sort((a, b) => a.id.localeCompare(b.id))
const coverage = Object.fromEntries(bucket.keys().map((key) => [key, puzzles.filter((p) => `${p.cat}:${BANDS.find(([min, max]) => p.rating >= min && p.rating <= max)[0]}` === key).length]))
const content = JSON.stringify({ header: { version: VERSION, source: 'lichess_db_puzzle.csv.zst', sourceSha256: sourceHash.digest('hex'), coverage }, puzzles })
writeFileSync(OUTPUT, content)
index.version = index.version > VERSION ? index.version : VERSION
const manifest = { file: FILE, bytes: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex'), count: puzzles.length, minRating: BANDS[0][0] }
index.packs = index.packs.some((pack) => pack.file === FILE)
  ? index.packs.map((pack) => pack.file === FILE ? manifest : pack)
  : [...index.packs, manifest]
writeFileSync(INDEX, JSON.stringify(index))
console.log(JSON.stringify({ count: puzzles.length, coverage }))
