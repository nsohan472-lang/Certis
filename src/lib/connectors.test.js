import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reduce, seedState } from './store.js'
import { gmailToMessage, importedCount, matchMessage, parseAddresses } from './connectors.js'
import { buildStory, storyEventsFor } from './story.js'

const NOW = Date.UTC(2026, 11, 29, 6)
const base = () => ({ ...seedState(NOW), user: { name: 'Asha Rao', email: 'asha.rao@example.in' } })
const ravi = (s) => s.contacts.find((c) => c.id === 'con_ravi')

test('parses address headers', () => {
  assert.deepEqual(parseAddresses('"Kulkarni, Ravi" <Ravi@SGM.example.in>, b@x.in'), [{ name: 'Kulkarni, Ravi', email: 'ravi@sgm.example.in' }, { name: '', email: 'b@x.in' }])
})

test('Gmail metadata becomes a message; SENT means outgoing', () => {
  const m = gmailToMessage({ id: 'abc', internalDate: '1767000000000', labelIds: ['SENT'], snippet: 'Here&#39;s the quote', payload: { headers: [{ name: 'From', value: 'Asha <asha.rao@example.in>' }, { name: 'To', value: 'Ravi <ravi@x.in>' }, { name: 'Subject', value: 'Quote' }] } }, 'asha.rao@example.in')
  assert.equal(m.id, 'gmail:abc'); assert.equal(m.direction, 'out'); assert.deepEqual(m.toEmails, ['ravi@x.in']); assert.equal(m.text, "Here's the quote")
})

test('matching: exact email attaches, a company domain only suggests, strangers go to review', () => {
  const s = base()
  const r = ravi(s)
  assert.ok(r.email, 'seed contact has an email')
  const exact = matchMessage(s, { direction: 'in', fromEmail: r.email.toUpperCase() })
  assert.deepEqual(exact, { auto: true, contactId: r.id, accountId: r.accountId, how: 'email' })
  const sameDomain = matchMessage(s, { direction: 'in', fromEmail: `someone.new@${r.email.split('@')[1]}` })
  assert.equal(sameDomain.auto, false); assert.equal(sameDomain.accountId, r.accountId); assert.equal(sameDomain.how, 'domain')
  assert.equal(matchMessage(s, { direction: 'in', fromEmail: 'random@gmail.com' }).accountId, null)
  const byTitle = matchMessage(s, { direction: 'in', chatTitle: 'Nimbus Fintech x Certis', fromHandle: '@ankit' })
  assert.equal(byTitle.accountId, 'acc_nimbus' in Object.fromEntries(s.accounts.map((a) => [a.id, 1])) ? 'acc_nimbus' : s.accounts.find((a) => /nimbus/i.test(a.name)).id)
})

test('import: auto-attach, review, dedupe, case story, undo and disconnect', () => {
  let s = base()
  const r = ravi(s)
  const msgs = [
    { id: 'gmail:1', channel: 'gmail', direction: 'in', fromName: r.name, fromEmail: r.email, subject: 'Revised quote please', text: 'Can you send the revised quote for 6 outlets?', at: NOW - 3600e3 },
    { id: 'gmail:2', channel: 'gmail', direction: 'in', fromName: 'Stranger', fromEmail: 'hello@unknownco.example.in', subject: 'Partnership', text: 'Hi there', at: NOW - 7200e3 },
  ]
  s = reduce(s, { type: 'importMessages', source: 'gmail', messages: msgs, ownEmail: 'asha.rao@example.in', batch: 'b1' }, NOW)
  assert.deepEqual({ a: s.lastImport.attached, r: s.lastImport.review }, { a: 1, r: 1 })
  const int = s.interactions.find((i) => i.source === 'gmail:1')
  assert.equal(int.contactId, r.id); assert.equal(int.direction, 'in'); assert.match(int.text, /^Email received: "Revised quote please"/)
  assert.equal(s.imports.filter((m) => m.status === 'pending').length, 1)
  assert.ok(s.activity.some((e) => e.accountId === r.accountId && /imported 1 Gmail message/.test(e.text)))
  assert.equal(s.opportunities.find((o) => o.accountId === r.accountId).lastInteraction, NOW - 3600e3)
  const ev = storyEventsFor(s, r.accountId).find((e) => e.id === int.id)
  assert.equal(ev.channel, 'gmail'); assert.equal(ev.direction, 'in'); assert.equal(ev.title, '"Revised quote please"')
  assert.ok(buildStory(s, r.accountId, NOW))
  // The same messages again: nothing new.
  const again = reduce(s, { type: 'importMessages', source: 'gmail', messages: msgs, batch: 'b2' }, NOW)
  assert.equal(again.lastImport.attached + again.lastImport.review, 0)
  // Undo the auto-attach: the message goes to review instead.
  const undone = reduce(s, { type: 'undoImport', batch: 'b1' }, NOW)
  assert.equal(undone.interactions.some((i) => i.source === 'gmail:1'), false)
  assert.equal(undone.imports.find((m) => m.id === 'gmail:1').status, 'pending')
  assert.equal(undone.imports.find((m) => m.id === 'gmail:1').fromEmail, r.email)
  // Add the stranger's email to a deal: a new person is created at that company.
  const acc = s.accounts.find((a) => /nimbus/i.test(a.name)).id
  const att = reduce(s, { type: 'attachImport', id: 'gmail:2', accountId: acc }, NOW)
  const newbie = att.contacts.find((c) => c.email === 'hello@unknownco.example.in')
  assert.equal(newbie.accountId, acc)
  assert.equal(att.imports.find((m) => m.id === 'gmail:2').status, 'attached')
  assert.equal(att.interactions[0].contactId, newbie.id)
  assert.equal(importedCount(att, 'gmail'), 2)
  // Disconnect deletes everything imported from that source.
  const off = reduce(att, { type: 'disconnectSource', source: 'gmail' }, NOW)
  assert.equal(importedCount(off, 'gmail'), 0)
  assert.equal((off.imports || []).length, 0)
  assert.equal(off.connections.gmail, undefined)
})

test('Telegram: a known handle attaches, ignore hides a message', () => {
  let s = base()
  const r = ravi(s)
  s = reduce(s, { type: 'updateRecord', kind: 'contact', id: r.id, patch: { telegram: 'RaviK' } }, NOW)
  s = reduce(s, { type: 'importMessages', source: 'telegram', messages: [
    { id: 'tg:1:1', channel: 'telegram', direction: 'in', fromName: 'Ravi', fromHandle: '@ravik', chatTitle: 'SGM', text: 'Demo on Friday works', at: NOW },
    { id: 'tg:1:2', channel: 'telegram', direction: 'in', fromName: 'X', fromHandle: '@x', chatTitle: 'Other', text: 'hi', at: NOW },
  ], batch: 'b' }, NOW)
  assert.equal(s.interactions.find((i) => i.source === 'tg:1:1').kind, 'telegram')
  s = reduce(s, { type: 'ignoreImport', id: 'tg:1:2' }, NOW)
  assert.equal(s.imports.find((m) => m.id === 'tg:1:2').status, 'ignored')
})
