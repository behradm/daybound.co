/**
 * The launcher panel's first view (Daybound pt2, embeds): what a visitor
 * sees after clicking the round button in the corner of a host's website,
 * before any calendar — the host's look, photo, meeting title and welcome
 * text, and one button to the times.
 *
 * Deliberately built from the booking page's own pieces (`shellHead` with
 * the look, `eventHeader`, `hostsRow`), so whatever the booking page's look
 * shows — colours, background image or video, welcome text — shows here too
 * without a second copy to keep in step.
 */

import { escapeHtml } from './booking.js'

/** The call to action under the header. `timesHref` is the calendar URL, already carrying the embed options. */
export function embedTeaser(timesHref: string): string {
  return `<section class="pu-card pu-teaser" aria-label="Book a meeting" style="text-align:center">
  <p class="pu-muted" style="margin:0 0 1rem">Pick a time that suits you &mdash; it takes under a minute.</p>
  <a class="pu-btn" href="${escapeHtml(timesHref)}" style="display:inline-block;min-width:60%">See available times</a>
</section>`
}
