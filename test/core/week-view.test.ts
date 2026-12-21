import { describe, expect, it } from 'vitest'
import type { WeeklySchedule } from '../../src/core/domain/types.js'
import { EDITOR_HOURS, MONDAY_FIRST, axisPercent, hourTicks, weekAxis, windowSpan } from '../../src/core/domain/week-view.js'

const h = (hours: number): number => hours * 60

function week(days: Partial<Record<number, Array<[number, number]>>>): WeeklySchedule {
  const weekly: WeeklySchedule = [[], [], [], [], [], [], []]
  for (const [day, ranges] of Object.entries(days)) {
    weekly[Number(day)] = ranges!.map(([s, e]) => ({ startMinute: s, endMinute: e }))
  }
  return weekly
}

describe('MONDAY_FIRST', () => {
  it('starts on Monday and ends on Sunday, the data index of each', () => {
    expect(MONDAY_FIRST).toEqual([1, 2, 3, 4, 5, 6, 0])
  })
})

describe('weekAxis', () => {
  it('spans the hours in use plus one either side', () => {
    expect(weekAxis(week({ 1: [[h(9), h(17)]], 3: [[h(8), h(12)], [h(13), h(19)]] }))).toEqual({
      startMinute: h(7),
      endMinute: h(20),
    })
  })

  it('rounds out to whole hours', () => {
    expect(weekAxis(week({ 2: [[h(9) + 30, h(16) + 15]] }))).toEqual({ startMinute: h(8), endMinute: h(18) })
  })

  it('stays within the day', () => {
    expect(weekAxis(week({ 5: [[0, h(24)]] }))).toEqual({ startMinute: 0, endMinute: h(24) })
  })

  it('draws an empty week on a working day', () => {
    expect(weekAxis(week({}))).toEqual({ startMinute: h(8), endMinute: h(18) })
  })

  it('never narrows below the hours it is asked to cover', () => {
    expect(weekAxis(week({ 1: [[h(9), h(17)]] }), EDITOR_HOURS)).toEqual(EDITOR_HOURS)
    expect(weekAxis(week({ 1: [[h(5), h(23)]] }), EDITOR_HOURS)).toEqual({ startMinute: h(4), endMinute: h(24) })
    expect(weekAxis(week({}), EDITOR_HOURS)).toEqual(EDITOR_HOURS)
  })
})

describe('windowSpan', () => {
  const axis = { startMinute: h(8), endMinute: h(18) }

  it('places a window by percent of the axis', () => {
    expect(windowSpan(axis, { startMinute: h(9), endMinute: h(17) })).toEqual({ offset: 10, size: 80 })
    expect(windowSpan(axis, { startMinute: h(12) + 20, endMinute: h(13) })).toEqual({ offset: 43.33, size: 6.67 })
  })

  it('clips a window that runs past the axis', () => {
    expect(windowSpan(axis, { startMinute: h(6), endMinute: h(10) })).toEqual({ offset: 0, size: 20 })
    expect(axisPercent(axis, h(23))).toBe(100)
  })
})

describe('hourTicks', () => {
  it('labels every hour when they fit', () => {
    expect(hourTicks({ startMinute: h(9), endMinute: h(13) }, 5)).toEqual([h(9), h(10), h(11), h(12), h(13)])
  })

  it('steps to round hours to keep within the limit', () => {
    expect(hourTicks({ startMinute: h(8), endMinute: h(18) }, 4)).toEqual([h(9), h(12), h(15), h(18)])
    expect(hourTicks(EDITOR_HOURS, 9)).toEqual([6, 8, 10, 12, 14, 16, 18, 20, 22].map(h))
    expect(hourTicks({ startMinute: 0, endMinute: h(24) }, 5)).toEqual([0, 6, 12, 18, 24].map(h))
  })

  it('skips the part hours at either end of the axis', () => {
    expect(hourTicks({ startMinute: h(7) + 30, endMinute: h(10) + 30 }, 5)).toEqual([h(8), h(9), h(10)])
  })
})
