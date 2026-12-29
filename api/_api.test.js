// Tests for the server functions, with fetch and the sign-in check swapped out. Run: node --test api/
import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { deps, isOwner } from './_auth.js'
import voice, { answerText, cleanDeal, firstJson } from './voice.js'
import telegram, { toMessage } from './telegram.js'
import slack, { plain } from './slack.js'

const realFetch = globalThis.fetch
let calls
const fakeRes = () => {
  const r = { statusCode: 0, headers: {}, body: null, setHeader(k, v) { this.headers[k] = v }, end(s) { this.body = JSON.parse(s) } }
  return r
}
const req = (body, token = 'good') => ({ method: 'POST', headers: { authorization: `Bearer ${token}` }, body })
const ENV = { SARVAM_API_KEY: 'sk_test', TELEGRAM_BOT_TOKEN: '123:abc', SLACK_BOT_TOKEN: 'xoxb-test', CONNECTOR_OWNER_EMAILS: 'owner@example.in, second@example.in' }
const reply = (status, json) => ({ ok: status < 400, status, json: async () => json })

beforeEach(() => {
  calls = []
  deps.verifyToken = async (t) => (t === 'good' ? { uid: 'u1', email: 'owner@example.in' } : t === 'other' ? { uid: 'u2', email: 'tester@example.in' } : null)
})
afterEach(() => { globalThis.fetch = realFetch })

test('every call needs POST and a valid sign-in token', async () => {
  let res = fakeRes(); await voice({ method: 'GET', headers: {} }, res, ENV); assert.equal(res.statusCode, 405)
  res = fakeRes(); await voice(req({ action: 'stt' }, ''), res, ENV); assert.equal(res.statusCode, 401)
  res = fakeRes(); await voice(req({ action: 'stt' }, 'demo'), res, ENV); assert.equal(res.statusCode, 401)
  res = fakeRes(); await voice(req({ action: 'tts', text: 'hi' }), res, {}); assert.equal(res.statusCode, 503)
  assert.match(res.body.error, /SARVAM_API_KEY/)
})

test('speech to text sends Sarvam a saaras:v4 translate request with the key on the server', async () => {
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return reply(200, { transcript: ' Create a deal for Nimbus ', language_code: 'hi-IN' }) }
  const res = fakeRes()
  await voice(req({ action: 'stt', audio: Buffer.from('fake-audio').toString('base64'), mime: 'audio/webm' }), res, ENV)
  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.body, { text: 'Create a deal for Nimbus', language: 'hi-IN' })
  assert.equal(calls[0].url, 'https://api.sarvam.ai/speech-to-text')
  assert.equal(calls[0].init.headers['api-subscription-key'], 'sk_test')
  assert.equal(calls[0].init.body.get('model'), 'saaras:v4')
  assert.equal(calls[0].init.body.get('mode'), 'translate')
})

test('too much audio is refused before calling Sarvam; 402 means out of credits', async () => {
  globalThis.fetch = async () => { calls.push(1); return reply(402, {}) }
  let res = fakeRes(); await voice(req({ action: 'stt', audio: 'a'.repeat(1_500_000) }), res, ENV)
  assert.equal(res.statusCode, 413); assert.equal(calls.length, 0)
  res = fakeRes(); await voice(req({ action: 'tts', text: 'Hello' }), res, ENV)
  assert.equal(res.statusCode, 402); assert.match(res.body.error, /credits/)
})

test('text to speech falls back to the default voice if the speaker name is refused', async () => {
  globalThis.fetch = async (url, init) => { const b = JSON.parse(init.body); calls.push(b); return b.speaker ? reply(400, { error: { message: 'bad speaker' } }) : reply(200, { audios: ['UklGRg=='] }) }
  const res = fakeRes(); await voice(req({ action: 'tts', text: 'x'.repeat(900) }), res, ENV)
  assert.equal(res.statusCode, 200); assert.equal(res.body.audio, 'UklGRg==')
  assert.equal(calls[0].text.length, 600); assert.equal(calls[0].model, 'bulbul:v4-flash'); assert.equal(calls[1].speaker, undefined)
})

test('extract asks for strict JSON and cleans the answer', async () => {
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) })
    return reply(200, { choices: [{ message: { content: '<think>hmm</think>{"name":"Dealer CRM","company":"Shree Ganesh Motors","stage":"Proposal","value":600000.4,"contact":{"name":"Ravi","email":"RAVI@X.IN","phone":"","title":""}}' } }] })
  }
  const res = fakeRes(); await voice(req({ action: 'extract', text: 'Dealer CRM for Shree Ganesh, 6 lakh', companies: ['Shree Ganesh Motors'] }), res, ENV)
  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.body.deal, { name: 'Dealer CRM', company: 'Shree Ganesh Motors', stage: 'Proposal', value: 600000, contact: { name: 'Ravi', email: 'ravi@x.in', phone: '', title: '' } })
  assert.equal(calls[0].url, 'https://api.sarvam.ai/v1/chat/completions')
  assert.equal(calls[0].body.model, 'sarvam-105b')
  assert.equal(calls[0].body.response_format.type, 'json_schema')
  assert.match(calls[0].body.messages[0].content, /Shree Ganesh Motors/)
})

test('answer helpers', () => {
  assert.equal(answerText({ choices: [{ message: { content: '<think>x</think> Hello ' } }] }), 'Hello')
  assert.deepEqual(firstJson('sure: {"a":1} done'), { a: 1 })
  assert.equal(firstJson('no json'), null)
  assert.equal(cleanDeal({ stage: 'Maybe', value: -3 }).stage, '')
})

test('Telegram and Slack are for the owner only', async () => {
  globalThis.fetch = async () => { calls.push(1); return reply(200, { ok: true, result: [] }) }
  let res = fakeRes(); await telegram(req({ action: 'sync' }, 'other'), res, ENV)
  assert.equal(res.statusCode, 403); assert.equal(calls.length, 0)
  assert.equal(res.body.error, 'Telegram is in beta and only works for the owner of this Certis for now.')
  res = fakeRes(); await slack(req({ action: 'sync' }, 'other'), res, ENV)
  assert.equal(res.statusCode, 403)
  assert.equal(res.body.error, 'Slack is in beta and only works for the owner of this Certis for now.')
  assert.equal(isOwner({ email: 'second@example.in' }, ENV), true)
  assert.equal(isOwner({ email: 'nobody@example.in' }, ENV), false)
  assert.equal(isOwner({ email: 'owner@example.in' }, {}), false)
})

test('Telegram sync turns updates into messages and returns the next offset', async () => {
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) })
    return reply(200, { ok: true, result: [
      { update_id: 10, message: { message_id: 5, date: 1767000000, text: 'Can you send the revised quote?', chat: { id: -100, type: 'group', title: 'Nimbus Fintech x Certis' }, from: { first_name: 'Ankit', username: 'Ankit_N' } } },
      { update_id: 11, message: { message_id: 6, date: 1767000100, chat: { id: -100, type: 'group' }, new_chat_members: [] } },
    ] })
  }
  const res = fakeRes(); await telegram(req({ action: 'sync', offset: 9 }), res, ENV)
  assert.equal(res.statusCode, 200)
  assert.equal(res.body.nextOffset, 12)
  assert.equal(res.body.messages.length, 1)
  assert.deepEqual(res.body.messages[0], { id: 'tg:-100:5', channel: 'telegram', chatId: '-100', chatTitle: 'Nimbus Fintech x Certis', chatType: 'group', fromName: 'Ankit', fromHandle: '@ankit_n', text: 'Can you send the revised quote?', at: 1767000000000 })
  assert.match(calls[0].url, /bot123:abc\/getUpdates$/)
  assert.equal(calls[0].body.offset, 9)
  assert.equal(toMessage({ update_id: 1 }), null)
})

test('Slack sync reads member channels, skips bots and joins, and adds sender emails', async () => {
  globalThis.fetch = async (url) => {
    const u = new URL(url); calls.push(u.pathname)
    if (u.pathname.endsWith('conversations.list')) return reply(200, { ok: true, channels: [{ id: 'C1', name: 'kaveri-shared', is_member: true }, { id: 'C2', name: 'random', is_member: false }] })
    if (u.pathname.endsWith('conversations.history')) return reply(200, { ok: true, messages: [
      { ts: '1767000000.0001', user: 'U1', text: 'Pilot looks good <@U2>, send the contract' },
      { ts: '1767000001.0001', user: 'U1', subtype: 'channel_join', text: 'joined' },
      { ts: '1767000002.0001', user: 'UB', text: 'I am a bot' },
    ] })
    if (u.pathname.endsWith('users.info')) {
      const id = u.searchParams.get('user')
      return reply(200, { ok: true, user: id === 'UB' ? { is_bot: true, name: 'bot' } : { real_name: id === 'U1' ? 'Meera Iyer' : 'Asha', profile: { email: id === 'U1' ? 'Meera@Kaveri.example.in' : 'asha@example.in' } } })
    }
    return reply(200, { ok: false, error: 'unknown_method' })
  }
  const res = fakeRes(); await slack(req({ action: 'sync', since: 1766000000 }), res, ENV)
  assert.equal(res.statusCode, 200)
  assert.equal(res.body.messages.length, 1)
  const m = res.body.messages[0]
  assert.equal(m.fromEmail, 'meera@kaveri.example.in')
  assert.equal(m.chatTitle, '#kaveri-shared')
  assert.equal(m.id, 'slack:C1:1767000000.0001')
  assert.equal(plain('see <https://x.in|the deck> &amp; <#C9|deals>'), 'see the deck & #deals')
  assert.ok(!calls.some((p) => p.includes('C2')))
})

test('a refused Slack token is explained', async () => {
  globalThis.fetch = async () => reply(200, { ok: false, error: 'invalid_auth' })
  const res = fakeRes(); await slack(req({ action: 'status' }), res, ENV)
  assert.equal(res.statusCode, 503); assert.match(res.body.error, /SLACK_BOT_TOKEN/)
})
