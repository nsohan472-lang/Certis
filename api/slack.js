// Slack, read-only. The owner's Slack app (SLACK_BOT_TOKEN, a bot token for one workspace) reads channels the bot
// has been invited to, including shared channels with customers. Sender emails come from users.info, so messages
// can be matched to people in Certis by email.
//   status  is Slack set up, and the workspace name
//   sync    messages since a time (seconds), from up to 15 channels, 100 messages each
// Only the emails in CONNECTOR_OWNER_EMAILS may use it.
import { guard, isOwner, send } from './_auth.js'

async function slack(token, method, params = {}) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]))
  let r
  try { r = await fetch(`https://slack.com/api/${method}?${qs}`, { headers: { Authorization: `Bearer ${token}` } }) } catch {
    throw Object.assign(new Error('Could not reach Slack. Try again.'), { status: 502 })
  }
  const data = await r.json().catch(() => ({}))
  if (data.ok) return data
  const why = data.error || 'unknown_error'
  if (['invalid_auth', 'not_authed', 'account_inactive', 'token_revoked'].includes(why)) throw Object.assign(new Error('Slack refused the bot token. Check SLACK_BOT_TOKEN in Vercel.'), { status: 503 })
  if (why === 'missing_scope') throw Object.assign(new Error(`The Slack app is missing a permission (${data.needed || 'a scope'}). Add it in the app settings and reinstall.`), { status: 503 })
  if (why === 'ratelimited') throw Object.assign(new Error('Slack asked us to slow down. Try again in a minute.'), { status: 429 })
  throw Object.assign(new Error(`Slack: ${why}`), { status: 502 })
}

// Slack text has <@U123> mentions and <url|label> links; make it readable.
export function plain(text, names = {}) {
  return String(text || '')
    .replace(/<@([A-Z0-9]+)>/g, (_, id) => `@${names[id] || 'someone'}`)
    .replace(/<#[A-Z0-9]+\|([^>]+)>/g, '#$1')
    .replace(/<(https?:[^|>]+)\|([^>]+)>/g, '$2')
    .replace(/<(https?:[^>]+)>/g, '$1')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .trim()
}

export default async function handler(req, res, env = process.env) {
  const ok = await guard(req, res)
  if (!ok) return
  const { user, body } = ok
  if (!isOwner(user, env)) return send(res, 403, { error: 'Only the owner of this Certis can sync Slack. Ask them to add your email to CONNECTOR_OWNER_EMAILS.' })
  const token = env.SLACK_BOT_TOKEN
  if (!token) return send(res, 503, { error: 'Slack is not set up yet: add SLACK_BOT_TOKEN in Vercel.' })
  try {
    if (body.action === 'status') {
      const me = await slack(token, 'auth.test')
      return send(res, 200, { configured: true, team: me.team, bot: me.user })
    }
    if (body.action === 'sync') {
      const since = Number(body.since) > 0 ? Number(body.since) : Math.floor(Date.now() / 1000) - 14 * 86400
      const list = await slack(token, 'conversations.list', { types: 'public_channel,private_channel', exclude_archived: true, limit: 200 })
      const channels = (list.channels || []).filter((c) => c.is_member).slice(0, 15)
      const users = {}
      const who = async (id) => {
        if (!id) return { name: 'Someone', email: '' }
        if (!users[id]) {
          try {
            const u = (await slack(token, 'users.info', { user: id })).user || {}
            users[id] = { name: u.profile?.real_name || u.real_name || u.name || 'Someone', email: String(u.profile?.email || '').toLowerCase(), bot: !!u.is_bot }
          } catch { users[id] = { name: 'Someone', email: '' } }
        }
        return users[id]
      }
      const messages = []
      for (const c of channels) {
        const h = await slack(token, 'conversations.history', { channel: c.id, oldest: since, limit: 100 })
        for (const m of h.messages || []) {
          if (m.subtype && m.subtype !== 'thread_broadcast' && m.subtype !== 'file_share') continue
          if (!m.text?.trim()) continue
          const u = await who(m.user)
          if (u.bot) continue
          messages.push({ id: `slack:${c.id}:${m.ts}`, channel: 'slack', chatId: c.id, chatTitle: `#${c.name}`, fromName: u.name, fromEmail: u.email, userId: m.user, text: m.text, at: Math.round(Number(m.ts) * 1000) })
        }
      }
      const names = Object.fromEntries(Object.entries(users).map(([id, u]) => [id, u.name]))
      for (const m of messages) m.text = plain(m.text, names).slice(0, 2000)
      return send(res, 200, { messages: messages.sort((a, b) => a.at - b.at), channels: channels.map((c) => `#${c.name}`), until: Math.floor(Date.now() / 1000) })
    }
    return send(res, 400, { error: 'Unknown action.' })
  } catch (e) {
    return send(res, e.status || 500, { error: e.message })
  }
}
