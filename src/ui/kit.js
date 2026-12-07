// Redesign building blocks shared by every screen: static board, repertoire heart, progress bar,
// medal and illustrations. Markup only, styled by src/kit.css.
import { Chess } from 'chess.js'
import 'chessground/assets/chessground.base.css'
import 'chessground/assets/chessground.cburnett.css'
import '../kit.css'
import { escapeHtml } from './shared.js'

export const SCENES = ['daily', 'throne', 'opening', 'mixed', 'attack', 'tactics', 'defense', 'technique', 'motifs', 'mate1', 'series', 'timed', 'rush', 'arena', 'revenge']
export const sceneUrl = (name) => `/art/scene-${name}.webp`
export function scene(name, className = '') {
  return `<img class="x-scene ${className}" src="${sceneUrl(name)}" alt="" decoding="async" loading="lazy">`
}
export function objectIcon(name, className = '') {
  return `<img class="x-object ${className}" src="/art/objects/${name}.webp" alt="" width="240" height="240" decoding="async">`
}
// 3 tiers give bronze, silver, gold. A single-tier trophy goes straight to gold.
export function medal({ id, tier, tiers }, className = '') {
  const ring = tier && tiers.length === 1 ? 3 : tier
  return `<span class="x-medal ${className}" data-tier="${ring}">${objectIcon(id)}</span>`
}

export function bar(percent, { hue = '', ghost = 0, className = '' } = {}) {
  const clamp = (n) => Math.max(0, Math.min(100, n))
  const value = clamp(percent)
  const preview = Math.min(clamp(ghost), 100 - value)
  return `<div class="x-bar ${className}"${hue ? ` data-hue="${hue}"` : ''} aria-hidden="true"><i style="--p:${value}"></i>${preview ? `<i class="x-ghost" style="--p:${preview}"></i>` : ''}</div>`
}

const ROLES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }
const placements = new Map()
function placementOf(moves) {
  const key = moves.join(' ')
  if (!placements.has(key)) {
    const game = new Chess()
    for (const move of moves) game.move(move)
    placements.set(key, game.board().flat().filter(Boolean))
  }
  return placements.get(key)
}
// Position after `moves` (SAN), seen from `side`. `label` describes it to screen readers.
export function miniBoard(moves, side = 'white', { label = '', className = '' } = {}) {
  const pieces = placementOf(moves).map(({ square, type, color }) => {
    const file = square.charCodeAt(0) - 97
    const rank = 8 - Number(square[1])
    const [x, y] = side === 'black' ? [7 - file, 7 - rank] : [file, rank]
    return `<piece class="${color === 'w' ? 'white' : 'black'} ${ROLES[type]} x${x} y${y}"></piece>`
  }).join('')
  return `<div class="x-board cg-wrap ${className}" ${label ? `role="img" aria-label="${escapeHtml(label)}"` : 'aria-hidden="true"'}>${pieces}</div>`
}

const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3S3.5 15.4 3.5 9.2A4.7 4.7 0 0 1 12 6.4a4.7 4.7 0 0 1 8.5 2.8c0 6.2-8.5 11.1-8.5 11.1z"/></svg>'
// The heart IS the repertoire: 1 list, which feeds the sessions.
export function heartButton(openingId, { state, t }, name = '') {
  const saved = state.repertoire.includes(openingId)
  const label = `${t(saved ? 'opening.remove' : 'opening.add')}${name ? ` · ${name}` : ''}`
  return `<button class="x-heart" type="button" data-heart="${escapeHtml(openingId)}" data-heart-name="${escapeHtml(name)}" aria-pressed="${saved}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">${HEART}</button>`
}
// Delegated on `root`: 1 call per mounted screen. Every heart of the same opening stays in sync,
// and a refused write puts the heart back to the stored state.
export function bindHearts(root, ctx, onChange = () => {}) {
  const { state, saveRepertoire, t } = ctx
  const paint = (id) => {
    const saved = state.repertoire.includes(id)
    for (const button of root.querySelectorAll('[data-heart]')) {
      if (button.dataset.heart !== id) continue
      const name = button.dataset.heartName
      const label = `${t(saved ? 'opening.remove' : 'opening.add')}${name ? ` · ${name}` : ''}`
      button.setAttribute('aria-pressed', String(saved))
      button.setAttribute('aria-label', label)
      button.title = label
    }
  }
  const pending = new Set()
  async function click(event) {
    const button = event.target.closest('[data-heart]')
    if (!button) return
    event.preventDefault()
    event.stopPropagation()
    const id = button.dataset.heart
    if (pending.has(id)) return
    pending.add(id)
    try {
      const next = state.repertoire.includes(id) ? state.repertoire.filter((x) => x !== id) : [...state.repertoire, id]
      const saving = saveRepertoire(next)
      paint(id)
      await saving
    } finally {
      pending.delete(id)
      if (root.isConnected) {
        paint(id)
        onChange(id)
      }
    }
  }
  root.addEventListener('click', click)
  return () => root.removeEventListener('click', click)
}
