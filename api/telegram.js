// Telegram, read-only. The owner's bot (TELEGRAM_BOT_TOKEN, made with @BotFather) sees messages sent to it and
// messages in groups it was added to (with privacy mode off). It cannot read anyone's private chats.
//   status  is the bot set up, and its @name
//   sync    new messages since the offset the browser last saw (Telegram keeps them for 24 hours)
// Only the emails in CONNECTOR_OWNER_EMAILS may use it, so other testers never see the owner's messages.
import { guard, isOwner, send } from './_auth.js'

async function tg(token, method, params = {}) {
  let r
  try {
    r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params) })
  } catch { throw Object.assign(new Error('Could not reach Telegram. Try again.'), { status: 502 }) }
  const data = await r.json().catch(() => ({}))
  if (data.ok) return data.result
  if (r.status === 401 || r.status === 404) throw Object.assign(new Error('Telegram refused the bot token. Check TELEGRAM_BOT_TOKEN in Vercel.'), { status: 503 })
  if (r.status === 409) throw Object.assign(new Error('This bot has a webhook set, so it cannot be synced here. Remove the webhook (deleteWebhook) and try again.'), { status: 409 })
  throw Object.assign(new Error(`Telegram: ${String(data.description || 'something went wrong').slice(0, 160)}`), { status: 502 })
}

const person = (u) => (u ? [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || 'Someone' : 'Someone')

// One update → one message for Certis, or null (joins, stickers and so on are skipped).
export function toMessage(u) {
  const m = u.message || u.channel_post || u.edited_message
  if (!m) return null
  const text = String(m.text || m.caption || '').trim()
  if (!text) return null
  const chat = m.chat || {}
  return {
    id: `tg:${chat.id}:${m.message_id}`,
    channel: 'telegram',
    chatId: String(chat.id),
    chatTitle: chat.title || person(m.from),
    chatType: chat.type || 'private',
    fromName: person(m.from || m.sender_chat),
    fromHandle: m.from?.username ? `@${m.from.username}`.toLowerCase() : '',
    text: text.slice(0, 2000),
    at: (m.date || 0) * 1000,
  }
}

export default async function handler(req, res, env = process.env) {
  const ok = await guard(req, res)
  if (!ok) return
  const { user, body } = ok
  if (!isOwner(user, env)) return send(res, 403, { error: 'Only the owner of this Certis can sync Telegram. Ask them to add your email to CONNECTOR_OWNER_EMAILS.' })
  const token = env.TELEGRAM_BOT_TOKEN
  if (!token) return send(res, 503, { error: 'Telegram is not set up yet: add TELEGRAM_BOT_TOKEN in Vercel.' })
  try {
    if (body.action === 'status') {
      const me = await tg(token, 'getMe')
      return send(res, 200, { configured: true, bot: me.username ? `@${me.username}` : me.first_name })
    }
    if (body.action === 'sync') {
      const offset = Number.isInteger(body.offset) && body.offset > 0 ? body.offset : undefined
      const updates = await tg(token, 'getUpdates', { offset, limit: 100, timeout: 0, allowed_updates: ['message', 'channel_post', 'edited_message'] })
      const messages = updates.map(toMessage).filter(Boolean)
      const last = updates.length ? updates[updates.length - 1].update_id + 1 : offset || 0
      return send(res, 200, { messages, nextOffset: last })
    }
    return send(res, 400, { error: 'Unknown action.' })
  } catch (e) {
    return send(res, e.status || 500, { error: e.message })
  }
}
