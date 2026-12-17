/**
 * Billing pages (pt9): choose a plan, the billing section of Settings, the
 * "please update your card" banner, and the calm "not taking bookings" page.
 */

import {
  formatDay,
  periodLabel,
  statusLabel,
  TRIAL_DAYS,
  type BillingPeriod,
  type BillingRecord,
  type BillingStanding,
} from '../../core/domain/billing.js'
import { escapeHtml, errorPage, shellFoot, shellHead } from './booking.js'
import { csrfField, dashboardShell, type DashboardChrome } from './dashboard.js'
import { prices } from './homepage/pricing.js'

export interface ChoosePlanData extends DashboardChrome {
  preferred: BillingPeriod
  /** The number of people the form starts with: the account plus the people in the teams it manages. */
  people: number
  /** False for an account that already had a subscription: the free trial is once per account. */
  trial: boolean
  /** The account's last subscription, when Stripe cancelled it. */
  ended?: boolean
  error?: string
}

function planCard(d: ChoosePlanData, period: BillingPeriod): string {
  const monthly = period === 'monthly'
  const price = monthly
    ? `<strong>€${prices.monthly}</strong> per person a month`
    : `<strong>€${prices.yearly}</strong> per person a year <span class="pu-muted">(€${prices.yearlyPerMonth} a month)</span>`
  const checked = d.preferred === period ? ' data-preferred' : ''
  return `<section class="pu-card"${checked} aria-labelledby="plan-${period}">
    <h2 id="plan-${period}">${monthly ? 'Monthly' : 'Yearly'}</h2>
    <p>${price}, VAT included.</p>
    <form method="post" action="/dashboard/billing/checkout">
      ${csrfField(d.csrf)}
      <input type="hidden" name="period" value="${period}">
      <label for="people-${period}">People</label>
      <input id="people-${period}" name="people" type="number" min="1" max="999" step="1" value="${d.people}" inputmode="numeric" style="max-width:7rem">
      <p class="pu-muted" style="font-size:.8125rem">You can change the number on the next page too.</p>
      <button class="pu-btn" type="submit">${d.trial ? `Start ${TRIAL_DAYS}-day free trial` : 'Continue to payment'}</button>
    </form>
  </section>`
}

export function choosePlanPage(d: ChoosePlanData): string {
  const intro = d.ended
    ? '<p>Your plan has ended, so your booking pages are not taking bookings. Choose a plan to start again.</p>'
    : d.trial
      ? `<p>Try everything free for ${TRIAL_DAYS} days. We ask for a card now and charge it automatically when the trial ends; we email you 3 days before. Cancel any time before then and you pay nothing.</p>`
      : '<p>Choose a plan to keep using Daybound.</p>'
  return (
    dashboardShell.top(d, 'Choose a plan', null) +
    `<h1>Choose a plan</h1>
${intro}
${d.error ? `<div role="alert" class="pu-callout" style="margin:0 0 1.25rem"><p style="margin:0">${escapeHtml(d.error)}</p></div>` : ''}
<div class="db-plans" style="display:grid;gap:1.25rem;grid-template-columns:repeat(auto-fit,minmax(16rem,1fr))">
  ${planCard(d, 'monthly')}
  ${planCard(d, 'yearly')}
</div>
<p class="pu-muted" style="font-size:.8125rem;margin-top:1.25rem">One price per person: you, plus everyone in the teams you manage. Payments, invoices and VAT are handled by Stripe.
  Joining a team? Ask its admin to invite you — people in a paying team need no plan of their own.</p>
<form method="post" action="/logout" style="margin-top:1rem">${csrfField(d.csrf)}<button class="pu-btn-plain" type="submit">Sign out</button></form>` +
    dashboardShell.bottom(d.brandName)
  )
}

export interface BillingSettingsData extends DashboardChrome {
  standing: BillingStanding
  /** The account's own record, also when it is no longer working. */
  record: BillingRecord | null
  notice?: string
}

function row(label: string, value: string): string {
  return `<tr><th scope="row" style="text-align:left;padding-right:1.5rem">${label}</th><td>${value}</td></tr>`
}

function portalButton(csrf: string, label: string, flow?: 'card'): string {
  return `<form method="post" action="/dashboard/billing/portal" style="margin-top:1rem">
    ${csrfField(csrf)}
    ${flow ? `<input type="hidden" name="flow" value="${flow}">` : ''}
    <button class="pu-btn" type="submit">${label}</button>
  </form>`
}

export function billingSettingsPage(d: BillingSettingsData): string {
  const s = d.standing
  let body: string
  if (s.kind === 'exempt') {
    body = '<p>Your account is free forever — no plan or payment needed.</p>'
  } else if (s.kind === 'covered') {
    const who = s.by.name.trim() || s.by.email
    body = `<p>You are covered by ${escapeHtml(who)}&rsquo;s plan through the team <strong>${escapeHtml(s.by.teamName)}</strong>. Nothing to pay.</p>`
  } else if (s.kind === 'paying') {
    const r = s.record
    const people = r.seats === 1 ? '1 person' : `${r.seats} people`
    body = `<table class="db-billing">
      ${row('Plan', periodLabel(r.period))}
      ${row('People', people)}
      ${row('Status', escapeHtml(statusLabel(r.status, r.cancelAtPeriodEnd)))}
      ${r.status === 'trialing' && r.trialEnd ? row('Trial ends', escapeHtml(formatDay(r.trialEnd, d.user.tz))) : ''}
      ${r.cancelAtPeriodEnd && r.currentPeriodEnd ? row('Ends on', escapeHtml(formatDay(r.currentPeriodEnd, d.user.tz))) : ''}
    </table>
    <p class="pu-muted" style="font-size:.8125rem">People = you plus everyone in the teams you manage. The number follows your teams automatically.</p>
    ${portalButton(d.csrf, 'Manage billing')}
    <p class="pu-muted" style="font-size:.8125rem">Change your card, see invoices or cancel, on Stripe.</p>`
  } else {
    const ended = d.record && d.record.status !== 'none'
    body = `<p>${ended ? `Status: ${escapeHtml(statusLabel(d.record!.status))}. ` : ''}You have no plan yet.</p>
    <p><a class="pu-btn" href="/dashboard/billing/plan">Choose a plan</a></p>
    ${d.record?.customerId ? portalButton(d.csrf, 'See past invoices') : ''}`
  }
  return (
    dashboardShell.top(d, 'Billing', 'settings') +
    `<p><a href="/dashboard/settings">&larr; Settings</a></p>
<h1>Billing</h1>
${d.notice ? `<p class="pu-notice" role="status">${escapeHtml(d.notice)}</p>` : ''}
<section class="pu-card" aria-label="Your plan">
  ${body}
</section>` +
    dashboardShell.bottom(d.brandName)
  )
}

/** Shown on every dashboard page while Stripe retries a failed payment. */
export function pastDueBanner(csrf: string): string {
  return `<div role="alert" class="pu-callout pu-callout-warn" style="margin:0 0 1.25rem" data-billing-banner>
  <p style="margin:0"><strong>Your last payment did not go through.</strong> Please update your card &mdash; everything keeps working while we try again.</p>
  <form method="post" action="/dashboard/billing/portal" style="margin:.5rem 0 0">
    ${csrfField(csrf)}
    <input type="hidden" name="flow" value="card">
    <button class="pu-btn" type="submit">Update your card</button>
  </form>
</div>`
}

/** The tab added to Settings when billing is on. */
export const BILLING_TAB = '<a href="/dashboard/settings/billing" data-billing-tab>Billing</a>'

/** A public booking page whose owner has no working plan. Calm, no blame, no price. */
export function bookingsClosedPage(brandName: string, hostName: string): string {
  const who = hostName.trim() || 'This host'
  return (
    shellHead({ title: 'Not taking bookings right now', brandName }) +
    errorPage('Not taking bookings right now', `${who} is not taking bookings through this page at the moment. Please get in touch with them directly.`) +
    shellFoot()
  )
}
