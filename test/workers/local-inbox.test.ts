import { createExecutionContext, env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'

/**
 * Daybound: /dev/inbox shows sign-in links, so it must not exist on a normal
 * instance. This suite's env has no email provider (console sender) and no
 * LOCAL_INBOX opt-in — the exact shape of a deployment that forgot its email
 * key — and the route must 404 for both a public and a localhost URL.
 */
describe('/dev/inbox on an instance without the LOCAL_INBOX opt-in', () => {
  it('is not found, whatever host is asked', async () => {
    const { default: worker } = await import('../../src/index.js')
    for (const url of ['https://punctual.test/dev/inbox', 'http://localhost:8787/dev/inbox']) {
      const res = await worker.fetch(new Request(url), env, createExecutionContext())
      expect(res.status).toBe(404)
      expect(await res.text()).not.toContain('auth/callback')
    }
  })
})
