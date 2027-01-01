/**
 * Team invitations over HTTP, under the real Workers runtime and the real
 * migrations (0019 included): who may invite and revoke, CSRF on every
 * answer, what the emailed link shows to whom, and that only Accept — by
 * the invited address — makes anyone a member. The domain rules are also
 * covered in plain Node in test/core/team-invites.test.ts.
 */

import { env } from 'cloudflare:test'
import { beforeAll, describe, expect, it } from 'vitest'

import { buildDashboardRoutes } from '../../src/http/dashboard-routes.js'
import { buildRouter } from '../../src/http/router.js'
import { createD1Repositories } from '../../src/adapters/d1/repositories.js'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import { SESSION_ABSOLUTE_TTL_MS, SESSION_COOKIE_NAME, SESSION_TTL_MS } from '../../src/core/domain/auth-service.js'
import { TEAM_INVITE_TTL_MS } from '../../src/core/domain/team-invites.js'
import {
  createFakeBlobStorage,
  createFakeEmailSender,
  createFakeRateLimiter,
  fakeConfig,
} from '../../src/testing/fakes.js'
import type { SlotService } from '../../src/engine.js'
import type { BlobCache, Cache as CachePort, CalendarProviders, EnginePorts, HostCoordinator, QueuePort } from '../../src/ports.js'

const db = env.DB
const BASE = 'https://book.example.test'
let clock = Date.now()

function keyMaterial(seed: number): string {
  const bytes = new Uint8Array(32)
  for (let i = 0; i < bytes.length; i++) bytes[i] = (seed * 31 + i * 7) & 0xff
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}

const crypto_ = createWebCrypto({ keys: { 1: keyMaterial(1) }, currentVersion: 1, signingKey: keyMaterial(9) })
const emails = createFakeEmailSender()
const rateLimiter = createFakeRateLimiter()

const calendars: CalendarProviders = {
  get() {
    throw new Error('test: no calendar provider is configured')
  },
  available: () => [],
}
const cache: CachePort = { async get() { return null }, async put() {}, async putUntil() {}, async delete() {} }
const blobCache: BlobCache = { async get() { return null }, async put() {} }
const queue: QueuePort = { async send() {}, async sendBatch() {} }
const coordinator = new Proxy({} as HostCoordinator, {
  get(_target, prop) {
    return () => {
      throw new Error(`test: coordinator.${String(prop)} is not stubbed`)
    }
  },
})

const ports: EnginePorts = {
  repositories: (scope) => createD1Repositories(db, scope),
  calendars,
  oauth: { forProvider: () => null, redirectUri: (name, purpose) => `${BASE}/auth/${name}/callback?purpose=${purpose}` },
  email: emails,
  crypto: crypto_,
  cache,
  blobCache,
  blobStorage: createFakeBlobStorage(),
  // Movable, so expiry can be tested without waiting a week.
  clock: { now: () => clock },
  queue,
  coordinator,
  rateLimiter,
  // The per-address limit (3 an hour) would trip on this file's own
  // re-invites; it is covered in test/core/team-invites.test.ts, and the
  // route's handling of a refusal by the 'abuse limits' test below.
  config: fakeConfig({
    baseUrl: BASE,
    brandName: 'Daybound',
    supportEmail: 'help@example.test',
    rateLimits: { team_invite_email: { limit: 100, windowSeconds: 3600 } },
  }),
}
const slots: SlotService = { async forEventType() { return [] } }
const app = buildDashboardRoutes(ports, slots)

const ADMIN = { id: 'usr_inv_admin', email: 'admin@example.test', name: 'Ada Admin', slug: 'ada-inv' }
const MEMBER = { id: 'usr_inv_member', email: 'member@example.test', name: 'Max Member', slug: 'max-inv' }
const BOB = { id: 'usr_inv_bob', email: 'bob@example.test', name: 'Bob Invitee', slug: 'bob-inv' }
const MALLORY = { id: 'usr_inv_mallory', email: 'mallory@example.test', name: 'Mallory', slug: 'mallory-inv' }
const OTHER_ADMIN = { id: 'usr_inv_other', email: 'other@example.test', name: 'Olga Other', slug: 'olga-inv' }
const TEAM_ID = 'team_inv_crew'
const TEAM_NAME = 'Crew <img src=x onerror=alert(1)>'
const OTHER_TEAM_ID = 'team_inv_other'

async function get(path: string, cookie?: string): Promise<Response> {
  return app.fetch(new Request(`${BASE}${path}`, cookie ? { headers: { cookie } } : {}))
}

async function post(path: string, body: Record<string, string>, cookie?: string): Promise<Response> {
  const form = new FormData()
  for (const [k, v] of Object.entries(body)) form.append(k, v)
  return app.fetch(new Request(`${BASE}${path}`, { method: 'POST', body: form, ...(cookie ? { headers: { cookie } } : {}) }))
}

async function seedSession(userId: string): Promise<string> {
  const token = crypto_.randomToken(32)
  await db
    .prepare('INSERT INTO sessions (id_hash,user_id,expires_at,absolute_expires_at,bookmark,created_at) VALUES (?,?,?,?,?,?)')
    .bind(await crypto_.hash(token), userId, clock + SESSION_TTL_MS, clock + SESSION_ABSOLUTE_TTL_MS, null, clock)
    .run()
  return `${SESSION_COOKIE_NAME}=${token}`
}

const csrfIn = (html: string) => /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? ''
const inviteIdIn = (html: string) => /name="invite" value="([^"]+)"/.exec(html)?.[1] ?? ''

async function csrfFor(cookie: string): Promise<string> {
  return csrfIn(await (await get('/dashboard/teams', cookie)).text())
}

/** The raw token in the newest invitation emailed to `address`. */
function tokenFor(address: string): string {
  const mail = [...emails.sent].reverse().find((m) => m.to === address)
  const match = /\/dashboard\/invite\?token=([^\s"&]+)/.exec(mail?.text ?? '')
  return match ? decodeURIComponent(match[1]!) : ''
}

const linkFor = (address: string) => `/dashboard/invite?token=${encodeURIComponent(tokenFor(address))}`

async function invite(address: string, cookie: string, weight = '1'): Promise<Response> {
  return post(`/dashboard/teams/${TEAM_ID}/members`, { email: address, weight, csrf: await csrfFor(cookie) }, cookie)
}

async function memberRow(teamId: string, userId: string) {
  return db
    .prepare('SELECT role, rr_weight FROM team_members WHERE team_id = ? AND user_id = ?')
    .bind(teamId, userId)
    .first<{ role: string; rr_weight: number }>()
}

async function inviteRows(teamId: string, address: string) {
  const r = await db.prepare('SELECT * FROM team_invitations WHERE team_id = ? AND email = ?').bind(teamId, address).all()
  return r.results ?? []
}

beforeAll(async () => {
  const insert = 'INSERT INTO users (id,email,name,tz,slug,created_at) VALUES (?,?,?,?,?,?)'
  for (const u of [ADMIN, MEMBER, BOB, MALLORY, OTHER_ADMIN]) {
    await db.prepare(insert).bind(u.id, u.email, u.name, 'UTC', u.slug, clock).run()
  }
  const team = 'INSERT INTO teams (id,name,slug,created_at) VALUES (?,?,?,?)'
  await db.prepare(team).bind(TEAM_ID, TEAM_NAME, 'inv-crew', clock).run()
  await db.prepare(team).bind(OTHER_TEAM_ID, 'Other Team', 'inv-other', clock).run()
  const member = 'INSERT INTO team_members (team_id,user_id,role,rr_weight) VALUES (?,?,?,?)'
  await db.prepare(member).bind(TEAM_ID, ADMIN.id, 'admin', 1).run()
  await db.prepare(member).bind(TEAM_ID, MEMBER.id, 'member', 1).run()
  await db.prepare(member).bind(OTHER_TEAM_ID, OTHER_ADMIN.id, 'admin', 1).run()
})

// ---------------------------------------------------------------------------

describe('who may invite and revoke', () => {
  it('a plain member and an outsider get the same 404 for invite and revoke, and nothing is sent', async () => {
    const admin = await seedSession(ADMIN.id)
    expect((await invite('someone@example.test', admin)).status).toBe(200)
    const [row] = await inviteRows(TEAM_ID, 'someone@example.test')
    const sentBefore = emails.sent.length

    for (const userId of [MEMBER.id, MALLORY.id]) {
      const cookie = await seedSession(userId)
      expect((await invite('spam@example.test', cookie)).status).toBe(404)
      const revoke = await post(`/dashboard/teams/${TEAM_ID}/invites/${String(row!['id'])}/revoke`, { csrf: await csrfFor(cookie) }, cookie)
      expect(revoke.status).toBe(404)
    }
    expect(emails.sent.length).toBe(sentBefore)
    expect(await inviteRows(TEAM_ID, 'spam@example.test')).toHaveLength(0)
    expect(await inviteRows(TEAM_ID, 'someone@example.test')).toHaveLength(1)
  })

  it('a plain member does not see the team\'s invitations or the invite form', async () => {
    const html = await (await get('/dashboard/teams', await seedSession(MEMBER.id))).text()
    expect(html).not.toContain('someone@example.test')
    expect(html).not.toContain(`/dashboard/teams/${TEAM_ID}/members"`)
    expect(html).not.toContain('/revoke"')
  })

  it('an admin sees waiting invitations with Send again and Revoke', async () => {
    const html = await (await get('/dashboard/teams', await seedSession(ADMIN.id))).text()
    expect(html).toContain('someone@example.test')
    expect(html).toContain('Waiting until')
    expect(html).toContain('>Send again</button>')
    expect(html).toContain('>Revoke</button>')
  })

  it('an admin of another team cannot revoke this team\'s invitation by putting its id in their own URL', async () => {
    const [row] = await inviteRows(TEAM_ID, 'someone@example.test')
    const other = await seedSession(OTHER_ADMIN.id)
    const res = await post(`/dashboard/teams/${OTHER_TEAM_ID}/invites/${String(row!['id'])}/revoke`, { csrf: await csrfFor(other) }, other)
    expect(res.status).toBe(200)
    expect(await inviteRows(TEAM_ID, 'someone@example.test')).toHaveLength(1)
  })
})

describe('CSRF', () => {
  it('invite, revoke, accept and decline all refuse a POST without the session\'s token', async () => {
    const admin = await seedSession(ADMIN.id)
    const before = emails.sent.length
    const noToken = await post(`/dashboard/teams/${TEAM_ID}/members`, { email: 'csrf@example.test', weight: '1' }, admin)
    expect(noToken.status).toBe(403)
    const wrongToken = await post(`/dashboard/teams/${TEAM_ID}/members`, { email: 'csrf@example.test', weight: '1', csrf: 'forged' }, admin)
    expect(wrongToken.status).toBe(403)
    expect(emails.sent.length).toBe(before)
    expect(await inviteRows(TEAM_ID, 'csrf@example.test')).toHaveLength(0)

    expect((await invite(BOB.email, admin, '2')).status).toBe(200)
    const [row] = await inviteRows(TEAM_ID, BOB.email)
    const id = String(row!['id'])
    expect((await post(`/dashboard/teams/${TEAM_ID}/invites/${id}/revoke`, {}, admin)).status).toBe(403)

    const bob = await seedSession(BOB.id)
    expect((await post('/dashboard/invite/accept', { invite: id }, bob)).status).toBe(403)
    expect((await post('/dashboard/invite/accept', { invite: id, csrf: 'forged' }, bob)).status).toBe(403)
    expect((await post('/dashboard/invite/decline', { invite: id }, bob)).status).toBe(403)
    expect(await memberRow(TEAM_ID, BOB.id)).toBeNull()
    expect(await inviteRows(TEAM_ID, BOB.email)).toHaveLength(1)
  })

  it('accept without a session goes to sign-in and changes nothing', async () => {
    const [row] = await inviteRows(TEAM_ID, BOB.email)
    const res = await post('/dashboard/invite/accept', { invite: String(row!['id']) })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/login')
    expect(await memberRow(TEAM_ID, BOB.id)).toBeNull()
  })
})

describe('the emailed link', () => {
  it('the email carries the brand name, the team name escaped, and a link to this deployment', () => {
    const mail = [...emails.sent].reverse().find((m) => m.to === BOB.email)!
    expect(mail.subject).toBe('Ada Admin invited you to Crew <img src=x onerror=alert(1)> on Daybound')
    expect(mail.html).toContain('Crew &lt;img src=x onerror=alert(1)&gt;')
    expect(mail.html).not.toContain('<img src=x')
    expect(mail.text).toContain(`${BASE}/dashboard/invite?token=`)
    for (const part of [mail.subject, mail.html, mail.text]) expect(part).not.toMatch(/punctual/i)
  })

  it('signed out: asks the visitor to sign in with the invited address, names no team, and is never cached or leaked as a referrer', async () => {
    const res = await get(linkFor(BOB.email))
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    const html = await res.text()
    expect(html).toContain('You have a team invitation')
    expect(html).toContain('Sign in with the email address this invitation was sent to')
    expect(html).toContain('href="/login"')
    expect(html).not.toContain('onerror') // the team's name (the stylesheet has its own "Crew" in a comment)
    expect(html).not.toContain(BOB.email)
    expect(html).not.toContain('Ada Admin')
  })

  it('signed in as someone else: refused, without naming the team or the invited address', async () => {
    const res = await get(linkFor(BOB.email), await seedSession(MALLORY.id))
    expect(res.status).toBe(403)
    const html = await res.text()
    expect(html).toContain('This invitation is for a different email address')
    expect(html).not.toContain('onerror') // the team's name (the stylesheet has its own "Crew" in a comment)
    expect(html).not.toContain(BOB.email)
    expect(html).not.toContain('name="invite"')
  })

  it('and that someone else cannot accept or decline it with its id either', async () => {
    const [row] = await inviteRows(TEAM_ID, BOB.email)
    const mallory = await seedSession(MALLORY.id)
    const csrf = await csrfFor(mallory)
    for (const action of ['accept', 'decline']) {
      const res = await post(`/dashboard/invite/${action}`, { invite: String(row!['id']), csrf }, mallory)
      expect(res.status).toBe(400)
      expect(await res.text()).not.toContain('onerror')
    }
    expect(await memberRow(TEAM_ID, MALLORY.id)).toBeNull()
    expect(await inviteRows(TEAM_ID, BOB.email)).toHaveLength(1)
  })

  it('a made-up token gets the same page as a used or expired one', async () => {
    const res = await get('/dashboard/invite?token=made-up')
    expect(res.status).toBe(404)
    expect(await res.text()).toContain("This invitation can't be used")
  })

  it('signed in as the invited address: "Join <team>?", the team name escaped', async () => {
    const res = await get(linkFor(BOB.email), await seedSession(BOB.id))
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('Join Crew &lt;img src=x onerror=alert(1)&gt;?')
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('Ada Admin invited you')
    expect(html).toContain('action="/dashboard/invite/accept"')
    expect(html).toContain('action="/dashboard/invite/decline"')
    // Opening the page joined nobody: link scanners open it too.
    expect(await memberRow(TEAM_ID, BOB.id)).toBeNull()
  })

  it('Accept makes them a member with the invited weight, once: the link and the button are dead afterwards', async () => {
    const bob = await seedSession(BOB.id)
    const page = await (await get(linkFor(BOB.email), bob)).text()
    const body = { invite: inviteIdIn(page), csrf: csrfIn(page) }
    const res = await post('/dashboard/invite/accept', body, bob)
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('You joined Crew &lt;img src=x onerror=alert(1)&gt;.')
    expect(await memberRow(TEAM_ID, BOB.id)).toEqual({ role: 'member', rr_weight: 2 })
    expect(await inviteRows(TEAM_ID, BOB.email)).toHaveLength(0)

    expect((await get(linkFor(BOB.email), bob)).status).toBe(404)
    expect((await post('/dashboard/invite/accept', body, bob)).status).toBe(400)
    expect((await post('/dashboard/invite/decline', body, bob)).status).toBe(400)
  })

  it('inviting someone already on the team says so and sends nothing', async () => {
    const admin = await seedSession(ADMIN.id)
    const before = emails.sent.length
    const res = await invite(BOB.email, admin, '2')
    expect(res.status).toBe(200)
    expect(await res.text()).toContain(`${BOB.email} is already on Crew &lt;img src=x onerror=alert(1)&gt;, so no invitation was sent.`)
    expect(emails.sent.length).toBe(before)
    expect(await inviteRows(TEAM_ID, BOB.email)).toHaveLength(0)
    expect(await memberRow(TEAM_ID, BOB.id)).toEqual({ role: 'member', rr_weight: 2 })
  })
})

describe('decline, revoke, replace, expire', () => {
  it('Decline deletes the invitation and nobody joins', async () => {
    const admin = await seedSession(ADMIN.id)
    expect((await invite(MALLORY.email, admin)).status).toBe(200)
    const mallory = await seedSession(MALLORY.id)
    const page = await (await get(linkFor(MALLORY.email), mallory)).text()
    const res = await post('/dashboard/invite/decline', { invite: inviteIdIn(page), csrf: csrfIn(page) }, mallory)
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('You declined the invitation')
    expect(await memberRow(TEAM_ID, MALLORY.id)).toBeNull()
    expect(await inviteRows(TEAM_ID, MALLORY.email)).toHaveLength(0)
    expect((await get(linkFor(MALLORY.email), mallory)).status).toBe(404)
  })

  it('Revoke kills the link and the Accept button; nobody joins', async () => {
    const admin = await seedSession(ADMIN.id)
    expect((await invite(MALLORY.email, admin)).status).toBe(200)
    const mallory = await seedSession(MALLORY.id)
    const page = await (await get(linkFor(MALLORY.email), mallory)).text()
    const [row] = await inviteRows(TEAM_ID, MALLORY.email)

    const revoked = await post(`/dashboard/teams/${TEAM_ID}/invites/${String(row!['id'])}/revoke`, { csrf: await csrfFor(admin) }, admin)
    expect(revoked.status).toBe(200)
    expect(await revoked.text()).toContain(`Invitation to ${MALLORY.email} revoked.`)

    expect((await get(linkFor(MALLORY.email), mallory)).status).toBe(404)
    expect((await post('/dashboard/invite/accept', { invite: inviteIdIn(page), csrf: csrfIn(page) }, mallory)).status).toBe(400)
    expect(await memberRow(TEAM_ID, MALLORY.id)).toBeNull()
  })

  it('inviting the same address again replaces the token: the old link is dead, the new one works', async () => {
    const admin = await seedSession(ADMIN.id)
    expect((await invite(MALLORY.email, admin)).status).toBe(200)
    const oldLink = linkFor(MALLORY.email)
    const mallory = await seedSession(MALLORY.id)
    const oldPage = await (await get(oldLink, mallory)).text()

    expect((await invite(MALLORY.email, admin, '4')).status).toBe(200)
    const newLink = linkFor(MALLORY.email)
    expect(newLink).not.toBe(oldLink)
    expect(await inviteRows(TEAM_ID, MALLORY.email)).toHaveLength(1)

    expect((await get(oldLink, mallory)).status).toBe(404)
    // The button rendered for the old invitation is dead too.
    expect((await post('/dashboard/invite/accept', { invite: inviteIdIn(oldPage), csrf: csrfIn(oldPage) }, mallory)).status).toBe(400)
    expect((await get(newLink, mallory)).status).toBe(200)
  })

  it('after 7 days the link, the button and the teams-page entry stop working, and the admin sees it as expired', async () => {
    const mallory = await seedSession(MALLORY.id)
    const page = await (await get(linkFor(MALLORY.email), mallory)).text()
    expect((await get('/dashboard/teams', mallory)).status).toBe(200)

    const saved = clock
    clock = saved + TEAM_INVITE_TTL_MS + 1
    try {
      const later = await seedSession(MALLORY.id)
      expect((await get(linkFor(MALLORY.email), later)).status).toBe(404)
      expect((await post('/dashboard/invite/accept', { invite: inviteIdIn(page), csrf: await csrfFor(later) }, later)).status).toBe(400)
      expect(await memberRow(TEAM_ID, MALLORY.id)).toBeNull()
      expect(await (await get('/dashboard/teams', later)).text()).not.toContain('Invitations for you')
      const adminView = await (await get('/dashboard/teams', await seedSession(ADMIN.id))).text()
      expect(adminView).toContain('Expired')
    } finally {
      clock = saved
    }
  })
})

describe('invitations on the teams page', () => {
  it('someone who signed in without the link finds the invitation under Teams and can accept it there', async () => {
    const admin = await seedSession(ADMIN.id)
    await db.prepare('DELETE FROM team_invitations WHERE email = ?').bind(MALLORY.email).run()
    expect((await invite(MALLORY.email, admin, '3')).status).toBe(200)

    const mallory = await seedSession(MALLORY.id)
    const html = await (await get('/dashboard/teams', mallory)).text()
    expect(html).toContain('Invitations for you')
    expect(html).toContain('Crew &lt;img src=x onerror=alert(1)&gt;')
    expect(html).not.toContain('<img src=x')

    const res = await post('/dashboard/invite/accept', { invite: inviteIdIn(html), csrf: csrfIn(html) }, mallory)
    expect(res.status).toBe(200)
    expect(await memberRow(TEAM_ID, MALLORY.id)).toEqual({ role: 'member', rr_weight: 3 })
    expect(await res.text()).not.toContain('Invitations for you')
  })

  it('removing a member and changing a role still work as before', async () => {
    const admin = await seedSession(ADMIN.id)
    const csrf = await csrfFor(admin)
    const promoted = await post(`/dashboard/teams/${TEAM_ID}/members/${MALLORY.id}/role`, { role: 'admin', csrf }, admin)
    expect(promoted.status).toBe(200)
    expect((await memberRow(TEAM_ID, MALLORY.id))?.role).toBe('admin')
    const removed = await post(`/dashboard/teams/${TEAM_ID}/members/${MALLORY.id}/remove`, { csrf }, admin)
    expect(removed.status).toBe(200)
    expect(await memberRow(TEAM_ID, MALLORY.id)).toBeNull()
  })
})

describe('no direct add, no account enumeration', () => {
  const noticeIn = (html: string) => /<p class="pu-notice" role="status">([^<]*)<\/p>/.exec(html)?.[1] ?? ''

  it('an address with an account and one without get the same answer and the same email, and nobody joins', async () => {
    const admin = await seedSession(ADMIN.id)
    // OTHER_ADMIN has an account (on another team); the second address has none.
    const withAccount = await invite(OTHER_ADMIN.email, admin)
    const withoutAccount = await invite('no-account-yet@example.test', admin)
    expect(withAccount.status).toBe(200)
    expect(withoutAccount.status).toBe(200)
    const a = noticeIn(await withAccount.text()).replace(OTHER_ADMIN.email, 'ADDRESS')
    const b = noticeIn(await withoutAccount.text()).replace('no-account-yet@example.test', 'ADDRESS')
    expect(a).not.toBe('')
    expect(a).toBe(b)

    const mailA = [...emails.sent].reverse().find((m) => m.to === OTHER_ADMIN.email)!
    const mailB = [...emails.sent].reverse().find((m) => m.to === 'no-account-yet@example.test')!
    const strip = (t: string) => t.replace(/token=[^\s"&]+/g, 'token=T')
    expect(mailA.subject).toBe(mailB.subject)
    expect(strip(mailA.text)).toBe(strip(mailB.text))
    expect(strip(mailA.html)).toBe(strip(mailB.html))

    // The route that used to add an existing account at once added nobody.
    expect(await memberRow(TEAM_ID, OTHER_ADMIN.id)).toBeNull()
    expect(await inviteRows(TEAM_ID, OTHER_ADMIN.email)).toHaveLength(1)
  })
})

describe('leaving a team', () => {
  const ET = 'et_inv_sync'

  beforeAll(async () => {
    // Bob is a required host on an active collective event type of the team.
    await db
      .prepare('INSERT INTO event_types (id,owner_user_id,owner_team_id,scheduling_type,slug,title,description,duration_minutes,active,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .bind(ET, null, TEAM_ID, 'collective', 'inv-sync', 'Crew sync', '', 30, 1, clock)
      .run()
    await db.prepare('INSERT INTO event_type_hosts (event_type_id,user_id,required) VALUES (?,?,1)').bind(ET, BOB.id).run()
  })

  const leave = async (userId: string, extra: Record<string, string> = {}, teamId = TEAM_ID) => {
    const cookie = await seedSession(userId)
    return post(`/dashboard/teams/${teamId}/leave`, { csrf: await csrfFor(cookie), ...extra }, cookie)
  }

  it('a plain member is offered "Leave team"; the last admin is not', async () => {
    const memberPage = await (await get('/dashboard/teams', await seedSession(MEMBER.id))).text()
    expect(memberPage).toContain(`action="/dashboard/teams/${TEAM_ID}/leave"`)
    expect(memberPage).toContain('>Leave team</button>')
    const adminPage = await (await get('/dashboard/teams', await seedSession(ADMIN.id))).text()
    expect(adminPage).not.toContain(`action="/dashboard/teams/${TEAM_ID}/leave"`)
  })

  it('needs the CSRF token', async () => {
    const cookie = await seedSession(MEMBER.id)
    expect((await post(`/dashboard/teams/${TEAM_ID}/leave`, {}, cookie)).status).toBe(403)
    expect((await post(`/dashboard/teams/${TEAM_ID}/leave`, { csrf: 'forged' }, cookie)).status).toBe(403)
    expect(await memberRow(TEAM_ID, MEMBER.id)).not.toBeNull()
  })

  it('someone not on the team gets a 404 and changes nothing', async () => {
    expect((await leave(MALLORY.id)).status).toBe(404)
    expect((await leave(OTHER_ADMIN.id)).status).toBe(404)
    const n = await db.prepare('SELECT COUNT(*) AS n FROM team_members WHERE team_id = ?').bind(TEAM_ID).first<{ n: number }>()
    expect(n?.n).toBe(3)
  })

  it('a required host can leave without anyone\'s permission; their host rows go, their upcoming booking stays theirs', async () => {
    // Bob also hosts an upcoming booking of this event type.
    await db
      .prepare(
        `INSERT INTO bookings (id,event_type_id,host_user_id,host_user_ids_json,guest_name,guest_email,guest_timezone,
          start_utc,end_utc,local_date,status,answers_json,external_event_ids_json,manage_token_hash,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(
        'bk_inv_bob', ET, BOB.id, JSON.stringify([BOB.id]), 'Gia Guest', 'gia-inv@example.test', 'UTC',
        clock + 3 * 86_400_000, clock + 3 * 86_400_000 + 1_800_000, new Date(clock + 3 * 86_400_000).toISOString().slice(0, 10),
        'confirmed', '{}', '{}', 'MANAGE-HASH-inv-bob', clock,
      )
      .run()

    const res = await leave(BOB.id)
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('You left Crew &lt;img src=x onerror=alert(1)&gt;.')
    expect(await memberRow(TEAM_ID, BOB.id)).toBeNull()
    // Required or not, every host row of theirs on the team's event types is gone.
    const host = await db.prepare('SELECT 1 FROM event_type_hosts WHERE event_type_id = ? AND user_id = ?').bind(ET, BOB.id).first()
    expect(host).toBeNull()

    // The meeting they still host is still theirs: listed, openable, cancellable.
    const cookie = await seedSession(BOB.id)
    expect(await (await get('/dashboard', cookie)).text()).toContain('Gia Guest')
    const detail = await get('/dashboard/bookings/bk_inv_bob', cookie)
    expect(detail.status).toBe(200)
    const csrf = csrfIn(await detail.text())
    const cancelled = await post('/dashboard/bookings/bk_inv_bob/cancel', { csrf }, cookie)
    expect(cancelled.status).toBeLessThan(400)
    expect((await db.prepare('SELECT status FROM bookings WHERE id = ?').bind('bk_inv_bob').first<{ status: string }>())?.status).toBe('cancelled')
  })

  it('the event type left without its required host still renders its booking page', async () => {
    const publicApp = buildRouter(ports, slots)
    const page = await publicApp.fetch(new Request(`${BASE}/inv-crew/inv-sync`))
    expect(page.status).toBeLessThan(500)
  })

  it('the last admin is refused, and told to make someone else an admin first', async () => {
    const res = await leave(ADMIN.id)
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('you are its last admin. Make someone else an admin first.')
    expect(await memberRow(TEAM_ID, ADMIN.id)).not.toBeNull()
  })

  it('removes only the signed-in member, whatever user id the form carries', async () => {
    const res = await leave(MEMBER.id, { userId: ADMIN.id, user_id: ADMIN.id })
    expect(res.status).toBe(200)
    expect(await memberRow(TEAM_ID, MEMBER.id)).toBeNull()
    expect(await memberRow(TEAM_ID, ADMIN.id)).toEqual({ role: 'admin', rr_weight: 1 })
  })

  it('the only member is refused, and told why', async () => {
    const res = await leave(ADMIN.id)
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('you are its only member.')
    expect(await memberRow(TEAM_ID, ADMIN.id)).not.toBeNull()
  })
})

describe('abuse limits', () => {
  it(`refuses to send past the team's cap of waiting invitations`, async () => {
    const insert = `INSERT INTO team_invitations (id,team_id,email,role,rr_weight,token_hash,invited_by,expires_at,created_at)
                    VALUES (?,?,?,?,?,?,?,?,?)`
    for (let i = 0; i < 50; i++) {
      await db.prepare(insert).bind(`inv_cap_${i}`, OTHER_TEAM_ID, `cap${i}@example.test`, 'member', 1, `cap_hash_${i}`, OTHER_ADMIN.id, clock + 60_000, clock).run()
    }
    const other = await seedSession(OTHER_ADMIN.id)
    const before = emails.sent.length
    const res = await post(`/dashboard/teams/${OTHER_TEAM_ID}/members`, { email: 'cap-over@example.test', weight: '1', csrf: await csrfFor(other) }, other)
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('This team already has 50 invitations waiting.')
    expect(emails.sent.length).toBe(before)
  })

  it('refuses to send once the rate limiter says no, and stores nothing', async () => {
    rateLimiter.deny('team_invite_sender')
    const admin = await seedSession(ADMIN.id)
    const before = emails.sent.length
    const res = await invite('limited@example.test', admin)
    expect(res.status).toBe(429)
    expect(res.headers.get('retry-after')).toBeTruthy()
    expect(await res.text()).toContain('Too many invitations sent.')
    expect(emails.sent.length).toBe(before)
    expect(await inviteRows(TEAM_ID, 'limited@example.test')).toHaveLength(0)
  })
})
