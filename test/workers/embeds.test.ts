/// <reference types="@cloudflare/vitest-pool-workers" />

/**
 * Daybound pt2, embeds: the booking page's embed options end to end, the
 * launcher panel's teaser, framing headers per route, and the dashboard's
 * "Embed on your website" page with its preview and code.
 */

import { beforeAll, describe, expect, it } from 'vitest'
import { createExecutionContext, env } from 'cloudflare:test'
import { buildPorts, type Env } from '../../src/index.js'
import { createEngine } from '../../src/engine.js'
import { SESSION_ABSOLUTE_TTL_MS, SESSION_COOKIE_NAME, SESSION_TTL_MS } from '../../src/core/domain/auth-service.js'
import type { EnginePorts } from '../../src/ports.js'

const BASE = 'https://punctual.test'
const DAY = 24 * 60 * 60 * 1000
const DAY_AFTER_TOMORROW = Math.floor(Date.now() / DAY) * DAY + 2 * DAY + 10 * 60 * 60 * 1000
const DATE = new Date(DAY_AFTER_TOMORROW).toISOString().slice(0, 10)
const ALL_DAY = JSON.stringify(Array(7).fill([{ startMinute: 0, endMinute: 24 * 60 }]))

function makePorts(): EnginePorts {
  return buildPorts({ ...env, BASE_URL: BASE } as Env)
}

let ip = 0
function fetchVia(ports: EnginePorts, path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  if (!headers.has('cf-connecting-ip')) headers.set('cf-connecting-ip', `192.0.2.${(++ip % 200) + 1}`)
  return createEngine(ports).fetch(new Request(`${BASE}${path}`, { ...init, headers }), env, createExecutionContext())
}

let counter = 0
async function seedBookable(prefix: string): Promise<{ userId: string; slug: string; eventTypeId: string; path: string }> {
  const n = ++counter
  const userId = `u_${prefix}_${n}`
  const slug = `${prefix}-${n}`
  const eventTypeId = `et_${prefix}_${n}`
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,name,tz,slug,created_at) VALUES (?,?,?,?,?,?)').bind(
      userId, `${slug}@example.com`, 'Grace Host', 'UTC', slug, now,
    ),
    env.DB.prepare(
      'INSERT INTO schedules (id,user_id,name,is_default,timezone,weekly_json,overrides_json,updated_at) VALUES (?,?,?,?,?,?,?,?)',
    ).bind(`sch_${prefix}_${n}`, userId, 'All day', 1, 'UTC', ALL_DAY, '[]', now),
    env.DB.prepare(
      `INSERT INTO event_types
       (id,owner_user_id,owner_team_id,scheduling_type,slug,title,description,duration_minutes,
        slot_interval_minutes,buffer_before_minutes,buffer_after_minutes,min_notice_minutes,
        max_horizon_days,max_per_day,location_type,location_value,questions_json,active,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(eventTypeId, userId, null, 'personal', 'intro', 'Intro call', 'A short chat', 30, null, 0, 0, 0, 60, null, 'phone', null, '[]', 1, now),
  ])
  return { userId, slug, eventTypeId, path: `/${slug}/intro` }
}

async function seedSession(ports: EnginePorts, userId: string): Promise<string> {
  const token = ports.crypto.randomToken(32)
  const now = Date.now()
  await env.DB.prepare(
    'INSERT INTO sessions (id_hash,user_id,expires_at,absolute_expires_at,bookmark,created_at) VALUES (?,?,?,?,?,?)',
  ).bind(await ports.crypto.hash(token), userId, now + SESSION_TTL_MS, now + SESSION_ABSOLUTE_TTL_MS, null, now).run()
  return `${SESSION_COOKIE_NAME}=${token}`
}

function expectFrameable(res: Response): void {
  expect(res.headers.get('x-frame-options')).toBeNull()
  expect(res.headers.get('content-security-policy') ?? '').not.toContain('frame-ancestors')
}
function expectNoFraming(res: Response): void {
  expect(res.headers.get('x-frame-options')).toBe('DENY')
  expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
}

beforeAll(async () => {
  const { applyD1Migrations } = await import('cloudflare:test')
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)
})

describe('embed options on the booking page', () => {
  it('applies theme, hide-details and colours, and carries them (with UTM) on every link', async () => {
    const ports = makePorts()
    const page = await seedBookable('opts')
    const res = await fetchVia(
      ports,
      `${page.path}?embed=1&theme=dark&hide_details=1&accent=%23aa0000&utm_source=news&date=${DATE}&tz=UTC`,
    )
    expect(res.status).toBe(200)
    expectFrameable(res)
    expect(res.headers.get('set-cookie')).toBeNull()
    const html = await res.text()
    expect(html).toContain('<html lang="en" data-theme="dark">')
    expect(html).toContain('.pu-event-header>:not(.pu-meta)')
    expect(html).toContain('#aa0000')
    // A slot link keeps every option.
    const slot = /href="([^"]*\/confirm\?start=[^"]*)"/.exec(html)?.[1]?.replace(/&amp;/g, '&')
    expect(slot).toBeDefined()
    const q = new URL(slot!, BASE).searchParams
    expect([q.get('embed'), q.get('theme'), q.get('hide_details'), q.get('accent'), q.get('utm_source')]).toEqual([
      '1', 'dark', '1', '#aa0000', 'news',
    ])
    // The time zone picker's form carries them as hidden fields.
    expect(html).toContain('<input type="hidden" name="theme" value="dark">')
    expect(html).toContain(`{t:'daybound:step:1',s:'calendar'}`)
  })

  it('ignores the options on the page itself (not embedded)', async () => {
    const ports = makePorts()
    const page = await seedBookable('plain')
    const html = await (await fetchVia(ports, `${page.path}?theme=dark&accent=%23aa0000&view=panel`)).text()
    expect(html).toContain('<html lang="en">')
    expect(html).not.toContain('#aa0000')
    expect(html).not.toContain('See available times')
  })

  it('drops an invalid colour instead of writing it into the page', async () => {
    const ports = makePorts()
    const page = await seedBookable('badcolor')
    const html = await (await fetchVia(ports, `${page.path}?embed=1&accent=red;}body{display:none&bg=%23zzzzzz`)).text()
    expect(html).not.toContain('red;}body')
    expect(html).not.toContain('zzzzzz')
  })

  it('prefills the confirm form and keeps the prefill out of its hidden fields', async () => {
    const ports = makePorts()
    const page = await seedBookable('prefill')
    const res = await fetchVia(
      ports,
      `${page.path}/confirm?start=${DAY_AFTER_TOMORROW}&tz=UTC&embed=1&theme=light&name=Ada%20%22L%22&email=ada%40example.com&q_agenda=Pricing`,
    )
    expect(res.status).toBe(200)
    expectFrameable(res)
    const html = await res.text()
    expect(html).toContain('value="Ada &quot;L&quot;"')
    expect(html).toContain('value="ada@example.com"')
    expect(html).toContain('>Pricing</textarea>')
    // The booking form posts name/email as its own fields, so no hidden copy
    // there; the time zone picker's GET form does carry the prefill along.
    const post = html.slice(html.indexOf('<form method="post"'))
    expect(post).toContain('<input type="hidden" name="theme" value="light">')
    expect(post).not.toContain('<input type="hidden" name="name"')
    expect(post).not.toContain('<input type="hidden" name="q_agenda"')
    expect(html).toContain(`s:'confirm'`)
  })

  it('books inside the embed and keeps the theme on the booked page', async () => {
    const ports = makePorts()
    const page = await seedBookable('booked')
    const form = new URLSearchParams({
      start: String(DAY_AFTER_TOMORROW), tz: 'UTC', name: 'Guest', email: 'guest@example.com', embed: '1', theme: 'dark', utm_source: 'news',
    })
    const res = await fetchVia(ports, `${page.path}/confirm`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form,
    })
    expect(res.status).toBe(200)
    expectFrameable(res)
    expect(res.headers.get('set-cookie')).toBeNull()
    const html = await res.text()
    expect(html).toContain("You're booked")
    expect(html).toContain('<html lang="en" data-theme="dark">')
    expect(html).toContain(`s:'booked'`)
  })
})

describe('launcher panel teaser', () => {
  it('shows the host, the title and one button to the times, carrying the options', async () => {
    const ports = makePorts()
    const page = await seedBookable('panel')
    const res = await fetchVia(ports, `${page.path}?embed=1&view=panel&theme=dark&tz=Europe%2FBerlin`)
    expect(res.status).toBe(200)
    expectFrameable(res)
    const html = await res.text()
    expect(html).toContain('Grace Host')
    expect(html).toContain('<h1>Intro call</h1>')
    expect(html).toContain('<meta name="robots" content="noindex">')
    const cta = /<a class="pu-btn" href="([^"]+)"[^>]*>See available times<\/a>/.exec(html)?.[1]?.replace(/&amp;/g, '&')
    expect(cta).toBe(`${page.path}?tz=Europe%2FBerlin&embed=1&theme=dark`)
    expect(html).toContain(`s:'teaser'`)
    // No calendar on the teaser.
    expect(html).not.toContain('aria-label="Choose a day"')
  })
})

describe('framing per route', () => {
  it('booking pages and embed.js frame anywhere; the dashboard embed page and its code never; the preview only in the dashboard', async () => {
    const ports = makePorts()
    const page = await seedBookable('frames')
    const cookie = await seedSession(ports, page.userId)
    const auth = { headers: { cookie } }

    expectFrameable(await fetchVia(ports, `${page.path}?embed=1&view=panel`))
    expectFrameable(await fetchVia(ports, '/embed.js'))

    const builder = await fetchVia(ports, `/dashboard/event-types/${page.eventTypeId}/embed`, auth)
    expect(builder.status).toBe(200)
    expectNoFraming(builder)

    const code = await fetchVia(ports, `/dashboard/event-types/${page.eventTypeId}/embed/code?style=launcher`, auth)
    expect(code.status).toBe(200)
    expectNoFraming(code)

    const preview = await fetchVia(ports, `/dashboard/event-types/${page.eventTypeId}/embed/preview?style=launcher`, auth)
    expect(preview.status).toBe(200)
    expect(preview.headers.get('x-frame-options')).toBe('SAMEORIGIN')
    expect(preview.headers.get('content-security-policy')).toBe("frame-ancestors 'self'")

    // Another dashboard page that tried the same header would still be DENY
    // unless it also sends frame-ancestors 'self'; the event type page is DENY.
    expectNoFraming(await fetchVia(ports, `/dashboard/event-types/${page.eventTypeId}`, auth))
  })
})

describe('dashboard: Embed on your website', () => {
  it('shows every style, the code for the chosen one, and a preview of it', async () => {
    const ports = makePorts()
    const page = await seedBookable('builder')
    const cookie = await seedSession(ports, page.userId)
    const res = await fetchVia(ports, `/dashboard/event-types/${page.eventTypeId}/embed?style=badge&text=Book%20now&position=left`, {
      headers: { cookie },
    })
    expect(res.status).toBe(200)
    const html = await res.text()
    for (const name of ['Inline', 'Pop-up button', 'Pop-up text link', 'Floating button', 'Chat-style launcher', 'Plain iframe']) {
      expect(html).toContain(`<strong>${name}</strong>`)
    }
    expect(html).toContain('value="badge" checked')
    expect(html).toContain(
      `&lt;script src=&quot;${BASE}/embed.js&quot; data-url=&quot;${BASE}${page.path}&quot; data-style=&quot;badge&quot; data-text=&quot;Book now&quot;`,
    )
    expect(html).toContain('Copy code')
    expect(html).toContain(`/dashboard/event-types/${page.eventTypeId}/embed/preview?style=badge`)
  })

  it('explains each selected placement and previews the exact copyable code before the builder script runs', async () => {
    const ports = makePorts()
    const page = await seedBookable('studio')
    const auth = { headers: { cookie: await seedSession(ports, page.userId) } }
    for (const style of ['inline', 'button', 'text', 'badge', 'launcher', 'iframe']) {
      const base = `/dashboard/event-types/${page.eventTypeId}/embed`
      const query = `style=${style}&color=%23ff642e&text=Call%20me&height=530`
      const html = await (await fetchVia(ports, `${base}?${query}`, auth)).text()
      expect(html.match(/<svg class="eb-mini"/g)).toHaveLength(6)
      expect(html).toContain(`id="eb-help-${style}" data-for="${style}">`)
      expect(html).toContain('Booking here makes a real booking.')
      expect(html).toContain('data-size="phone"')
      const response = await fetchVia(ports, `${base}/code?${query}`, auth)
      expect(response.headers.get('content-type')).toContain('text/plain')
      const code = await response.text()
      const copy = html.match(/<textarea id="pu-embed-code"[^>]*>([^<]*)<\/textarea>/)?.[1]
      expect(copy?.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')).toBe(code)
      const sample = await (await fetchVia(ports, `${base}/preview?${query}`, auth)).text()
      expect(sample).toContain(`<div class="booking">${code}</div>`)
    }
  })

  it('escapes option values in the code and the preview', async () => {
    const ports = makePorts()
    const page = await seedBookable('escape')
    const cookie = await seedSession(ports, page.userId)
    const evil = encodeURIComponent('"><script>alert(1)</script>')
    const code = await (await fetchVia(ports, `/dashboard/event-types/${page.eventTypeId}/embed/code?style=button&text=${evil}`, { headers: { cookie } })).text()
    expect(code).toContain('data-text="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"')
    const preview = await (await fetchVia(ports, `/dashboard/event-types/${page.eventTypeId}/embed/preview?style=button&text=${evil}`, { headers: { cookie } })).text()
    expect(preview).not.toContain('<script>alert(1)')
    expect(preview).toContain(`<script src="${BASE}/embed.js" data-url="${BASE}${page.path}" data-style="button"`)
    const page2 = await (await fetchVia(ports, `/dashboard/event-types/${page.eventTypeId}/embed?style=button&text=${evil}`, { headers: { cookie } })).text()
    expect(page2).not.toContain('<script>alert(1)')
  })

  it('is the owner\'s only: another user gets a 404, a visitor the sign-in', async () => {
    const ports = makePorts()
    const page = await seedBookable('owner')
    const other = await seedBookable('other')
    const cookie = await seedSession(ports, other.userId)
    for (const suffix of ['', '/code', '/preview']) {
      const res = await fetchVia(ports, `/dashboard/event-types/${page.eventTypeId}/embed${suffix}`, { headers: { cookie } })
      expect(res.status).toBe(404)
      const anon = await fetchVia(ports, `/dashboard/event-types/${page.eventTypeId}/embed${suffix}`)
      expect([302, 303]).toContain(anon.status)
    }
  })

  it('is linked from the dashboard home and the event type page', async () => {
    const ports = makePorts()
    const page = await seedBookable('links')
    const cookie = await seedSession(ports, page.userId)
    const home = await (await fetchVia(ports, '/dashboard', { headers: { cookie } })).text()
    expect(home).toContain(`href="/dashboard/event-types/${page.eventTypeId}/embed">Embed</a>`)
    const edit = await (await fetchVia(ports, `/dashboard/event-types/${page.eventTypeId}`, { headers: { cookie } })).text()
    expect(edit).toMatch(new RegExp(`href="/dashboard/event-types/${page.eventTypeId}/embed"><svg[^]*?</svg>Embed on your website</a>`))
  })
})

// ---------------------------------------------------------------------------
// /:slug — a host's or a team's meeting types (pages/profile.ts)
// ---------------------------------------------------------------------------

async function addEventType(id: string, owner: { user?: string; team?: string }, slug: string, title: string, active = 1): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO event_types
     (id,owner_user_id,owner_team_id,scheduling_type,slug,title,description,duration_minutes,
      slot_interval_minutes,buffer_before_minutes,buffer_after_minutes,min_notice_minutes,
      max_horizon_days,max_per_day,location_type,location_value,questions_json,active,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).bind(id, owner.user ?? null, owner.team ?? null, owner.team ? 'round_robin' : 'personal', slug, title, '', 45, null, 0, 0, 0, 60, null, 'phone', null, '[]', active, Date.now()).run()
}

async function seedTeam(prefix: string, memberId: string): Promise<{ teamId: string; slug: string }> {
  const n = ++counter
  const teamId = `tm_${prefix}_${n}`
  const slug = `${prefix}-team-${n}`
  await env.DB.batch([
    env.DB.prepare('INSERT INTO teams (id,name,slug,created_at) VALUES (?,?,?,?)').bind(teamId, `Crew <b>${n}</b>`, slug, Date.now()),
    env.DB.prepare('INSERT INTO team_members (team_id,user_id,role) VALUES (?,?,?)').bind(teamId, memberId, 'admin'),
  ])
  return { teamId, slug }
}

function listedTitles(html: string): string[] {
  return [...html.matchAll(/<span class="pu-home-item-title">([^<]*)<\/span>/g)].map((m) => m[1]!)
}

describe('all meeting types page (/:slug)', () => {
  it('opens the only active meeting directly, without a redundant choice or back link', async () => {
    const ports = makePorts()
    const page = await seedBookable('solo')
    await addEventType(`${page.eventTypeId}_paused`, { user: page.userId }, 'paused', 'Paused call', 0)
    const team = await seedTeam('solo', page.userId)
    await addEventType(`${team.teamId}_et`, { team: team.teamId }, 'team-call', 'Team call')

    for (const path of [`/${page.slug}`, page.path]) {
      const res = await fetchVia(ports, `${path}?date=${DATE}&tz=UTC`)
      expect(res.status).toBe(200)
      expectFrameable(res)
      const html = await res.text()
      expect(html).toContain('aria-label="Choose a day"')
      expect(html).toContain(`${page.path}/confirm?start=`)
      expect(html).not.toContain('All meetings')
      expect(html).not.toContain('aria-label="Meeting types"')
      expect(html).not.toContain('Paused call')
      expect(html).not.toContain('Team call')
    }
  })

  it("lists only the host's own active meeting types, each linking to its booking page", async () => {
    const ports = makePorts()
    const page = await seedBookable('prof')
    const other = await seedBookable('profother')
    await addEventType(`${page.eventTypeId}_hidden`, { user: page.userId }, 'secret-one', 'Hidden one', 0)
    await addEventType(`${page.eventTypeId}_second`, { user: page.userId }, 'deep-dive', 'Deep dive')
    const team = await seedTeam('prof', page.userId)
    await addEventType(`${team.teamId}_et`, { team: team.teamId }, 'team-call', 'Team call')

    const res = await fetchVia(ports, `/${page.slug}`)
    expect(res.status).toBe(200)
    expectFrameable(res)
    expect(res.headers.get('set-cookie')).toBeNull()
    const html = await res.text()
    expect(listedTitles(html)).toEqual(['Intro call', 'Deep dive'])
    expect(html).not.toContain('Hidden one')
    expect(html).not.toContain('Team call')
    expect(html).not.toContain(other.slug)
    expect(html).toContain(`href="/${page.slug}/intro?first=1"`)
    expect(html).toContain(`href="/${page.slug}/deep-dive?first=1"`)
    expect(html).not.toContain('/daybound/availability.js')
    expect(html).not.toContain('/daybound/meeting-filter.js')
    expect(html).not.toContain('aria-label="Choose a day"')
    expect(html).toContain(`<link rel="canonical" href="${BASE}/${page.slug}">`)
    expect(html).toContain('Grace Host')
  })

  it('offers a searchable list with every active link even when meetings share a name', async () => {
    const ports = makePorts()
    const page = await seedBookable('many')
    await addEventType(`${page.eventTypeId}_old`, { user: page.userId }, 'old', 'Old call', 0)
    for (let i = 2; i <= 12; i++) {
      await addEventType(`${page.eventTypeId}_${i}`, { user: page.userId }, `review-${i}`, i <= 3 ? 'Design review' : `Review ${i}`)
    }

    const res = await fetchVia(ports, `/${page.slug}?tz=Europe%2FBerlin`)
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(listedTitles(html)).toHaveLength(12)
    expect(listedTitles(html).filter((t) => t === 'Design review')).toHaveLength(2)
    expect(html).toContain('/daybound/meeting-filter.js')
    expect(html).not.toContain('/daybound/availability.js')
    expect(html).not.toContain('aria-label="Choose a day"')
    expect(html).not.toContain('Old call')
    for (let i = 2; i <= 12; i++) {
      expect(html).toContain(`href="/${page.slug}/review-${i}?first=1&amp;tz=Europe%2FBerlin"`)
    }
    const detail = await fetchVia(ports, `/${page.slug}/review-12?date=${DATE}&tz=Europe%2FBerlin`)
    expect(detail.status).toBe(200)
    const calendar = await detail.text()
    expect(calendar).toContain('All meetings')
    expect(calendar).toContain(`href="/${page.slug}?tz=Europe%2FBerlin"`)
    expect(calendar).toContain(`/${page.slug}/review-12/confirm?start=`)
  })

  it("a team's page lists the team's active meeting types, not its members'", async () => {
    const ports = makePorts()
    const member = await seedBookable('teamprof')
    const team = await seedTeam('teamprof', member.userId)
    await addEventType(`${team.teamId}_a`, { team: team.teamId }, 'sales', 'Sales call')
    await addEventType(`${team.teamId}_b`, { team: team.teamId }, 'old', 'Old call', 0)
    await addEventType(`${team.teamId}_c`, { team: team.teamId }, 'support', 'Support call')
    const html = await (await fetchVia(ports, `/${team.slug}`)).text()
    expect(listedTitles(html)).toEqual(['Sales call', 'Support call'])
    expect(html).toContain(`href="/${team.slug}/sales?first=1"`)
    const detail = await (await fetchVia(ports, `/${team.slug}/sales?tz=UTC&month=${DATE.slice(0, 7)}`)).text()
    expect(detail).toContain('All meetings')
    expect(detail).toContain(`href="/${team.slug}?tz=UTC"`)
    expect(html).not.toContain('Intro call')
    // The team's name is escaped.
    expect(html).toContain('Crew &lt;b&gt;')
    expect(html).not.toContain('Crew <b>')
  })

  it('is a 404 — not a page, not frameable — for nobody, for nothing bookable, and for a non-slug', async () => {
    const ports = makePorts()
    const page = await seedBookable('empty')
    await env.DB.prepare('UPDATE event_types SET active = 0 WHERE id = ?').bind(page.eventTypeId).run()
    for (const path of [`/${page.slug}`, '/nobody-here-at-all', '/Not_A_Slug', '/x']) {
      const res = await fetchVia(ports, path)
      expect(res.status).toBe(404)
      expectNoFraming(res)
    }
  })

  it('never shadows a system route, and every first segment the router answers is reserved', async () => {
    const { buildRouter } = await import('../../src/http/router.js')
    const { createSlotService } = await import('../../src/engine.js')
    const { validateSlug } = await import('../../src/core/domain/slugs.js')
    const ports = makePorts()
    const app = buildRouter(ports, createSlotService(ports))
    const first = new Set(
      app.routes.map((r) => r.path.split('/')[1] ?? '').filter((s) => s !== '' && !s.startsWith(':') && s !== '*'),
    )
    expect(first.size).toBeGreaterThan(10)
    for (const seg of [...first, 'fonts', 'brand', 'og']) expect({ seg, ok: validateSlug(seg).ok }).toEqual({ seg, ok: false })
    // The fixed routes still answer as themselves.
    expect(await (await fetchVia(ports, '/docs')).text()).not.toContain('aria-label="Meeting types"')
    expect((await fetchVia(ports, '/health')).headers.get('content-type')).toContain('json')
  })

  it('opens one meeting in the embedded calendar but keeps the launcher teaser', async () => {
    const ports = makePorts()
    const page = await seedBookable('profembed')
    const res = await fetchVia(ports, `/${page.slug}?embed=1&view=panel&theme=dark&utm_source=site&tz=Europe%2FBerlin`)
    expectFrameable(res)
    const html = await res.text()
    expect(html).toContain('<html lang="en" data-theme="dark">')
    expect(html).toContain('<meta name="robots" content="noindex">')
    expect(html).toContain(`href="/${page.slug}/intro?tz=Europe%2FBerlin&amp;embed=1&amp;theme=dark&amp;utm_source=site"`)
    expect(html).toContain(`s:'teaser'`)
    const plain = await (await fetchVia(ports, `/${page.slug}?embed=1`)).text()
    expect(plain).toContain(`s:'calendar'`)
    expect(plain).toContain('aria-label="Choose a day"')
    expect(plain).not.toContain('All meetings')
  })

  it('keeps the time zone and embed options when choosing a meeting and returning to the list', async () => {
    const ports = makePorts()
    const page = await seedBookable('embedlist')
    await addEventType(`${page.eventTypeId}_review`, { user: page.userId }, 'review', 'Review')
    const options = 'tz=Europe%2FBerlin&embed=1&theme=dark&hide_details=1&utm_source=site'
    const escaped = options.replaceAll('&', '&amp;')
    const list = await fetchVia(ports, `/${page.slug}?${options}`)
    expectFrameable(list)
    const html = await list.text()
    expect(html).toContain(`s:'profile'`)
    expect(html).toContain(`href="${page.path}?first=1&amp;${escaped}"`)
    expect(html).toContain(`href="/${page.slug}/review?first=1&amp;${escaped}"`)
    const detail = await fetchVia(ports, `/${page.slug}/review?first=1&${options}`)
    expectFrameable(detail)
    const calendar = await detail.text()
    expect(calendar).toContain(`s:'calendar'`)
    expect(calendar).toContain('All meetings')
    expect(calendar).toContain(`href="/${page.slug}?${escaped}"`)
    expect(calendar).toContain(':not(.db-all-meetings)')
  })
})

describe('dashboard: embed all meeting types', () => {
  it("gives code for the user's page, or a team's they are on, never another team's", async () => {
    const ports = makePorts()
    const page = await seedBookable('allcode')
    const cookie = await seedSession(ports, page.userId)
    const mine = await seedTeam('allcode', page.userId)
    const stranger = await seedBookable('allcodestranger')
    const theirs = await seedTeam('allcodex', stranger.userId)

    const res = await fetchVia(ports, '/dashboard/embed?style=launcher', { headers: { cookie } })
    expect(res.status).toBe(200)
    expectNoFraming(res)
    const html = await res.text()
    expect(html).toContain(`data-url=&quot;${BASE}/${page.slug}&quot; data-style=&quot;launcher&quot;`)
    expect(html).toContain(`<option value="${mine.teamId}">Team: Crew &lt;b&gt;`)
    expect(html).not.toContain(theirs.teamId)

    const team = await (await fetchVia(ports, `/dashboard/embed/code?owner=${mine.teamId}&style=text`, { headers: { cookie } })).text()
    expect(team).toContain(`data-url="${BASE}/${mine.slug}"`)
    const notMine = await (await fetchVia(ports, `/dashboard/embed/code?owner=${theirs.teamId}`, { headers: { cookie } })).text()
    expect(notMine).toContain(`data-url="${BASE}/${page.slug}"`)

    const preview = await fetchVia(ports, '/dashboard/embed/preview?style=iframe', { headers: { cookie } })
    expect(preview.headers.get('x-frame-options')).toBe('SAMEORIGIN')
    expect(await preview.text()).toContain(`src="${BASE}/${page.slug}?embed=1"`)
    // The team page has nothing active yet: the builder says so.
    expect(await (await fetchVia(ports, `/dashboard/embed?owner=${mine.teamId}`, { headers: { cookie } })).text()).toContain(
      'no active meeting types yet',
    )
  })
})
