import { describe, expect, it } from 'vitest'
import { DEFAULT_SNIPPET_OPTIONS, embedSnippet, type SnippetOptions } from '../../src/http/embed-snippets.js'
import { shellHead } from '../../src/http/pages/booking.js'
import { embedBuilderPage } from '../../src/http/pages/embed-builder.js'

describe('public booking navigation', () => {
  const chrome = { brandName: 'Daybound', title: 'Intro', canonical: 'https://example.org/studio/intro' }

  it('keeps navigation on public calendars and overviews, away from previews, frames and forms', () => {
    const nav = 'src="/daybound/booking.js"'
    expect(shellHead({ ...chrome, welcome: true })).toContain(nav)
    expect(shellHead({ ...chrome, canonical: 'https://example.org/studio', welcome: true })).toContain(nav)
    expect(shellHead({ ...chrome, canonical: undefined, welcome: true })).not.toContain(nav)
    expect(shellHead(chrome)).not.toContain(nav)
  })

  it('preloads only a validated cover, never the background video', () => {
    const head = (media: string) => shellHead({ ...chrome, welcome: true, look: { media, accent: null, background: null, backgroundImageKey: null } })
    expect(head('video-01')).toMatch(/<link rel="preload" as="image" href="[^"]*video-01\.webp">/)
    expect(head('video-01')).not.toMatch(/<link [^>]*\.mp4/)
    expect(head('https://example.com/image')).not.toContain('as="image"')
  })
})

describe('new embeds', () => {
  const origin = 'https://example.org'
  const path = '/studio/intro'
  const builder = (options: SnippetOptions) => embedBuilderPage({
    brandName: 'Daybound', csrf: 'token', emailDelivery: 'console',
    user: {
      id: 'u', slug: 'studio', name: 'Studio', role: 'member', email: 'studio@example.org',
      tz: 'UTC', avatarKey: null, jobTitle: null, company: null, companyUrl: null, createdAt: 0,
    },
    targetName: 'Intro', base: '/dashboard/event-types/event/embed', bookingUrl: origin + path,
    options, query: '', back: { href: '/dashboard', label: 'Overview' }, code: embedSnippet(origin, path, options),
  })

  it.each(['button', 'badge', 'launcher'] as const)('pins the same ink in the %s controls and snippet', style => {
    const html = builder({ ...DEFAULT_SNIPPET_OPTIONS, style })
    expect(html).toContain('name="color" type="color" value="#181815"')
    expect(html).toContain('name="accent" type="color" value="#181815"')
    expect(html).toContain('name="bg" type="color" value="#faf9f6"')
    expect(html).toContain('data-color=&quot;#181815&quot;')
  })

  it('honours the host’s own fill and page palette', () => {
    const html = builder({ ...DEFAULT_SNIPPET_OPTIONS, style: 'button', color: '#0e7c4c', accent: '#112233', background: '#ffbb22' })
    expect(html).toContain('name="color" type="color" value="#0e7c4c"')
    expect(html).toContain('data-color=&quot;#0e7c4c&quot;')
    expect(html).toContain('data-accent=&quot;#112233&quot;')
    expect(html).toContain('data-background=&quot;#ffbb22&quot;')
  })
})
