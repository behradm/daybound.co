import { describe, expect, it } from 'vitest'

import { blobKeysFor, confirmsEmail, deletionBlocker, type TeamStanding } from '../../src/core/domain/account.js'
import type { Team, User } from '../../src/core/domain/types.js'

const user = (over: Partial<User> = {}): User => ({
  id: 'u1', email: 'Ann@Example.test', name: 'Ann', tz: 'UTC', slug: 'ann', avatarKey: null, company: null,
  jobTitle: null, companyUrl: null, role: 'member', createdAt: 0, ...over,
})
const team = (name: string): Team => ({ id: `t_${name}`, name, slug: name, logoKey: null, createdAt: 0 })
const standing = (name: string, role: TeamStanding['role'], others: number, otherAdmins: number): TeamStanding => ({
  team: team(name), role, others, otherAdmins,
})

describe('deletionBlocker', () => {
  it('blocks only the LAST instance admin', () => {
    expect(deletionBlocker(user({ role: 'admin' }), 1, [])).toContain('only admin of this site')
    expect(deletionBlocker(user({ role: 'admin' }), 2, [])).toBeNull()
    expect(deletionBlocker(user(), 1, [])).toBeNull()
  })

  it('blocks the last admin of a team that still has members, and nobody else', () => {
    expect(deletionBlocker(user(), 1, [standing('Crew', 'admin', 2, 0)])).toContain('last admin of “Crew”')
    expect(deletionBlocker(user(), 1, [standing('Crew', 'owner', 1, 0)])).toContain('“Crew”')
    // Another admin remains, or nobody else is in it (the team goes with the account), or they are a plain member.
    expect(deletionBlocker(user(), 1, [standing('Crew', 'admin', 2, 1)])).toBeNull()
    expect(deletionBlocker(user(), 1, [standing('Solo', 'admin', 0, 0)])).toBeNull()
    expect(deletionBlocker(user(), 1, [standing('Crew', 'member', 3, 0)])).toBeNull()
  })
})

describe('confirmsEmail', () => {
  it('matches the account address, ignoring case and surrounding spaces; never an empty string', () => {
    expect(confirmsEmail('  ann@example.TEST ', user())).toBe(true)
    expect(confirmsEmail('bob@example.test', user())).toBe(false)
    expect(confirmsEmail('', user({ email: '' }))).toBe(false)
  })
})

describe('blobKeysFor', () => {
  it('covers the thumbnail, the uncropped sibling, the background rendering and every original candidate', () => {
    expect(blobKeysFor('abc-thumb.webp')).toEqual(['abc-thumb.webp', 'abc-fit.webp', 'abc-bg.jpg', 'abc.png', 'abc.jpg', 'abc.webp'])
  })
})
