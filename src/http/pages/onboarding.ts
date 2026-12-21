import { LOOK_PICKER_DEFAULTS, accentPalette, backgroundImageUrl, lookLogoUrl, lookVideoUrl, parseHexColor, relativeLuminance, type BookingLook } from '../../core/domain/booking-look.js'
import { LOOK_CORNERS, LOOK_FONTS, lookCorners, lookFont, lookPreset, type LookCorners } from '../../core/domain/look-presets.js'
import {
  MEETING_DESCRIPTION_MAX,
  MEETING_TITLE_MAX,
  WELCOME_BACKDROPS,
  WELCOME_DESCRIPTION,
  WELCOME_PLACEMENTS,
  type WelcomePlacement,
} from '../../core/domain/onboarding.js'
import { PROFILE_DESCRIPTION_MAX } from '../../core/domain/profile-card.js'
import type { User } from '../../core/domain/types.js'
import type { CalendarProviderName } from '../../ports.js'
import { lookFontFaces } from '../look-render.js'
import { brandMark, escapeHtml } from './booking.js'
import { csrfField, saveBar, snack } from './dashboard.js'
import { CALENDARS } from './calendar-providers.js'
import { LOOK_MEDIA, lookMedia } from '../../core/domain/look-media.js'
import { appIcon } from './dashboard-icons.js'

type WelcomeField =
  | 'name' | 'job_title' | 'company' | 'company_url' | 'profile_description'
  | 'accent' | 'tint' | 'scheme' | 'preset' | 'font' | 'corners' | 'avatar_key' | 'logo_key' | 'how'
  | 'meeting_title' | 'meeting_description'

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

const STEPS = 4

function head(title: string, brandName: string, extra = '', script: 'onboarding' | 'personalise' = 'onboarding'): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)} · ${escapeHtml(brandName)}</title>
<meta name="robots" content="noindex">
<meta name="theme-color" content="#faf9f6">
<link rel="icon" href="/daybound/mark.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/inter-variable.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/daybound/onboarding.css">${extra}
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
      names.filter((n) => errors[n]).map((n) => `<p class="ob-err" id="err-${n}" role="alert">${escapeHtml(errors[n]!)}</p>`).join(''),
    invalid: (name: string) => (errors[name] ? ` aria-invalid="true" aria-describedby="err-${name}"` : ''),
  }
}

function avatar(key: string, name: string, className = 'ob-avatar'): string {
  return `<span class="${className}" data-avatar>${
    key ? `<img src="/avatars/${encodeURIComponent(key)}" alt="">` : `<span data-initial>${escapeHtml(name.trim().charAt(0).toUpperCase())}</span>`
  }</span>`
}

const TICK_PATH = 'M5 12.5l4.5 4.5L19 7.5'

/**
 * Onboarding: who the host is, their website — from which the brand is
 * read — their calendar, and how the booking page goes on their website,
 * beside a live preview of it on a computer, on a phone and on their site.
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
  const how = v('how', 'badge')

  const skip = '<button type="submit" class="ob-skip" formaction="/dashboard/welcome/skip" formnovalidate>Skip for now</button>'
  const nav = (n: number) =>
    `<div class="ob-nav">${n > 1 ? '<button type="button" class="ob-back" data-back hidden aria-label="Back">←</button>' : ''}${
      n < STEPS ? '<button type="button" class="primary" data-next hidden>Continue</button>' : '<button type="submit" class="primary">Finish setup</button>'
    }${skip}</div>`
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
         which would otherwise be "Skip for now". -->
    <button type="submit" class="pu-sr" tabindex="-1">Finish setup</button>
    ${hidden('avatar_key', u.avatarKey)}
    ${hidden('company', u.company)}
    ${hidden('logo_key', u.bookingLogoKey)}
    ${hidden('accent', u.bookingAccent)}
    ${hidden('tint', u.bookingTint)}
    ${hidden('preset', u.bookingPreset)}
    ${hidden('scheme', u.bookingScheme)}
    ${hidden('font', u.bookingFont)}
    ${hidden('corners', u.bookingCorners)}
    ${hidden('meeting_title', d.meeting.title)}
    ${hidden('meeting_description', d.meeting.description)}
    <div class="ob-progress" aria-hidden="true">${Array.from({ length: STEPS }, () => '<i></i>').join('')}</div>

    <section class="ob-step" aria-labelledby="ob-h-1">
      <h1 id="ob-h-1" tabindex="-1">Let’s set up your booking page</h1>
      <label class="ob-drop" data-drop>
        ${avatar(avatarKey, name)}
        <span class="ob-drop-text"><b data-drop-title>${avatarKey ? 'Change your photo' : 'Add your photo'}</b><span>Drop it here or click to browse. PNG, JPEG or WebP, up to 5&nbsp;MB.</span></span>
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
      </div>
      ${nav(1)}
    </section>

    <section class="ob-step" aria-labelledby="ob-h-2">
      <h1 id="ob-h-2" tabindex="-1">Match your brand</h1>
      <div class="ob-q">
        <label for="ob-url">Your website ${optional}</label>
        <span class="ob-field" data-url-field>
          <input id="ob-url" name="company_url" inputmode="url" autocapitalize="off" spellcheck="false" maxlength="200" autocomplete="url" placeholder="yourcompany.com" value="${escapeHtml(v('company_url', u.companyUrl))}"${urlInvalid}>
          <i class="ob-spin" aria-hidden="true"></i>
        </span>
        <p class="ob-err" data-brand-error role="alert" hidden></p>
        ${err('company_url')}
        ${err('company')}
        ${brandErrors.length > 0 ? `<p class="ob-err" id="err-brand" role="alert">${brandErrors.map((e) => escapeHtml(e!)).join(' ')}</p>` : ''}
      </div>
      ${nav(2)}
    </section>

    <section class="ob-step" aria-labelledby="ob-h-3">
      <h1 id="ob-h-3" tabindex="-1">Connect your calendar</h1>
      <div class="ob-cals">${calendarButtons}</div>
      ${noCalendars ? '<p class="ob-note">Calendar connections aren’t set up on this server yet. You can connect one later in Calendars.</p>' : ''}
      ${nav(3)}
    </section>

    <section class="ob-step" aria-labelledby="ob-h-4">
      <h1 id="ob-h-4" tabindex="-1">Add it to your website</h1>
      <fieldset class="ob-hows">
        <legend class="pu-sr">How guests reach your booking page</legend>
        ${WELCOME_PLACEMENTS.map(
          (p) =>
            `<label class="ob-how"><input type="radio" name="how" value="${p.id}"${p.id === how ? ' checked' : ''}><i class="ob-how-${p.id}" aria-hidden="true"></i><b>${p.title}</b></label>`,
        ).join('')}
      </fieldset>
      ${err('meeting_title')}
      ${err('meeting_description')}
      ${nav(4)}
    </section>
  </form>`

  return `${head('Set up your booking page', d.brandName, `\n<link rel="stylesheet" href="/dashboard/welcome/backdrops.css?tint=${encodeURIComponent(u.bookingTint ?? '')}" data-backdrops>`)}
<body>
  ${mark(d.brandName)}
  <main>${body}</main>
  <aside class="ob-preview" aria-label="Preview of your booking page">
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

/**
 * What hovering over a part of the preview edits, one template per part.
 * A `data-bind` control writes to the form field of that name; the rest are
 * wired by onboarding.js.
 */
function editors(gallery?: string): string {
  const backdrops = WELCOME_BACKDROPS.map((id) => {
    const preset = lookPreset(id)
    return preset ? `<button type="button" class="ob-bd ob-bd-${id}" data-backdrop="${id}" title="${escapeHtml(preset.name)}"><i></i><i></i><i></i></button>` : ''
  }).join('')
  return `
  <div class="ob-pop" role="dialog" aria-label="Edit" hidden></div>
  <template data-editor="name"><div class="ob-q"><label for="pop-name">Your name</label><input id="pop-name" data-bind="name" maxlength="120" placeholder=" "></div></template>
  <template data-editor="org"><div class="ob-q"><label for="pop-job">Your role</label><input id="pop-job" data-bind="job_title" maxlength="120" placeholder="Founder"></div><div class="ob-q"><label for="pop-company">Company</label><input id="pop-company" data-bind="company" maxlength="120" placeholder=" "></div></template>
  <template data-editor="meeting"><div class="ob-q"><label for="pop-meeting">Meeting name</label><input id="pop-meeting" data-bind="meeting_title" maxlength="${MEETING_TITLE_MAX}" required placeholder=" "></div><div class="ob-q"><label for="pop-meeting-about">Description</label><textarea id="pop-meeting-about" data-bind="meeting_description" maxlength="${MEETING_DESCRIPTION_MAX}" rows="4" placeholder=" "></textarea></div></template>
  <template data-editor="bio"><div class="ob-q"><label for="pop-about">About you</label><textarea id="pop-about" data-bind="profile_description" maxlength="${PROFILE_DESCRIPTION_MAX}" rows="4" placeholder=" "></textarea></div></template>
  <template data-editor="logo"><p class="ob-pop-title">Logo</p><div class="ob-pop-row"><button type="button" class="ob-pop-btn" data-upload="logo">Upload logo</button><button type="button" class="ob-pop-btn" data-remove-logo>Remove</button></div></template>
  <template data-editor="background"><p class="ob-pop-title">Background</p>${gallery ?? `<div class="ob-bds">${backdrops}</div><button type="button" class="ob-pop-link" data-backdrop="">No background</button>`}</template>
  <template data-editor="colour"><p class="ob-pop-title">Brand colour</p><div class="ob-pop-row"><input type="color" data-colour aria-label="Brand colour"><div class="ob-q"><label for="pop-hex">Hex</label><input id="pop-hex" data-colour-hex maxlength="7" spellcheck="false" placeholder="${LOOK_PICKER_DEFAULTS.accent}"></div></div></template>
  <template data-editor="type"><div class="ob-q"><label for="pop-font">Font</label><select id="pop-font" data-bind="font"><option value="">Standard</option>${LOOK_FONTS.map((f) => `<option value="${f.id}">${escapeHtml(f.name)}</option>`).join('')}</select></div><p class="ob-pop-title">Corners</p><div class="ob-seg">${LOOK_CORNERS.map((c) => `<button type="button" data-corners="${c.id}">${c.name}</button>`).join('')}</div></template>`
}

export interface PersonalisePageData {
  brandName: string
  user: User
  csrf: string
  link: string
  /** The meeting the preview shows; null when the host has none, which is then not edited here. */
  meeting: { title: string; description: string } | null
  values?: Partial<Record<WelcomeField, string>>
  errors?: Record<string, string>
  saved?: boolean
}

/**
 * Personalise: every part of the booking page in a list, each opening its
 * own controls, beside the live preview. Clicking a part of the preview
 * edits it in a box beside it, as onboarding does. One save, the onboarding rules.
 */
export function personalisePage(d: PersonalisePageData): string {
  const u = d.user
  const errors = d.errors ?? {}
  const v = shown(d.values)
  const { err, invalid } = fieldErrors(errors)
  const name = v('name', u.name)
  const accent = v('accent', u.bookingAccent)
  const tint = v('tint', u.bookingTint)
  const swatch = parseHexColor(accent) ?? LOOK_PICKER_DEFAULTS.accent
  const upload = lookVideoUrl(u.bookingVideoKey) ? 'video' : backgroundImageUrl(u.bookingBackgroundImageKey) ? 'photo' : null
  const preset = v('preset', lookMedia(u.bookingMedia)?.id ?? (upload ? 'upload' : u.bookingPreset))
  const current = lookMedia(preset)?.name ?? (preset === 'upload' ? 'Your upload' : lookPreset(preset)?.name ?? 'None')
  const font = v('font', u.bookingFont)
  const corners = v('corners', u.bookingCorners)
  const logoKey = v('logo_key', u.bookingLogoKey)
  const avatarKey = v('avatar_key', u.avatarKey)
  const description = v('profile_description', u.profileDescription)
  const failed = (...names: string[]) => (names.some((n) => errors[n]) ? ' open' : '')
  const choice = (group: string, value: string, label: string, on: boolean, inner = '') =>
    `<label class="pz-choice"><input type="radio" name="${group}" value="${value}"${on ? ' checked' : ''}>${inner}<span>${escapeHtml(label)}</span></label>`

  const group = (icon: 'brush' | 'person' | 'bookings', title: string, parts: string) =>
    `<section class="pz-sec"><h2 class="pz-group">${appIcon(icon, 16)}${title}</h2>${parts}</section>`
  const part = (kind: string, label: string, summary: string, body: string, open = '') =>
    `<details class="pz-part" name="pz" data-part="${kind}"${open}>
        <summary><span>${label}</span><em data-sum="${kind}">${summary}</em>${appIcon('next', 14)}</summary>
        <div class="pz-body">${body}</div>
      </details>`

  // The sidebar and the in-preview editor offer the same backgrounds. Only
  // the sidebar owns the submitted radio group. Posters never preload a video.
  const gallery = (popup: boolean) => {
    const tile = (id: string, label: string, art: string) => popup
      ? `<button type="button" class="pz-choice" data-backdrop="${id}">${art}<span>${escapeHtml(label)}</span></button>`
      : choice('preset', id, label, preset === id, art)
    const artwork = upload
      ? tile('upload', 'Your upload', `<i class="ob-bd pz-upload">${appIcon('addPhoto', 22)}</i>`)
      : tile('', 'None', '<i class="ob-bd pz-none"></i>') + WELCOME_BACKDROPS.map((id) => {
          const look = lookPreset(id)
          return look ? tile(id, look.name, `<i class="ob-bd ob-bd-${id}"><i></i><i></i><i></i></i>`) : ''
        }).join('')
    const library = (kind: 'photo' | 'video') => LOOK_MEDIA.filter(item => item.kind === kind).map(item =>
      tile(item.id, item.name, `<i class="ob-bd pz-scene${item.video ? ' pz-video' : ''}"><img src="${item.video ? item.poster : item.poster.replace('/library/', '/library/thumbs/')}" alt="" loading="lazy"></i>`),
    ).join('')
    const groups = [[upload ? 'Upload' : 'Artwork', artwork], ['Photos', library('photo')], ['Videos', library('video')]] as const
    return `<div class="pz-gallery">
      <div class="ob-seg pz-filters" role="group" aria-label="Background type" hidden>${groups.map(([label]) =>
        `<button type="button">${label}</button>`).join('')}</div>
      ${groups.map(([label, items]) => `<div class="pz-bds" role="group" aria-label="${label}">${items}</div>`).join('')}
    </div>`
  }
  const fontName = lookFont(font)?.name ?? 'Standard'
  const cornersName = LOOK_CORNERS.find((c) => c.id === corners)?.name
  const org = [v('job_title', u.jobTitle), v('company', u.company)].filter(Boolean).join(', ')
  const logo = lookLogoUrl(logoKey)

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
        <span role="tooltip" id="pz-tip">Click any part of the preview to change it, or pick it below. You see each change straight away; guests see it once you save.</span>
      </span>
    </div>

    ${group('brush', 'Look', `
    ${part('background', 'Background', escapeHtml(current), `
        ${gallery(false)}
        <p class="pz-library-note">${upload ? 'Remove your upload in Settings to use artwork. ' : ''}<a href="/dashboard/settings#background-media">${upload ? 'Manage uploads' : 'Upload your own photo or video'}${appIcon('preview', 13)}</a></p>
        ${err('preset', 'tint')}`, Object.keys(errors).length ? failed('preset', 'tint') : ' open')}
    ${part('colour', 'Brand colour', `<i class="pz-swatch" style="background:${swatch}"></i>${escapeHtml(accent || 'Standard')}`, `
        <div class="ob-pop-row"><input type="color" data-colour value="${parseHexColor(accent) ?? parseHexColor(tint) ?? LOOK_PICKER_DEFAULTS.accent}" aria-label="Brand colour"><div class="ob-q"><label for="pz-hex">Hex</label><input id="pz-hex" data-colour-hex maxlength="7" spellcheck="false" value="${escapeHtml(accent)}" placeholder="${LOOK_PICKER_DEFAULTS.accent}"${invalid('accent')}></div></div>
        ${err('accent')}`, failed('accent'))}
    ${part('type', 'Font and corners', escapeHtml([fontName, cornersName].filter(Boolean).join(' · ')), `
        <div class="ob-q"><label for="pz-font">Font</label><select id="pz-font" name="font"${invalid('font')}><option value="">Standard</option>${LOOK_FONTS.map((f) => `<option value="${f.id}"${f.id === font ? ' selected' : ''}>${escapeHtml(f.name)}</option>`).join('')}</select></div>
        <p class="ob-pop-title">Corners</p>
        <div class="ob-seg pz-seg">${LOOK_CORNERS.map((c) => choice('corners', c.id, c.name, c.id === corners)).join('')}</div>
        ${err('font', 'corners')}`, failed('font', 'corners'))}
    ${part('logo', 'Logo', logo ? 'Added' : 'None', `
        <div class="pz-file"><span class="pz-logo" data-logo>${logo ? `<img src="${logo}" alt="">` : ''}</span>
          <button type="button" class="ob-pop-btn" data-upload="logo">Upload logo</button>
          <button type="button" class="ob-pop-btn" data-remove-logo${logo ? '' : ' hidden'}>Remove</button></div>
        ${err('logo')}`, failed('logo'))}`)}

    ${group('person', 'You', `
    ${part('photo', 'Photo', avatarKey ? 'Added' : 'None', `
        <div class="pz-file">${avatar(avatarKey, name, 'ob-avatar pz-avatar')}
          <label class="ob-pop-btn">Upload photo<input type="file" name="avatar" accept="image/png,image/jpeg,image/webp" class="pu-sr"${invalid('avatar')}></label></div>
        ${err('avatar')}`, failed('avatar'))}
    ${part('name', 'Name', escapeHtml(name), `
        <div class="ob-q"><label for="pz-name">Your name</label><input id="pz-name" name="name" required maxlength="120" autocomplete="name" placeholder=" " value="${escapeHtml(name)}"${invalid('name')}></div>
        ${err('name')}`, failed('name'))}
    ${part('org', 'Role and company', escapeHtml(org || 'None'), `
        <div class="ob-q"><label for="pz-job">Your role</label><input id="pz-job" name="job_title" maxlength="120" placeholder="Founder" value="${escapeHtml(v('job_title', u.jobTitle))}"${invalid('job_title')}></div>
        <div class="ob-q"><label for="pz-company">Company</label><input id="pz-company" name="company" maxlength="120" placeholder=" " value="${escapeHtml(v('company', u.company))}"${invalid('company')}></div>
        <div class="ob-q"><label for="pz-url">Company website</label><input id="pz-url" name="company_url" inputmode="url" maxlength="200" placeholder="yourcompany.com" value="${escapeHtml(v('company_url', u.companyUrl))}"${invalid('company_url')}></div>
        ${err('job_title', 'company', 'company_url')}`, failed('job_title', 'company', 'company_url'))}
    ${part('bio', 'About you', escapeHtml(description || 'None'), `
        <div class="ob-q"><label for="pz-about">About you</label><textarea id="pz-about" name="profile_description" maxlength="${PROFILE_DESCRIPTION_MAX}" rows="4" placeholder=" "${invalid('profile_description')}>${escapeHtml(description)}</textarea></div>
        ${err('profile_description')}`, failed('profile_description'))}`)}
    ${
      d.meeting
        ? group('bookings', 'Meeting', part('meeting', 'Name and description', escapeHtml(v('meeting_title', d.meeting.title)), `
        <div class="ob-q"><label for="pz-meeting">Meeting name</label><input id="pz-meeting" name="meeting_title" required maxlength="${MEETING_TITLE_MAX}" placeholder=" " value="${escapeHtml(v('meeting_title', d.meeting.title))}"${invalid('meeting_title')}></div>
        <div class="ob-q"><label for="pz-meeting-about">Description</label><textarea id="pz-meeting-about" name="meeting_description" maxlength="${MEETING_DESCRIPTION_MAX}" rows="4" placeholder=" "${invalid('meeting_description')}>${escapeHtml(v('meeting_description', d.meeting.description))}</textarea></div>
        ${err('meeting_title', 'meeting_description')}`, failed('meeting_title', 'meeting_description')))
        : ''
    }

  </form>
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

  return `${head('Personalise', d.brandName, `\n<link rel="stylesheet" href="/daybound/save-bar.css">\n<link rel="stylesheet" href="/dashboard/welcome/backdrops.css?tint=${encodeURIComponent(tint || accent)}" data-backdrops>`, 'personalise')}
<body class="ob-pz"${d.saved ? ' data-saved' : ''}>
  <header>
    <a class="pz-back" href="/dashboard">${appIcon('next', 15)} Dashboard</a>
  </header>
  <main>${body}</main>
  <aside class="ob-preview" aria-label="Preview of your booking page">
    ${previewFrame({ link: d.link, src: '/dashboard/welcome/preview?view=desktop', view: 'desktop', switcher: true })}
  </aside>
  ${editors(gallery(true))}
</body></html>`
}

export interface WelcomeDonePageData {
  brandName: string
  user: User
  how: WelcomePlacement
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
  ${mark(d.brandName)}
  <main>
    <section class="ob-step on">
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
        <p class="ob-out-label">${escapeHtml(placement.name)} code</p>
        <div class="ob-code">
          <div class="ob-code-bar"><span>HTML</span>${copy('ob-code', 'Copy code')}</div>
          <pre id="ob-code">${codeLines(d.code)}</pre>
        </div>
      </div>`
          : ''
      }
      <div class="ob-nav">
        <a class="primary" href="/dashboard">Go to dashboard</a>
        <a class="ob-secondary" href="/dashboard/personalise">Customize more</a>
      </div>
    </section>
  </main>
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

const FLOATING_BUTTON =
  '<label class="floating" for="open"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>Book a meeting</label>'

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
 * script.
 */
export function welcomeSitePage(d: WelcomeSitePageData): string {
  const dark = relativeLuminance(d.page) < 0.2
  const ink = dark ? '#f4f4f1' : '#141412'
  const accent = parseHexColor(d.look?.accent)
  const fill = accent ? accentPalette(accent) : null
  const font = lookFont(d.look?.font)
  const logo = lookLogoUrl(d.look?.logoKey)
  const display = font ? `${font.display}` : 'Inter, Arial, sans-serif'
  const weight = font ? font.displayWeight : 600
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
    ${d.how === 'button' ? '<label class="book" for="open">Book a meeting</label>' : d.how === 'inline' ? '' : '<span class="cta" aria-hidden="true"></span>'}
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
