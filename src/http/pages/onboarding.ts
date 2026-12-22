import { LOOK_PICKER_DEFAULTS, accentPalette, backgroundImageUrl, lookLogoUrl, lookVideoUrl, parseHexColor, textOn, type BookingLook } from '../../core/domain/booking-look.js'
import { LOOK_CORNERS, LOOK_FONTS, LOOK_PRESETS, lookCorners, lookFont, lookPreset, type LookCorners } from '../../core/domain/look-presets.js'
import {
  MEETING_DESCRIPTION_MAX,
  MEETING_TITLE_MAX,
  WELCOME_BACKDROPS,
  WELCOME_DESCRIPTION,
  WELCOME_MEDIA,
  WELCOME_PLACEMENTS,
  type WelcomeField,
  type WelcomePlacement,
} from '../../core/domain/onboarding.js'
import { AVATAR_SHAPES, PROFILE_CARDS, PROFILE_DEFAULTS, PROFILE_DESCRIPTION_MAX } from '../../core/domain/profile-card.js'
import type { User } from '../../core/domain/types.js'
import type { CalendarProviderName } from '../../ports.js'
import { lookFontFaces } from '../look-render.js'
import { APP_THEME_COLOR } from '../styles.js'
import { brandMark, escapeHtml } from './booking.js'
import { csrfField, saveBar, snack } from './dashboard.js'
import { CALENDARS } from './calendar-providers.js'
import { LOOK_MEDIA, lookMedia, type LookMedia } from '../../core/domain/look-media.js'
import { colourSwatches } from './colour-swatches.js'
import { appIcon } from './dashboard-icons.js'
import { meetingFilter } from './meeting-filter.js'

export interface WelcomePageData {
  brandName: string
  user: User
  csrf: string
  /** The host's booking page, as guests open it. */
  link: string
  /** The meeting the preview shows: the host's first, or the one onboarding will create. */
  meeting: { title: string; description: string }
  /** Calendar providers this deployment can connect, and those the host has. */
  calendars: { available: CalendarProviderName[]; connected: CalendarProviderName[] }
  /** Values to show instead of the saved ones, after a refused save. */
  values?: Partial<Record<WelcomeField, string>>
  errors?: Record<string, string>
}

function head(title: string, brandName: string, extra = '', script: 'onboarding' | 'personalise' = 'onboarding'): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)} · ${escapeHtml(brandName)}</title>
<meta name="robots" content="noindex">
<meta name="theme-color" content="${APP_THEME_COLOR}">
<link rel="icon" href="/daybound/mark.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/inter-variable.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/daybound/fields.css">
<link rel="stylesheet" href="/daybound/onboarding.css">
<link rel="stylesheet" href="/daybound/transitions.css">
<link rel="stylesheet" href="/daybound/save-bar.css">${extra}
<script type="module" src="/daybound/${script}.js"></script>
</head>`
}

const mark = (brandName: string) => `<header><a class="pu-mark" href="/dashboard">${brandMark(brandName)}</a></header>`

/** What a refused save posted, else what is saved. */
const shown = (values: Partial<Record<WelcomeField, string>> | undefined) => (name: WelcomeField, saved: string | null | undefined) =>
  values?.[name] ?? saved ?? ''

/** Each field's message, and the attributes that point the field at it. */
function fieldErrors(errors: Record<string, string>) {
  return {
    err: (...names: string[]) =>
      names.filter((n) => errors[n]).map((n) => `<p class="ob-err" id="err-${escapeHtml(n)}" role="alert">${escapeHtml(errors[n]!)}</p>`).join(''),
    invalid: (name: string) => (errors[name] ? ` aria-invalid="true" aria-describedby="err-${escapeHtml(name)}"` : ''),
  }
}

const initial = (name: string) => `<span data-initial>${escapeHtml(name.trim().charAt(0).toUpperCase())}</span>`

function avatar(key: string, name: string, className = 'ob-avatar'): string {
  return `<span class="${className}" data-avatar>${key ? `<img src="/avatars/${encodeURIComponent(key)}" alt="">` : initial(name)}</span>`
}

// The gallery only fetches stills. Playback belongs to the selected preview.
function scene(item: LookMedia): string {
  const src = item.video ? item.poster : item.poster.replace('/library/', '/library/thumbs/')
  return `<i class="ob-bd pz-scene${item.video ? ' pz-video' : ''}"><img src="${src}" alt="" loading="lazy"></i>`
}

function starterBackgrounds(): string {
  return `<div class="ob-starters" role="group" aria-label="Background">${WELCOME_MEDIA.map(id => {
    const item = lookMedia(id)!
    return `<button type="button" data-starter="${id}" aria-label="${escapeHtml(item.name)} ${item.kind}">${scene(item)}<span>${escapeHtml(item.name)}</span></button>`
  }).join('')}</div>`
}

const TICK_PATH = 'M5 12.5l4.5 4.5L19 7.5'

/** Artwork a host can wear instead of a photo, from the landing page's prints. */
const AVATAR_ART = [
  ['prism', 'Prism'],
  ['grove', 'Grove'],
  ['tide', 'Tide'],
  ['solar', 'Solar'],
  ['ribbon', 'Ribbon'],
] as const

/**
 * The saved photo (or the initial) and the artwork, to pick instead of
 * uploading; a pick is stored as a photo (look-preview.js avatarPicks).
 * Picking the first puts the saved photo back. Shown by the script.
 */
function avatarPicks(key: string, name: string): string {
  const saved = `<button type="button" class="ob-av" data-av="" aria-pressed="true" aria-label="${escapeHtml(name.trim() || 'Your name')}">${
    key ? `<img src="/avatars/${encodeURIComponent(key)}" alt="">` : initial(name)
  }</button>`
  const art = AVATAR_ART.map(
    ([id, label]) => `<button type="button" class="ob-av" data-av="${id}" aria-pressed="false" aria-label="${label}"><img src="/daybound/${id}.svg" alt=""></button>`,
  ).join('')
  return `<div class="ob-avs" role="group" aria-label="Avatars" data-avs hidden>${saved}${art}</div>`
}

const UPLOAD_BADGE =
  '<span class="ob-badge" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg></span>'

/** One step of onboarding's checklist: a dot on the rail, its title, and what it asks. */
function checklistStep(n: number, title: string, body: string, last: boolean): string {
  return `<li class="ob-step">
      <span class="ob-dot" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="${TICK_PATH}"/></svg></span>
      ${last ? '' : '<span class="ob-line" aria-hidden="true"><i></i></span>'}
      <h2 class="ob-row"><button type="button" id="ob-h-${n}" aria-expanded="true" aria-controls="ob-s-${n}">${title}</button></h2>
      <div class="ob-body" id="ob-s-${n}" role="region" aria-labelledby="ob-h-${n}">${body}
      </div>
    </li>`
}

/**
 * Onboarding: who the host is, their website — from which the brand is
 * read — their calendar, and how the booking page goes on their website,
 * as a checklist in a panel over a live preview of it on a computer, on a
 * phone and on their site, which zooms to what the open step changes.
 * Hovering over a part of the preview edits it in place.
 *
 * One form, saved once at the end (or before connecting a calendar, which
 * leaves the page). The brand arrives in hidden fields, set by
 * onboarding.js from the website and from the editors in the preview. Without
 * scripts every step shows at once, the photo uploads with the form, and
 * the look is left as it is.
 */
export function welcomePage(d: WelcomePageData): string {
  const u = d.user
  const errors = d.errors ?? {}
  const v = shown(d.values)
  const { err, invalid } = fieldErrors(errors)
  const hidden = (name: WelcomeField, saved: string | null | undefined) =>
    `<input type="hidden" name="${name}" value="${escapeHtml(v(name, saved))}">`

  // The brand's fields are hidden, so what is wrong with them shows under the website.
  const brandErrors = [...new Set(['logo', 'accent', 'tint', 'scheme', 'font', 'corners', 'preset'].map((f) => errors[f]).filter(Boolean))]
  const urlInvalid = errors['company_url']
    ? invalid('company_url')
    : brandErrors.length > 0
      ? ' aria-invalid="true" aria-describedby="err-brand"'
      : ''

  const avatarKey = v('avatar_key', u.avatarKey)
  const name = v('name', u.name)
  const description = d.values?.profile_description ?? u.profileDescription ?? WELCOME_DESCRIPTION
  const how = v('how', u.companyUrl ? 'badge' : 'link')

  const optional = '<span class="ob-optional">Optional</span>'

  const calendarButtons = CALENDARS.map((cal) => {
    if (d.calendars.connected.includes(cal.id)) {
      return `<p class="ob-cal is-on">${cal.logo}<span>${cal.name}</span><b>Connected</b></p>`
    }
    const off = !d.calendars.available.includes(cal.id)
    return `<button type="submit" class="ob-cal" name="connect" value="${cal.id}"${off ? ' disabled' : ''}>${cal.logo}<span>Connect ${cal.name}</span></button>`
  }).join('')
  const noCalendars = CALENDARS.every((cal) => !d.calendars.available.includes(cal.id) && !d.calendars.connected.includes(cal.id))

  const body = `
  <form class="ob" method="post" action="/dashboard/welcome" enctype="multipart/form-data">
    ${csrfField(d.csrf)}
    <!-- Enter in a field submits with the first submit button in the form,
         which would otherwise be "Skip setup". -->
    <button type="submit" class="pu-sr" tabindex="-1">Finish setup</button>
    ${hidden('avatar_key', u.avatarKey)}
    ${hidden('company', u.company)}
    ${hidden('logo_key', u.bookingLogoKey)}
    ${hidden('accent', u.bookingAccent)}
    ${hidden('tint', u.bookingTint)}
    ${hidden('preset', lookMedia(u.bookingMedia)?.id ?? u.bookingPreset)}
    ${hidden('scheme', u.bookingScheme)}
    ${hidden('font', u.bookingFont)}
    ${hidden('corners', u.bookingCorners)}
    ${hidden('meeting_title', d.meeting.title)}
    ${hidden('meeting_description', d.meeting.description)}
    <h1 tabindex="-1">Let’s set up your booking page</h1>

    <ol class="ob-steps">
    ${checklistStep(1, `<span data-name-title>${escapeHtml(name.trim()) || 'Your name'}</span>`, `
        <label class="ob-drop" data-drop>
          <svg class="ob-dash" aria-hidden="true"><rect width="100%" height="100%" rx="18" ry="18"/></svg>
          <span class="ob-drop-pic">${avatar(avatarKey, name)}${UPLOAD_BADGE}</span>
          <span class="ob-drop-text"><b data-drop-title>${avatarKey ? 'Change your photo' : 'Add your photo'}</b><span>Drop it here</span></span>
          <input type="file" name="avatar" accept="image/png,image/jpeg,image/webp"${invalid('avatar')}>
        </label>
        ${err('avatar')}
        <div class="ob-q">
          <label for="ob-name">Your name</label>
          <input id="ob-name" name="name" required maxlength="120" autocomplete="name" placeholder="Type your name" value="${escapeHtml(name)}"${invalid('name')}>
          ${err('name')}
        </div>
        <div class="ob-q">
          <label for="ob-job">Your role ${optional}</label>
          <input id="ob-job" name="job_title" maxlength="120" autocomplete="organization-title" placeholder="Founder, designer, coach…" value="${escapeHtml(v('job_title', u.jobTitle))}"${invalid('job_title')}>
          ${err('job_title')}
        </div>
        <div class="ob-q">
          <label for="ob-about">About you ${optional}</label>
          <textarea id="ob-about" name="profile_description" maxlength="${PROFILE_DESCRIPTION_MAX}" rows="2" placeholder="A line or two for your guests"${invalid('profile_description')}>${escapeHtml(description)}</textarea>
          <span class="ob-count" data-count>${description.length} / ${PROFILE_DESCRIPTION_MAX}</span>
          ${err('profile_description')}
        </div>`, false)}
    ${checklistStep(2, 'Make it yours', `
        <div class="ob-q">
          <span class="ob-field" data-url-field>
            <input id="ob-url" name="company_url" aria-label="Your website" inputmode="url" autocapitalize="off" spellcheck="false" maxlength="200" autocomplete="url" placeholder="yourcompany.com" value="${escapeHtml(v('company_url', u.companyUrl))}"${urlInvalid}>
            <i class="ob-spin" aria-hidden="true"></i>
          </span>
          <p class="ob-brand-hint">Add your website to match your logo and colours.</p>
          <p class="ob-err" data-brand-error role="alert" hidden></p>
          ${err('company_url')}
          ${err('company')}
          ${brandErrors.length > 0 ? `<p class="ob-err" id="err-brand" role="alert">${brandErrors.map((e) => escapeHtml(e!)).join(' ')}</p>` : ''}
        </div>
        <div class="ob-bds" role="group" aria-label="Looks" data-looks>${backdropButtons()}</div>
        <div class="ob-sampler" hidden>
          <div class="ob-sampler-head"><h3>Try a photo or video</h3><button type="button" data-restore hidden>Reset</button></div>
          ${starterBackgrounds()}
          <p>Find more backgrounds and add your own in Personalise.</p>
          <a class="ob-see" href="#welcome-preview">${appIcon('views', 16)} Preview your page</a>
        </div>`, false)}
    ${checklistStep(3, `Send a contract ${optional}`, `
        <p class="ob-note">You can send a contract automatically when someone books or after you meet.</p>
        <ol class="ob-contract" aria-label="Example signing flow">
          <li>${appIcon('booked')}<span>A guest books <b data-example-meeting>${escapeHtml(v('meeting_title', d.meeting.title))}</b></span></li>
          <li>${appIcon('message')}<span>They get your NDA by email</span></li>
          <li>${appIcon('contracts')}<span>They sign in their browser</span></li>
          <li>${appIcon('addPhoto')}<span>You can ask for a file, like a project brief</span></li>
        </ol>
        <p class="ob-note">This is a preview. Nothing will be sent. Create a template, place the guest’s signature field, then choose it under <b>Send contract</b> in your event type.</p>`, false)}
    ${checklistStep(4, 'Connect your calendar', `
        <div class="ob-cals">${calendarButtons}</div>
        ${noCalendars ? '<p class="ob-note">Calendar connections aren’t set up on this server yet. You can connect one later in Calendars.</p>' : ''}`, false)}
    ${checklistStep(5, 'Share your booking page', `
        <fieldset class="ob-hows">
          <legend class="pu-sr">How guests reach your booking page</legend>
          ${WELCOME_PLACEMENTS.map(
            (p) =>
              `<label class="ob-how"><input type="radio" name="how" value="${p.id}"${p.id === how ? ' checked' : ''}><i class="ob-how-${p.id}" aria-hidden="true"></i><b>${p.title}</b></label>`,
          ).join('')}
        </fieldset>
        ${err('meeting_title')}
        ${err('meeting_description')}`, true)}
    </ol>

    <div class="ob-nav">
      <button type="button" class="primary" data-next hidden>Continue</button>
      <button type="submit" class="primary" data-finish>Finish setup</button>
      <button type="submit" class="ob-skip" formaction="/dashboard/welcome/skip" formnovalidate>Skip setup</button>
    </div>
  </form>`

  return `${head('Set up your booking page', d.brandName, `\n<link rel="stylesheet" href="/dashboard/welcome/backdrops.css?tint=${encodeURIComponent(u.bookingTint ?? '')}" data-backdrops>`)}
<body>
  <div class="ob-panel">
    ${mark(d.brandName)}
    <main>${body}</main>
  </div>
  <aside class="ob-preview" id="welcome-preview" aria-label="Preview of your booking page">
    <a class="ob-see" href="#ob-h-2">${appIcon('back', 16)} Back to setup</a>
    ${previewFrame({ link: d.link, src: '/dashboard/welcome/preview?view=desktop', view: 'desktop', switcher: true })}
  </aside>
  ${editors()}
</body></html>`
}

/** The preview panel: a booking page on a computer, a phone or a sketch of the host's website. */
function previewFrame(o: { link: string; src: string; view: 'desktop' | 'site'; switcher: boolean }): string {
  const views = [
    ['desktop', 'Desktop'],
    ['mobile', 'Mobile'],
    ['site', 'On your website'],
  ]
  return `<div class="ob-frame" data-preview="/dashboard/welcome/preview" data-site="/dashboard/welcome/site" data-link="${escapeHtml(o.link)}" data-view="${o.view}">
      ${
        o.switcher
          ? `<div class="ob-views" role="group" aria-label="Show the preview" hidden>
        ${views.map(([id, label]) => `<button type="button" data-view="${id}" aria-pressed="${id === o.view}"${id === 'site' && o.view !== 'site' ? ' hidden' : ''}>${label}</button>`).join('')}
      </div>`
          : ''
      }
      <div class="ob-browser" aria-hidden="true"><i></i><i></i><i></i><span data-domain></span></div>
      <iframe src="${escapeHtml(o.src)}" title="Preview of your booking page" tabindex="-1"></iframe>
      <p class="ob-snack" role="status" aria-live="polite" hidden><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${TICK_PATH}"/></svg><span data-snack-text></span><button type="button" data-snack-close aria-label="Dismiss">×</button></p>
    </div>`
}

/** A control under onboarding's floating label. */
const field = (id: string, label: string, control: string) => `<div class="ob-q"><label for="${id}">${label}</label>${control}</div>`

function backdropButtons(): string {
  return WELCOME_BACKDROPS.map((id) => {
    const preset = lookPreset(id)
    return preset ? `<button type="button" class="ob-bd ob-bd-${id}" data-backdrop="${id}" title="${escapeHtml(preset.name)}" aria-label="${escapeHtml(preset.name)}"><i></i><i></i><i></i></button>` : ''
  }).join('')
}

/**
 * What hovering over a part of the preview edits, one template per part.
 * A `data-bind` control writes to the form field of that name; the rest are
 * wired by onboarding.js and personalise.js, through `editorPopover` in
 * look-preview.js.
 */
function editors(gallery?: string, editMeeting = true): string {
  return `
  <div class="ob-pop" role="dialog" aria-label="Edit" hidden></div>
  <template data-editor="name">${field('pop-name', 'Your name', '<input id="pop-name" data-bind="name" maxlength="120" placeholder=" ">')}</template>
  <template data-editor="org">${field('pop-job', 'Your role', '<input id="pop-job" data-bind="job_title" maxlength="120" placeholder="Founder">')}${field('pop-company', 'Company', '<input id="pop-company" data-bind="company" maxlength="120" placeholder=" ">')}</template>
  ${editMeeting ? `<template data-editor="meeting">${field('pop-meeting', 'Meeting name', `<input id="pop-meeting" data-bind="meeting_title" maxlength="${MEETING_TITLE_MAX}" required placeholder=" ">`)}${field('pop-meeting-about', 'Description', `<textarea id="pop-meeting-about" data-bind="meeting_description" maxlength="${MEETING_DESCRIPTION_MAX}" rows="4" placeholder=" "></textarea>`)}</template>` : ''}
  <template data-editor="bio">${field('pop-about', 'About you', `<textarea id="pop-about" data-bind="profile_description" maxlength="${PROFILE_DESCRIPTION_MAX}" rows="4" placeholder=" "></textarea>`)}</template>
  <template data-editor="logo"><p class="ob-pop-title">Logo</p><div class="ob-pop-row"><button type="button" class="ob-pop-btn" data-upload="logo">Upload logo</button><button type="button" class="ob-pop-btn" data-remove-logo>Remove</button></div></template>
  <template data-editor="background"><p class="ob-pop-title">Background</p>${gallery ?? `${starterBackgrounds()}<div class="ob-bds">${backdropButtons()}</div><button type="button" class="ob-pop-link" data-backdrop="">No background</button>`}</template>
  <template data-editor="colour"><p class="ob-pop-title">Brand colour</p>${colourSwatches('<input type="color" data-colour aria-label="Custom colour">', null, 'Brand colours')}${field('pop-hex', 'Hex', `<input id="pop-hex" data-colour-hex maxlength="7" spellcheck="false" placeholder="${LOOK_PICKER_DEFAULTS.accent}">`)}</template>
  <template data-editor="type">${field('pop-font', 'Font', `<select id="pop-font" data-bind="font"><option value="">Standard</option>${LOOK_FONTS.map((f) => `<option value="${f.id}">${escapeHtml(f.name)}</option>`).join('')}</select>`)}<p class="ob-pop-title">Corners</p><div class="ob-seg">${LOOK_CORNERS.map((c) => `<button type="button" data-corners="${c.id}">${c.name}</button>`).join('')}</div></template>`
}

export interface PersonalisePageData {
  brandName: string
  user: User
  csrf: string
  link: string
  meetings: Array<{ id: string; slug: string; title: string; description: string; durationMinutes: number; hasLogo: boolean; active: boolean }>
  selectedMeetingId?: string
  values?: Partial<Record<WelcomeField, string>>
  errors?: Record<string, string>
  saved?: boolean
}

/**
 * Personalise: every part of the booking page in a list, each opening its
 * own controls, in a panel over the live preview, which can be hidden to see
 * the page whole. Clicking a part of the preview edits it in a box beside
 * it, as onboarding does. One save, the onboarding rules.
 */
export function personalisePage(d: PersonalisePageData): string {
  const u = d.user
  const errors = d.errors ?? {}
  const v = shown(d.values)
  const { err, invalid } = fieldErrors(errors)
  const name = v('name', u.name)
  const accent = v('accent', u.bookingAccent)
  const tint = v('tint', u.bookingTint)
  const upload = lookVideoUrl(u.bookingVideoKey) ? 'video' : backgroundImageUrl(u.bookingBackgroundImageKey) ? 'photo' : null
  const preset = v('preset', lookMedia(u.bookingMedia)?.id ?? (upload ? 'upload' : u.bookingPreset))
  const media = lookMedia(preset)
  const theme = lookPreset(media || preset === 'upload' ? u.bookingPreset : preset)
  const swatch = parseHexColor(accent) ?? theme?.accent ?? LOOK_PICKER_DEFAULTS.accent
  const current = media ? `${media.name} · ${media.video ? 'Video' : 'Photo'}`
    : preset === 'upload' ? `Your ${upload}` : theme ? `${theme.name} · Artwork` : 'Artwork, photos & videos'
  const font = v('font', u.bookingFont)
  const corners = v('corners', u.bookingCorners)
  const logoKey = v('logo_key', u.bookingLogoKey)
  const avatarKey = v('avatar_key', u.avatarKey)
  const description = v('profile_description', u.profileDescription)
  const card = v('profile_card', u.profileCard ?? PROFILE_DEFAULTS.profileCard)
  const shape = v('avatar_shape', u.avatarShape ?? PROFILE_DEFAULTS.avatarShape)
  const slug = v('slug', u.slug)
  const host = escapeHtml(new URL(d.link).host)
  const titleCase = (id: string) => id.charAt(0).toUpperCase() + id.slice(1)
  const failed = (...names: string[]) => (names.some((n) => errors[n]) ? ' open' : '')
  const choice = (group: string, value: string, label: string, on: boolean, inner = '') =>
    `<label class="pz-choice"><input type="radio" name="${group}" value="${value}"${on ? ' checked' : ''}>${inner}<span>${escapeHtml(label)}</span></label>`

  const styles = (field: 'profile_card' | 'avatar_shape', label: string) => {
    const layouts = field === 'profile_card'
    const options = layouts ? PROFILE_CARDS : AVATAR_SHAPES
    const selected = layouts ? card : shape
    return `<div class="pz-styles" role="group" aria-label="${label}">${options.map(id =>
      choice(field, id, titleCase(id), id === selected, `<i class="pz-diagram pz-diagram-${id}" aria-hidden="true">${layouts ? '<i></i><i></i><i></i>' : '<b></b>'}</i>`),
    ).join('')}</div>`
  }
  // Each summary is also a sample of the selection inside it.
  const part = (kind: string, label: string, summary: string, sample: string, body: string, open: string) =>
    `<details class="pz-part" data-part="${kind}"${open}>
      <summary>
        <span class="pz-sample" aria-hidden="true">${sample}</span>
        <span class="pz-caption">${escapeHtml(label)}<span data-sum="${kind}">${escapeHtml(summary)}</span></span>
        ${appIcon('next', 16)}
      </summary>
      <div class="pz-body">${body}</div>
    </details>`

  const backdrop = (id: string) => {
    const item = lookMedia(id)
    if (item) return scene(item)
    if (id === 'upload') {
      const image = backgroundImageUrl(u.bookingBackgroundImageKey)
      return `<i class="ob-bd pz-upload pz-scene${upload === 'video' ? ' pz-video' : ''}">${image ? `<img src="${image}" alt="">` : appIcon('addPhoto', 22)}</i>`
    }
    const look = lookPreset(id)
    return look ? `<i class="ob-bd ob-bd-${look.id}" ${defaults(look)}><i></i><i></i><i></i></i>` : '<i class="ob-bd pz-none"></i>'
  }
  // The sidebar and the in-preview editor offer the same backgrounds. Only
  // the sidebar owns the submitted radio group. Posters never preload a video.
  const gallery = (popup: boolean) => {
    const tile = (id: string, label: string) => popup
      ? `<button type="button" class="pz-choice" data-backdrop="${id}">${backdrop(id)}<span>${escapeHtml(label)}</span></button>`
      : choice('preset', id, label, preset === id, backdrop(id))
    const artwork = upload
      ? tile('upload', 'Your upload')
      : tile('', 'None') + LOOK_PRESETS.map(look => tile(look.id, look.name)).join('')
    const library = (kind: 'photo' | 'video') => LOOK_MEDIA.filter(item => item.kind === kind).map(item =>
      tile(item.id, item.name),
    ).join('')
    const groups = [[upload ? 'Upload' : 'Artwork', artwork], ['Photos', library('photo')], ['Videos', library('video')]] as const
    return `<div class="pz-gallery">
      <div class="ob-seg pz-filters" role="group" aria-label="Background type" hidden>${groups.map(([label]) =>
        `<button type="button">${label}</button>`).join('')}</div>
      ${groups.map(([label, items]) => `<div class="pz-bds" role="group" aria-label="${label}">${items}</div>`).join('')}
    </div>`
  }
  const face = lookFont(font) ?? lookFont(theme?.font)
  const fontName = face?.name ?? 'Standard'
  const cornersName = LOOK_CORNERS.find((c) => c.id === corners)?.name ?? 'Default'
  const identity = [name, v('company', u.company) || v('job_title', u.jobTitle)].filter(Boolean).join(' · ')
  const layout = PROFILE_CARDS.find(id => id === card) ?? PROFILE_DEFAULTS.profileCard
  const radius = lookCorners(corners)?.radius ?? theme?.radius ?? 10
  // A library image or video covers the saved artwork, keeping its typography and palette.
  function defaults(look: ReturnType<typeof lookPreset>) {
    return `data-font="${look?.font ?? ''}" data-ink-default="${look?.accent ?? LOOK_PICKER_DEFAULTS.accent}" data-radius="${look?.radius ?? 10}"`
  }
  const logo = lookLogoUrl(logoKey)
  const selected = d.meetings.find(m => m.id === d.selectedMeetingId) ?? d.meetings[0]
  const many = d.meetings.length > 1
  const previewQuery = selected ? `&meeting_id=${encodeURIComponent(selected.id)}` : ''
  // Each pair keeps its own draft, even while a different meeting is on screen.
  // The selection is navigation only. The ID on each field determines its target.
  const meetingPicker = many ? `<div data-meeting-picker hidden>
    ${meetingFilter(d.meetings.length)}
    <div class="pz-options" role="group" aria-label="Choose a meeting to edit">
      ${d.meetings.map((m, i) => `<button type="button" data-meeting-option="${escapeHtml(m.id)}" aria-pressed="${m === selected}" aria-controls="pz-editor-${i}">
        <span class="pz-option-text"><strong>${escapeHtml(v(`meeting_title:${m.id}`, m.title))}</strong><small>/${escapeHtml(m.slug)}${m.active ? '' : ' · Paused'}</small></span>
        <span class="pz-option-duration">${m.durationMinutes} min</span>
        <span class="pz-option-state">${appIcon('tick', 14)}</span>
      </button>`).join('')}
    </div>
  </div>` : ''
  const meetingFields = d.meetings.map((m, i) => {
    const title = `meeting_title:${m.id}` as const
    const about = `meeting_description:${m.id}` as const
    const retry = (key: typeof title | typeof about) => d.values?.[key] !== undefined ? ' data-retry' : ''
    return `<div class="pz-editor" id="pz-editor-${i}" data-meeting-fields="${escapeHtml(m.id)}" data-minutes="${m.durationMinutes}"${m.hasLogo ? ' data-custom-logo' : ''}>
      ${many ? `<noscript><b>/${escapeHtml(m.slug)} · ${m.durationMinutes} min</b></noscript>` : ''}
      <div class="ob-q"><label for="pz-meeting-${i}">Meeting name</label><input id="pz-meeting-${i}" name="${escapeHtml(title)}" required maxlength="${MEETING_TITLE_MAX}" placeholder=" " value="${escapeHtml(v(title, m.title))}"${retry(title)}${invalid(title)}></div>
      <div class="ob-q"><label for="pz-meeting-about-${i}">Description</label><textarea id="pz-meeting-about-${i}" name="${escapeHtml(about)}" maxlength="${MEETING_DESCRIPTION_MAX}" rows="4" placeholder=" "${retry(about)}${invalid(about)}>${escapeHtml(v(about, m.description))}</textarea></div>
      ${err(title, about)}
    </div>`
  }).join('')
  const meetingErrors = Object.keys(errors).filter(key => key.startsWith('meeting'))
  const body = `
  <form class="pz" id="pz" method="post" action="/dashboard/personalise" enctype="multipart/form-data">
    ${csrfField(d.csrf)}
    <input type="hidden" name="accent" value="${escapeHtml(accent)}">
    <input type="hidden" name="tint" value="${escapeHtml(tint)}">
    <input type="hidden" name="logo_key" value="${escapeHtml(logoKey)}">
    <input type="hidden" name="avatar_key" value="${escapeHtml(avatarKey)}">
    <div class="pz-head">
      <h1>Personalise</h1>
      <span class="pz-info">
        <button type="button" aria-describedby="pz-tip" aria-label="How this works">${appIcon('info', 22)}</button>
        <span role="tooltip" id="pz-tip">Edit here or click the preview. Guests see your changes once you save.</span>
      </span>
    </div>

    <div class="pz-address">
      <details id="booking-link"${failed('slug')}>
        <summary title="Change booking link">${appIcon('connections', 17)}<span><span class="pu-sr">Edit booking link </span>${host}/<b>${escapeHtml(u.slug)}</b></span>${appIcon('edit', 14)}</summary>
        <input type="hidden" name="original_slug" value="${escapeHtml(u.slug)}">
        <label class="pz-slug"><span class="pu-sr">Booking link</span><span>${host}/</span><input name="slug" required minlength="2" maxlength="40" autocapitalize="none" autocomplete="off" spellcheck="false" aria-describedby="slug-guide${errors['slug'] ? ' err-slug' : ''}"${errors['slug'] ? ' aria-invalid="true"' : ''} value="${escapeHtml(slug)}"></label>
        ${err('slug')}
        <p id="slug-guide">Use 2–40 lowercase letters, numbers or hyphens.</p>
      </details>
      <div class="pz-tools">
        <button type="button" aria-label="Copy booking link" title="Copy booking link" data-copy-link hidden>${appIcon('copy', 17)}${appIcon('tick', 17)}</button>
        <a href="${escapeHtml(d.link)}" target="_blank" rel="noopener" aria-label="Open booking page" title="Open booking page">${appIcon('preview', 17)}</a>
      </div>
      <p class="pz-copy-result" role="status"></p>
      <p class="pz-warning" role="note"><span data-pending-link></span>Saving a new link will break shared links and QR codes for <b>/${escapeHtml(u.slug)}</b>. There’s no redirect.</p>
    </div>
    <section class="pz-sec" aria-label="Personalise your booking page" style="--pz-ink:${swatch}" ${defaults(lookPreset(u.bookingPreset))}>
      ${part('background', 'Background', current, backdrop(preset), `
        ${gallery(false)}
        <p class="pz-library-note">${upload ? 'Remove your upload in Settings to use artwork. ' : ''}<a href="/dashboard/settings#background-media">${upload ? 'Manage uploads' : 'Upload your own photo or video'}${appIcon('preview', 13)}</a></p>
        ${err('preset', 'tint')}`, failed('preset', 'tint'))}
      ${part('photo', 'Photo & bio', identity || 'Add your details',
        `<span data-shape="${escapeHtml(shape)}">${avatar(avatarKey, name, 'ob-avatar pz-avatar')}</span>`, `
        <div class="pz-file" data-shape="${escapeHtml(shape)}">${avatar(avatarKey, name, 'ob-avatar pz-avatar')}
          <label class="ob-pop-btn"><span data-photo-label>${avatarKey ? 'Change photo' : 'Upload photo'}</span><input type="file" name="avatar" accept="image/png,image/jpeg,image/webp" class="pu-sr"${invalid('avatar')}></label>
          <button type="button" class="ob-pop-btn" data-remove-photo hidden>Remove photo</button></div>
        <p class="pz-help">PNG, JPEG or WebP up to 5 MB.<span data-custom-logo-note${selected?.hasLogo ? '' : ' hidden'}> This meeting uses its own logo. Your photo appears on your profile.</span></p>
        <span class="pz-transfer" data-transfer="photo" role="status" hidden></span>
        ${avatarPicks(avatarKey, name)}
        ${err('avatar')}
        ${styles('avatar_shape', 'Photo shape')}
        ${err('avatar_shape')}
        <div class="pz-fields">
          <div class="ob-q" data-part="name"><label for="pz-name">Your name</label><input id="pz-name" name="name" required maxlength="120" autocomplete="name" placeholder=" " value="${escapeHtml(name)}"${invalid('name')}></div>
          <div class="ob-q" data-part="org"><label for="pz-job">Your role</label><input id="pz-job" name="job_title" maxlength="120" placeholder="Founder" value="${escapeHtml(v('job_title', u.jobTitle))}"${invalid('job_title')}></div>
          <div class="ob-q"><label for="pz-company">Company</label><input id="pz-company" name="company" maxlength="120" placeholder=" " value="${escapeHtml(v('company', u.company))}"${invalid('company')}></div>
          <div class="ob-q"><label for="pz-url">Company website</label><input id="pz-url" name="company_url" inputmode="url" maxlength="200" placeholder="yourcompany.com" value="${escapeHtml(v('company_url', u.companyUrl))}"${invalid('company_url')}></div>
        </div>
        ${err('name', 'job_title', 'company', 'company_url')}
        <div class="ob-q" data-part="bio"><label for="pz-about">About you</label><textarea id="pz-about" name="profile_description" maxlength="${PROFILE_DESCRIPTION_MAX}" rows="4" placeholder=" "${invalid('profile_description')}>${escapeHtml(description)}</textarea></div>
        <span class="pz-count" data-count>${description.length} / ${PROFILE_DESCRIPTION_MAX}</span>
        ${err('profile_description')}`,
        failed('avatar', 'avatar_shape', 'name', 'job_title', 'company', 'company_url', 'profile_description'))}
      ${part('card', 'Profile card', titleCase(layout),
        `<i class="pz-diagram pz-diagram-${layout}"><i></i><i></i><i></i></i>`, `
        ${styles('profile_card', 'Profile card')}
        ${err('profile_card')}`, failed('profile_card'))}
      ${part('colour', 'Colour & logo', (parseHexColor(accent)?.toUpperCase() || 'Automatic') + (logo ? ' · Logo added' : ''),
        `<span class="pz-chips"><i></i><i></i><i></i></span><span class="pz-brand">${logo ? `<img src="${logo}" alt="">` : ''}</span>`, `
        ${colourSwatches(`<input type="color" data-colour value="${swatch}" aria-label="Custom colour">`, swatch, 'Brand colours')}
        ${field('pz-hex', 'Hex', `<input id="pz-hex" data-colour-hex maxlength="7" spellcheck="false" value="${escapeHtml(accent)}" placeholder="${swatch}"${invalid('accent')}>`)}
        <p class="pz-help">Colours the buttons, links and selected times.</p>
        ${err('accent')}
        <div class="pz-file" data-part="logo"><span class="pz-logo" data-logo>${logo ? `<img src="${logo}" alt="">` : ''}</span>
          <button type="button" class="ob-pop-btn" data-upload="logo">Upload logo</button>
          <button type="button" class="ob-pop-btn" data-remove-logo${logo ? '' : ' hidden'}>Remove</button></div>
        <span class="pz-transfer" data-transfer="logo" role="status" hidden></span>
        ${err('logo')}`, failed('accent', 'logo'))}
      ${part('type', 'Font & corners', `${fontName} · ${cornersName}`,
        `<b class="pz-letter" style="border-radius:${radius}px;${face ? `font-family:${escapeHtml(face.display)};font-weight:${face.displayWeight}` : ''}">Aa</b>`, `
        <div class="pz-fonts" role="group" aria-label="Font">
          ${choice('font', '', 'Standard', font === '', '<b aria-hidden="true">Aa</b>')}
          ${LOOK_FONTS.map(f => choice('font', f.id, f.name, f.id === font,
            `<b aria-hidden="true" style="font-family:${escapeHtml(f.display)};font-weight:${f.displayWeight}">Aa</b>`)).join('')}
        </div>
        ${err('font')}
        <h2>Corners</h2>
        <div class="pz-corners" role="group" aria-label="Corners">
          ${choice('corners', '', 'Default', !corners, '<i></i>')}
          ${LOOK_CORNERS.map(c => choice('corners', c.id, c.name, c.id === corners, `<i style="border-radius:${c.radius}px"></i>`)).join('')}
        </div>
        ${err('corners')}`, failed('font', 'corners'))}
      ${selected
        ? part('meeting', many ? `Meeting types (${d.meetings.length})` : 'Meeting', v(`meeting_title:${selected.id}`, selected.title),
          `<span class="pz-duration">${selected.durationMinutes}<small>min</small></span>`, `
        <input type="hidden" name="meeting_id" value="${escapeHtml(selected.id)}">
        ${err('meeting')}
        ${meetingPicker}
        ${meetingFields}`, failed(...meetingErrors))
        : err('meeting')}
    </section>
    <p class="pz-tip">${appIcon('views', 16)} Click the preview to edit your page directly.</p>
  </form>`

  // Outside the panel, which slides away with whatever is in it: the bar and the note stay over the page.
  const after = `
  ${saveBar({ form: 'pz', cancel: '/dashboard/personalise', save: 'Save changes', shown: Object.keys(errors).length > 0 })}
  ${d.saved ? snack('Saved. Guests see the new look now') : ''}
  <dialog class="pz-leave" aria-labelledby="pz-leave-h">
    <h2 id="pz-leave-h">Save your changes?</h2>
    <p>Guests see your booking page as it was until you save.</p>
    <div>
      <button type="button" class="ob-secondary" data-discard>Discard</button>
      <button type="submit" class="primary" form="pz" name="then" value="dashboard">Save changes</button>
    </div>
  </dialog>`

  return `${head('Personalise', d.brandName, `\n<style>${LOOK_FONTS.map(lookFontFaces).join('')}</style>\n<link rel="stylesheet" href="/dashboard/welcome/backdrops.css?personalise=1&amp;tint=${encodeURIComponent(tint)}" data-backdrops>`, 'personalise')}
<body class="ob-pz"${d.saved ? ' data-saved' : ''}>
  <button type="button" class="pz-show" data-panel-show aria-controls="pz-panel" aria-expanded="true" hidden>${appIcon('panelShow', 20)}Personalise</button>
  <div class="ob-panel" id="pz-panel">
    <header>
      <a class="pz-back" href="/dashboard">${appIcon('next', 15)} Dashboard</a>
      <button class="pz-jump" type="button" data-jump="editor" hidden>${appIcon('back', 16)} Back to editor</button>
      <button class="pz-jump" type="button" data-jump="preview">${appIcon('views', 16)} Preview</button>
      <button type="button" class="pz-hide" data-panel-hide aria-controls="pz-panel" aria-expanded="true" aria-label="Hide the settings" hidden>${appIcon('panelHide', 20)}</button>
    </header>
    <main>${body}</main>
  </div>
  ${after}
  <aside class="ob-preview" aria-label="Preview of your booking page">
    ${previewFrame({ link: d.link, src: '/dashboard/welcome/preview?view=desktop&personalise=1' + previewQuery, view: 'desktop', switcher: true })}
  </aside>
  ${editors(gallery(true), !!selected)}
</body></html>`
}

export interface WelcomeDonePageData {
  brandName: string
  user: User
  how: WelcomePlacement
  meetingId?: string
  link: string
  /** The code for the host's website; null for a plain link. */
  code: string | null
}

/** The end of onboarding: the booking link, the code for the chosen placement, and where to go next. */
export function welcomeDonePage(d: WelcomeDonePageData): string {
  const placement = WELCOME_PLACEMENTS.find((p) => p.id === d.how)!
  const copy = (id: string, label: string, text?: string) =>
    `<button type="button" class="ob-copy" data-copy="${id}"${text ? ` data-copy-text="${escapeHtml(text)}"` : ''}>${appIcon('copy', 16)}<span data-copy-label>${label}</span></button>`
  const url = new URL(d.link)
  return `${head('You’re all set', d.brandName)}
<body class="ob-done">
  <div class="ob-panel">
  ${mark(d.brandName)}
  <main>
    <section>
      <span class="ob-tick" aria-hidden="true"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="${TICK_PATH}"/></svg></span>
      <h1 tabindex="-1">You’re all set, here’s your booking link</h1>
      <div class="ob-out">
        <div class="ob-link">
          <span class="ob-link-url" id="ob-link">${escapeHtml(url.host)}/<b>${escapeHtml(url.pathname.slice(1))}</b></span>
          <a class="ob-link-open" href="${escapeHtml(d.link)}" target="_blank" rel="noopener" aria-label="Open your booking page">${appIcon('preview', 16)}</a>
          ${copy('ob-link', 'Copy link', d.link)}
        </div>
      </div>
      ${
        d.code
          ? `<div class="ob-out">
        <div class="ob-code" role="group" aria-label="${escapeHtml(placement.name)} code">
          <div class="ob-code-bar"><span>HTML</span>${copy('ob-code', 'Copy code')}</div>
          <pre id="ob-code">${codeLines(d.code)}</pre>
        </div>
      </div>`
          : ''
      }
      <div class="ob-nav">
        <a class="primary" href="/dashboard">Go to dashboard</a>
        <a class="ob-secondary" href="/dashboard/personalise#look">Continue personalising</a>
      </div>
      <a class="ob-contract-link" href="/dashboard/event-types/${encodeURIComponent(d.meetingId || 'new')}#contract">${appIcon('contracts', 17)} Set up contract signing ${appIcon('next', 14)}</a>
    </section>
  </main>
  </div>
  <aside class="ob-preview" aria-label="Preview of your booking page">
    ${previewFrame({
      link: d.link,
      src: d.how === 'link' ? '/dashboard/welcome/preview?view=desktop' : `/dashboard/welcome/site?how=${d.how}`,
      view: d.how === 'link' ? 'desktop' : 'site',
      switcher: false,
    })}
  </aside>
</body></html>`
}

/**
 * A one-tag snippet, an attribute to a line and coloured, for reading. It is
 * still the same tag, so it copies as shown; anything else is shown as it is.
 */
function codeLines(code: string): string {
  const tag = /^<(\w+)((?:\s+[\w-]+(?:="[^"]*")?)*)><\/\1>$/.exec(code)
  if (!tag) return escapeHtml(code)
  const attrs = [...tag[2]!.matchAll(/\s+([\w-]+)(?:="([^"]*)")?/g)].map(
    ([, name, value]) => `\n  <span class="ob-c-attr">${name}</span>${value === undefined ? '' : `=<span class="ob-c-str">"${escapeHtml(value)}"</span>`}`,
  )
  return `<span class="ob-c-tag">&lt;${tag[1]}</span>${attrs.join('')}<span class="ob-c-tag">&gt;&lt;/${tag[1]}&gt;</span>`
}

/** The pointer that shows a guest opening the booking page, on a loop. */
const CURSOR =
  '<i class="cursor" aria-hidden="true"><svg width="40" height="40" viewBox="0 0 24 24"><path d="M5 3l14 8-6.2 1.6L9.5 19z" fill="#141412" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg></i>'

const FLOATING_BUTTON = `<label class="floating" for="open"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>Book a meeting${CURSOR}</label>`

export interface WelcomeSitePageData {
  how: WelcomePlacement
  /** The company's name, for a site without a logo. */
  name: string
  /** What the site leads with; a sketched line when empty. */
  headline: string
  look: BookingLook | null
  /** The site's own page colour, "#rrggbb". */
  page: string
  /** The booking page preview the pop-up shows. */
  preview: string
}

/**
 * A sketch of the host's home page with the booking page on it as the
 * chosen embed (embed.ts) puts it there — a floating button, a button in
 * the page, or the calendar inline — in the site's colour, logo, typeface
 * and headline, the rest drawn as placeholder lines. A button opens the
 * booking page in a pop-up: a checkbox and labels, so the sketch needs no
 * script. Until it is opened, a pointer opens it on a loop, to show how.
 */
export function welcomeSitePage(d: WelcomeSitePageData): string {
  const ink = textOn(d.page)
  const accent = parseHexColor(d.look?.accent)
  const fill = accent ? accentPalette(accent) : null
  const font = lookFont(d.look?.font)
  const logo = lookLogoUrl(d.look?.logoKey)
  const display = font?.display ?? 'Inter, Arial, sans-serif'
  const weight = font?.displayWeight ?? 600
  const radius = ({ sharp: '6px', soft: '14px', round: '99px' } satisfies Record<LookCorners['id'], string>)[lookCorners(d.look?.corners)?.id ?? 'round']
  const css = `${font ? lookFontFaces(font) : ''}
@font-face{font-family:Inter;font-weight:100 900;font-display:swap;src:url(/fonts/inter-variable.woff2) format("woff2")}
*{box-sizing:border-box;margin:0}
html,body{height:100%}
body{background:${d.page};color:${ink};font-family:Inter,Arial,sans-serif;overflow:hidden;-webkit-font-smoothing:antialiased}
nav{display:flex;align-items:center;justify-content:space-between;padding:30px 64px}
.brand{display:flex;align-items:center;height:44px;font:${weight} 26px/1 ${display};letter-spacing:-.03em}
.brand img{height:40px;width:auto;max-width:220px;object-fit:contain}
.links{display:flex;align-items:center;gap:34px}
.links i,.lines i{display:block;border-radius:8px;background:currentColor;opacity:.13}
.links i{width:68px;height:11px}
.links b{width:124px;height:44px;border-radius:${radius};border:1.5px solid currentColor;opacity:.28}
.hero{padding:110px 64px 0}
h1{max-width:860px;font:${weight} 62px/1.04 ${display};letter-spacing:-.035em;text-wrap:balance}
h1 i{display:block;height:58px;width:640px;border-radius:12px;background:currentColor;opacity:.13}
.lines{margin-top:34px}
.lines i{height:15px;margin-top:14px}
.lines i:first-child{width:560px}.lines i:last-child{width:430px}
.cta{display:block;margin-top:44px;width:180px;height:56px;border-radius:${radius};background:currentColor;opacity:.13}
.book{display:inline-flex;align-items:center;margin-top:44px;height:58px;padding:0 30px;border-radius:${radius};background:${fill ? fill.fill : ink};
  color:${fill ? fill.onFill : d.page};font:600 18px/1 Inter,Arial,sans-serif;cursor:pointer;box-shadow:0 0 0 0 ${fill ? fill.fill : ink};animation:pulse 1.6s .6s ease-out 2}
@keyframes pulse{to{box-shadow:0 0 0 14px transparent}}
.inline .hero{padding-top:56px}
.inline h1{font-size:44px;max-width:760px}
.inline .lines i:last-child{display:none}
.embed{margin:40px 64px 0;height:640px;border-radius:18px;overflow:hidden;box-shadow:0 0 0 1px rgb(127 127 127 / 18%)}
.embed iframe{display:block;width:100%;height:100%;border:0}
#open{position:absolute;opacity:0;pointer-events:none}
.scrim{position:fixed;inset:0;background:rgb(12 11 10 / 46%);opacity:0;pointer-events:none;transition:opacity .3s}
.popup{position:fixed;left:50%;top:47%;width:980px;height:640px;transform:translate(-50%,-50%) scale(.97);opacity:0;pointer-events:none;
  border-radius:20px;overflow:hidden;background:#fff;box-shadow:0 30px 90px rgb(0 0 0 / 35%);transition:opacity .3s,transform .3s}
.popup iframe{display:block;width:100%;height:100%;border:0}
.close{position:absolute;top:14px;right:14px;width:38px;height:38px;border-radius:50%;background:#fff;color:#141412;display:grid;place-items:center;
  font-size:22px;line-height:1;cursor:pointer;box-shadow:0 2px 10px rgb(0 0 0 / 15%)}
#open:checked~.scrim{opacity:1;pointer-events:auto}
#open:checked~.popup{opacity:1;transform:translate(-50%,-50%);pointer-events:auto}
.floating{position:fixed;right:44px;bottom:40px;display:flex;align-items:center;gap:10px;height:58px;padding:0 28px;border-radius:99px;
  background:${fill ? fill.fill : ink};color:${fill ? fill.onFill : d.page};font:600 18px/1 Inter,Arial,sans-serif;letter-spacing:-.01em;cursor:pointer;
  box-shadow:0 10px 34px rgb(0 0 0 / 22%);animation:lift .6s .5s ease both}
.floating svg{flex:none}
@keyframes lift{from{transform:translateY(16px);opacity:0}}
.book{position:relative}
.cursor{position:absolute;left:60%;top:62%;margin:-5px 0 0 -8px;pointer-events:none;opacity:0;transform-origin:8px 5px;filter:drop-shadow(0 2px 4px rgb(0 0 0 / 25%))}
.cursor svg{display:block}
.floating .cursor{--fx:-280px;--fy:-180px}
.book .cursor{--fx:320px;--fy:160px}
:is(.badge,.button):has(#open:not(:checked)) .cursor{animation:cursor 7s 1.4s infinite}
:is(.badge,.button):has(#open:not(:checked)) .scrim{animation:scrim 7s 1.4s infinite}
:is(.badge,.button):has(#open:not(:checked)) .popup{animation:popup 7s 1.4s infinite}
.badge:has(#open:not(:checked)) .floating{animation:lift .6s .5s ease both,press 7s 1.4s infinite}
.button:has(#open:not(:checked)) .book{animation:pulse 1.6s .6s ease-out 2,press 7s 1.4s infinite}
@keyframes cursor{0%{opacity:0;transform:translate(var(--fx),var(--fy))}8%{opacity:1;transform:translate(var(--fx),var(--fy))}30%{transform:none}33%{transform:scale(.85)}36%{opacity:1;transform:none}44%,100%{opacity:0;transform:none}}
@keyframes press{0%,31%,37%,100%{scale:1}34%{scale:.95}}
@keyframes scrim{0%,34%{opacity:0}40%,84%{opacity:1}90%,100%{opacity:0}}
@keyframes popup{0%,34%{opacity:0;transform:translate(-50%,-50%) scale(.97)}40%,84%{opacity:1;transform:translate(-50%,-50%)}90%,100%{opacity:0;transform:translate(-50%,-50%) scale(.97)}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}`
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Your website</title>
<meta name="robots" content="noindex">
<style>${css}</style>
</head>
<body class="${d.how}">
  <nav>
    <span class="brand">${logo ? `<img src="${logo}" alt="${escapeHtml(d.name)}">` : escapeHtml(d.name)}</span>
    <span class="links" aria-hidden="true"><i></i><i></i><i></i><b></b></span>
  </nav>
  <main class="hero">
    <h1>${d.headline ? escapeHtml(d.headline) : '<i aria-hidden="true"></i>'}</h1>
    <p class="lines" aria-hidden="true"><i></i><i></i></p>
    ${d.how === 'button' ? `<label class="book" for="open">Book a meeting${CURSOR}</label>` : d.how === 'inline' ? '' : '<span class="cta" aria-hidden="true"></span>'}
  </main>
  ${d.how === 'inline' ? `<div class="embed"><iframe src="${escapeHtml(d.preview)}" title="Your booking page on your website" tabindex="-1"></iframe></div>` : ''}
  <input type="checkbox" id="open" aria-label="Show the booking pop-up">
  <label class="scrim" for="open" aria-hidden="true"></label>
  <div class="popup">
    <iframe src="${escapeHtml(d.preview)}" title="Your booking page in a pop-up" tabindex="-1"></iframe>
    <label class="close" for="open" aria-label="Close">×</label>
  </div>
  ${d.how === 'badge' ? FLOATING_BUTTON : ''}
</body></html>`
}
