/**
 * Redeem an emailed sign-in link the way a browser does since GET stopped
 * redeeming: open the link (the "Sign in as …?" page, which sets a binding
 * cookie), then submit its Continue form with that cookie.
 *
 * Returns the GET's response when the link is refused at the page (expired,
 * unknown) — that IS the browser's outcome — and the POST's otherwise.
 */
export async function redeemLink(
  app: { fetch(request: Request): Response | Promise<Response> },
  base: string,
  token: string,
  path: '/auth/callback' | '/auth/verify' = '/auth/callback',
): Promise<Response> {
  const page = await app.fetch(new Request(`${base}${path}?token=${encodeURIComponent(token)}`))
  if (page.status !== 200) return page
  const html = await page.text()
  const nonce = /name="nonce" value="([^"]*)"/.exec(html)?.[1] ?? ''
  const cookie = (page.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
  const form = new FormData()
  form.append('token', token)
  form.append('nonce', nonce)
  return app.fetch(new Request(`${base}${path}`, { method: 'POST', body: form, headers: { cookie } }))
}
