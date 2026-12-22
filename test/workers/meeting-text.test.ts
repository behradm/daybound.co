import { env } from 'cloudflare:test'
import { expect, it } from 'vitest'
import { createD1Repositories } from '../../src/adapters/d1/repositories.js'

it('writes a large set of meeting edits together only while the host still owns every target', async () => {
  const db = env.DB
  const events = createD1Repositories(db, { consistency: 'bookmark' }).eventTypes
  const addHost = db.prepare("INSERT INTO users (id,email,name,tz,slug,created_at) VALUES (?1,?2,?1,'UTC',?1,0)")
  const addMeeting = db.prepare(`INSERT INTO event_types (id,owner_user_id,slug,title,description,duration_minutes,created_at)
    VALUES (?1,'host',?1,'Original','Details',30,0)`)
  const ids = Array.from({ length: 40 }, (_, i) => 'type-' + i)
  await db.batch([
    addHost.bind('host', 'host@example.test'), addHost.bind('other', 'other@example.test'),
    ...ids.map(id => addMeeting.bind(id)),
  ])
  const edits = ids.map(id => ({ id, title: 'New ' + id }))
  expect(await events.updateMeetingText('host', edits)).toBe(true)
  const saved = await events.listForUser('host')
  expect(saved).toHaveLength(ids.length)
  for (const event of saved) {
    expect(event).toMatchObject({ title: 'New ' + event.id, description: 'Details', durationMinutes: 30 })
  }

  // A removal or transfer after the editor read the list must prevent even
  // valid edits in the same submission from being applied.
  await db.prepare("UPDATE event_types SET owner_user_id = 'other' WHERE id = 'type-1'").run()
  const change = { id: 'type-0', description: '' }
  for (const id of ['type-1', 'missing', 'type-0']) {
    expect(await events.updateMeetingText('host', [change, { id, title: 'Wrong' }])).toBe(false)
  }
  expect(await events.byId('type-0')).toMatchObject({ title: 'New type-0', description: 'Details' })
  expect(await events.byId('type-1')).toMatchObject({ title: 'New type-1', description: 'Details' })
  expect(await events.updateMeetingText('host', [change])).toBe(true)
  expect(await events.byId('type-0')).toMatchObject({ title: 'New type-0', description: '' })
})
