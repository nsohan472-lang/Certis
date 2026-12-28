import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reduce, seedState } from './store.js'
import { dealSummary, factsText } from './summary.js'

const NOW = Date.UTC(2026, 11, 29, 6)
const base = () => ({ ...seedState(NOW), user: { name: 'Asha Rao', email: 'asha.rao@example.in' } })

test('a summary for every seeded deal, with a headline and a next step', () => {
  const s = base()
  for (const o of s.opportunities) {
    const sum = dealSummary(s, o.id, NOW)
    assert.ok(sum.headline.startsWith(`${o.stage} · `), o.name)
    assert.ok(sum.next.length > 10, o.name)
  }
  assert.equal(dealSummary(s, 'nope', NOW), null)
})

test('an imported customer email shows in the summary and asks for a reply', () => {
  let s = base()
  const opp = s.opportunities.find((o) => o.id === 'opp_kaveri')
  const meera = s.contacts.find((c) => c.id === opp.contactId)
  s = reduce(s, { type: 'importMessages', source: 'gmail', messages: [{ id: 'gmail:x', channel: 'gmail', direction: 'in', fromName: meera.name, fromEmail: meera.email, subject: 'Pilot pricing question', text: 'Is the price per distributor?', at: NOW - 3600e3 }], batch: 'b' }, NOW)
  const sum = dealSummary(s, opp.id, NOW)
  assert.equal(sum.happened[0].title, '"Pilot pricing question"')
  assert.equal(sum.happened[0].imported, true)
  assert.match(sum.watch[0], /wrote last/)
  assert.match(sum.next, /^Reply to /)
  assert.match(factsText(sum), /Gmail from customer: "Pilot pricing question"/)
})

test('a running-long cycle hint is a warning; closed deals get no warnings', () => {
  const s = base()
  const open = s.opportunities.find((o) => o.stage !== 'Won' && o.stage !== 'Lost')
  const sum = dealSummary(s, open.id, NOW, { domain: 'Automotive', median: 34, daysOpen: 80, status: 'long' })
  assert.ok(sum.watch.some((w) => /Running long: Automotive deals usually close in about 34 days/.test(w)))
  const won = s.opportunities.find((o) => o.stage === 'Won')
  assert.deepEqual(dealSummary(s, won.id, NOW, { status: 'long', domain: 'X' }).watch.filter((w) => /Running long|No contact/.test(w)), [])
})
