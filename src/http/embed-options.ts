/**
 * Embed options on the booking page's own URL (Daybound pt2, embeds).
 *
 * The script on a customer's site (`embed.ts`) opens the booking page in an
 * iframe with `?embed=1` and, optionally, the options below. The page has no
 * client script, so every option has to survive navigation by riding along on
 * every link and form the page renders — `embedCarry` and `embedHiddenInputs`
 * are the two halves of that, both built from one parsed `EmbedOptions`.
 *
 * Mirrors what Calendly and TimeTuna document for their embeds (evidence:
 * dev-docs/evidence/pt2-DBA_Looks_And_Embeds/2026_12_16-Embed_Options_Calendly_TimeTuna.md):
 *
 *   theme=light|dark       page theme (TimeTuna `theme`)
 *   hide_details=1         hide photo, title, description, duration, location (Calendly `hide_event_type_details`)
 *   accent=#rrggbb         buttons and links (Calendly `primary_color`)
 *   bg=#rrggbb             page background (Calendly `background_color`)
 *   name=, email=, q_<id>= prefill the confirm form (Calendly `prefill`)
 *   utm_*                  source tracking (Calendly UTM pass-through)
 *
 * Every value is checked here and nowhere is it trusted later: colours must
 * be `#` + six hex digits, text is length-capped, keys are a fixed list or a
 * fixed pattern. The callers still escape on output.
 *
 * Pure: no Workers imports, so it runs in `test/core`.
 */

import { lookOf, parseHexColor, type BookingLook } from '../core/domain/booking-look.js'

export type EmbedTheme = 'light' | 'dark'

/** Which page of the flow the embedded copy is showing; posted to the parent page. */
export type EmbedStep = 'profile' | 'teaser' | 'calendar' | 'confirm' | 'booked'

export interface EmbedOptions {
  theme: EmbedTheme | null
  hideDetails: boolean
  accent: string | null
  background: string | null
  name: string | null
  email: string | null
  /** Confirm-form answers by question id, in arrival order. */
  answers: Array<[string, string]>
  utm: Array<[string, string]>
}

/** Calendly's five, the ones a marketing tool sets. */
export const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const

/** Calendly's documented limit: "Keep each UTM value under 255 characters." */
const UTM_MAX = 255
const NAME_MAX = 200
const EMAIL_MAX = 254
const ANSWER_MAX = 1000
const ANSWERS_MAX = 10
/** The confirm form's field names are `q_<question id>` (pages/booking.ts confirmForm). */
const ANSWER_KEY = /^q_[A-Za-z0-9_-]{1,64}$/

/** A value read from a query string or a form: anything else counts as absent. */
type Read = (key: string) => string | null | undefined

function text(raw: string | null | undefined, max: number): string | null {
  if (typeof raw !== 'string') return null
  const v = raw.trim()
  if (v === '' || v.length > max) return null
  // Control characters have no business in a name or a tag.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(v)) return null
  return v
}

/**
 * The embed options carried by a request, or null when it is not embedded
 * (`embed` is not exactly `1`). `keys` lists every key present, for the
 * `q_<id>` answers whose names are not known in advance.
 */
export function readEmbedOptions(read: Read, keys: Iterable<string>): EmbedOptions | null {
  if (read('embed') !== '1') return null
  const theme = read('theme')
  const answers: Array<[string, string]> = []
  const seen = new Set<string>()
  for (const key of keys) {
    if (answers.length >= ANSWERS_MAX) break
    if (seen.has(key) || !ANSWER_KEY.test(key)) continue
    seen.add(key)
    const value = text(read(key), ANSWER_MAX)
    if (value !== null) answers.push([key.slice(2), value])
  }
  const utm: Array<[string, string]> = []
  for (const key of UTM_KEYS) {
    const value = text(read(key), UTM_MAX)
    if (value !== null) utm.push([key, value])
  }
  return {
    theme: theme === 'light' || theme === 'dark' ? theme : null,
    hideDetails: read('hide_details') === '1',
    accent: parseHexColor(read('accent')),
    background: parseHexColor(read('bg')),
    name: text(read('name'), NAME_MAX),
    email: text(read('email'), EMAIL_MAX),
    answers,
    utm,
  }
}

/** For a `URLSearchParams` (a GET). */
export function embedOptionsFromQuery(params: URLSearchParams): EmbedOptions | null {
  return readEmbedOptions((k) => params.get(k), params.keys())
}

/** For a posted form. Files are not strings and count as absent. */
export function embedOptionsFromForm(form: FormData): EmbedOptions | null {
  return readEmbedOptions((k) => {
    const v = form.get(k)
    return typeof v === 'string' ? v : null
  }, form.keys())
}

/**
 * The options as name/value pairs, `embed=1` first. `prefill: false` leaves
 * out name, email and answers — on the confirm form those are the form's own
 * fields, and a hidden copy would post twice.
 */
export function embedPairs(o: EmbedOptions | null, opts: { prefill: boolean }): Array<[string, string]> {
  const pairs: Array<[string, string]> = [['embed', '1']]
  if (!o) return pairs
  if (o.theme) pairs.push(['theme', o.theme])
  if (o.hideDetails) pairs.push(['hide_details', '1'])
  if (o.accent) pairs.push(['accent', o.accent])
  if (o.background) pairs.push(['bg', o.background])
  if (opts.prefill) {
    if (o.name) pairs.push(['name', o.name])
    if (o.email) pairs.push(['email', o.email])
    for (const [id, v] of o.answers) pairs.push([`q_${id}`, v])
  }
  for (const pair of o.utm) pairs.push(pair)
  return pairs
}

/** `embed=1&theme=dark&…`, URL-encoded, for appending after `&`. Not HTML-escaped: escape at the call site. */
export function embedCarry(o: EmbedOptions | null): string {
  return new URLSearchParams(embedPairs(o, { prefill: true })).toString()
}

function attr(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Hidden inputs carrying the options through a form submit, escaped. */
export function embedHiddenInputs(o: EmbedOptions | null, opts: { prefill: boolean }): string {
  return embedPairs(o, opts)
    .map(([k, v]) => `<input type="hidden" name="${attr(k)}" value="${attr(v)}">`)
    .join('')
}

/**
 * The CSS an embed option adds to the page head. `hide_details` hides what
 * Calendly's "Hide Event Details" hides — photo, name, title, description,
 * duration, location — and keeps the time zone picker, which the guest
 * still needs to read the times.
 */
export function embedCss(o: EmbedOptions | null): string {
  if (!o?.hideDetails) return ''
  return '.pu-event-header>:not(.pu-meta):not(.db-all-meetings),.pu-meta>li:not(:last-child),.pu-hosts{display:none!important}'
}

/**
 * The page's look with the embed's own colours on top (Calendly's
 * `primary_color` / `background_color`). Both already passed
 * `parseHexColor`; the look's other parts (its image, and whatever else the
 * look carries) stay as the owner set them.
 */
export function embedLook(look: BookingLook | null, o: EmbedOptions | null): BookingLook | null {
  if (!o || (!o.accent && !o.background)) return look
  const base = look ?? lookOf({ bookingAccent: o.accent, bookingBackground: o.background })
  if (!base) return look
  return {
    ...base,
    ...(o.accent ? { accent: o.accent } : {}),
    ...(o.background ? { background: o.background } : {}),
  }
}
