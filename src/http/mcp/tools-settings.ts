/**
 * Settings over MCP: meeting types, working hours and days off, the booking
 * page look, and profile basics.
 *
 * **One set of rules.** Every change runs through the function the dashboard
 * itself validates with — `validateEventType`, `parseWeeklyDraft`,
 * `parseOverrides`, `lookPresetFromForm`, `lookTextFromForm`,
 * `parseHexColor`, `validateProfileFields` — so a rule the dashboard enforces
 * is enforced here, by the same code, with the same message. The tools only
 * translate a model's structured arguments into the shape those functions
 * already take.
 *
 * **Same reach as the dashboard.** Personal settings are the caller's own.
 * A team's event types and look change only for a team admin (or the
 * instance admin), the dashboard's `canManageTeam`. Nothing destructive is
 * offered: no deleting meeting types, schedules, teams or the account, no
 * removing teammates, no API keys.
 */

import { z } from 'zod'
import {
  AVATAR_SHAPES,
  PROFILE_CARDS,
  PROFILE_DEFAULTS,
  PROFILE_DESCRIPTION_MAX,
  profileCardChanges,
} from '../../core/domain/profile-card.js'
import type { EventType, EventTypeQuestion, Schedule, Team, User, WeeklySchedule } from '../../core/domain/types.js'
import type { Repositories } from '../../ports.js'
import { slugify } from '../../core/domain/booking-service.js'
import { isValidTimeZone, parseLocalDate } from '../../core/time/zone.js'
import { canManageTeam } from '../../core/domain/teams.js'
import {
  LOOK_COLOR_ERROR,
  lookPresetFromForm,
  lookTextFromForm,
  parseHexColor,
  type LookFields,
} from '../../core/domain/booking-look.js'
import { LOOK_MEDIA, lookMedia, lookMediaFromForm } from '../../core/domain/look-media.js'
import { LOOK_FONTS, LOOK_PRESETS, lookPreset } from '../../core/domain/look-presets.js'
import { API_SCOPE_READ, API_SCOPE_WRITE, canEditEventType, ownsEventType } from '../api/rest.js'
import { notifyNewHosts } from '../host-notifications.js'
import { validateEventType, validateProfileFields } from '../dashboard-routes.js'
import {
  MAX_RANGES_PER_DAY,
  formatQuestions,
  formatWindows,
  parseOverrides,
  parseQuestions,
  parseWeeklyDraft,
  type WeeklyDayDraft,
} from '../pages/dashboard.js'
import {
  defineTool,
  fieldErrors,
  managesTeam,
  text,
  toolError,
  trimSlash,
  type Tool,
  type ToolDeps,
} from './common.js'

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const
type DayName = (typeof DAYS)[number]

/** Same cap as REST's `overridesSchema`: a year of single-day overrides, and then some. */
const MAX_OVERRIDES = 370

// ---------------------------------------------------------------------------
// Shapes shown to the model
// ---------------------------------------------------------------------------

function questionsOut(questions: EventTypeQuestion[]) {
  return questions.map((q) => ({ label: q.label, type: q.type, required: q.required, ...(q.options && q.options.length > 0 ? { options: q.options } : {}) }))
}

async function eventTypeOut(deps: ToolDeps, et: EventType): Promise<Record<string, unknown>> {
  const { repos, user } = deps.auth
  const team = et.ownerTeamId ? await repos.teams.byId(et.ownerTeamId) : null
  const ownerSlug = team ? team.slug : user.slug
  return {
    id: et.id,
    title: et.title,
    slug: et.slug,
    bookingUrl: `${trimSlash(deps.ports.config.baseUrl)}/${ownerSlug}/${et.slug}`,
    active: et.active,
    owner: team ? { teamId: team.id, teamName: team.name } : 'you',
    schedulingType: et.schedulingType,
    description: et.description,
    durationMinutes: et.durationMinutes,
    location: { type: et.locationType, value: et.locationValue },
    questions: questionsOut(et.questions),
    slotIntervalMinutes: et.slotIntervalMinutes,
    bufferBeforeMinutes: et.bufferBeforeMinutes,
    bufferAfterMinutes: et.bufferAfterMinutes,
    minNoticeMinutes: et.minNoticeMinutes,
    maxHorizonDays: et.maxHorizonDays,
    maxPerDay: et.maxPerDay,
    scheduleId: et.scheduleId,
    canEdit: await canEditEventType(repos, user, et),
  }
}

function weeklyOut(weekly: WeeklySchedule): Record<DayName, string[]> {
  const out = {} as Record<DayName, string[]>
  DAYS.forEach((day, i) => {
    out[day] = (weekly[i] ?? []).map((w) => formatWindows([w]))
  })
  return out
}

function scheduleOut(s: Schedule): Record<string, unknown> {
  return {
    scheduleId: s.id,
    name: s.name,
    isDefault: s.isDefault,
    timezone: s.timezone,
    weekly: weeklyOut(s.weekly),
    overrides: [...s.overrides]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((o) => ({ date: o.date, ...(o.windows.length === 0 ? { dayOff: true } : { ranges: o.windows.map((w) => formatWindows([w])) }) })),
  }
}

function lookOut(fields: LookFields): Record<string, unknown> {
  return {
    look: fields.bookingPreset ?? null,
    media: lookMedia(fields.bookingMedia)?.id ?? null,
    accent: fields.bookingAccent ?? null,
    background: fields.bookingBackground ?? null,
    font: fields.bookingFont ?? null,
    headline: fields.bookingHeadline ?? null,
    note: fields.bookingNote ?? null,
    hasBackgroundImage: Boolean(fields.bookingBackgroundImageKey),
    hasLogo: Boolean(fields.bookingLogoKey),
    hasBackgroundVideo: Boolean(fields.bookingVideoKey),
  }
}

function profileOut(deps: ToolDeps, user: User): Record<string, unknown> {
  return {
    name: user.name,
    email: user.email,
    timezone: user.tz,
    jobTitle: user.jobTitle,
    company: user.company,
    companyUrl: user.companyUrl,
    profileDescription: user.profileDescription ?? null,
    profileCard: user.profileCard ?? PROFILE_DEFAULTS.profileCard,
    avatarShape: user.avatarShape ?? PROFILE_DEFAULTS.avatarShape,
    slug: user.slug,
    bookingPageUrl: `${trimSlash(deps.ports.config.baseUrl)}/${user.slug}`,
  }
}

// ---------------------------------------------------------------------------
// Translating structured arguments into the dashboard's own input shapes
// ---------------------------------------------------------------------------

const questionArg = z
  .object({
    label: z.string().trim().min(1).max(200),
    type: z.enum(['text', 'textarea', 'select']).default('text'),
    required: z.boolean().default(false),
    options: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
  })
  .strict()

/**
 * The questions as the dashboard's questions box would hold them. The box is
 * `Label | type | required | a, b` per line, so a label with a `|` or an
 * option with a comma cannot be written there either — refused, not mangled.
 */
function questionsText(questions: Array<z.infer<typeof questionArg>>): { ok: true; text: string } | { ok: false; error: string } {
  for (const q of questions) {
    if (/[|\n\r]/.test(q.label)) return { ok: false, error: `questions: "${q.label}" — a label cannot contain "|" or a line break` }
    for (const o of q.options ?? []) {
      if (/[|,\n\r]/.test(o)) return { ok: false, error: `questions: option "${o}" cannot contain "|", a comma or a line break` }
    }
    if (q.type === 'select' && (q.options ?? []).length === 0) {
      return { ok: false, error: `questions: "${q.label}" is a select and needs at least one option` }
    }
  }
  const asQuestions: EventTypeQuestion[] = questions.map((q) => ({ id: '', label: q.label, type: q.type, required: q.required, ...(q.options ? { options: q.options } : {}) }))
  return { ok: true, text: formatQuestions(asQuestions) }
}

/** "09:00-17:00" → the editor's {start, end}; anything else is one bad row the parser will name. */
function rangeDraft(range: string): { start: string; end: string } {
  const parts = range.split('-')
  if (parts.length !== 2) return { start: range, end: '' }
  return { start: parts[0]!.trim(), end: parts[1]!.trim() }
}

const rangeArg = z.string().trim().min(3).max(20)
const dayRanges = z.array(rangeArg).max(MAX_RANGES_PER_DAY)

// ---------------------------------------------------------------------------
// Event types
// ---------------------------------------------------------------------------

const minutes = z.number().int()
const eventTypeFieldArgs = {
  title: z.string().trim().min(1).max(200),
  slug: z.string().trim().min(1).max(64),
  description: z.string().max(5000),
  durationMinutes: minutes,
  locationType: z.enum(['google_meet', 'custom_link', 'phone', 'in_person']),
  locationValue: z.string().trim().max(500).nullable(),
  questions: z.array(questionArg).max(20),
  active: z.boolean(),
  slotIntervalMinutes: minutes.nullable(),
  bufferBeforeMinutes: minutes,
  bufferAfterMinutes: minutes,
  minNoticeMinutes: minutes,
  maxHorizonDays: minutes,
  maxPerDay: minutes.nullable(),
  scheduleId: z.string().min(1).max(64).nullable(),
}

const createEventTypeArgs = z
  .object({
    ...eventTypeFieldArgs,
    slug: eventTypeFieldArgs.slug.optional(),
    description: eventTypeFieldArgs.description.optional(),
    locationType: eventTypeFieldArgs.locationType.optional(),
    locationValue: eventTypeFieldArgs.locationValue.optional(),
    questions: eventTypeFieldArgs.questions.optional(),
    active: eventTypeFieldArgs.active.optional(),
    slotIntervalMinutes: eventTypeFieldArgs.slotIntervalMinutes.optional(),
    bufferBeforeMinutes: eventTypeFieldArgs.bufferBeforeMinutes.optional(),
    bufferAfterMinutes: eventTypeFieldArgs.bufferAfterMinutes.optional(),
    minNoticeMinutes: eventTypeFieldArgs.minNoticeMinutes.optional(),
    maxHorizonDays: eventTypeFieldArgs.maxHorizonDays.optional(),
    maxPerDay: eventTypeFieldArgs.maxPerDay.optional(),
    scheduleId: eventTypeFieldArgs.scheduleId.optional(),
    teamId: z.string().min(1).max(64).optional(),
    schedulingType: z.enum(['round_robin', 'collective']).optional(),
  })
  .strict()

const updateEventTypeArgs = z
  .object({
    eventTypeId: z.string().min(1).max(128),
    title: eventTypeFieldArgs.title.optional(),
    slug: eventTypeFieldArgs.slug.optional(),
    description: eventTypeFieldArgs.description.optional(),
    durationMinutes: eventTypeFieldArgs.durationMinutes.optional(),
    locationType: eventTypeFieldArgs.locationType.optional(),
    locationValue: eventTypeFieldArgs.locationValue.optional(),
    questions: eventTypeFieldArgs.questions.optional(),
    active: eventTypeFieldArgs.active.optional(),
    slotIntervalMinutes: eventTypeFieldArgs.slotIntervalMinutes.optional(),
    bufferBeforeMinutes: eventTypeFieldArgs.bufferBeforeMinutes.optional(),
    bufferAfterMinutes: eventTypeFieldArgs.bufferAfterMinutes.optional(),
    minNoticeMinutes: eventTypeFieldArgs.minNoticeMinutes.optional(),
    maxHorizonDays: eventTypeFieldArgs.maxHorizonDays.optional(),
    maxPerDay: eventTypeFieldArgs.maxPerDay.optional(),
    scheduleId: eventTypeFieldArgs.scheduleId.optional(),
  })
  .strict()

const eventTypeIdArgs = z.object({ eventTypeId: z.string().min(1).max(128) }).strict()

/** JSON Schema for the editable fields, shared by create and update. */
const eventTypeFieldSchema: Record<string, unknown> = {
  title: { type: 'string', description: 'Shown to guests, up to 120 characters, e.g. "Intro call".' },
  slug: { type: 'string', description: 'The link\'s last part, lowercase letters, numbers and hyphens, e.g. "intro-call". Create: defaults from the title.' },
  description: { type: 'string', description: 'Shown on the booking page.' },
  durationMinutes: { type: 'integer', description: 'Meeting length, 5–1440 in steps of 5, e.g. 30.' },
  locationType: { type: 'string', enum: ['google_meet', 'custom_link', 'phone', 'in_person'], description: 'Where the meeting happens. google_meet needs a connected Google calendar.' },
  locationValue: { type: ['string', 'null'], description: 'The link (custom_link), phone number (phone) or address (in_person).' },
  questions: {
    type: 'array',
    description: 'The full list of extra questions for guests; replaces the current list. Name and email are always asked. Example: [{"label":"Company","type":"text","required":true},{"label":"Topic","type":"select","options":["Sales","Support"]}].',
    items: {
      type: 'object',
      properties: {
        label: { type: 'string' },
        type: { type: 'string', enum: ['text', 'textarea', 'select'] },
        required: { type: 'boolean' },
        options: { type: 'array', items: { type: 'string' } },
      },
      required: ['label'],
      additionalProperties: false,
    },
  },
  active: { type: 'boolean', description: 'false switches it off: the link stops taking bookings; existing bookings stay.' },
  slotIntervalMinutes: { type: ['integer', 'null'], description: 'Start-time step, a multiple of 5; null = the duration.' },
  bufferBeforeMinutes: { type: 'integer', description: 'Free time kept before each meeting, 0–240 in steps of 5.' },
  bufferAfterMinutes: { type: 'integer', description: 'Free time kept after each meeting, 0–240 in steps of 5.' },
  minNoticeMinutes: { type: 'integer', description: 'How soon a guest may book, 0–43200 minutes (30 days).' },
  maxHorizonDays: { type: 'integer', description: 'How far ahead a guest may book, 1–730 days.' },
  maxPerDay: { type: ['integer', 'null'], description: 'Most bookings per day, 1–100; null = no limit.' },
  scheduleId: { type: ['string', 'null'], description: 'Which of your schedules (list_schedules) sets the hours; null = your default. Personal meeting types only.' },
}

async function createEventType(deps: ToolDeps, input: z.infer<typeof createEventTypeArgs>) {
  const { repos, user } = deps.auth
  const ownerTeamId = input.teamId ?? null
  if (ownerTeamId === null && input.schedulingType !== undefined) {
    return toolError('schedulingType only applies to a team meeting type; also pass teamId.')
  }
  const qs = questionsText(input.questions ?? [])
  if (!qs.ok) return toolError(`The meeting type was not created — ${qs.error}`)
  const draft: EventType = {
    id: '',
    ownerUserId: ownerTeamId === null ? user.id : null,
    ownerTeamId,
    schedulingType: ownerTeamId === null ? 'personal' : (input.schedulingType ?? 'round_robin'),
    slug: input.slug ?? slugify(input.title),
    title: input.title,
    description: (input.description ?? '').trim(),
    // The dashboard form's own defaults (readEventTypeForm).
    durationMinutes: input.durationMinutes,
    slotIntervalMinutes: input.slotIntervalMinutes ?? null,
    bufferBeforeMinutes: input.bufferBeforeMinutes ?? 0,
    bufferAfterMinutes: input.bufferAfterMinutes ?? 0,
    minNoticeMinutes: input.minNoticeMinutes ?? 0,
    maxHorizonDays: input.maxHorizonDays ?? 60,
    maxPerDay: input.maxPerDay ?? null,
    locationType: input.locationType ?? 'google_meet',
    locationValue: input.locationValue || null,
    questions: parseQuestions(qs.text) ?? [],
    active: input.active ?? true,
    createdAt: 0,
    scheduleId: input.scheduleId ?? null,
  }
  const errors = await validateEventType(repos, user, draft, qs.text, null)
  if (Object.keys(errors).length > 0) return fieldErrors('The meeting type was not created', errors)

  const created = await repos.eventTypes.create({ ...draft, id: `evt_${deps.ports.crypto.randomToken(12)}` })
  if (created.ownerTeamId) {
    // Same as the dashboard: every member hosts a new team meeting type
    // until an admin narrows it, and each is told.
    const members = await repos.teams.members(created.ownerTeamId)
    await notifyNewHosts(
      deps.ports,
      repos,
      user,
      created,
      new Set(),
      members.map((m) => ({ userId: m.userId, required: true, scheduleId: null })),
    )
  }
  return text({ created: true, eventType: await eventTypeOut(deps, created) })
}

async function updateEventType(deps: ToolDeps, patch: z.infer<typeof updateEventTypeArgs>) {
  const { repos, user } = deps.auth
  const existing = await repos.eventTypes.byId(patch.eventTypeId)
  if (!existing || !(await ownsEventType(repos, user, existing))) {
    return toolError(`No meeting type with id "${patch.eventTypeId}". Call list_event_types for valid ids.`)
  }
  if (!(await canEditEventType(repos, user, existing))) {
    return toolError('Only an admin of the team that owns this meeting type can change it.')
  }
  const fields = Object.keys(patch).filter((k) => k !== 'eventTypeId')
  if (fields.length === 0) return toolError('Nothing to change: pass at least one field, e.g. {"eventTypeId": "…", "active": false}.')

  let questionsTextValue = ''
  let questions = existing.questions
  if (patch.questions !== undefined) {
    const qs = questionsText(patch.questions)
    if (!qs.ok) return toolError(`Nothing was changed — ${qs.error}`)
    questionsTextValue = qs.text
    questions = parseQuestions(qs.text) ?? []
  }
  const draft: EventType = {
    ...existing,
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.slug !== undefined ? { slug: patch.slug } : {}),
    ...(patch.description !== undefined ? { description: patch.description.trim() } : {}),
    ...(patch.durationMinutes !== undefined ? { durationMinutes: patch.durationMinutes } : {}),
    ...(patch.locationType !== undefined ? { locationType: patch.locationType } : {}),
    ...(patch.locationValue !== undefined ? { locationValue: patch.locationValue || null } : {}),
    ...(patch.active !== undefined ? { active: patch.active } : {}),
    ...(patch.slotIntervalMinutes !== undefined ? { slotIntervalMinutes: patch.slotIntervalMinutes } : {}),
    ...(patch.bufferBeforeMinutes !== undefined ? { bufferBeforeMinutes: patch.bufferBeforeMinutes } : {}),
    ...(patch.bufferAfterMinutes !== undefined ? { bufferAfterMinutes: patch.bufferAfterMinutes } : {}),
    ...(patch.minNoticeMinutes !== undefined ? { minNoticeMinutes: patch.minNoticeMinutes } : {}),
    ...(patch.maxHorizonDays !== undefined ? { maxHorizonDays: patch.maxHorizonDays } : {}),
    ...(patch.maxPerDay !== undefined ? { maxPerDay: patch.maxPerDay } : {}),
    ...(patch.scheduleId !== undefined ? { scheduleId: patch.scheduleId } : {}),
    questions,
  }
  const errors = await validateEventType(repos, user, draft, questionsTextValue, existing.id)
  if (Object.keys(errors).length > 0) return fieldErrors('Nothing was changed', errors)

  // Only the event type's own columns — never its host set, which this tool
  // does not offer to change.
  const { id: _id, createdAt: _createdAt, ownerUserId: _ou, ownerTeamId: _ot, schedulingType: _st, ...columns } = draft
  await repos.eventTypes.update(existing.id, columns)
  const updated = (await repos.eventTypes.byId(existing.id)) ?? draft
  return text({ updated: true, eventType: await eventTypeOut(deps, updated) })
}

const getEventType = defineTool({
  def: {
    name: 'get_event_type',
    title: 'Get a meeting type\'s settings',
    description: 'All settings of one meeting type (event type): title, link, duration, location, questions, buffers, notice, limits, on/off, and whether you can edit it. eventTypeId comes from list_event_types, e.g. "evt_a1b2c3d4e5f6".',
    inputSchema: {
      type: 'object',
      properties: { eventTypeId: { type: 'string', description: 'The `id` from list_event_types.' } },
      required: ['eventTypeId'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    scope: API_SCOPE_READ,
  },
  schema: eventTypeIdArgs,
  async run(deps, input) {
    const { repos, user } = deps.auth
    const et = await repos.eventTypes.byId(input.eventTypeId)
    if (!et || !(await ownsEventType(repos, user, et))) {
      return toolError(`No meeting type with id "${input.eventTypeId}". Call list_event_types for valid ids.`)
    }
    return text(await eventTypeOut(deps, et))
  },
})

const createEventTypeTool = defineTool({
  def: {
    name: 'create_event_type',
    title: 'Create a meeting type',
    description:
      'Create a new meeting type (event type) with its own booking link. Only title and durationMinutes are required; everything else uses the dashboard\'s defaults (Google Meet, no buffers, bookable up to 60 days ahead). Pass teamId to create it for a team you are an admin of; every member then hosts it. Example: {"title":"Intro call","durationMinutes":30,"locationType":"custom_link","locationValue":"https://zoom.us/j/123"}.',
    inputSchema: {
      type: 'object',
      properties: {
        ...eventTypeFieldSchema,
        teamId: { type: 'string', description: 'Create it for this team (get_profile lists your teams). You must be its admin.' },
        schedulingType: { type: 'string', enum: ['round_robin', 'collective'], description: 'Team only: round_robin (one free member) or collective (everyone together). Defaults to round_robin.' },
      },
      required: ['title', 'durationMinutes'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    scope: API_SCOPE_WRITE,
    settingsWrite: true,
  },
  schema: createEventTypeArgs,
  run: createEventType,
})

const updateEventTypeTool = defineTool({
  def: {
    name: 'update_event_type',
    title: 'Change a meeting type',
    description:
      'Change one or more settings of a meeting type; fields you leave out stay as they are. Switch it off with {"eventTypeId":"evt_…","active":false} and on again with active true. Changing the slug changes its booking link. Team meeting types can be changed by team admins only.',
    inputSchema: {
      type: 'object',
      properties: {
        eventTypeId: { type: 'string', description: 'The `id` from list_event_types, e.g. "evt_a1b2c3d4e5f6".' },
        ...eventTypeFieldSchema,
      },
      required: ['eventTypeId'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    scope: API_SCOPE_WRITE,
    settingsWrite: true,
  },
  schema: updateEventTypeArgs,
  run: updateEventType,
})

// ---------------------------------------------------------------------------
// Schedules: working hours and days off
// ---------------------------------------------------------------------------

/** The caller's schedule by id, or their default when no id is given. Only ever their own. */
async function ownSchedule(repos: Repositories, user: User, scheduleId: string | undefined): Promise<Schedule | null> {
  if (scheduleId !== undefined) return repos.availability.byId(user.id, scheduleId)
  return repos.availability.forUser(user.id)
}

function noSchedule(scheduleId: string | undefined) {
  return toolError(
    scheduleId === undefined
      ? 'You have no working-hours schedule yet. Open the dashboard\'s Availability page once to create it.'
      : `No schedule with id "${scheduleId}". Call list_schedules for valid ids.`,
  )
}

/**
 * Write a schedule and keep `users.tz` in step for the default one — the
 * booking page draws its calendar in `users.tz` (dashboard `saveSchedule`).
 */
async function saveSchedule(repos: Repositories, user: User, schedule: Schedule, patch: Partial<Pick<Schedule, 'name' | 'timezone' | 'weekly' | 'overrides'>>): Promise<Schedule> {
  await repos.availability.update(user.id, schedule.id, patch, user.id)
  if (schedule.isDefault && patch.timezone && patch.timezone !== user.tz) {
    await repos.users.update(user.id, { tz: patch.timezone })
  }
  return (await repos.availability.byId(user.id, schedule.id)) ?? { ...schedule, ...patch }
}

const scheduleIdProp = { type: 'string', description: 'Which schedule, e.g. "sch_a1b2c3d4e5f6" from list_schedules. Leave out for your default schedule.' }

const listSchedules = defineTool({
  def: {
    name: 'list_schedules',
    title: 'List working hours',
    description:
      'Your schedules (working hours): for each, its timezone, weekly hours per day as "HH:MM-HH:MM" ranges (an empty list = not available that day), and date overrides (a day off, or different hours on one date). Your default schedule applies to every meeting type that does not pick another.',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    scope: API_SCOPE_READ,
  },
  schema: z.object({}).strict(),
  async run(deps) {
    const { repos, user } = deps.auth
    const schedules = await repos.availability.listForUser(user.id)
    return text({ schedules: schedules.map(scheduleOut) })
  },
})

const weeklyArg = z
  .object(Object.fromEntries(DAYS.map((d) => [d, dayRanges.optional()])) as Record<DayName, z.ZodOptional<typeof dayRanges>>)
  .strict()

const updateScheduleArgs = z
  .object({
    scheduleId: z.string().min(1).max(64).optional(),
    name: z.string().max(200).optional(),
    timezone: z.string().max(64).optional(),
    weekly: weeklyArg.optional(),
  })
  .strict()

const updateScheduleTool = defineTool({
  def: {
    name: 'update_schedule',
    title: 'Change working hours',
    description:
      'Change weekly working hours, the timezone or the name of one of your schedules (your default if scheduleId is left out). In `weekly`, give only the days to change; each is a list of "HH:MM-HH:MM" ranges, [] means not available that day. Example: {"weekly":{"monday":["09:00-12:00","13:00-17:00"],"friday":[]},"timezone":"Europe/Berlin"}. Times snap inward to 5 minutes. Changing the default schedule\'s timezone also changes the timezone your booking page shows.',
    inputSchema: {
      type: 'object',
      properties: {
        scheduleId: scheduleIdProp,
        name: { type: 'string', description: 'Up to 120 characters.' },
        timezone: { type: 'string', description: 'IANA zone the hours are in, e.g. "America/New_York".' },
        weekly: {
          type: 'object',
          description: 'Days to change, by lowercase English name.',
          properties: Object.fromEntries(DAYS.map((d) => [d, { type: 'array', items: { type: 'string' }, description: `e.g. ["09:00-17:00"]` }])),
          additionalProperties: false,
        },
      },
      required: [],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    scope: API_SCOPE_WRITE,
    settingsWrite: true,
  },
  schema: updateScheduleArgs,
  async run(deps, input) {
    const { repos, user } = deps.auth
    const schedule = await ownSchedule(repos, user, input.scheduleId)
    if (!schedule) return noSchedule(input.scheduleId)
    if (input.name === undefined && input.timezone === undefined && input.weekly === undefined) {
      return toolError('Nothing to change: pass weekly, timezone or name.')
    }
    const errors: Record<string, string> = {}
    const patch: Partial<Pick<Schedule, 'name' | 'timezone' | 'weekly'>> = {}
    if (input.name !== undefined) {
      // The dashboard's schedule-name rule (saveSchedule/createSchedule).
      const name = input.name.trim()
      if (name === '' || name.length > 120) errors['name'] = 'Required, up to 120 characters'
      else patch.name = name
    }
    if (input.timezone !== undefined) {
      const tz = input.timezone.trim()
      if (!isValidTimeZone(tz)) errors['timezone'] = 'Not a recognised timezone name'
      else patch.timezone = tz
    }
    if (input.weekly !== undefined) {
      // Only the named days go through the dashboard's parser; the others
      // keep exactly what is stored, never a reformatted copy of it.
      const draft: WeeklyDayDraft[] = DAYS.map((d) => {
        const ranges = input.weekly![d]
        return ranges === undefined ? { enabled: false, ranges: [] } : { enabled: ranges.length > 0, ranges: ranges.map(rangeDraft) }
      })
      const parsed = parseWeeklyDraft(draft)
      for (const [key, message] of Object.entries(parsed.errors)) {
        const day = DAYS[Number(key.replace('day-', ''))] ?? key
        errors[day] = `${message} (use ranges like "09:00-17:00")`
      }
      const weekly = schedule.weekly.map((windows, i) => (input.weekly![DAYS[i]!] === undefined ? windows : parsed.weekly[i]!)) as WeeklySchedule
      patch.weekly = weekly
    }
    if (Object.keys(errors).length > 0) return fieldErrors('Nothing was changed', errors)
    const saved = await saveSchedule(repos, user, schedule, patch)
    return text({ updated: true, schedule: scheduleOut(saved) })
  },
})

const dateArg = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'a date like "2026-12-24"').refine((d) => parseLocalDate(d) !== null, 'not a real date')

const setOverrideArgs = z
  .object({
    scheduleId: z.string().min(1).max(64).optional(),
    date: dateArg,
    ranges: dayRanges.default([]),
  })
  .strict()

const setDateOverrideTool = defineTool({
  def: {
    name: 'set_date_override',
    title: 'Set a day off or special hours',
    description:
      'Override one date on a schedule (your default if scheduleId is left out): ranges [] (or left out) makes it a day off; ranges like ["10:00-14:00"] replace that day\'s usual hours. Replaces any earlier override on the same date. Example: {"date":"2026-12-24"} for a day off.',
    inputSchema: {
      type: 'object',
      properties: {
        scheduleId: scheduleIdProp,
        date: { type: 'string', description: 'The date in the schedule\'s timezone, e.g. "2026-12-24".' },
        ranges: { type: 'array', items: { type: 'string' }, description: 'Hours that day, e.g. ["10:00-14:00"]; empty = day off.' },
      },
      required: ['date'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    scope: API_SCOPE_WRITE,
    settingsWrite: true,
  },
  schema: setOverrideArgs,
  async run(deps, input) {
    const { repos, user } = deps.auth
    const schedule = await ownSchedule(repos, user, input.scheduleId)
    if (!schedule) return noSchedule(input.scheduleId)
    // One line in the dashboard's overrides box: `2026-12-24` alone is a day
    // off, `2026-12-24 10:00-14:00, 15:00-16:00` sets those hours.
    const parsed = parseOverrides(input.ranges.length === 0 ? input.date : `${input.date} ${input.ranges.join(', ')}`)
    const override = parsed?.[0]
    if (!parsed || parsed.length !== 1 || !override) {
      return toolError('Nothing was changed — ranges: use lines like "10:00-14:00", start before end.')
    }
    const rest = schedule.overrides.filter((o) => o.date !== input.date)
    if (rest.length + 1 > MAX_OVERRIDES) {
      return toolError(`This schedule already has ${rest.length} date overrides, the most it can hold. Remove old ones with remove_date_override first.`)
    }
    const saved = await saveSchedule(repos, user, schedule, { overrides: [...rest, override] })
    return text({ updated: true, schedule: scheduleOut(saved) })
  },
})

const removeOverrideArgs = z.object({ scheduleId: z.string().min(1).max(64).optional(), date: dateArg }).strict()

const removeDateOverrideTool = defineTool({
  def: {
    name: 'remove_date_override',
    title: 'Remove a day off or special hours',
    description: 'Remove the override on one date, so the usual weekly hours apply again. Example: {"date":"2026-12-24"}.',
    inputSchema: {
      type: 'object',
      properties: { scheduleId: scheduleIdProp, date: { type: 'string', description: 'e.g. "2026-12-24".' } },
      required: ['date'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    scope: API_SCOPE_WRITE,
    settingsWrite: true,
  },
  schema: removeOverrideArgs,
  async run(deps, input) {
    const { repos, user } = deps.auth
    const schedule = await ownSchedule(repos, user, input.scheduleId)
    if (!schedule) return noSchedule(input.scheduleId)
    if (!schedule.overrides.some((o) => o.date === input.date)) {
      return toolError(`There is no override on ${input.date}. list_schedules shows the dates that have one.`)
    }
    const saved = await saveSchedule(repos, user, schedule, { overrides: schedule.overrides.filter((o) => o.date !== input.date) })
    return text({ updated: true, schedule: scheduleOut(saved) })
  },
})

// ---------------------------------------------------------------------------
// Booking page look
// ---------------------------------------------------------------------------

/** The teams whose look this user may change: managed memberships, every team for the instance admin. */
async function lookTeams(repos: Repositories, user: User): Promise<Team[]> {
  if (user.role === 'admin') return repos.teams.list()
  const teams: Team[] = []
  for (const m of await repos.teams.memberships(user.id)) {
    if (!canManageTeam(user, m)) continue
    const team = await repos.teams.byId(m.teamId)
    if (team) teams.push(team)
  }
  return teams
}

const getLookTool = defineTool({
  def: {
    name: 'get_booking_look',
    title: 'Get the booking page look',
    description:
      'How your booking page looks — the ready-made look, accent and background colours, font, welcome headline and note — plus the same for each team you are an admin of, and every look, built-in background and font you can choose from (use their `id`).',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    scope: API_SCOPE_READ,
  },
  schema: z.object({}).strict(),
  async run(deps) {
    const { repos, user } = deps.auth
    const teams = await lookTeams(repos, user)
    return text({
      yours: lookOut(user),
      teams: teams.map((t) => ({ teamId: t.id, teamName: t.name, ...lookOut(t) })),
      looks: LOOK_PRESETS.map((p) => ({ id: p.id, name: p.name, description: p.tagline, scheme: p.scheme })),
      fonts: LOOK_FONTS.map((f) => ({ id: f.id, name: f.name, feel: f.feel })),
      media: LOOK_MEDIA.map(({ id, name, kind }) => ({ id, name, kind })),
      note: 'Set media to a library ID to use it instead of your uploads. Clear media to reveal them. Manage your own uploads in the dashboard.',
    })
  },
})

const nullableText = (max: number) => z.string().max(max * 4).nullable()

const updateLookArgs = z
  .object({
    teamId: z.string().min(1).max(64).optional(),
    look: z.string().max(64).nullable().optional(),
    media: z.string().max(24).nullable().optional(),
    accent: z.string().max(32).nullable().optional(),
    background: z.string().max(32).nullable().optional(),
    font: z.string().max(64).nullable().optional(),
    headline: nullableText(80).optional(),
    note: nullableText(280).optional(),
  })
  .strict()

const updateLookTool = defineTool({
  def: {
    name: 'update_booking_look',
    title: 'Change the booking page look',
    description:
      'Change your booking page look, or a team\'s (pass teamId; team admins only). Only the fields you pass change. `look` applies one of the ready-made looks from get_booking_look (e.g. "midnight") and resets the two colours to the look\'s own; null removes the look. Set `media` to a built-in photo or video id, or null to restore the previous upload or theme. Colours are "#rrggbb", e.g. "#1a73e8"; null removes one. `font` is a font id (e.g. "fraunces"), null for the look\'s own. `headline` (up to 80 characters) and `note` (up to 280) greet guests; null removes them. Example: {"look":"sunrise","headline":"Let\'s talk"}.',
    inputSchema: {
      type: 'object',
      properties: {
        teamId: { type: 'string', description: 'Change this team\'s look instead of yours.' },
        look: { type: ['string', 'null'], description: 'A look id from get_booking_look, or null to remove.' },
        media: { type: ['string', 'null'], description: 'A media id from get_booking_look. Null restores your uploaded background or theme.' },
        accent: { type: ['string', 'null'], description: 'Buttons and links, "#rrggbb".' },
        background: { type: ['string', 'null'], description: 'Page background, "#rrggbb".' },
        font: { type: ['string', 'null'], description: 'A font id from get_booking_look.' },
        headline: { type: ['string', 'null'], description: 'Welcome headline, one line.' },
        note: { type: ['string', 'null'], description: 'Welcome note, a few lines.' },
      },
      required: [],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    scope: API_SCOPE_WRITE,
    settingsWrite: true,
  },
  schema: updateLookArgs,
  async run(deps, input) {
    const { repos, user } = deps.auth
    let current: LookFields = user
    let team: Team | null = null
    if (input.teamId !== undefined) {
      team = await repos.teams.byId(input.teamId)
      if (!team || !(await managesTeam(repos, user, team.id))) {
        return toolError(`No team with id "${input.teamId}" that you are an admin of. get_booking_look lists the teams you can change.`)
      }
      current = team
    }
    const { teamId: _teamId, ...changes } = input
    if (Object.keys(changes).length === 0) return toolError('Nothing to change: pass look, media, accent, background, font, headline or note.')

    const errors: Record<string, string> = {}
    const patch: LookFields = {}
    // 1. A ready-made look first: applying one clears the colour overrides
    //    (lookPresetFromForm), so colours passed in the same call win.
    if (input.look !== undefined) {
      const result = lookPresetFromForm(input.look ?? '')
      if (!result.ok) errors['look'] = `${result.error} Valid ids: ${LOOK_PRESETS.map((p) => p.id).join(', ')}.`
      else Object.assign(patch, result.patch)
    }
    if (input.media !== undefined) {
      const result = lookMediaFromForm(input.media ?? '')
      if (!result.ok) errors['media'] = result.error
      else Object.assign(patch, result.patch)
    }
    // 2. Colours, with the dashboard's own colour check.
    for (const [field, key] of [['accent', 'bookingAccent'], ['background', 'bookingBackground']] as const) {
      const value = input[field]
      if (value === undefined) continue
      if (value === null || value === '') {
        patch[key] = null
        continue
      }
      const parsed = parseHexColor(value)
      if (!parsed) errors[field] = LOOK_COLOR_ERROR
      else patch[key] = parsed
    }
    // 3. Font and welcome text: the dashboard form posts all three together,
    //    so the ones not being changed are sent as they stand.
    if (input.font !== undefined || input.headline !== undefined || input.note !== undefined) {
      const result = lookTextFromForm({
        font: input.font !== undefined ? (input.font ?? '') : (current.bookingFont ?? ''),
        headline: input.headline !== undefined ? (input.headline ?? '') : (current.bookingHeadline ?? ''),
        note: input.note !== undefined ? (input.note ?? '') : (current.bookingNote ?? ''),
      })
      if (!result.ok) {
        for (const [field, message] of Object.entries(result.errors)) {
          if (message) errors[field] = field === 'font' ? `${message} Valid ids: ${LOOK_FONTS.map((f) => f.id).join(', ')}.` : message
        }
      } else {
        Object.assign(patch, result.patch)
      }
    }
    if (Object.keys(errors).length > 0) return fieldErrors('Nothing was changed', errors)

    if (team) await repos.teams.update(team.id, patch)
    else await repos.users.update(user.id, patch)
    const after = { ...current, ...patch }
    const preset = lookPreset(after.bookingPreset)
    return text({
      updated: true,
      ...(team ? { teamId: team.id, teamName: team.name } : {}),
      ...lookOut(after),
      ...(preset ? { lookName: preset.name } : {}),
    })
  },
})

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

const getProfileTool = defineTool({
  def: {
    name: 'get_profile',
    title: 'Get your profile',
    description: 'Your name, email, timezone, job title, company, profile description, card and photo shape, booking page link, and the teams you belong to with your role and team id.',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    scope: API_SCOPE_READ,
  },
  schema: z.object({}).strict(),
  async run(deps) {
    const { repos, user } = deps.auth
    const teams = []
    for (const m of await repos.teams.memberships(user.id)) {
      const team = await repos.teams.byId(m.teamId)
      if (team) teams.push({ teamId: team.id, name: team.name, role: m.role, isAdmin: canManageTeam(user, m), bookingPageUrl: `${trimSlash(deps.ports.config.baseUrl)}/${team.slug}` })
    }
    return text({ ...profileOut(deps, user), teams })
  },
})

const updateProfileArgs = z
  .object({
    name: z.string().max(500).optional(),
    jobTitle: z.string().max(500).nullable().optional(),
    company: z.string().max(500).nullable().optional(),
    companyUrl: z.string().max(800).nullable().optional(),
    profileDescription: z.string().max(1600).nullable().optional(),
    profileCard: z.enum(PROFILE_CARDS).optional(),
    avatarShape: z.enum(AVATAR_SHAPES).optional(),
    timezone: z.string().max(64).optional(),
  })
  .strict()

const updateProfileTool = defineTool({
  def: {
    name: 'update_profile',
    title: 'Change your profile',
    description:
      'Change your name, job title, company, company link, profile description, card, photo shape or timezone. Omit fields to keep them. Pass null to clear optional text. The timezone is your default working hours\' timezone and the one your booking page shows, e.g. "Europe/London". Example: {"company":"Acme Inc","companyUrl":"https://acme.com"}.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Your name as guests see it, up to 120 characters.' },
        jobTitle: { type: ['string', 'null'], description: 'e.g. "Founder", up to 120 characters.' },
        company: { type: ['string', 'null'], description: 'Up to 120 characters.' },
        companyUrl: { type: ['string', 'null'], description: 'A full link starting with https://.' },
        profileDescription: { type: ['string', 'null'], description: `Plain text on your public booking page, up to ${PROFILE_DESCRIPTION_MAX} characters.` },
        profileCard: { type: 'string', enum: PROFILE_CARDS, description: 'Your public profile card layout.' },
        avatarShape: { type: 'string', enum: AVATAR_SHAPES, description: 'The frame for your profile photo.' },
        timezone: { type: 'string', description: 'IANA zone, e.g. "Asia/Tokyo".' },
      },
      required: [],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    scope: API_SCOPE_WRITE,
    settingsWrite: true,
  },
  schema: updateProfileArgs,
  async run(deps, input) {
    const { repos, user } = deps.auth
    if (Object.keys(input).length === 0) return toolError('Nothing to change: pass name, jobTitle, company, companyUrl, profileDescription, profileCard, avatarShape or timezone.')
    const next = {
      name: (input.name ?? user.name).trim(),
      jobTitle: (input.jobTitle !== undefined ? (input.jobTitle ?? '') : (user.jobTitle ?? '')).trim(),
      company: (input.company !== undefined ? (input.company ?? '') : (user.company ?? '')).trim(),
      companyUrl: (input.companyUrl !== undefined ? (input.companyUrl ?? '') : (user.companyUrl ?? '')).trim(),
    }
    const card = profileCardChanges({
      profileDescription: input.profileDescription === null ? '' : input.profileDescription,
      profileCard: input.profileCard,
      avatarShape: input.avatarShape,
    })
    const formErrors = { ...validateProfileFields(next), ...card.errors }
    const errors: Record<string, string> = {}
    const names: Record<string, string> = {
      name: 'name', job_title: 'jobTitle', company: 'company', company_url: 'companyUrl',
      profile_description: 'profileDescription', profile_card: 'profileCard', avatar_shape: 'avatarShape',
    }
    for (const [key, message] of Object.entries(formErrors)) errors[names[key] ?? key] = message
    let timezone: string | null = null
    if (input.timezone !== undefined) {
      const tz = input.timezone.trim()
      if (!isValidTimeZone(tz)) errors['timezone'] = 'Not a recognised timezone name'
      else timezone = tz
    }
    if (Object.keys(errors).length > 0) return fieldErrors('Nothing was changed', errors)

    const fields = {
      name: next.name,
      jobTitle: next.jobTitle || null,
      company: next.company || null,
      companyUrl: next.companyUrl || null,
      ...card.patch,
    }
    await repos.users.update(user.id, fields)
    let updated: User = { ...user, ...fields }
    if (timezone !== null && timezone !== user.tz) {
      // The dashboard has no separate timezone field: the zone is the
      // default schedule's, mirrored to `users.tz`. Same here.
      const schedule = await repos.availability.forUser(user.id)
      if (schedule) await saveSchedule(repos, user, schedule, { timezone })
      else await repos.users.update(user.id, { tz: timezone })
      updated = { ...updated, tz: timezone }
    }
    return text({ updated: true, profile: profileOut(deps, updated) })
  },
})

export const SETTINGS_TOOLS: Tool[] = [
  getEventType,
  createEventTypeTool,
  updateEventTypeTool,
  listSchedules,
  updateScheduleTool,
  setDateOverrideTool,
  removeDateOverrideTool,
  getLookTool,
  updateLookTool,
  getProfileTool,
  updateProfileTool,
]
