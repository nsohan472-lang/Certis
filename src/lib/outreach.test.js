import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reduce, seedState } from './store.js'
import { FESTIVAL, FESTIVALS, audienceFor, defaultSendAt, dueReminders, festDay, fill, pitchWarning, regionOf, reminderPlan, upcomingFestivals } from './outreach.js'

const NOW = new Date(2026, 11, 28, 10).getTime() // Mon 28 Dec 2026, 10 AM
const HOUR = 3600 * 1000
const DAY = 24 * HOUR
const seeded = () => ({ ...seedState(NOW), user: { name: 'Asha Rao', email: 'asha.rao@example.in' } })
const act = (s, a, at = NOW) => reduce(s, a, at)

test('the rules find due reminders: quiet discovery deal, stale proposal, and tomorrow\'s meeting', () => {
  const s = seeded()
  const due = dueReminders(s, NOW)
  const rules = due.map((d) => `${d.rule}:${d.contact.name}`).sort()
  assert.ok(rules.includes('noreply:Arjun Mehta'), 'Nimbus has had no contact for 5 days')
  assert.ok(rules.includes('proposal:Meera Iyer'), 'Kaveri proposal is 17 days quiet')
  assert.ok(rules.includes('meeting:Ravi Kulkarni'), 'Shree Ganesh review is tomorrow at 11')
  // Coastal was won 28 days ago: its 30-day check-in is upcoming, not due.
  const checkin = reminderPlan(s, NOW).find((p) => p.rule === 'checkin' && p.ref === 'opp_coastal')
  assert.ok(checkin && checkin.at > NOW && checkin.at - NOW < 3 * DAY)
  assert.ok(!due.some((d) => d.rule === 'checkin' && d.ref === 'opp_coastal'))
})

test('runOutreach drafts each reminder once, never re-creates a discarded one, and notifies', () => {
  let s = act(seeded(), { type: 'runOutreach' })
  const drafts = s.outbox.filter((d) => d.kind === 'reminder')
  assert.ok(drafts.length >= 3)
  assert.ok(drafts.every((d) => d.status === 'pending' && d.createdBy === 'Certis'), 'drafted only, never sent')
  assert.match(s.notifications[0].text, /drafted \d+ reminders? to clients/)
  const meeting = drafts.find((d) => d.source.startsWith('rem:meeting:mtg_sgm_review'))
  assert.match(meeting.subject, /Reminder: Shree Ganesh: rollout plan review/)
  assert.ok(meeting.sendAt > NOW, 'meeting reminder has a send time 24h before')
  // A second pass changes nothing.
  assert.equal(act(s, { type: 'runOutreach' }), s)
  s = act(s, { type: 'discardDraft', id: drafts[0].id })
  const again = act(s, { type: 'runOutreach' })
  assert.equal(again.outbox.filter((d) => d.kind === 'reminder').length, drafts.length)
})

test('turning a rule off stops it; opting a person out of reminders blocks them', () => {
  let s = act(seeded(), { type: 'setRule', key: 'proposal', patch: { on: false } })
  assert.ok(!dueReminders(s, NOW).some((d) => d.rule === 'proposal'))
  s = act(s, { type: 'setOptOut', contactId: 'con_arjun', kind: 'reminders', value: true })
  assert.ok(!dueReminders(s, NOW).some((d) => d.contact.id === 'con_arjun'))
  assert.equal(reminderPlan(s, NOW).find((p) => p.contact.id === 'con_arjun').blocked, 'Opted out of reminders')
})

test('scheduled sending: approve now, goes out at the send time, logged on the person', () => {
  let s = act(seeded(), { type: 'runOutreach' })
  const d = s.outbox.find((x) => x.source?.startsWith('rem:meeting:mtg_sgm_review'))
  s = act(s, { type: 'approveDraft', id: d.id })
  assert.equal(s.outbox.find((x) => x.id === d.id).status, 'scheduled')
  assert.ok(!s.interactions.some((i) => /Reminder: Shree Ganesh/.test(i.text)), 'not sent yet')
  // Cancel and re-approve still works.
  s = act(s, { type: 'unscheduleDraft', id: d.id })
  assert.equal(s.outbox.find((x) => x.id === d.id).status, 'pending')
  s = act(s, { type: 'approveDraft', id: d.id })
  const later = act(s, { type: 'runOutreach' }, d.sendAt + 60 * 1000)
  const sent = later.outbox.find((x) => x.id === d.id)
  assert.equal(sent.status, 'sent')
  assert.ok(later.interactions.some((i) => i.contactId === d.contactId && /scheduled, approved by Asha Rao/.test(i.text)))
  assert.match(later.notifications[0].text, /scheduled message went out/)
})

test('festival calendar: dates are in order, upcoming window, regional festivals by state', () => {
  const days = FESTIVALS.map(festDay)
  assert.deepEqual([...days].sort((a, b) => a - b), days)
  const next = upcomingFestivals(NOW, { days: 90 }).map((f) => f.key)
  assert.deepEqual(next.slice(0, 3), ['newyear27', 'lohri', 'sankranti'])
  assert.ok(next.includes('holi') && !next.includes('diwali'))
  assert.ok(upcomingFestivals(NOW, { days: 90, tag: 'global' }).every((f) => f.tags.includes('global')))
  const s = seeded()
  assert.equal(regionOf(s, s.contacts.find((c) => c.id === 'con_ravi')), 'Maharashtra')
  // Ugadi and Gudi Padwa default audience: people in Karnataka, Maharashtra and so on.
  const ugadi = audienceFor(s, FESTIVAL.ugadi)
  assert.ok(ugadi.length > 0 && ugadi.every((r) => FESTIVAL.ugadi.regions.includes(r.region)))
  assert.ok(!ugadi.some((r) => r.contact.accountId === 'acc_deccan'), 'Kerala is not an Ugadi region')
  // Onam reaches the Kochi company.
  assert.ok(audienceFor(s, FESTIVAL.onam).some((r) => r.contact.accountId === 'acc_deccan') === false, 'Deccan was lost, so it is out by default')
})

test('festive campaign: personalised drafts with a send time, skips opted-out, never greets twice', () => {
  let s = act(seeded(), { type: 'setOptOut', contactId: 'con_meera', kind: 'festive', value: true })
  const f = FESTIVAL.republic
  const rows = audienceFor(s, f, { audience: 'all' })
  assert.equal(rows.find((r) => r.contact.id === 'con_meera').skip, 'Opted out of festive greetings')
  const ids = rows.map((r) => r.contact.id)
  const sendAt = defaultSendAt(f, NOW)
  assert.equal(new Date(sendAt).getHours(), 9)
  s = act(s, { type: 'createCampaign', festKey: f.key, contactIds: ids, subject: 'Warm wishes for {company}', body: 'Dear {first},\n\nHappy Republic Day.\n\n{me}', sendAt })
  const drafts = s.outbox.filter((d) => d.festKey === 'republic')
  assert.ok(drafts.length > 3)
  assert.ok(!drafts.some((d) => d.contactId === 'con_meera'))
  const ravi = drafts.find((d) => d.contactId === 'con_ravi')
  assert.equal(ravi.subject, 'Warm wishes for Shree Ganesh Motors')
  assert.match(ravi.body, /^Dear Ravi,/)
  assert.ok(ravi.body.includes('Asha Rao'))
  assert.equal(s.outreach.campaigns[0].count, drafts.length)
  // Running it again adds nothing.
  const again = act(s, { type: 'createCampaign', festKey: f.key, contactIds: ids, subject: 'x', body: 'y', sendAt })
  assert.equal(again, s)
  assert.equal(audienceFor(s, f, { audience: 'all' }).find((r) => r.contact.id === 'con_ravi').skip, 'Already greeted for this festival')
})

test('helpers: fill keeps unknown placeholders, sales-pitch warning', () => {
  assert.equal(fill('Hi {first} at {company} {x}', { first: 'Ravi' }), 'Hi Ravi at your company {x}')
  assert.ok(pitchWarning('Diwali discount on our plans'))
  assert.equal(pitchWarning('Wishing you a happy Diwali'), '')
})
