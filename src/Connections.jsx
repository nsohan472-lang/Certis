// Settings → Connections: Gmail, Telegram and Slack bring emails and chats into the deals. They only read.
// Gmail runs in the browser with the person's own Google token (an hour, kept in memory only).
// Telegram and Slack go through the app's server (api/telegram.js, api/slack.js) with the owner's bot tokens.
// Matches by email or Telegram handle are attached at once, with Undo; the rest wait in "To review".
import { useEffect, useRef, useState } from 'react'
import { dispatch, getState, useNow, useStore, toast } from './hooks.js'
import { Icon } from './icons.jsx'
import { relTime } from './lib/store.js'
import { SOURCES, gmailToMessage, importedCount } from './lib/connectors.js'
import { connectGmail } from './auth.js'
import { track } from './lib/track.js'
import { callApi } from './Voice.jsx'
import { CreateOpportunityModal } from './RecordModal.jsx'

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me'
let gmail = null // { token, email, until }: memory only

async function gmailGet(path, token) {
  let r
  try { r = await fetch(`${GMAIL}/${path}`, { headers: { Authorization: `Bearer ${token}` } }) } catch { throw new Error('No connection to Gmail. Check your internet and try again.') }
  if (r.status === 401) { gmail = null; throw Object.assign(new Error('Gmail access ran out. Press Sync now to connect again.'), { expired: true }) }
  if (r.status === 403) throw new Error('Gmail refused access. In Google Cloud, switch on the Gmail API and add the gmail.readonly scope (see the setup notes).')
  if (!r.ok) throw new Error('Gmail did not answer. Try again in a moment.')
  return r.json()
}

async function fetchGmail(token, since) {
  const q = `${since ? `after:${Math.floor((since - 3600e3) / 1000)}` : 'newer_than:14d'} -category:promotions -category:social -in:chats`
  const list = await gmailGet(`messages?maxResults=50&q=${encodeURIComponent(q)}`, token)
  const ids = (list.messages || []).map((m) => m.id)
  const out = []
  for (let i = 0; i < ids.length; i += 10) {
    const part = await Promise.all(ids.slice(i, i + 10).map((id) => gmailGet(`messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject&metadataHeaders=Date`, token)))
    out.push(...part)
  }
  return out
}

function announce(source) {
  const r = getState().lastImport
  if (!r || r.source !== source) return
  const label = SOURCES[source].label
  if (!r.attached && !r.review) { toast(`${label}: nothing new`); return }
  const parts = [r.attached && `${r.attached} added to deals`, r.review && `${r.review} to review`].filter(Boolean).join(', ')
  toast(`${label}: ${parts}`, r.attached ? { label: 'Undo', onClick: () => { dispatch({ type: 'undoImport', batch: r.batch }); toast('Moved to To review instead') } } : undefined)
}

function Card({ source, status, detail, children, busy, error }) {
  const s = SOURCES[source]
  return (
    <article className={`conn-card${status === 'on' ? ' on' : ''}`} aria-labelledby={`conn-${source}${s.beta ? ` conn-${source}-beta` : ''}`}>
      <div className="conn-top">
        <span className={`conn-ico conn-${source}`} aria-hidden="true"><Icon name={s.icon} size={16} /></span>
        <span className="conn-name"><span className="conn-title"><strong id={`conn-${source}`}>{s.label}</strong>{s.beta && <span id={`conn-${source}-beta`} className="tag-beta">Beta</span>}</span><span className={`conn-state ${status}`}>{status === 'on' ? 'Connected' : 'Not connected'}</span></span>
      </div>
      <p className="muted conn-detail">{detail}</p>
      {error && <p className="error conn-error" role="alert">{error}</p>}
      <div className="conn-actions" aria-busy={busy}>{children}</div>
    </article>
  )
}

function useRunner() {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState({})
  const run = async (key, fn) => {
    setBusy(key); setError((e) => ({ ...e, [key.split(':')[0]]: '' }))
    try { await fn() } catch (e) { setError((x) => ({ ...x, [key.split(':')[0]]: e.message })) }
    setBusy('')
  }
  return { busy, error, run }
}

export function ConnectionsSection({ focus }) {
  const state = useStore()
  const now = useNow()
  const c = state.connections || {}
  const { busy, error, run } = useRunner()
  const ref = useRef(null)
  useEffect(() => { if (focus) ref.current?.scrollIntoView?.({ block: 'start' }) }, [focus])
  const own = state.user?.email || ''

  const gmailSync = () => run('gmail:sync', async () => {
    if (!gmail || gmail.until < Date.now()) {
      const g = await connectGmail(own)
      gmail = { ...g, until: Date.now() + 55 * 60 * 1000 }
    }
    const raw = await fetchGmail(gmail.token, c.gmail?.lastSync)
    const messages = raw.map((m) => gmailToMessage(m, gmail.email || own))
    dispatch({ type: 'importMessages', source: 'gmail', messages, ownEmail: gmail.email || own, patch: { account: gmail.email || own, connectedAt: c.gmail?.connectedAt || Date.now() } })
    announce('gmail')
  })
  const tgConnect = () => run('telegram:connect', async () => {
    const r = await callApi('telegram', { action: 'status' })
    dispatch({ type: 'setConnection', source: 'telegram', patch: { account: r.bot, connectedAt: Date.now() } })
    toast(`Telegram connected: ${r.bot}`)
  })
  const tgSync = () => run('telegram:sync', async () => {
    const r = await callApi('telegram', { action: 'sync', offset: c.telegram?.offset || 0 })
    dispatch({ type: 'importMessages', source: 'telegram', messages: r.messages || [], ownEmail: own, patch: { offset: r.nextOffset } })
    announce('telegram')
  })
  const slackConnect = () => run('slack:connect', async () => {
    const r = await callApi('slack', { action: 'status' })
    dispatch({ type: 'setConnection', source: 'slack', patch: { account: r.team, connectedAt: Date.now() } })
    toast(`Slack connected: ${r.team}`)
  })
  const slackSync = () => run('slack:sync', async () => {
    const r = await callApi('slack', { action: 'sync', since: c.slack?.until || 0 })
    dispatch({ type: 'importMessages', source: 'slack', messages: r.messages || [], ownEmail: own, patch: { until: r.until, channels: r.channels } })
    announce('slack')
  })
  const disconnect = (source) => {
    const n = importedCount(state, source) + (state.imports || []).filter((m) => m.channel === source).length
    if (!window.confirm(`Disconnect ${SOURCES[source].label}? This deletes the ${n} message${n === 1 ? '' : 's'} it brought into Certis.`)) return
    if (source === 'gmail') gmail = null
    dispatch({ type: 'disconnectSource', source })
    toast(`${SOURCES[source].label} disconnected; its messages were deleted`)
  }
  const synced = (x) => (x?.lastSync ? `Last synced ${relTime(x.lastSync, now)} · ${importedCount(state, x.src)} on deals` : 'Not synced yet')

  return (
    <section ref={ref} id="connections" className="conn" aria-labelledby="conn-h">
      <h2 id="conn-h" className="h-sm set-h">Connections</h2>
      <p className="muted">Bring emails and chats into your deals. Certis only reads them: nothing is ever sent from here. Messages from people Certis knows (by email, or Telegram username) go straight onto their deal, and you can undo it. The rest wait below for you to place. Imported messages are kept in this browser only.</p>
      <div className="conn-grid">
        <Card source="gmail" status={c.gmail ? 'on' : 'off'} busy={busy.startsWith('gmail')} error={error.gmail}
          detail={c.gmail ? `${c.gmail.account || own} · ${synced({ ...c.gmail, src: 'gmail' })}` : 'Reads the last 14 days of your inbox and sent mail (not promotions or social). Google asks you to allow read-only access.'}>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => { if (!c.gmail) track('Connect pressed', { source: 'gmail' }); gmailSync() }} disabled={!!busy}>{busy === 'gmail:sync' ? 'Syncing…' : c.gmail ? 'Sync now' : 'Connect Gmail'}</button>
          {c.gmail && <button type="button" className="btn btn-sm btn-ghost" onClick={() => disconnect('gmail')}>Disconnect and delete</button>}
        </Card>
        <Card source="telegram" status={c.telegram ? 'on' : 'off'} busy={busy.startsWith('telegram')} error={error.telegram}
          detail={c.telegram ? `${c.telegram.account} · ${synced({ ...c.telegram, src: 'telegram' })}. Telegram keeps new messages for 24 hours, so sync at least daily.` : 'Your Certis bot reads groups you add it to, and messages forwarded to it. It cannot read your private chats. In beta: still being set up.'}>
          {c.telegram
            ? <button type="button" className="btn btn-sm btn-primary" onClick={tgSync} disabled={!!busy}>{busy === 'telegram:sync' ? 'Syncing…' : 'Sync now'}</button>
            : <button type="button" className="btn btn-sm" onClick={() => { track('Connect pressed', { source: 'telegram' }); tgConnect() }} disabled={!!busy}>{busy === 'telegram:connect' ? 'Connecting…' : 'Connect Telegram'}</button>}
          {c.telegram && <button type="button" className="btn btn-sm btn-ghost" onClick={() => disconnect('telegram')}>Disconnect and delete</button>}
        </Card>
        <Card source="slack" status={c.slack ? 'on' : 'off'} busy={busy.startsWith('slack')} error={error.slack}
          detail={c.slack ? `${c.slack.account}${c.slack.channels?.length ? ` · ${c.slack.channels.length} channel${c.slack.channels.length === 1 ? '' : 's'}` : ''} · ${synced({ ...c.slack, src: 'slack' })}` : 'Reads the channels your Certis Slack app is invited to, including channels shared with customers. In beta: still being set up.'}>
          {c.slack
            ? <button type="button" className="btn btn-sm btn-primary" onClick={slackSync} disabled={!!busy}>{busy === 'slack:sync' ? 'Syncing…' : 'Sync now'}</button>
            : <button type="button" className="btn btn-sm" onClick={() => { track('Connect pressed', { source: 'slack' }); slackConnect() }} disabled={!!busy}>{busy === 'slack:connect' ? 'Connecting…' : 'Connect Slack'}</button>}
          {c.slack && <button type="button" className="btn btn-sm btn-ghost" onClick={() => disconnect('slack')}>Disconnect and delete</button>}
        </Card>
      </div>
      <ReviewList />
    </section>
  )
}

function ReviewList() {
  const state = useStore()
  const now = useNow()
  const [creating, setCreating] = useState(null)
  const pending = (state.imports || []).filter((m) => m.status === 'pending').sort((a, b) => b.at - a.at)
  const accName = (id) => state.accounts.find((a) => a.id === id)?.name
  if (!pending.length) return <p className="muted conn-empty"><Icon name="check" size={12} /> Nothing to review.</p>
  return (
    <div className="conn-review" aria-labelledby="conn-review-h">
      <h3 id="conn-review-h" className="h-sm">To review <span className="rec-n">{pending.length}</span></h3>
      <ul>
        {pending.slice(0, 40).map((m) => <ReviewRow key={m.id} m={m} now={now} accName={accName} accounts={state.accounts} onCreate={() => setCreating(m)} />)}
      </ul>
      {pending.length > 40 && <p className="muted fine">Showing the newest 40 of {pending.length}.</p>}
      {creating && (
        <CreateOpportunityModal
          prefill={{ name: creating.subject && creating.channel === 'gmail' ? creating.subject.slice(0, 60) : '', company: creating.channel === 'gmail' ? (creating.fromEmail.split('@')[1] || '').split('.')[0].replace(/^\w/, (x) => x.toUpperCase()) : (creating.chatType === 'private' ? '' : creating.chatTitle), contact: { name: creating.direction === 'out' ? creating.toNames?.[0] || '' : creating.fromName, email: creating.direction === 'out' ? creating.toEmails?.[0] || '' : creating.fromEmail || '', phone: '', title: '' } }}
          onCreated={({ accountId, contactId }) => { dispatch({ type: 'attachImport', id: creating.id, accountId, contactId }) }}
          onClose={() => setCreating(null)} />
      )}
    </div>
  )
}

function ReviewRow({ m, now, accName, accounts, onCreate }) {
  const [acc, setAcc] = useState(m.suggestAccountId || '')
  const src = SOURCES[m.channel] || SOURCES.gmail
  const who = m.direction === 'out' ? `To ${m.toNames?.[0] || m.toEmails?.[0] || 'someone'}` : `From ${m.fromName || m.fromEmail || 'someone'}`
  const attach = () => {
    if (!acc) return
    dispatch({ type: 'attachImport', id: m.id, accountId: acc })
    toast(`Added to ${accName(acc)}`, { label: 'Open', onClick: () => { window.location.hash = `#/accounts/${acc}` } })
  }
  return (
    <li className="conn-row">
      <span className={`conn-ico sm conn-${m.channel}`} aria-hidden="true"><Icon name={src.icon} size={13} /></span>
      <div className="conn-row-text">
        <strong>{m.channel === 'gmail' ? m.subject : m.chatTitle || src.label}</strong>
        <span className="muted fine-inline">{who}{m.fromEmail && m.direction !== 'out' ? ` · ${m.fromEmail}` : ''}{m.fromHandle ? ` · ${m.fromHandle}` : ''} · {relTime(m.at, now)} · {src.label}</span>
        {m.text && <span className="conn-snippet">{m.text}</span>}
        {m.suggestAccountId && <span className="conn-hint">Looks like {accName(m.suggestAccountId)}{m.how === 'domain' ? ' (same email domain)' : m.how === 'name' ? ' (named in the chat)' : ''}</span>}
      </div>
      <div className="conn-row-actions">
        <label className="sr-only" htmlFor={`imp-${m.id}`}>Company for this message</label>
        <select id={`imp-${m.id}`} value={acc} onChange={(e) => setAcc(e.target.value)}>
          <option value="">Pick a company…</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <button type="button" className="btn btn-sm btn-primary" onClick={attach} disabled={!acc}>Add to deal</button>
        <button type="button" className="btn btn-sm" onClick={onCreate}>Create opportunity</button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => { dispatch({ type: 'ignoreImport', id: m.id }); toast('Ignored') }}>Ignore</button>
      </div>
    </li>
  )
}
