import { expect, test } from 'bun:test'
import { Chess } from 'chess.js'
import { moveCue } from '../src/ui/sound.js'

test('move cues distinguish captures, checks, and mate from the player perspective', () => {
  const chess = new Chess()
  expect(moveCue(chess.move('e4'), 'w')).toBe('move')
  chess.move('d5')
  const capture = chess.move('exd5')
  expect(moveCue(capture, 'w')).toBe('capture')
  expect(moveCue(capture, 'b')).toBe('captureLost')
  expect(moveCue(capture)).toBe('capture')

  const shepherd = new Chess()
  for (const san of ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6']) shepherd.move(san)
  const mate = shepherd.move('Qxf7#')
  expect(moveCue(mate, 'w')).toBe('mate')
  expect(moveCue(mate, 'b')).toBe('mateLost')
  expect(moveCue({ san: 'Qh5+', color: 'w' }, 'w')).toBe('check')
})
