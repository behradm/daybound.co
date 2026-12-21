/**
 * The geometry of a week of availability, shared by the schedule list's week
 * glance and the editor's day timelines: which day comes first, which hours
 * the time axis spans, where a window sits on it and which hours get a label.
 */

import type { DayWindow, WeeklySchedule } from './types.js'

/** `WeeklySchedule` is indexed from Sunday; the pages show the week from Monday. */
export const MONDAY_FIRST: readonly number[] = [1, 2, 3, 4, 5, 6, 0]

export interface Axis {
  startMinute: number
  endMinute: number
}

const DAY_MINUTES = 24 * 60

/** The hours the editor always offers to drag into, whether or not any are used yet. */
export const EDITOR_HOURS: Axis = { startMinute: 6 * 60, endMinute: 22 * 60 }

const EMPTY_WEEK_AXIS: Axis = { startMinute: 8 * 60, endMinute: 18 * 60 }

/**
 * Whole hours from one before the earliest start to one after the latest end,
 * so no bar is flush with an edge, widened to cover `atLeast` when given.
 */
export function weekAxis(weekly: WeeklySchedule, atLeast?: Axis): Axis {
  const windows = weekly.flat()
  if (windows.length === 0) return atLeast ?? EMPTY_WEEK_AXIS
  const earliest = Math.min(...windows.map((w) => w.startMinute))
  const latest = Math.max(...windows.map((w) => w.endMinute))
  const startMinute = Math.max(0, Math.floor(earliest / 60) * 60 - 60)
  const endMinute = Math.min(DAY_MINUTES, Math.ceil(latest / 60) * 60 + 60)
  if (!atLeast) return { startMinute, endMinute }
  return {
    startMinute: Math.min(startMinute, atLeast.startMinute),
    endMinute: Math.max(endMinute, atLeast.endMinute),
  }
}

/** How far along the axis `minute` falls, in percent; minutes outside it sit on its edge. */
export function axisPercent(axis: Axis, minute: number): number {
  const clamped = Math.min(Math.max(minute, axis.startMinute), axis.endMinute)
  return round2(((clamped - axis.startMinute) / (axis.endMinute - axis.startMinute)) * 100)
}

/** A window's start and length along the axis, in percent. */
export function windowSpan(axis: Axis, w: DayWindow): { offset: number; size: number } {
  const offset = axisPercent(axis, w.startMinute)
  return { offset, size: round2(axisPercent(axis, w.endMinute) - offset) }
}

const TICK_HOURS = [1, 2, 3, 4, 6, 12]

/** The whole hours to label, on the finest even step that keeps to `maxLabels`. */
export function hourTicks(axis: Axis, maxLabels: number): number[] {
  const firstHour = Math.ceil(axis.startMinute / 60)
  const lastHour = Math.floor(axis.endMinute / 60)
  const step =
    TICK_HOURS.find((s) => Math.floor(lastHour / s) - Math.ceil(firstHour / s) + 1 <= maxLabels) ?? 24
  const ticks: number[] = []
  for (let hour = Math.ceil(firstHour / step) * step; hour <= lastHour; hour += step) ticks.push(hour * 60)
  return ticks
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}
