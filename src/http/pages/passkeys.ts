/**
 * The passkey pieces of the sign-in page and of Settings → Account (pt8).
 * Its own file so those pages each gain one call; the routes are in
 * http/passkey-routes.ts, the browser half in assets/daybound/passkeys.js.
 *
 * Everything that needs WebAuthn starts `hidden`: the script shows it only in
 * a browser that can use passkeys, so nobody gets a button that cannot work.
 */

import type { Passkey } from '../../ports.js'
import { formatInZone } from '../../core/time/zone.js'
import { MAX_PASSKEYS_PER_USER, PASSKEY_FRESH_SESSION_MS, PASSKEY_NAME_MAX } from '../../core/domain/passkeys.js'
import { escapeHtml } from './booking.js'

/** `errors[...]` key the passkey card shows its message under (same as passkey-routes.ts). */
const PASSKEY_ERROR_KEY = 'passkey'

/** SimpleWebAuthn's browser bundle, copied from the npm package (test/core/passkeys.test.ts keeps it identical), then ours. */
export const PASSKEY_SCRIPTS =
  '<script src="/daybound/vendor/simplewebauthn-browser.umd.min.js" defer></script>\n' +
  '<script src="/daybound/passkeys.js" defer></script>'

export interface PasskeyPanelData {
  list: Passkey[]
  /** The session is recent enough to add or remove a passkey (core/domain/passkeys.ts). */
  fresh: boolean
  /** Pre-filled name for a new passkey, from this browser ("Chrome on macOS"). */
  defaultName: string
}

/** "Sign in with passkey" under the email form. Errors from a passkey attempt show here, not under the email field. */
export function passkeySignInSection(error?: string): string {
  return `<form method="post" action="/auth/passkey" data-passkey-signin${error ? '' : ' hidden'}
        style="margin-top:1.5rem;border-top:1px solid var(--pu-line);padding-top:1.25rem">
    <input type="hidden" name="response" value="">
    <button class="pu-btn pu-btn-ghost" type="button" data-passkey-start style="display:block;width:100%">Sign in with passkey</button>
    <p class="pu-muted" style="font-size:.8125rem;margin-top:.5rem">Face ID, fingerprint or your device PIN. Add a passkey in Settings after you sign in with your email link.</p>
    <p class="pu-err" role="alert" data-passkey-error${error ? '' : ' hidden'}>${error ? escapeHtml(error) : ''}</p>
  </form>
  ${PASSKEY_SCRIPTS}`
}

/** The Passkeys card in Settings → Account. */
export function passkeysSection(d: {
  csrf: string
  tz: string
  panel: PasskeyPanelData
  errors: Record<string, string>
}): string {
  const err = d.errors[PASSKEY_ERROR_KEY]
  const csrf = `<input type="hidden" name="csrf" value="${escapeHtml(d.csrf)}">`
  const date = (ms: number) => escapeHtml(formatInZone(ms, d.tz, { dateStyle: 'medium' }, 'en-GB'))
  const minutes = PASSKEY_FRESH_SESSION_MS / 60_000

  const rows = d.panel.list
    .map((p, i) => {
      const meta = [`Added ${date(p.createdAt)}`, p.lastUsedAt ? `last used ${date(p.lastUsedAt)}` : 'not used yet']
      if (p.backedUp) meta.push('synced')
      const nameId = `passkey-name-${i}`
      return `<li class="db-passkey">
      <div><strong>${escapeHtml(p.name)}</strong><br><span class="pu-muted">${meta.join(' &middot; ')}</span></div>
      <form method="post" action="/dashboard/settings/passkeys/${encodeURIComponent(p.id)}/rename" class="db-passkey-rename">
        ${csrf}
        <label for="${nameId}" class="pu-sr">Name for ${escapeHtml(p.name)}</label>
        <input id="${nameId}" name="name" value="${escapeHtml(p.name)}" maxlength="${PASSKEY_NAME_MAX}" autocomplete="off" required>
        <button class="pu-btn pu-btn-ghost" type="submit">Rename</button>
      </form>${
        d.panel.fresh
          ? `
      <form method="post" action="/dashboard/settings/passkeys/${encodeURIComponent(p.id)}/delete">
        ${csrf}
        <button class="pu-btn pu-btn-ghost" type="submit" aria-label="Remove ${escapeHtml(p.name)}">Remove</button>
      </form>`
          : ''
      }
    </li>`
    })
    .join('\n    ')

  const full = d.panel.list.length >= MAX_PASSKEYS_PER_USER
  const add = !d.panel.fresh
    ? `<p class="pu-muted" data-passkey-stale>To add or remove a passkey, sign in again first: it needs a sign-in from the last ${minutes} minutes. <a href="/login?again=account">Sign in again</a> with your email link or a passkey and you come straight back here.</p>`
    : full
      ? `<p class="pu-muted">You have ${MAX_PASSKEYS_PER_USER} passkeys, the most an account can have. Remove one to add another.</p>`
      : `<form method="post" action="/dashboard/settings/passkeys" data-passkey-register hidden style="margin-top:1rem">
      ${csrf}
      <input type="hidden" name="response" value="">
      <label for="passkey-name">Name</label>
      <input id="passkey-name" name="name" value="${escapeHtml(d.panel.defaultName)}" maxlength="${PASSKEY_NAME_MAX}" autocomplete="off">
      <div style="margin-top:.75rem"><button class="pu-btn" type="submit">Add a passkey</button></div>
      <p class="pu-err" role="alert" data-passkey-error hidden></p>
    </form>
    <p class="pu-muted" data-passkey-unsupported>Adding a passkey needs a browser that supports passkeys, with JavaScript on.</p>`

  return `<section class="pu-card" aria-label="Passkeys" style="margin-top:1.25rem" id="passkeys">
    <h2>Passkeys</h2>
    <p class="pu-muted">Sign in with Face ID, a fingerprint or your device PIN instead of waiting for an email. Your email link keeps working too.</p>
    ${err ? `<p class="pu-err" role="alert">${escapeHtml(err)}</p>` : ''}
    ${rows ? `<ul class="db-passkeys">\n    ${rows}\n    </ul>` : '<p>No passkeys yet.</p>'}
    ${add}
    ${d.panel.fresh && !full ? PASSKEY_SCRIPTS : ''}
  </section>`
}
