import { createExecutionContext, env } from 'cloudflare:test'
import { beforeAll, describe, expect, it } from 'vitest'

/**
 * Daybound security fix: the public confirm form used to accept a `hold`
 * field and pass it to the coordinator, which (a) ignored that hold in the
 * busy check and (b) deleted it after booking. Poll holds are named
 * `poll:<pollId>` and the poll id is in every invitee's link, so anyone with
 * a poll link could book a held time and wipe the whole poll's hold.
 * Nothing in the public flow creates a hold, so the field is now ignored.
 */
describe('the public confirm form cannot use or release a hold', () => {
  const DAY = 24 * 60 * 60 * 1000
  const tomorrow = Math.floor(Date.now() / DAY) * DAY + DAY
  const bookAt = tomorrow + 10 * 60 * 60 * 1000 // 10:00 UTC tomorrow
  const heldAt = tomorrow + 14 * 60 * 60 * 1000 // 14:00 UTC tomorrow, held by a poll

  beforeAll(async () => {
    const now = Date.now()
    await env.DB.batch([
      env.DB.prepare('INSERT INTO users (id,email,name,tz,slug,created_at) VALUES (?,?,?,?,?,?)').bind(
        'u_hold_host', 'hold-host@example.com', 'Hold Host', 'UTC', 'hold-host', now,
      ),
      env.DB.prepare(
        'INSERT INTO schedules (id,user_id,name,is_default,timezone,weekly_json,overrides_json,updated_at) VALUES (?,?,?,?,?,?,?,?)',
      ).bind('sch_hold', 'u_hold_host', 'All day', 1, 'UTC', JSON.stringify(Array(7).fill([{ startMinute: 0, endMinute: 24 * 60 }])), '[]', now),
      env.DB.prepare(
        `INSERT INTO event_types
         (id,owner_user_id,owner_team_id,scheduling_type,slug,title,description,duration_minutes,
          slot_interval_minutes,buffer_before_minutes,buffer_after_minutes,min_notice_minutes,
          max_horizon_days,max_per_day,location_type,location_value,questions_json,active,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).bind('et_hold', 'u_hold_host', null, 'personal', 'hold-intro', 'Hold intro', '', 30, null, 0, 0, 0, 60, null, 'phone', null, '[]', 1, now),
      env.DB.prepare(
        'INSERT INTO slot_holds (host_user_id,bucket_start,hold_id,event_type_id,expires_at,created_at) VALUES (?,?,?,?,?,?)',
      ).bind('u_hold_host', heldAt, 'poll:victim', 'et_hold', now + 7 * DAY, now),
    ])
  })

  it('books normally and leaves the poll hold in place', async () => {
    const { default: worker } = await import('../../src/index.js')
    const form = new URLSearchParams({
      start: String(bookAt),
      tz: 'UTC',
      name: 'Guest',
      email: 'guest@example.com',
      hold: 'poll:victim',
    })
    const res = await worker.fetch(
      new Request(`https://punctual.test/hold-host/hold-intro/confirm?start=${bookAt}&tz=UTC`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '203.0.113.77' },
        body: form,
      }),
      env,
      createExecutionContext(),
    )
    expect(res.status).toBeLessThan(400)
    const booked = await env.DB.prepare('SELECT COUNT(*) AS n FROM bookings WHERE event_type_id = ?').bind('et_hold').first<{ n: number }>()
    expect(booked?.n).toBe(1)
    const hold = await env.DB.prepare('SELECT COUNT(*) AS n FROM slot_holds WHERE hold_id = ?').bind('poll:victim').first<{ n: number }>()
    expect(hold?.n).toBe(1)
  })
})
