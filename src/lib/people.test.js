import test from 'node:test'
import assert from 'node:assert/strict'
import { reduce, seedState } from './store.js'
import { enrichPatch, findDuplicates, groupMembers, recapFor, searchPeople } from './people.js'
import { respond } from './agent.js'

const NOW = new Date('2026-12-26T12:00:00+05:30').getTime()
const fresh = () => ({ ...seedState(NOW), user: { name: 'Asha Rao', email: 'asha.rao@example.in' } })

test('seed has groups, a pipeline and one duplicate pair', () => {
  const s = fresh()
  assert.equal(s.version, 3)
  assert.equal(groupMembers(s, s.groups.find((g) => g.id === 'grp_leads')).length, 5)
  const dups = findDuplicates(s)
  assert.equal(dups.length, 1)
  assert.equal(dups[0].reason, 'Same email')
  assert.equal(dups[0].keep.id, 'con_ravi')
})

test('moving a card logs the move; undo restores a contact edit', () => {
  let s = reduce(fresh(), { type: 'setMemberStatus', groupId: 'grp_leads', contactId: 'con_priya', status: 'Qualified' }, NOW)
  assert.equal(s.groups[0].members.find((m) => m.contactId === 'con_priya').status, 'Qualified')
  assert.match(s.activity[0].text, /moved Priya Nair to Qualified in Dealer leads/)
  s = reduce(s, { type: 'updateContact', id: 'con_priya', patch: { title: 'Owner' }, logText: 'set Job title' }, NOW)
  const entry = s.activity[0]
  s = reduce(s, { type: 'undoActivity', id: entry.id }, NOW)
  assert.equal(s.contacts.find((c) => c.id === 'con_priya').title, '')
})

test('enrich fills only empty fields and undoBatch reverts the run', () => {
  let s = fresh()
  const before = s.contacts.find((c) => c.id === 'con_anita')
  assert.deepEqual(Object.keys(enrichPatch(before)).sort(), ['linkedin', 'location', 'phone'])
  s = reduce(s, { type: 'enrichContacts', ids: ['con_anita', 'con_priya'], batchId: 'b1' }, NOW)
  assert.equal(s.contacts.find((c) => c.id === 'con_anita').title, 'Regional Manager')
  assert.equal(s.contacts.find((c) => c.id === 'con_priya').phone, '+91 00000 00211')
  s = reduce(s, { type: 'undoBatch', batchId: 'b1' }, NOW)
  assert.equal(s.contacts.find((c) => c.id === 'con_priya').phone, '')
})

test('drafts wait in the outbox until approved; approval logs an interaction', () => {
  let s = reduce(fresh(), { type: 'queueDrafts', drafts: [{ id: 'o1', contactId: 'con_priya', channel: 'email', to: 'priya@deccan2w.example.in', subject: 'Hi', body: 'Hello' }] }, NOW)
  assert.equal(s.outbox[0].status, 'pending')
  const ints = s.interactions.length
  s = reduce(s, { type: 'approveDraft', id: 'o1' }, NOW)
  assert.equal(s.outbox[0].status, 'sent')
  assert.equal(s.interactions.length, ints + 1)
  assert.equal(reduce(s, { type: 'approveDraft', id: 'o1' }, NOW), s, 'a sent draft cannot be sent twice')
})

test('merge keeps the older record, moves memberships, sends the other to Deleted', () => {
  const s = reduce(fresh(), { type: 'mergeContacts', keepId: 'con_ravi', dropId: 'con_ravi_dup' }, NOW)
  assert.equal(s.contacts.some((c) => c.id === 'con_ravi_dup'), false)
  assert.equal(s.deleted[0].record.id, 'con_ravi_dup')
  assert.equal(s.groups[0].members.filter((m) => m.contactId === 'con_ravi').length, 1)
  assert.equal(findDuplicates(s).length, 0)
})

test('custom fields: add, then delete removes the values everywhere', () => {
  let s = reduce(fresh(), { type: 'addField', id: 'fld_x', name: 'Showrooms', fieldType: 'number' }, NOW)
  assert.ok(s.fields.some((f) => f.id === 'fld_x'))
  s = reduce(s, { type: 'deleteField', id: 'fld_vertical' }, NOW)
  assert.equal(s.contacts.some((c) => c.custom && 'fld_vertical' in c.custom), false)
})

test('search and recap', () => {
  const s = fresh()
  assert.deepEqual(searchPeople(s, 'two-wheelers').map((c) => c.id), ['con_priya'])
  assert.equal(searchPeople(s, 'ravi', 'grp_clients').length, 0)
  assert.ok(recapFor(s, 'con_ravi', NOW).some((i) => /test-ride/.test(i.text)))
})

test('assistant drafts group follow-ups into the outbox, never sends', () => {
  const s = fresh()
  const r = respond(s, { text: 'Draft follow-ups for my Dealer leads', chat: null }, NOW)
  const q = r.actions.find((a) => a.type === 'queueDrafts')
  assert.ok(q.drafts.length >= 4)
  assert.equal(r.actions.some((a) => a.type === 'approveDraft'), false)
  const after = reduce(s, q, NOW)
  assert.ok(after.outbox.every((d) => d.status === 'pending'))
})

test('a draft with an empty body cannot be approved', () => {
  let s = reduce(fresh(), { type: 'queueDrafts', drafts: [{ id: 'o2', contactId: 'con_priya', channel: 'email', to: 'x', subject: 'Hi', body: '   ' }] }, NOW)
  s = reduce(s, { type: 'approveDraft', id: 'o2' }, NOW)
  assert.equal(s.outbox[0].status, 'pending')
})
