import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeDeal, parseAmount, parseDeal, parseEmail, parsePhone, parseStage } from './voiceDeal.js'

const accounts = [
  { id: 'acc_sgm', name: 'Shree Ganesh Motors' },
  { id: 'acc_kav', name: 'Kaveri Agro Foods' },
  { id: 'acc_nim', name: 'Nimbus Fintech' },
]

test('amounts in lakh, crore, words and plain rupees', () => {
  assert.equal(parseAmount('worth 6 lakh'), 600000)
  assert.equal(parseAmount('₹4,80,000 deal'), 480000)
  assert.equal(parseAmount('about 2.5 crore'), 25000000)
  assert.equal(parseAmount('fifty thousand rupees'), 50000)
  assert.equal(parseAmount('half a crore'), 5000000)
  assert.equal(parseAmount('value of 350000'), 350000)
  assert.equal(parseAmount('no number here'), null)
})

test('stage words', () => {
  assert.equal(parseStage('we are negotiating'), 'Negotiation')
  assert.equal(parseStage('proposal stage'), 'Proposal')
  assert.equal(parseStage('just a first call'), 'Discovery')
  assert.equal(parseStage('nothing'), null)
})

test('spoken and written email, and phone numbers', () => {
  assert.equal(parseEmail('mail ravi.k at shreeganesh dot example dot in please'), 'ravi.k@shreeganesh.example.in')
  assert.equal(parseEmail('Ravi@Example.in'), 'ravi@example.in')
  assert.equal(parsePhone('call +91 00000 12345 today'), '+91 00000 12345')
  assert.equal(parsePhone('room 42'), '')
})

test('a full spoken deal at an existing company', () => {
  const d = parseDeal('Dealer CRM rollout for Shree Ganesh Motors, 6 lakh, proposal stage, contact Ravi Kumar who is the sales head, ravi at sgm dot example dot in', accounts)
  assert.equal(d.accountId, 'acc_sgm')
  assert.equal(d.company, 'Shree Ganesh Motors')
  assert.equal(d.name, 'Dealer CRM rollout')
  assert.equal(d.value, 600000)
  assert.equal(d.stage, 'Proposal')
  assert.equal(d.contact.name, 'Ravi Kumar')
  assert.equal(d.contact.email, 'ravi@sgm.example.in')
  assert.equal(d.contact.title, 'Sales Head')
})

test('a new company is named but not linked', () => {
  const d = parseDeal('New opportunity called Warehouse app for Lotus Cold Chain, 12 lakh', accounts)
  assert.equal(d.accountId, '')
  assert.equal(d.company, 'Lotus Cold Chain')
  assert.equal(d.name, 'Warehouse app')
  assert.equal(d.value, 1200000)
})

test('Sarvam answer first, local parser fills gaps, exact company match wins', () => {
  const local = parseDeal('Pilot for Kaveri Agro Foods, 3 lakh', accounts)
  const m = mergeDeal({ name: 'Distributor pilot', company: 'Kaveri Agro', stage: 'Demo', value: 0, contact: { name: 'Meera' } }, local, accounts)
  assert.equal(m.accountId, 'acc_kav')
  assert.equal(m.company, 'Kaveri Agro Foods')
  assert.equal(m.name, 'Distributor pilot')
  assert.equal(m.stage, 'Demo')
  assert.equal(m.value, 300000)
  assert.equal(m.contact.name, 'Meera')
  const bad = mergeDeal({ stage: 'Maybe' }, local, accounts)
  assert.equal(bad.stage, null)
})
