import test from 'node:test'
import assert from 'node:assert/strict'
import { eventsFor, pageName } from './track.js'

const before = { user: null, opportunities: [{ id: 'o1', stage: 'Lead' }] }

test('events carry no names, emails or deal details', () => {
  const made = eventsFor({ type: 'createRecord', kind: 'opportunity', record: { name: 'Secret deal', value: 5 } }, before)
  assert.deepEqual(made, [['Deal created']])
  assert.deepEqual(eventsFor({ type: 'login', user: { name: 'A', email: 'a@b.in' } }, before), [['Signed in']])
})

test('a profile save is not a sign-in', () => {
  assert.deepEqual(eventsFor({ type: 'login', user: {} }, { ...before, user: {} }), [])
})

test('a stage change counts only when the stage differs', () => {
  const to = (stage) => eventsFor({ type: 'updateRecord', kind: 'opportunity', id: 'o1', patch: { stage } }, before)
  assert.equal(to('Lead').length, 0)
  assert.deepEqual(to('Won'), [['Deal stage changed', { stage: 'Won' }]])
})

test('page names drop record ids', () => {
  assert.equal(pageName('/accounts/acc_123'), 'accounts')
  assert.equal(pageName('/dashboards'), 'dashboards/leaderboard')
  assert.equal(pageName('/dashboards/cycles'), 'dashboards/cycles')
})
