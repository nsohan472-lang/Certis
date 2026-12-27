import test from 'node:test'
import assert from 'node:assert/strict'
import { reduce, seedState } from './store.js'
import { buildStory, matchesEvent, storyText } from './story.js'

const NOW = new Date('2026-12-26T12:00:00+05:30').getTime()
const fresh = () => ({ ...seedState(NOW), user: { name: 'Asha Rao', email: 'asha.rao@example.in' } })

test('a lost client reads as chapters per stage, ending in Lost, with warning signs', () => {
  const st = buildStory(fresh(), 'acc_deccan', NOW)
  assert.equal(st.outcome, 'lost')
  assert.deepEqual(st.chapters.map((c) => c.title), ['First contact', 'The demo', 'The proposal', 'Negotiation', 'Lost'])
  assert.match(st.headline, /^Lost on .*cheaper vendor/)
  assert.ok(st.signals.some((s) => /21 days without contact/.test(s.text)))
  assert.ok(st.signals.some((s) => /competitor/i.test(s.text)))
  assert.ok(['gmail', 'slack', 'whatsapp', 'call', 'meeting'].every((ch) => st.byChannel[ch] > 0))
})

test('won stories skip silence warnings; open stories flag a quiet client', () => {
  const won = buildStory(fresh(), 'acc_orbit', NOW)
  assert.equal(won.outcome, 'won')
  assert.equal(won.signals.some((s) => s.channel === 'gap'), false)
  const open = buildStory(fresh(), 'acc_kaveri', NOW)
  assert.equal(open.outcome, 'open')
})

test('live Certis activity joins the story: a stage move starts a new chapter', () => {
  let s = fresh()
  s = reduce(s, { type: 'updateRecord', kind: 'opportunity', id: 'opp_kaveri', patch: { stage: 'Negotiation' }, logText: 'moved "Distributor ordering pilot" to Negotiation' }, NOW - 1000)
  const st = buildStory(s, 'acc_kaveri', NOW)
  assert.equal(st.chapters[st.chapters.length - 1].title, 'Negotiation')
})

test('filters and text export', () => {
  const st = buildStory(fresh(), 'acc_deccan', NOW)
  const slack = st.events.filter((e) => matchesEvent(e, { channels: ['slack'] }))
  assert.ok(slack.length >= 4 && slack.every((e) => e.channel === 'slack'))
  assert.equal(st.events.filter((e) => matchesEvent(e, { q: '3.9L' })).length, 1)
  assert.match(storyText(st), /Scene 5\. Lost/)
})
