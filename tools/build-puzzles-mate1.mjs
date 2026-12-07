// Usage: bun tools/build-puzzles-mate1.mjs [path to lichess_db_puzzle.csv.zst]
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { Chess } from 'chess.js'
import { MATE_LEVEL_MINIMUMS, mateLevelOf, playUci } from '../src/core/puzzles.js'

const VERSION = '2026-12'
const FILE = `puzzles-mate1-${VERSION}.json`
const INDEX = 'public/packs/index.json'
const SOURCE = process.argv[2] || 'tools/data/lichess_db_puzzle.csv.zst'
const COUNT_PER_SIDE = 600
const HEADER = 'PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags,DailyDate'
const index = JSON.parse(readFileSync(INDEX))
const existing = index.packs.filter((pack) => pack.mode !== 'mate1')
  .flatMap((pack) => JSON.parse(readFileSync(`public/packs/${pack.file}`)).puzzles)
const existingIds = new Set(existing.map((puzzle) => puzzle.id.split('@')[0]))
const positionKey = (chess) => chess.fen().split(' ', 4).join(' ')
const positions = new Set()
for (const puzzle of existing) {
  if (!puzzle.themes.includes('mateIn1')) continue
  const chess = new Chess(puzzle.fen)
  if (playUci(chess, puzzle.moves[0])) positions.add(positionKey(chess))
}

const sourceHash = createHash('sha256')
for await (const chunk of createReadStream(SOURCE)) sourceHash.update(chunk)
const buckets = new Map(MATE_LEVEL_MINIMUMS.flatMap((_, index) => ['w', 'b'].map((side) => [`${index + 1}:${side}`, []])))
const byScore = (a, b) => a.score - b.score || a.id.localeCompare(b.id, 'en')
const decoder = spawn('zstd', ['-dc', SOURCE], { stdio: ['ignore', 'pipe', 'inherit'] })
const exit = new Promise((resolve, reject) => {
  decoder.on('error', reject)
  decoder.on('close', resolve)
})
let headerRead = false
for await (const line of createInterface({ input: decoder.stdout, crlfDelay: Infinity })) {
  if (!headerRead) {
    if (line !== HEADER) throw new Error('Unexpected Lichess CSV header')
    headerRead = true
    continue
  }
  if (!line.includes('mateIn1')) continue
  const [id, fen, rawMoves, rawRating, deviation, popularity, plays, rawThemes, , rawOpenings] = line.split(',')
  const rating = Number(rawRating)
  if (rating > 2799 || Number(deviation) > 110 || Number(popularity) < 75 || Number(plays) < 100 || existingIds.has(`lichess:${id}`)) continue
  const themes = rawThemes.split(' ')
  if (!themes.includes('mateIn1')) continue
  const moves = rawMoves.split(' ')
  if (moves.length !== 2) continue
  const player = fen.split(' ')[1] === 'w' ? 'b' : 'w'
  const bucket = buckets.get(`${mateLevelOf(rating)}:${player}`)
  if (!bucket) continue
  const score = createHash('sha1').update(id).digest().readUInt32BE(0)
  bucket.push({ id, fen, moves, rating, themes, openings: rawOpenings.split(' ').filter(Boolean), score })
  if (bucket.length >= COUNT_PER_SIDE * 5) {
    bucket.sort(byScore)
    bucket.length = COUNT_PER_SIDE * 2
  }
}
if (await exit !== 0 || !headerRead) throw new Error('Unable to read the Lichess puzzle export')

const puzzles = []
const coverage = {}
for (const [key, bucket] of buckets) {
  let count = 0
  for (const { id, fen, moves, rating, themes, openings } of bucket.sort(byScore)) {
    const chess = new Chess(fen)
    if (!playUci(chess, moves[0])) continue
    const position = positionKey(chess)
    if (positions.has(position) || !playUci(chess, moves[1]) || !chess.isCheckmate()) continue
    positions.add(position)
    puzzles.push({ id: `lichess:${id}@${VERSION}`, fen, moves, rating, themes, openings, cat: 'attack' })
    if (++count === COUNT_PER_SIDE) break
  }
  if (count !== COUNT_PER_SIDE) throw new Error(`Insufficient coverage in ${key}: ${count}`)
  coverage[key] = count
}
const header = { version: VERSION, source: 'lichess_db_puzzle.csv.zst', sourceSha256: sourceHash.digest('hex'), coverage }
const content = JSON.stringify({ header, puzzles })
writeFileSync(`public/packs/${FILE}`, content)
const manifest = { file: FILE, bytes: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex'), count: puzzles.length, mode: 'mate1' }
index.version = index.version > VERSION ? index.version : VERSION
index.packs = [...index.packs.filter((pack) => pack.mode !== 'mate1'), manifest]
writeFileSync(INDEX, JSON.stringify(index))
console.log(JSON.stringify({ ...manifest, coverage }))
