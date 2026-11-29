import { afterEach, describe, expect, test } from 'bun:test'
import { DAILIES, DAILY_START, dailyCounts, dailyOf, msToMidnight } from '../src/core/daily.js'
import { addDays, chestReward, createRng, dailyChestReward, deriveGame, newEvent } from '../src/core/game.js'
import { canonicalActivity, exportJournal, importJournal, mergeEvents, migrationEvents, replayJournal } from '../src/core/journal.js'
import { localDateStr } from '../src/core/srs.js'

const MONDAY = '2026-11-30'
const SUNDAY = addDays(MONDAY, 6)
let seq = 0
const on = (day, hour = 10) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00`).getTime()
const event = (kind, day, data, { xp = 0, hour = 10, id = `e${++seq}` } = {}) => ({ id, at: on(day, hour), day, kind, xp, data })
const puzzle = (day, ref, data = {}, options) => event('puzzle', day, { ref, result: 'solved', errors: 0, aided: false, mode: 'mixed', theme: null, cat: 'attack', ...data }, options)
const line = (day, o, options) => event('line', day, { o, l: 'x', ph: 'new', err: 1, combo: 0 }, options)
const MATCHING = {
  0: { mode: 'mate1', theme: 'mateIn1' },
  1: { mode: 'mate1-timed', theme: 'mateIn1' },
  2: { mode: 'theme', theme: 'fork', cat: 'tactics' },
  4: { mode: 'mate1-series', theme: 'mateIn1' },
  5: { mode: 'defense', cat: 'defense' },
  6: { mode: 'theme', theme: 'endgame', cat: 'technique' },
}
const weekday = (k) => addDays(SUNDAY, k === 0 ? 0 : k - 7)
const solve = (day, count, data) => Array.from({ length: count }, (_, i) => puzzle(day, `${day}-${i}`, data))
const derive = (events, day = MONDAY, hour = 12) => deriveGame(events, { now: on(day, hour) })
const shuffle = (events, seed) => {
  const rand = createRng(seed)
  return events.map((e) => [rand(), e]).sort((a, b) => a[0] - b[0]).map(([, e]) => e)
}

describe('daily challenge rule', () => {
  test('1 theme per weekday, with the approved target, reward, scene and link', () => {
    expect(DAILY_START).toBe(MONDAY)
    expect(DAILIES.map((d) => [d.id, d.target, d.xp, d.scene, d.href])).toEqual([
      ['king', 5, 120, 'daily', '#/exercises/mate1'],
      ['clock', 8, 60, 'timed', '#/exercises/mate1-timed'],
      ['forks', 5, 60, 'tactics', '#/exercises/theme/fork'],
      ['opening', 1, 90, 'opening', null],
      ['duel', 10, 70, 'arena', '#/exercises/mate1-series'],
      ['hold', 5, 60, 'defense', '#/exercises/defense'],
      ['endings', 5, 70, 'technique', '#/exercises/theme/endgame'],
    ])
    expect(dailyOf(SUNDAY).id).toBe('king')
    expect(dailyOf(MONDAY).id).toBe('clock')
    expect(dailyOf(weekday(6)).id).toBe('endings')
  })

  for (const [key, data] of Object.entries(MATCHING)) {
    const k = Number(key)
    const { target, xp, id } = DAILIES[k]
    test(`${id}: pays ${xp} XP at the target, not 1 puzzle earlier`, () => {
      const day = weekday(k)
      const almost = derive(solve(day, target - 1, data), day)
      expect(almost.today.daily).toMatchObject({ id, progress: target - 1, done: false })
      expect(almost.today.questXp).toBe(0)
      const done = derive(solve(day, target, data), day)
      expect(done.today.daily).toMatchObject({ id, progress: target, done: true })
      expect(done.today.questXp).toBe(xp)
      expect(done.counters.quests).toBe(1)
      expect(derive(solve(day, target + 3, data), day).today).toMatchObject({ questXp: xp, daily: { progress: target } })
    })
    test(`${id}: the same puzzles on any other weekday do not count`, () => {
      for (const other of [0, 1, 2, 3, 4, 5, 6]) {
        // A mate in 1 of any mode also counts on Sunday.
        if (other === k || (other === 0 && data.theme === 'mateIn1')) continue
        expect(derive(solve(weekday(other), 12, data), weekday(other)).today.daily.progress).toBe(0)
      }
    })
  }

  test('a mate in 1 counts on Sunday by mode or by theme', () => {
    expect(dailyCounts([puzzle(SUNDAY, 'a', { mode: 'mate1' }), puzzle(SUNDAY, 'b', { mode: 'theme', theme: 'mateIn1' })]).get(SUNDAY)).toBe(2)
  })
  test('the day before and the day after are separate', () => {
    const data = MATCHING[1]
    const events = [...solve(addDays(MONDAY, 6), 4, data), ...solve(addDays(MONDAY, 8), 4, data), ...solve(addDays(MONDAY, 7), 3, data)]
    expect(derive(events, addDays(MONDAY, 7)).today.daily.progress).toBe(3)
    expect(derive(solve(MONDAY, 8, data), addDays(MONDAY, 1)).today.daily).toMatchObject({ id: 'forks', progress: 0 })
  })
  test('each puzzle counts once a day', () => {
    expect(derive([...solve(MONDAY, 7, MATCHING[1]), ...solve(MONDAY, 7, MATCHING[1])]).today.daily.progress).toBe(7)
  })
  test('a hint or a mistake is refused on Sunday, Monday and Thursday only', () => {
    for (const [k, data] of Object.entries(MATCHING)) {
      const day = weekday(Number(k))
      const allowed = ['2', '5', '6'].includes(k) ? 1 : 0
      expect(derive([puzzle(day, 'a', { ...data, aided: true })], day).today.daily.progress).toBe(allowed)
      expect(derive([puzzle(day, 'a', { ...data, errors: 1 })], day).today.daily.progress).toBe(allowed)
      expect(derive([puzzle(day, 'a', { ...data, result: 'failed' })], day).today.daily.progress).toBe(0)
    }
  })
  test('events written before mode and theme existed are valid and do not count', () => {
    const old = (day, ref) => event('puzzle', day, { ref, result: 'solved', errors: 0, aided: false, cat: 'defense' })
    const friday = weekday(5)
    const g = derive([old(friday, 'a'), old(friday, 'b')], friday)
    expect(g.today.daily.progress).toBe(0)
    expect(g.today.puzzlesSolved).toBe(2)
    expect(derive([event('puzzle', friday, {}), event('puzzle', friday, undefined), puzzle(friday, undefined, MATCHING[5])], friday).today.daily.progress).toBe(0)
  })
  test('Wednesday: 1 finished line of an opening never played before that day', () => {
    const day = weekday(3)
    const before = addDays(day, -1)
    const history = event('history', '1970-01-01', { openings: ['caro'] })
    expect(derive([line(day, 'caro')], day).today.daily).toMatchObject({ id: 'opening', progress: 1, done: true })
    expect(derive([line(day, 'caro'), line(day, 'caro'), line(day, 'slav')], day).today.questXp).toBe(90)
    expect(derive([line(before, 'caro'), line(day, 'caro')], day).today.daily.progress).toBe(0)
    expect(derive([history, line(day, 'caro')], day).today.daily.progress).toBe(0)
    expect(derive([line(addDays(day, 1), 'caro')], addDays(day, 1)).today.daily.progress).toBe(0)
  })
  test('Wednesday compares local days, even when a later timestamp carries an earlier day', () => {
    const day = weekday(3)
    const travel = { ...line(addDays(day, -1), 'caro'), at: on(day, 14) }
    expect(dailyCounts([line(day, 'caro'), travel]).get(day)).toBeUndefined()
  })
})

describe('nothing changes before the start day', () => {
  test('days before 2026-11-30 never count and have no challenge', () => {
    const sunday = addDays(MONDAY, -1)
    const g = derive(solve(sunday, 8, MATCHING[0]), sunday)
    expect(g.today.daily).toBeNull()
    expect(g.today.questXp).toBe(0)
    expect(derive(solve(sunday, 8, MATCHING[0])).counters.quests).toBe(0)
  })
  test('an earlier journal keeps the exact XP, level and trophies, double chest included', () => {
    const events = []
    for (let k = 1; k <= 30; k++) {
      const day = addDays(MONDAY, -k)
      const w = new Date(on(day)).getDay()
      events.push(line(day, `o${k % 4}`, { xp: 10 }), ...Array.from({ length: 10 }, (_, i) => puzzle(day, `${day}-${i}`, MATCHING[w] || {}, { xp: 10 })))
    }
    const day = addDays(MONDAY, -2)
    for (const id of ['phone', 'mac']) events.push(event('chest', day, { reward: { kind: 'xp', xp: 40 } }, { xp: 40, id }))
    const g = derive(events)
    // 30 lines and 300 puzzles at 10 XP, plus both chest events, as before this feature.
    expect(g.xp - g.achievements.reduce((sum, a) => sum + a.xp, 0)).toBe(3300 + 80)
    expect(g.counters).toMatchObject({ quests: 0, chests: 1 })
  })
})

describe('order and devices', () => {
  const day = weekday(4)
  const events = [
    ...solve(day, 10, MATCHING[4]), ...solve(MONDAY, 8, MATCHING[1]), line(weekday(3), 'caro'),
    event('dailyChest', day, { reward: dailyChestReward(day) }, { xp: dailyChestReward(day).xp, hour: 11 }),
  ]
  test('any order gives the same game', () => {
    const ref = derive(events, day)
    expect(ref.today.daily.done).toBe(true)
    expect(ref.counters.quests).toBe(3)
    for (let k = 0; k < 20; k++) {
      const g = derive(shuffle(events, `order-${k}`), day)
      expect([g.xp, g.today.daily, g.streak, g.achievements]).toEqual([ref.xp, ref.today.daily, ref.streak, ref.achievements])
    }
  })
  test('2 merged devices that both finish the challenge earn it once', () => {
    const mac = solve(day, 10, MATCHING[4])
    const phone = solve(day, 10, MATCHING[4])
    const migrate = (list, device) => migrationEvents({ activity: list }, device)
    const merged = replayJournal(mergeEvents(migrate(mac, 'mac'), migrate(phone, 'phone'))).activity
    expect(merged).toHaveLength(20)
    expect(derive(merged, day).today).toMatchObject({ questXp: 70, daily: { progress: 10 } })
  })
})

describe('daily chest', () => {
  const chest = (kind, reward, options) => event(kind, MONDAY, { reward }, { xp: reward.xp, hour: 11, ...options })
  const won = solve(MONDAY, 8, MATCHING[1])
  const quests = event('quests', MONDAY, { list: [{ id: 'q', kind: 'puzzles', target: 1, xp: 15 }] }, { hour: 8 })
  const coins = { kind: 'xp', xp: 45 }

  test('its draw is reproducible and independent from the quest chest', () => {
    const days = Array.from({ length: 400 }, (_, k) => addDays(MONDAY, k))
    expect(dailyChestReward(MONDAY)).toEqual(dailyChestReward(MONDAY))
    expect(new Set(days.map((d) => dailyChestReward(d).kind))).toEqual(new Set(['xp', 'freeze', 'boost', 'jackpot']))
    expect(days.filter((d) => JSON.stringify(dailyChestReward(d)) !== JSON.stringify(chestReward(d))).length).toBeGreaterThan(200)
  })
  test('it opens after the challenge, whatever the quests', () => {
    expect(derive(won.slice(1)).today.daily.chest).toEqual({ opened: null, available: false })
    expect(derive(won).today).toMatchObject({ daily: { chest: { opened: null, available: true } }, chest: { available: false } })
    expect(derive([...won, chest('dailyChest', coins)]).today.daily.chest).toEqual({ opened: coins, available: false })
  })
  test('the 2 chests of a day are independent and both pay', () => {
    const base = [quests, ...won]
    const before = derive(base)
    expect(before.today.chest.available).toBe(true)
    const daily = derive([...base, chest('dailyChest', coins)])
    expect(daily.today.chest).toEqual({ opened: null, available: true })
    const quest = derive([...base, chest('chest', { kind: 'xp', xp: 30 })])
    expect(quest.today.daily.chest.available).toBe(true)
    const both = derive([...base, chest('dailyChest', coins), chest('chest', { kind: 'xp', xp: 30 }, { hour: 12 })])
    expect(both.today.xp - before.today.xp).toBe(75)
    expect(both.counters.chests).toBe(2)
    expect(both.today.chest.opened.xp).toBe(30)
    expect(both.today.daily.chest.opened.xp).toBe(45)
  })
  test('opened on 2 devices, it pays and counts once', () => {
    const one = derive([...won, chest('dailyChest', coins)])
    const two = derive([...won, chest('dailyChest', coins), chest('dailyChest', coins, { hour: 12 })])
    expect([two.xp, two.today.xp, two.counters.chests]).toEqual([one.xp, one.today.xp, one.counters.chests])
  })
  test('both chests can give a freeze or double XP', () => {
    const freeze = { kind: 'freeze', xp: 0 }
    expect(derive([...won, chest('dailyChest', freeze), chest('chest', freeze)]).streak.freezes).toBe(2)
    const boost = { kind: 'boost', xp: 0, minutes: 15 }
    expect(deriveGame([...won, chest('dailyChest', boost)], { now: on(MONDAY, 11) + 60000 }).boost).not.toBeNull()
  })
  test('the journal keeps the event through migration, backup and replay', () => {
    const original = chest('dailyChest', coins)
    expect(canonicalActivity(original)).toEqual(original)
    const restored = importJournal(exportJournal(migrationEvents({ activity: [original] }, 'mac')))
    expect(replayJournal(restored).activity).toEqual([original])
  })
})

test('daily XP feeds the goal of the day and never makes a day active by itself', () => {
  const g = deriveGame(solve(MONDAY, 8, MATCHING[1]), { now: on(MONDAY, 12), goal: 60 })
  expect(g.today).toMatchObject({ xp: 60, goalMet: true })
  expect(g.counters.goalDays).toBe(1)
  expect(deriveGame([event('dailyChest', MONDAY, { reward: { kind: 'xp', xp: 20 } }, { xp: 20 })], { now: on(MONDAY, 12) }).streak.todayActive).toBe(false)
})

describe('time left and clock changes', () => {
  // Bun ignores a later change once TZ has been deleted, so the default is restored by name.
  const zone = process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone
  afterEach(() => { process.env.TZ = zone })
  test('counts down to local midnight', () => {
    expect(msToMidnight(new Date(2026, 10, 30, 15, 20).getTime())).toBe((8 * 60 + 40) * 60000)
    expect(msToMidnight(new Date(2026, 10, 30).getTime())).toBe(24 * 3600000)
  })
  test('a 23 h or 25 h day keeps its weekday, its events and its midnight', () => {
    process.env.TZ = 'Europe/Paris'
    const spring = new Date(2027, 2, 28, 0, 30).getTime()
    const autumn = new Date(2027, 9, 31, 0, 30).getTime()
    expect(msToMidnight(spring)).toBe(22.5 * 3600000)
    expect(msToMidnight(autumn)).toBe(24.5 * 3600000)
    for (const start of [spring, autumn]) {
      const day = localDateStr(start)
      expect(dailyOf(day).id).toBe('king')
      const spread = [0, 2, 5, 12, 22].map((h, i) => ({ ...newEvent('puzzle', { at: start + h * 3600000, data: { ref: `p${i}`, result: 'solved', errors: 0, aided: false, mode: 'mate1', theme: 'mateIn1' } }) }))
      expect(deriveGame(spread, { now: start + 22 * 3600000 }).today.daily).toMatchObject({ id: 'king', done: true })
    }
  })
})

test('a corrupted day never stops the game from loading', () => {
  for (const day of ['2026-13-40', 'zzz']) {
    const events = [{ id: day, at: 1, day, kind: 'puzzle', xp: 10, data: { ref: 'a', mode: 'mate1', result: 'solved' } }]
    expect(dailyCounts(events).size).toBe(0)
    expect(deriveGame(events).xp).toBeGreaterThanOrEqual(10)
  }
})
