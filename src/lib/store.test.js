import test from 'node:test'
import assert from 'node:assert/strict'
import { seedState, reduce, visibleAccounts, search, parseCSV, relTime, DAY, HOUR } from './store.js'
import { respond, cleanDocLines } from './agent.js'

const NOW = new Date('2026-12-26T11:00:00+05:30').getTime()

test('filter: last interaction after 1 week ago keeps recent accounts only', () => {
  let s = seedState(NOW)
  s = reduce(s, { type: 'setAccountsView', patch: { filters: [{ field: 'lastInteraction', op: 'after', value: '1 week ago' }] } }, NOW)
  const names = visibleAccounts(s, NOW).map((a) => a.name)
  assert.deepEqual(names, ['Shree Ganesh Motors', 'Kaveri Agro Foods', 'Nimbus Fintech'])
})

test('filter: two filters can produce the empty state', () => {
  let s = seedState(NOW)
  s = reduce(s, { type: 'setAccountsView', patch: { filters: [
    { field: 'lastInteraction', op: 'after', value: '1 week ago' },
    { field: 'lastFunding', op: 'is any of', values: ['Listed', 'Grant', 'Angel'] },
  ] } }, NOW)
  assert.equal(visibleAccounts(s, NOW).length, 0)
})

test('create account logs creation and a guessed website with undo', () => {
  let s = seedState(NOW)
  s = reduce(s, { type: 'createAccount', id: 'acc_new', name: 'LK Company' }, NOW)
  const acc = s.accounts.find((a) => a.id === 'acc_new')
  assert.equal(acc.website, 'lk-company.example.in')
  const log = s.activity.filter((e) => e.accountId === 'acc_new')
  assert.equal(log.length, 2)
  s = reduce(s, { type: 'undoActivity', id: log[0].id }, NOW)
  assert.equal(s.accounts.find((a) => a.id === 'acc_new').website, '')
})

test('search groups results by record type', () => {
  const s = seedState(NOW)
  const groups = search(s, 'kaveri')
  assert.equal(groups.find((g) => g.kind === 'account').results.length, 1)
  assert.equal(groups.find((g) => g.kind === 'contact').results[0].name, 'Meera Iyer') // matched via its account
  assert.equal(groups.find((g) => g.kind === 'meeting').results.length, 1)
})

test('chat with a doc asks for the account, then creates tasks', () => {
  let s = seedState(NOW)
  const chat = { id: 'c1', messages: [], pending: null }
  const r1 = respond(s, { text: 'Generate tasks from this doc', attachment: { name: 'checklist.txt', text: 'Onboarding:\n- Set up profile\n- Add outlets\n- Train staff' }, chat }, NOW)
  assert.equal(r1.pending.intent, 'askAccount')
  chat.pending = r1.pending
  const r2 = respond(s, { text: 'Kaveri', chat }, NOW)
  assert.equal(r2.actions[0].type, 'createTasks')
  assert.deepEqual(r2.actions[0].titles, ['Set up profile', 'Add outlets', 'Train staff'])
  s = reduce(s, r2.actions[0], NOW)
  assert.equal(s.tasks.filter((t) => t.accountId === 'acc_kaveri').length, 4)
  chat.pending = r2.pending
  const r3 = respond(s, { text: 'yes', chat }, NOW)
  assert.equal(Object.keys(r3.actions[0].dues).length, 3)
})

test('draft emails stay pending until approved', () => {
  const s = seedState(NOW)
  const r = respond(s, { text: 'Draft an email to customers I need to follow up with today', chat: {} }, NOW)
  const drafts = r.blocks.filter((b) => b.type === 'draft')
  assert.ok(drafts.length >= 1)
  assert.ok(drafts.every((d) => d.status === 'pending'))
  assert.equal(r.actions, undefined)
})

test('summarize active opportunities excludes Won and Lost', () => {
  const s = seedState(NOW)
  const r = respond(s, { text: 'Summarize my active opportunities', chat: {} }, NOW)
  assert.match(r.blocks[0].text, /3 active opportunities/)
})

test('helpers', () => {
  assert.deepEqual(cleanDocLines('Title:\n1. One thing\n[ ] Two things\n\n# h'), ['One thing', 'Two things'])
  assert.equal(parseCSV('Name,Website\n"Acme, Ltd",acme.in\n')[0].name, 'Acme, Ltd')
  assert.equal(relTime(NOW - 6 * HOUR, NOW), '6h ago')
  assert.equal(relTime(NOW - 28 * DAY, NOW), '4w ago')
})
