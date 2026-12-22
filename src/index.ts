/**
 * The Worker entry point — the OSS deployment.
 *
 * This file is the ONLY place bindings are read. Everything below it receives
 * ports (ADR-0003), which is what lets `cloud/` reuse the identical engine with
 * tenant-scoped repositories and its own credentials.
 *
 * A self-hoster's whole setup is: create a D1 and a KV, put two secrets in,
 * `npm run migrate`, `wrangler deploy`.
 */

import { createEngine } from './engine.js'
import { createD1Repositories } from './adapters/d1/repositories.js'
import { createWebCrypto } from './adapters/crypto/webcrypto.js'
import { createKvCache } from './adapters/cache/kv.js'
import { createKvBlobCache } from './adapters/cache/kv-blob.js'
import { createR2BlobStorage } from './adapters/storage/r2-blob.js'
import { createBrevoSender, createCloudflareSender, createConsoleSender, createResendSender } from './adapters/email/index.js'
import { selectEmailDelivery } from './adapters/email/select.js'
import { localInboxAllowed } from './adapters/email/local-inbox.js'
import { createAnalyticsEngineInsights } from './adapters/insights/analytics-engine.js'
import { createZoneAnalytics } from './adapters/insights/zone-analytics.js'
import { createEnvOAuthCredentials } from './adapters/oauth.js'
import { createCalendarProviders } from './adapters/providers.js'
import { createCoordinator } from './adapters/coordinator.js'
import { createQueueAdapter } from './adapters/queue/index.js'
import { createRateLimiterAdapter } from './adapters/rate-limiter.js'
import { handleOne, handleQueueBatch } from './adapters/queue/consumer.js'
import { runScheduledTasks } from './adapters/scheduled.js'
import { parseSignupPolicy } from './core/domain/auth-flows.js'
import type { EnginePorts, RequestScope } from './ports.js'
import { legalDetailsFromEnv } from './http/pages/legal.js'
import { billingFromEnv } from './adapters/billing-env.js'

export { HostCalendar } from './do/host-calendar.js'
export { RateLimiter } from './do/rate-limiter.js'

export interface Env {
  DB: D1Database
  CACHE: KVNamespace
  /** Host avatars and team logos — see `ports.ts`'s `BlobStorage` doc comment. */
  AVATARS: R2Bucket
  HOST_CALENDAR: DurableObjectNamespace
  RATE_LIMITER: DurableObjectNamespace
  TASKS?: Queue
  BASE_URL: string
  BRAND_NAME?: string
  LEGAL_OPERATOR?: string
  LEGAL_ADDRESS?: string
  LEGAL_REPRESENTATIVE?: string
  LEGAL_REGISTER?: string
  LEGAL_VAT_ID?: string
  LEGAL_PHONE?: string
  LEGAL_SUPERVISORY_AUTHORITY?: string
  LEGAL_GOVERNING_LAW?: string
  DEMO_BOOKING_PATH?: string
  /** GA4 measurement id for the marketing/docs pages only — see EngineConfig.analyticsId in ports.ts. */
  GA_MEASUREMENT_ID?: string
  /** Signup policy: unset/"open", "closed", or a comma list of emails/@domains — see `SignupPolicy` in ports.ts. Set as a secret/var per deployment; never a public-repo default, which would lock a fresh self-hoster out of their own instance. */
  SIGNUPS?: string
  /** The operator's address. When set, only the account created for it becomes admin — see `EngineConfig.adminEmail`. */
  ADMIN_EMAIL?: string
  FROM_EMAIL?: string
  FROM_NAME?: string
  SUPPORT_EMAIL?: string
  TELEMETRY_ENABLED?: string
  /** Daybound: '1' only in .dev.vars — shows logged emails at /dev/inbox (src/adapters/email/local-inbox.ts). */
  LOCAL_INBOX?: string
  ENCRYPTION_KEY_V1?: string
  ENCRYPTION_KEY_V2?: string
  SIGNING_KEY?: string
  /** The certificate that seals signed contracts, and its password (scripts/make-seal-cert.sh). */
  SIGNING_SEAL_P12?: string
  SIGNING_SEAL_PASSWORD?: string
  /** Cloudflare Email Service. Bound by `[[send_email]]` in wrangler.toml — no key, no secret. */
  EMAIL?: SendEmail
  /** Name the sender instead of inferring it: cloudflare | resend | brevo | console (adapters/email/select.ts). */
  EMAIL_PROVIDER?: string
  /** Workers Analytics Engine, for page and confirm views on the Insights page (`[[analytics_engine_datasets]]`). */
  INSIGHTS?: AnalyticsEngineDataset
  /** The dataset name the binding writes to; the SQL API reads it by name. Defaults to punctual_insights. */
  INSIGHTS_DATASET?: string
  /** Optional: an API token with Account Analytics Read, so the Insights page can read views back. */
  INSIGHTS_API_TOKEN?: string
  /** Needed with INSIGHTS_API_TOKEN: the Cloudflare account that owns the dataset. */
  CLOUDFLARE_ACCOUNT_ID?: string
  /** Optional: the zone BASE_URL lives in, so the Admin page can show the edge's view of traffic. */
  CLOUDFLARE_ZONE_ID?: string
  /** Optional: a token with Zone Analytics Read for that zone; INSIGHTS_API_TOKEN is used when this is unset. */
  ZONE_ANALYTICS_TOKEN?: string
  RESEND_API_KEY?: string
  BREVO_API_KEY?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  MICROSOFT_CLIENT_ID?: string
  MICROSOFT_CLIENT_SECRET?: string
  /** Stripe payments (pt9) — see buildBillingPort in adapters/billing-env.ts and the /docs/self-hosting table. */
  BILLING_ENABLED?: string
  BILLING_EXEMPT_EMAILS?: string
  STRIPE_SECRET_KEY?: string
  STRIPE_WEBHOOK_SECRET?: string
  STRIPE_PRICE_MONTHLY?: string
  STRIPE_PRICE_YEARLY?: string
  STRIPE_PORTAL_CONFIGURATION?: string
  STRIPE_PUBLISHABLE_KEY?: string
}

export function buildPorts(env: Env): EnginePorts {
  const baseUrl = env.BASE_URL ?? 'http://localhost:8787'
  // Fail fast on the template's placeholder rather than quietly building
  // every magic-link, OAuth callback and manage URL against it — a deploy
  // whose links all dead-end is far harder to diagnose than this error.
  // The first deploy is when the real URL becomes known, so the guide's
  // flow is: deploy, copy the URL wrangler printed, set BASE_URL, deploy
  // again.
  if (baseUrl.includes('YOUR-SUBDOMAIN')) {
    throw new Error(
      'BASE_URL in wrangler.toml is still the template placeholder. Set it to the URL ' +
        '`wrangler deploy` printed (or your custom domain) and deploy again — every link in ' +
        'emails, OAuth callbacks and manage pages is built from it.',
    )
  }

  // Key material. A missing key is a hard failure rather than a silent
  // fallback: silently encrypting refresh tokens with a default key would be
  // worse than refusing to start. So is the PUBLIC dev key from
  // .dev.vars.example anywhere but a local address — `npm run dev` copies
  // that file, and a deploy that inherited it would encrypt every refresh
  // token and sign every manage link with a key anyone can read on GitHub.
  // (Length is checked in `createWebCrypto`.)
  assertNoPublicDevKeys(env, baseUrl)
  const keys: Record<number, string> = {}
  if (env.ENCRYPTION_KEY_V1) keys[1] = env.ENCRYPTION_KEY_V1
  if (env.ENCRYPTION_KEY_V2) keys[2] = env.ENCRYPTION_KEY_V2
  const currentVersion = env.ENCRYPTION_KEY_V2 ? 2 : 1

  const crypto_ = createWebCrypto({
    keys,
    currentVersion,
    signingKey: env.SIGNING_KEY ?? '',
  })

  const oauth = createEnvOAuthCredentials(env, baseUrl)
  const cache = createKvCache(env.CACHE)
  const blobCache = createKvBlobCache(env.CACHE)
  const blobStorage = createR2BlobStorage(env.AVATARS)
  const clock = { now: () => Date.now() }

  const repositories = (scope: RequestScope) => createD1Repositories(env.DB, scope)

  const calendars = createCalendarProviders({
    oauth,
    crypto: crypto_,
    clock,
    // Persist rotated tokens immediately: Microsoft rotates the refresh token
    // on every refresh, so failing to store it strands the connection.
    onTokensRefreshed: async (connectionId: string, tokens) => {
      const repos = createD1Repositories(env.DB, { consistency: 'bookmark' })
      const conn = await repos.connections.byId(connectionId)
      if (!conn) return
      const { ciphertext, keyVersion } = await crypto_.encrypt(
        JSON.stringify(tokens),
        `${conn.userId}|${conn.provider}|${conn.id}`,
      )
      await repos.connections.updateTokens(connectionId, ciphertext, keyVersion)
    },
  })

  // A self-hoster with no email provider still gets a working product; the
  // emails land in `wrangler tail` rather than nowhere.
  // Whichever provider is configured. Neither is required: with no key the
  // sender logs, so a self-hoster has a working product on day one and can
  // add deliverability later (ADR-0003 — the port exists so this is a choice,
  // not a gate).
  const emailFrom = env.FROM_EMAIL ?? 'hello@example.com'
  const emailFromName = env.FROM_NAME ?? 'Daybound'
  // Resolved ONCE, next to the sender it describes, so the two cannot drift:
  // a mode that claimed 'brevo' while the console sender was actually wired
  // would be worse than no signal at all.
  // Inferred from what is configured, or named by EMAIL_PROVIDER — and then
  // a missing key or binding is a reported problem, not a quiet fallback
  // (adapters/email/select.ts).
  const { delivery: emailDelivery, problem: emailProblem } = selectEmailDelivery(env)
  const localInbox = localInboxAllowed({ optIn: env.LOCAL_INBOX, emailDelivery, baseUrl })
  const email =
    emailDelivery === 'cloudflare'
      ? createCloudflareSender({ binding: env.EMAIL!, from: emailFrom, fromName: emailFromName })
      : emailDelivery === 'resend'
        ? createResendSender({ apiKey: env.RESEND_API_KEY!, from: emailFrom, fromName: emailFromName })
        : emailDelivery === 'brevo'
          ? createBrevoSender({ apiKey: env.BREVO_API_KEY!, from: emailFrom, fromName: emailFromName })
          : createConsoleSender({ keepForLocalInbox: localInbox })

  if (emailProblem) console.warn(`[punctual] ${emailProblem}. See /health and docs/self-hosting.md.`)
  if (emailDelivery === 'console') {
    // Loud, once, at boot. On its own this catches nothing (nobody tails a
    // healthy Worker), which is why /health and the dashboard carry the same
    // signal — but it costs nothing and it is the first place someone
    // debugging "where did my confirmation go" will look.
    console.warn(
      '[punctual] No email provider is configured (no [[send_email]] binding, RESEND_API_KEY or BREVO_API_KEY). Emails are being LOGGED, NOT SENT — ' +
        'guests will receive no booking confirmations. See /health and docs/self-hosting.md.',
    )
  }

  // Queues is not on the free tier, and docs/self-hosting.md promises inline
  // delivery without it. The handler was never passed, so an unbound TASKS
  // meant bookings committed and nothing else EVER happened — no email, no
  // calendar sync. Late-bound because handleOne needs the finished ports.
  let portsRef: EnginePorts
  const queue = createQueueAdapter(env.TASKS, async (message) => {
    await handleOne(message, portsRef)
  })
  const rateLimiter = createRateLimiterAdapter(env.RATE_LIMITER)

  const ports: EnginePorts = {
    repositories,
    calendars,
    oauth,
    email,
    crypto: crypto_,
    cache,
    blobCache,
    blobStorage,
    ...(env.SIGNING_SEAL_P12 && env.SIGNING_SEAL_PASSWORD ? { seal: { p12: env.SIGNING_SEAL_P12, password: env.SIGNING_SEAL_PASSWORD } } : {}),
    clock,
    queue,
    rateLimiter,
    zoneAnalytics: createZoneAnalytics({
      ...(env.CLOUDFLARE_ZONE_ID ? { zoneId: env.CLOUDFLARE_ZONE_ID } : {}),
      ...((env.ZONE_ANALYTICS_TOKEN ?? env.INSIGHTS_API_TOKEN) ? { apiToken: env.ZONE_ANALYTICS_TOKEN ?? env.INSIGHTS_API_TOKEN } : {}),
      host: new URL(baseUrl).host,
      cache,
    }),
    insights: createAnalyticsEngineInsights({
      ...(env.INSIGHTS ? { dataset: env.INSIGHTS } : {}),
      datasetName: env.INSIGHTS_DATASET ?? 'punctual_insights',
      ...(env.CLOUDFLARE_ACCOUNT_ID ? { accountId: env.CLOUDFLARE_ACCOUNT_ID } : {}),
      ...(env.INSIGHTS_API_TOKEN ? { apiToken: env.INSIGHTS_API_TOKEN } : {}),
    }),
    ...billingFromEnv(env, env.DB),
    config: {
      baseUrl,
      brandName: env.BRAND_NAME ?? 'Daybound',
      ...(env.LEGAL_OPERATOR ? { legalOperator: env.LEGAL_OPERATOR } : {}),
      legalDetails: legalDetailsFromEnv(env as unknown as Record<string, unknown>),
      ...(env.DEMO_BOOKING_PATH ? { demoBookingPath: env.DEMO_BOOKING_PATH } : {}),
      ...(env.GA_MEASUREMENT_ID ? { analyticsId: env.GA_MEASUREMENT_ID } : {}),
      ...(env.SIGNUPS ? { signupPolicy: parseSignupPolicy(env.SIGNUPS) } : {}),
      ...(env.ADMIN_EMAIL?.trim() ? { adminEmail: env.ADMIN_EMAIL.trim().toLowerCase() } : {}),
      supportEmail: env.SUPPORT_EMAIL ?? 'hello@example.com',
      fromEmail: env.FROM_EMAIL ?? 'hello@example.com',
      fromName: env.FROM_NAME ?? 'Daybound',
      emailDelivery,
      ...(emailProblem ? { emailProblem } : {}),
      telemetryEnabled: env.TELEMETRY_ENABLED === '1',
      localInbox,
    },
    // Constructed last: it needs the other ports.
    coordinator: undefined as never,
  }

  portsRef = ports
  ports.coordinator = createCoordinator({
    ports,
    hostCalendarNamespace: env.HOST_CALENDAR,
    repositories: () => createD1Repositories(env.DB, { consistency: 'bookmark' }),
  })

  return ports
}

/**
 * The two key values `.dev.vars.example` ships. They are public — anyone can
 * read them in the repository — so they are acceptable only where the data is
 * throwaway: an instance whose BASE_URL is the developer's own machine.
 */
export const PUBLIC_DEV_KEYS: Readonly<Record<'ENCRYPTION_KEY_V1' | 'SIGNING_KEY', string>> = {
  ENCRYPTION_KEY_V1: 'ZGV2LW9ubHktZW5jcnlwdGlvbi1rZXktMzItYnl0ZXM=',
  SIGNING_KEY: 'ZGV2LW9ubHktc2lnbmluZy1rZXktLTMyLWJ5dGVzISE=',
}

/** `http://localhost` / `http://127.0.0.1`, any port — never anything reachable by others. */
export function isLocalBaseUrl(baseUrl: string): boolean {
  try {
    const url = new URL(baseUrl)
    return url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
  } catch {
    return false
  }
}

function assertNoPublicDevKeys(env: Env, baseUrl: string): void {
  if (isLocalBaseUrl(baseUrl)) return
  for (const name of ['ENCRYPTION_KEY_V1', 'SIGNING_KEY'] as const) {
    if ((env[name] ?? '').trim() === PUBLIC_DEV_KEYS[name]) {
      throw new Error(
        `${name} is the public development key from .dev.vars.example, and BASE_URL (${baseUrl}) is not ` +
          'a local address. Set a real secret: openssl rand -base64 32 | npx wrangler secret put ' +
          `${name} — see docs/self-hosting.md §3.`,
      )
    }
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const engine = createEngine(buildPorts(env))
    return engine.fetch(request, env, ctx)
  },

  async queue(batch: MessageBatch, env: Env): Promise<void> {
    // A misconfigured deployment (no key material) must surface as a named
    // error and retried messages, not an unhandled rejection with no context.
    let ports: EnginePorts
    try {
      ports = buildPorts(env)
    } catch (err) {
      console.error('[punctual] cannot process queue: engine misconfigured', err)
      for (const m of batch.messages) m.retry()
      return
    }
    await handleQueueBatch(batch, ports)
  },

  /**
   * Every 5 minutes: expire holds, send due reminders, prune old locks.
   *
   * A 5-minute tick is deliberate — reminders are "24h before" and "1h
   * before", and finer granularity would cost Cron invocations to deliver an
   * email nobody notices arriving 4 minutes early.
   */
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    try {
      // The catch below only covers synchronous buildPorts; the task's own
      // rejection has to be caught on the promise handed to waitUntil.
      ctx.waitUntil(
        runScheduledTasks(buildPorts(env), event.scheduledTime).catch((err) =>
          console.error('[punctual] scheduled tasks failed', err),
        ),
      )
    } catch (err) {
      console.error('[punctual] cannot run scheduled tasks: engine misconfigured', err)
    }
  },
}

