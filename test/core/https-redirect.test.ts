import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { securityHeaders, type FramingVars } from '../../src/http/security-headers.js'

function app(baseUrl: string) {
  const a = new Hono<{ Variables: FramingVars }>()
  a.use('*', securityHeaders(baseUrl))
  a.all('*', (c) => c.text('ok'))
  return a
}
const http = { 'x-forwarded-proto': 'http' }

describe('plain http goes to https (pt19)', () => {
  const live = app('https://daybound.test')
  it('redirects a page view and keeps path and query', async () => {
    const res = await live.request('http://daybound.test/privacy?a=1', { headers: http })
    expect(res.status).toBe(301)
    expect(res.headers.get('location')).toBe('https://daybound.test/privacy?a=1')
  })
  it('keeps the method of a POST with 308', async () => {
    expect((await live.request('http://daybound.test/x', { method: 'POST', headers: http })).status).toBe(308)
  })
  it('does not redirect https, or a proxy that ended TLS itself', async () => {
    expect((await live.request('https://daybound.test/', { headers: { 'x-forwarded-proto': 'https' } })).status).toBe(200)
    expect((await live.request('http://daybound.test/', { headers: { 'x-forwarded-proto': 'https' } })).status).toBe(200)
    expect((await live.request('http://daybound.test/')).status).toBe(200)
  })
  it('leaves other hosts and local http deployments alone', async () => {
    expect((await live.request('http://other.test/', { headers: http })).status).toBe(200)
    expect((await app('http://localhost:8787').request('http://localhost:8787/', { headers: http })).status).toBe(200)
  })
})
