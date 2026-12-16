/**
 * The OAuth consent screen: "App X wants to use your Daybound account".
 *
 * Everything shown came from someone else — the app's name from its own
 * registration, the redirect from its request — so every value is escaped,
 * and the page names the redirect's host as well as the app's name: a name is
 * whatever the registrant typed, the host is where the code really goes.
 */

import { errorPage, escapeHtml, shellFoot, shellHead } from './booking.js'
import { csrfField } from './dashboard.js'

export interface ConsentPageData {
  brandName: string
  csrf: string
  userEmail: string
  clientName: string
  redirectHost: string
  /** Whether the app asked for write. Without it, read is the only choice. */
  wantsWrite: boolean
  /** Hidden fields that carry the request through the POST. */
  params: Record<string, string>
}

export function consentPage(d: ConsentPageData): string {
  const hidden = Object.entries(d.params)
    .map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}">`)
    .join('\n    ')
  const access = d.wantsWrite
    ? `<fieldset style="border:0;padding:0;margin:1rem 0 0">
      <legend style="font-size:.875rem;font-weight:600;padding:0">Access</legend>
      <label class="pu-check" for="access-write"><input id="access-write" type="radio" name="access" value="write" checked>
        <span><strong>Read and change</strong> &mdash; see your bookings and settings, book, move and cancel meetings, and change meeting types, working hours, your booking page look and profile</span></label>
      <label class="pu-check" for="access-read"><input id="access-read" type="radio" name="access" value="read">
        <span><strong>Read only</strong> &mdash; see your bookings, meeting types, working hours, booking page look and profile</span></label>
    </fieldset>`
    : `<input type="hidden" name="access" value="read">
    <p><strong>Read only</strong> &mdash; see your bookings, meeting types, working hours, booking page look and profile.</p>`
  return (
    shellHead({ title: `Connect ${d.clientName} · ${d.brandName}`, brandName: d.brandName }) +
    `<section class="pu-card" style="max-width:32rem;margin:3rem auto">
  <h1>Connect ${escapeHtml(d.clientName)} to ${escapeHtml(d.brandName)}?</h1>
  <p class="pu-muted">Signed in as ${escapeHtml(d.userEmail)}. After you choose, you go back to
    <strong>${escapeHtml(d.redirectHost)}</strong>.</p>
  <form method="post" action="/oauth/authorize">
    ${csrfField(d.csrf)}
    ${hidden}
    ${access}
    <p class="pu-muted" style="font-size:.8125rem">It can never delete your account, your teams or your API keys.
      You can disconnect it any time under <a href="/dashboard/api-keys">API keys</a>. Only connect apps you trust.</p>
    <div class="pu-form-row" style="justify-content:flex-start;gap:.75rem;margin-top:1.25rem">
      <button class="pu-btn" type="submit" name="decision" value="approve">Connect</button>
      <button class="pu-btn pu-btn-ghost" type="submit" name="decision" value="deny">Cancel</button>
    </div>
  </form>
</section>` +
    shellFoot()
  )
}

/** A request that cannot be sent back to the app: shown here, never redirected. */
export function oauthErrorPage(brandName: string, message: string): string {
  return shellHead({ title: `Cannot connect · ${brandName}`, brandName }) + errorPage('Cannot connect this app', message) + shellFoot()
}
