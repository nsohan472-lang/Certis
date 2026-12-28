import { useEffect, useRef, useState } from 'react'
import { dispatch, getState, go, openPerson, toast, useClickOutside, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { SUGGESTIONS, chatTitle, respond } from './lib/agent.js'
import { uid } from './lib/store.js'
import { MicButton } from './Voice.jsx'

export const THINK_MS = 700
const running = new Map() // chatId -> timer, so Stop can cancel a reply

// Starts a chat (or continues one) and runs the assistant. Used by the chat page and the account page.
export function sendMessage({ chatId, text, attachment, scopeAccountId, stay }) {
  let id = chatId
  if (!id) {
    id = uid('chat')
    dispatch({ type: 'addChat', chat: { id, title: chatTitle(text), messages: [], pending: null, scopeAccountId: scopeAccountId || null, createdAt: Date.now() } })
    if (!stay) go(`/chat/${id}`)
  }
  const chat = getState().chats.find((c) => c.id === id)
  dispatch({ type: 'appendMessage', chatId: id, message: { id: uid('msg'), role: 'user', text, attachment: attachment ? { name: attachment.name } : null } })
  const agentMsgId = uid('msg')
  const preview = respond(getState(), { text, attachment, chat, scopeAccountId: chat.scopeAccountId })
  dispatch({ type: 'appendMessage', chatId: id, message: { id: agentMsgId, role: 'agent', status: 'working', steps: (preview.steps || []).map((s) => ({ ...s, done: false })), blocks: [] } })
  const timer = setTimeout(() => {
    running.delete(id)
    // Recompute against the latest state, then apply what the assistant does.
    const live = getState().chats.find((c) => c.id === id)
    const r = respond(getState(), { text, attachment, chat: live, scopeAccountId: live?.scopeAccountId })
    if (r.actions?.length) dispatch(r.actions)
    dispatch([
      { type: 'updateMessage', chatId: id, messageId: agentMsgId, patch: { status: 'done', steps: (r.steps || []).map((s) => ({ ...s, done: true })), blocks: r.blocks } },
      { type: 'setChatPending', chatId: id, pending: r.pending ?? null },
    ])
  }, THINK_MS)
  running.set(id, { timer, agentMsgId })
  return id
}

export function stopReply(chatId) {
  const r = running.get(chatId)
  if (!r) return
  clearTimeout(r.timer)
  running.delete(chatId)
  dispatch({ type: 'updateMessage', chatId, messageId: r.agentMsgId, patch: { status: 'stopped', steps: [], blocks: [{ type: 'text', text: 'Stopped. Nothing was changed.' }] } })
}

export function ChatView({ chatId }) {
  const state = useStore()
  const chat = chatId ? state.chats.find((c) => c.id === chatId) : null
  const [menu, setMenu] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const menuRef = useClickOutside(() => setMenu(false))
  const endRef = useRef(null)
  const count = chat?.messages.length || 0
  const lastStatus = chat?.messages[count - 1]?.status
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'end' }) }, [count, lastStatus])

  if (chatId && !chat) {
    return <div className="center-empty"><p>This chat was deleted or doesn't exist.</p><a className="btn" href="#/chat">Start a new chat</a></div>
  }
  const working = chat?.messages.some((m) => m.status === 'working')
  const scope = chat?.scopeAccountId ? state.accounts.find((a) => a.id === chat.scopeAccountId) : null

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(window.location.href) } catch { /* clipboard blocked */ }
    toast('Link copied')
  }

  return (
    <div className="chat-page">
      <header className="topbar">
        {chat ? (
          <div className="row gap" ref={menuRef}>
            <Icon name="chat" />
            {renaming ? (
              <form onSubmit={(e) => { e.preventDefault(); const v = e.target.elements.t.value.trim(); if (v) dispatch({ type: 'renameChat', chatId, title: v }); setRenaming(false) }}>
                <input name="t" autoFocus defaultValue={chat.title} aria-label="Chat title" onBlur={(e) => e.target.form.requestSubmit()} className="inline-input" />
              </form>
            ) : <h1 className="title-sm">{chat.title}</h1>}
            <button className="icon-btn" aria-label="Chat options" aria-expanded={menu} onClick={() => setMenu((m) => !m)}><Icon name="dots" /></button>
            {menu && (
              <div className="menu" role="menu" style={{ top: 30, left: 20 }}>
                <button role="menuitem" onClick={() => { setMenu(false); setRenaming(true) }}>Rename</button>
                <button role="menuitem" className="danger" onClick={() => { setMenu(false); dispatch({ type: 'deleteChat', chatId }); go('/chat'); toast('Chat deleted') }}>Delete chat</button>
              </div>
            )}
          </div>
        ) : <span />}
        <div className="row gap">
          <button className="icon-btn" aria-label="Copy link" onClick={copyLink}><Icon name="link" /></button>
          <a className="btn" href="#/chat"><Icon name="plus" /> New chat</a>
        </div>
      </header>

      <div className="chat-scroll">
        {!chat ? (
          <div className="ideas">
            <p className="muted">Some ideas...</p>
            <ul>
              {SUGGESTIONS.map((s) => (
                <li key={s}><button className="idea" onClick={() => sendMessage({ text: s })}>{s}</button></li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="thread">
            {chat.messages.map((m) => <Message key={m.id} m={m} chatId={chat.id} />)}
            <div ref={endRef} />
          </div>
        )}
      </div>

      <Composer working={working} scope={scope} onStop={() => stopReply(chatId)}
        onSend={(text, attachment) => sendMessage({ chatId: chat?.id, text, attachment })} />
    </div>
  )
}

export function Composer({ onSend, working, onStop, scope, placeholder = 'Ask Certis', compact, inputId = 'composer-input', onPickChat }) {
  const state = useStore()
  const [text, setText] = useState('')
  const [file, setFile] = useState(null)
  const [history, setHistory] = useState(false)
  const fileRef = useRef(null)
  const taRef = useRef(null)
  const histRef = useClickOutside(() => setHistory(false))
  // What the mic heard goes into the box, to check or edit before sending.
  const heard = (t) => { setText((prev) => (prev.trim() ? `${prev.trim()} ${t}` : t)); setTimeout(() => taRef.current?.focus(), 0) }

  const pickFile = async (f) => {
    if (!f) return
    let content = null
    if (/^text\/|\.(txt|md|csv)$/i.test(f.type || f.name) || /\.(txt|md|csv)$/i.test(f.name)) content = await f.text()
    setFile({ name: f.name, text: content })
  }
  const submit = () => {
    const v = text.trim()
    if (!v || working) return
    onSend(v, file)
    setText(''); setFile(null)
  }
  return (
    <div className={`composer ${compact ? 'compact' : ''}`}>
      {scope && <div className="scope-chip"><Icon name="building" size={12} /> {scope.name}</div>}
      {file && (
        <div className="file-chip"><Icon name="doc" size={12} /> {file.name}
          <button className="icon-btn tiny" aria-label={`Remove ${file.name}`} onClick={() => setFile(null)}><Icon name="x" size={11} /></button>
        </div>
      )}
      <label htmlFor={inputId} className="sr-only">Message</label>
      <textarea ref={taRef} id={inputId} rows={1} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }} />
      <div className="composer-bar">
        <div className="row gap" ref={histRef}>
          <button className="icon-btn" aria-label="Recent chats" aria-expanded={history} onClick={() => setHistory((h) => !h)}><Icon name="history" /></button>
          {history && (
            <div className="menu history-menu" role="menu">
              <div className="nav-label">Recent chats</div>
              {state.chats.length ? state.chats.slice(0, 8).map((c) => (
                <button key={c.id} role="menuitem" onClick={() => { setHistory(false); onPickChat ? onPickChat(c.id) : go(`/chat/${c.id}`) }}>{c.title}</button>
              )) : <div className="empty-mini muted">No chats yet</div>}
            </div>
          )}
        </div>
        <div className="row gap">
          <input ref={fileRef} type="file" hidden accept=".txt,.md,.csv,.pdf,text/plain,application/pdf" data-testid="attach-input"
            onChange={(e) => { pickFile(e.target.files[0]); e.target.value = '' }} />
          <MicButton onText={heard} label="Ask by voice" className="composer-mic" />
          <button className="icon-btn" aria-label="Attach a file" onClick={() => fileRef.current.click()}><Icon name="clip" /></button>
          {working
            ? <button className="send stop" aria-label="Stop" onClick={onStop}><Icon name="stop" /></button>
            : <button className="send" aria-label="Send" disabled={!text.trim()} onClick={submit}><Icon name="send" /></button>}
        </div>
      </div>
    </div>
  )
}

export function Message({ m, chatId }) {
  if (m.role === 'user') {
    return (
      <div className="msg-user">
        {m.attachment && <div className="file-chip small"><Icon name="doc" size={12} /> {m.attachment.name}</div>}
        <div className="bubble">{m.text}</div>
      </div>
    )
  }
  return (
    <div className="msg-agent" aria-busy={m.status === 'working'}>
      <div className="agent-name"><Icon name="spark" size={12} className="spark" /> Certis</div>
      {m.status === 'working' && !m.steps.length && <div className="muted thinking">Thinking…</div>}
      {m.steps.map((s, i) => (
        <div key={i} className="step"><Icon name="search" size={12} /> {s.done ? <>Retrieved <span className="muted">{s.label}</span></> : 'Retrieving…'}</div>
      ))}
      {m.blocks.map((b, i) => <Block key={i} b={b} chatId={chatId} messageId={m.id} blocks={m.blocks} index={i} />)}
    </div>
  )
}

export function Rich({ text }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  return <>{parts.map((p, i) => (p.startsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>))}</>
}

const PEOPLE_LABELS = { title: 'Job title', phone: 'Phone', linkedin: 'LinkedIn', location: 'Location' }
const FIELD_LABELS = { industry: 'Industry', revenue: 'Revenue', headcount: 'Headcount', lastFunding: 'Last funding', website: 'Website', linkedin: 'LinkedIn' }
const ENTITY_ROUTE = { account: (id) => `/accounts/${id}`, opportunity: () => '/opportunities', meeting: (id) => `/meetings/${id}` }

function Block({ b, chatId, messageId, blocks, index }) {
  const state = useStore()
  const patchBlock = (patch) => dispatch({ type: 'updateMessage', chatId, messageId, patch: { blocks: blocks.map((x, i) => (i === index ? { ...x, ...patch } : x)) } })
  switch (b.type) {
    case 'text': return <p><Rich text={b.text} /></p>
    case 'bullets': return <ul>{b.items.map((t, i) => <li key={i}><Rich text={t} /></li>)}</ul>
    case 'list': return <ol>{b.items.map((t, i) => <li key={i}>{t}</li>)}</ol>
    case 'entities':
      return (
        <div className="entities">
          {b.items.map((e, i) => (
            <span key={e.id} className="row gap-sm">
              {i > 0 && <span className="muted">›</span>}
              <a className="entity" href={`#${ENTITY_ROUTE[e.kind](e.id)}`}><Icon name={e.kind === 'account' ? 'building' : e.kind === 'meeting' ? 'calendar' : 'rings'} size={12} /> {e.label}</a>
            </span>
          ))}
        </div>
      )
    case 'taskCreated':
      return <div className="task-created"><Icon name="check" size={13} /> <span>Task created</span> <span className="muted">{b.title}</span></div>
    case 'enrich':
      return (
        <div className="cards">
          {b.items.map((it) => {
            const entries = state.activity.filter((e) => e.accountId === it.accountId && e.undo && /enriched/.test(e.text))
            const latest = entries[0]
            return (
              <div key={it.accountId} className="card">
                <a href={`#/accounts/${it.accountId}`} className="entity"><Icon name="building" size={12} /> {it.name}</a>
                <span className="muted"> filled: {it.fields.map((f) => FIELD_LABELS[f] || f).join(', ')}</span>
                {latest && !latest.undone
                  ? <button className="btn btn-sm" onClick={() => { dispatch({ type: 'undoActivity', id: latest.id }); toast(`Undid changes to ${it.name}`) }}><Icon name="undo" size={12} /> Undo</button>
                  : <span className="pill">Undone</span>}
              </div>
            )
          })}
        </div>
      )
    case 'draft': {
      const send = () => {
        patchBlock({ status: 'sent' })
        if (b.taskId && state.tasks.some((t) => t.id === b.taskId && !t.done)) dispatch({ type: 'toggleTask', id: b.taskId })
        dispatch({ type: 'logActivity', accountId: b.accountId, text: `approved and sent an email to ${b.to.split(' <')[0]}: "${b.subject}" (simulated send)` })
        toast('Email approved and sent (simulated)')
      }
      return (
        <div className={`draft card-col status-${b.status}`} aria-label={`Draft email to ${b.to}`}>
          <div className="draft-head"><Icon name="mail" size={13} /> <strong>Draft</strong> <span className="muted">needs your approval</span>
            {b.status !== 'pending' && <span className="pill">{b.status === 'sent' ? 'Sent' : 'Discarded'}</span>}</div>
          <div className="draft-row"><span className="muted">To</span> {b.to}</div>
          <div className="draft-row"><span className="muted">Subject</span> {b.subject}</div>
          {b.status === 'pending'
            ? <textarea aria-label="Email body" value={b.body} rows={5} onChange={(e) => patchBlock({ body: e.target.value })} />
            : <pre className="draft-body">{b.body}</pre>}
          {b.status === 'pending' && (
            <div className="row gap">
              <button className="btn btn-primary btn-sm" onClick={send}>Approve &amp; send</button>
              <button className="btn btn-sm" onClick={() => patchBlock({ status: 'discarded' })}>Discard</button>
            </div>
          )}
        </div>
      )
    }
    case 'outbox': {
      const n = state.outbox.filter((d) => d.status === 'pending').length
      return <div className="card"><Icon name="inbox" size={13} /> <span>{n} message{n === 1 ? '' : 's'} waiting for your approval</span><a className="btn btn-sm" href="#/messages">Review in Messages</a></div>
    }
    case 'peopleEnrich': {
      const entries = state.activity.filter((e) => e.batchId === b.batchId && e.undo)
      const undone = entries.length > 0 && entries.every((e) => e.undone)
      return (
        <div className="cards">
          {b.items.map((it) => (
            <div key={it.id} className="card">
              <button className="entity" onClick={() => openPerson(it.id)}><Icon name="person" size={12} /> {it.name}</button>
              <span className="muted"> filled: {it.fields.map((f) => PEOPLE_LABELS[f] || f).join(', ')}</span>
            </div>
          ))}
          {entries.length > 0 && (undone ? <span className="pill">Undone</span>
            : <button className="btn btn-sm" style={{ width: 'fit-content' }} onClick={() => { dispatch({ type: 'undoBatch', batchId: b.batchId }); toast('Enrich undone') }}><Icon name="undo" size={12} /> Undo all</button>)}
        </div>
      )
    }
    default: return null
  }
}
