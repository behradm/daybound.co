import { describe, expect, it } from 'vitest'
import { canonicalGuestEmail, limitFor, rateLimitIp } from '../../src/http/abuse-limits.js'

describe('rateLimitIp', () => {
  it('keeps IPv4 as-is and names a missing header', () => {
    expect(rateLimitIp('203.0.113.7')).toBe('203.0.113.7')
    expect(rateLimitIp(undefined)).toBe('unknown')
    expect(rateLimitIp('  ')).toBe('unknown')
  })

  it('keys IPv6 by its /64, however the address is written', () => {
    const key = '2001:db8:1:2::/64'
    expect(rateLimitIp('2001:db8:1:2::1')).toBe(key)
    expect(rateLimitIp('2001:0db8:0001:0002:ffff:ffff:ffff:ffff')).toBe(key)
    expect(rateLimitIp('2001:DB8:1:2:a:b:c:d')).toBe(key)
    expect(rateLimitIp('2001:db8:1:2::1%eth0')).toBe(key)
    expect(rateLimitIp('2001:db8:1:3::1')).not.toBe(key)
    expect(rateLimitIp('::1')).toBe('0:0:0:0::/64')
    expect(rateLimitIp('2001:db8::')).toBe('2001:db8:0:0::/64')
  })

  it('keys an IPv4-mapped address as the IPv4 address', () => {
    expect(rateLimitIp('::ffff:198.51.100.9')).toBe('198.51.100.9')
    expect(rateLimitIp('::ffff:c633:6409')).toBe('198.51.100.9')
  })

  it('returns anything unparseable unchanged rather than throwing', () => {
    expect(rateLimitIp('not:an:ip:::')).toBe('not:an:ip:::')
    expect(rateLimitIp('1:2:3:4:5:6:7:8:9')).toBe('1:2:3:4:5:6:7:8:9')
  })
})

describe('canonicalGuestEmail', () => {
  it('lowercases and drops a +tag, so one inbox is one identity', () => {
    expect(canonicalGuestEmail('Victim+promo@Example.COM')).toBe('victim@example.com')
    expect(canonicalGuestEmail(' victim@example.com ')).toBe('victim@example.com')
    expect(canonicalGuestEmail('+only@example.com')).toBe('+only@example.com')
  })
})

describe('limitFor', () => {
  it('uses the operator override when set', () => {
    const fallback = { limit: 3, windowSeconds: 3600 }
    expect(limitFor({}, 'x', fallback)).toEqual(fallback)
    expect(limitFor({ rateLimits: { x: { limit: 9, windowSeconds: 60 } } }, 'x', fallback)).toEqual({ limit: 9, windowSeconds: 60 })
  })
})
