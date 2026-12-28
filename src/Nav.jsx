// The navigation chrome: colour-coded menu groups, the bell and inbox windows next to your name,
// and Ask Certis as a floating button with a chat window (and the guided tour). Windows are drawn in a portal
// with fixed positions, so the sidebar's scroll area can never cut them off.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { dispatch, getState, go, toast, useNow, useRoute, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { relTime } from './lib/store.js'
import { SUGGESTIONS } from './lib/agent.js'
import { Composer, Message, sendMessage, stopReply } from './Chat.jsx'
import { MASCOT_IMG } from './Mascot.jsx'
import { dismissTourPrompt, startTour, useTour } from './Guide.jsx'
import { speak, stopSpeaking } from './Voice.jsx'

// ---------- colours: every route has its own hue (each passes 3:1 on its tint) ----------
export const NAV_COLOR = {
  '/notifications': '#b45309', '/messages': '#0f766e', '/outreach': '#0284c7',
  '/accounts': '#2563eb', '/opportunities': '#059669', '/contacts': '#7c3aed',
  '/dashboards': '#4f46e5', '/stories': '#c026d3',
  '/tasks': '#16a34a', '/meetings': '#0369a1',
  '/chat': '#2b2f77', '/settings': '#52525b',
}
export const colorFor = (path) => NAV_COLOR[path] || '#4f46e5'

// The menu groups. Each item: [path, icon, label].
export const NAV_GROUPS = [
  { id: 'insights', label: 'Insights', icon: 'chart', color: '#7c3aed', items: [['/dashboards', 'chart', 'Dashboards'], ['/stories', 'film', 'Case story']] },
  { id: 'work', label: 'My work', icon: 'check', color: '#b45309', items: [['/tasks', 'check', 'Tasks & meetings'], ['/outreach', 'mail', 'Outreach']] },
]
export const groupOf = (path) => NAV_GROUPS.find((g) => g.items.some(([p]) => p === path))?.id

// ---------- where a route sits in the menu ----------
// Any route maps to one sidebar item; its group is the one that is open.
export function navPathOf(route) {
  const [, section = 'accounts'] = route.split('/')
  if (section === 'accounts' || section === 'contacts' || section === 'people' || section === 'opportunities' || !section) return '/opportunities'
  if (section === 'meetings' || section === 'tasks') return '/tasks'
  if (section === 'dashboards') return '/dashboards'
  return `/${section}`
}
export const groupFor = (route) => NAV_GROUPS.find((g) => g.items.some(([p]) => p === navPathOf(route))) || null
// Kept for the tour: the group of the page it opens is now open by itself.
export function openNavFor() {}

// ---------- the section tabs along the top of a page ----------
export function SectionTabs({ route }) {
  const g = groupFor(route)
  const here = navPathOf(route)
  const ref = useRef(null)
  // On a narrow screen the strip scrolls: keep the page you are on in view.
  useEffect(() => {
    const on = ref.current?.querySelector('.sec-tab.on')
    const strip = ref.current
    if (on && strip && strip.scrollWidth > strip.clientWidth) strip.scrollTo({ left: Math.max(0, on.offsetLeft - 64), behavior: 'auto' })
  }, [here])
  if (!g) return null
  return (
    <nav ref={ref} className="sec-tabs" aria-label={`${g.label} pages`} style={{ '--gc': g.color }}>
      <span className="sec-label"><Icon name={g.icon} size={13} /> {g.label}</span>
      <span className="sec-sep" aria-hidden="true" />
      {g.items.map(([p, ic, label]) => (
        <a key={p} href={`#${p}`} className={`sec-tab${p === here ? ' on' : ''}`} style={{ '--c': colorFor(p) }} aria-current={p === here ? 'page' : undefined}>
          <span className="sec-ico" aria-hidden="true"><Icon name={ic} size={12} /></span>{label}
        </a>
      ))}
    </nav>
  )
}

// A coloured icon tile used by menu items and buttons.
export function Tile({ icon, color, size = 14 }) {
  return <span className="nav-ico" style={{ '--c': color }} aria-hidden="true"><Icon name={icon} size={size} /></span>
}

// ---------- a window anchored to a button, drawn in a portal ----------
export function Popover({ anchor, open, onClose, label, width = 380, className = '', children, role = 'dialog' }) {
  const panel = useRef(null)
  const [pos, setPos] = useState(null)
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const r = anchor.current?.getBoundingClientRect()
      if (!r) return
      const vw = window.innerWidth
      const w = Math.min(width, vw - 16)
      const left = Math.max(8, Math.min(r.left, vw - w - 8))
      setPos({ top: r.bottom + 8, left, width: w, maxHeight: Math.max(200, window.innerHeight - r.bottom - 24) })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [open, anchor, width])
  useEffect(() => {
    if (!open) return
    const down = (e) => {
      if (panel.current?.contains(e.target) || anchor.current?.contains(e.target)) return
      onClose()
    }
    const key = (e) => { if (e.key === 'Escape') { onClose(); anchor.current?.focus() } }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key) }
  }, [open, onClose, anchor])
  useEffect(() => { if (open && pos) panel.current?.querySelector('[data-autofocus], a[href], button')?.focus({ preventScroll: true }) }, [open, !!pos]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!open || !pos) return null
  return createPortal(
    <div ref={panel} className={`popover ${className}`} role={role} aria-label={label} style={pos}>{children}</div>,
    document.body,
  )
}

// ---------- the bell: notifications window ----------
export function NotifButton({ compact }) {
  const state = useStore()
  const now = useNow()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const unread = state.notifications.filter((n) => !n.read).length
  const list = state.notifications.filter((n) => !unreadOnly || !n.read).slice(0, 8)
  const close = () => setOpen(false)
  const pick = (n) => { close(); dispatch({ type: 'markNotificationRead', id: n.id }) }
  return (
    <>
      <button ref={ref} type="button" className={`top-ico${compact ? ' compact' : ''}`} style={{ '--c': NAV_COLOR['/notifications'] }} data-nav="/notifications"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="bell" size={17} />
        {unread > 0 && <span className="top-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
      </button>
      <Popover anchor={ref} open={open} onClose={close} label="Notifications" className="pop-notif">
        <div className="pop-head">
          <strong>Notifications</strong>
          <div className="pop-seg" role="group" aria-label="Show">
            <button type="button" aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)}>All</button>
            <button type="button" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)}>Unread {unread || ''}</button>
          </div>
          <span className="grow" />
          {unread > 0 && <button type="button" className="link-btn" onClick={() => dispatch({ type: 'markNotificationsRead' })}>Mark all read</button>}
        </div>
        <div className="pop-list">
          {list.length ? list.map((n) => (
            <a key={n.id} href={n.link || '#/notifications'} className={`pop-row${n.read ? '' : ' unread'}`} onClick={() => pick(n)}>
              <Tile icon={notifIcon(n.text)} color={notifColor(n.text)} size={15} />
              <span className="pop-text"><span>{n.text}</span><span className="muted">{relTime(n.at, now)}</span></span>
              {!n.read && <span className="pop-dot" aria-label="Unread" />}
            </a>
          )) : <p className="pop-empty muted">{unreadOnly ? 'No unread notifications.' : 'You’re all caught up.'}</p>}
        </div>
        <a className="pop-foot" href="#/notifications" onClick={close}>See all notifications</a>
      </Popover>
    </>
  )
}
const notifIcon = (t) => (/won|win/i.test(t) ? 'check' : /draft|message|reminder|greet/i.test(t) ? 'mail' : /meeting|call/i.test(t) ? 'calendar' : /task|due/i.test(t) ? 'check' : 'bell')
const notifColor = (t) => (/won|win/i.test(t) ? '#059669' : /draft|message|reminder|greet/i.test(t) ? '#0f766e' : /meeting|call/i.test(t) ? '#0369a1' : /task|due/i.test(t) ? '#16a34a' : '#b45309')

// ---------- the inbox: drafts waiting for approval ----------
export function MsgButton({ compact }) {
  const state = useStore()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const pending = state.outbox.filter((d) => d.status === 'pending')
  const name = (id) => state.contacts.find((c) => c.id === id)?.name || 'Deleted person'
  const close = () => setOpen(false)
  return (
    <>
      <button ref={ref} type="button" className={`top-ico${compact ? ' compact' : ''}`} style={{ '--c': NAV_COLOR['/messages'] }} data-nav="/messages"
        aria-label={pending.length ? `Messages, ${pending.length} waiting for approval` : 'Messages'} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="inbox" size={17} />
        {pending.length > 0 && <span className="top-count teal" aria-hidden="true">{pending.length > 99 ? '99+' : pending.length}</span>}
      </button>
      <Popover anchor={ref} open={open} onClose={close} label="Messages" width={400} className="pop-msg">
        <div className="pop-head col">
          <strong>Messages</strong>
          <span className="muted">{pending.length ? `${pending.length} draft${pending.length === 1 ? ' is' : 's are'} waiting for your approval. Nothing is sent until you approve it.` : 'No drafts are waiting. Nothing is sent until you approve it.'}</span>
        </div>
        <div className="pop-list">
          {pending.slice(0, 6).map((d) => (
            <a key={d.id} href="#/messages" className="pop-row" onClick={close}>
              <Tile icon={d.channel === 'email' ? 'mail' : 'whatsapp'} color={d.channel === 'email' ? '#0f766e' : '#15803d'} size={15} />
              <span className="pop-text"><strong>{name(d.contactId)}</strong><span className="truncate">{d.subject || d.body.split('\n')[0] || 'Empty draft'}</span></span>
              <span className="pop-review">Review</span>
            </a>
          ))}
        </div>
        <a className="pop-foot" href="#/messages" onClick={close}>Open Messages</a>
      </Popover>
    </>
  )
}

// ---------- Ask Certis: floating button + chat window ----------
let dock = { open: false, chatId: null }
const dl = new Set()
function setDock(patch) { dock = { ...dock, ...patch }; dl.forEach((l) => l()) }
export const useDock = () => useSyncExternalStore((l) => { dl.add(l); return () => dl.delete(l) }, () => dock)
export const closeDock = () => setDock({ open: false })
// Opening from an account page starts a chat about that account, unless one is already open about it.
export function openDock(scopeAccountId = null) {
  const chat = dock.chatId && getState().chats.find((c) => c.id === dock.chatId)
  const same = chat && (chat.scopeAccountId || null) === (scopeAccountId || null)
  setDock({ open: true, chatId: same ? dock.chatId : null })
}

// Ask something about an account in the chat window, without leaving the page.
export function askInDock(text, scopeAccountId) {
  const id = sendMessage({ text, scopeAccountId, stay: true })
  setDock({ open: true, chatId: id })
}

function pageAccount(route) {
  const [, section, id] = route.split('/')
  return section === 'accounts' && id ? id : null
}

export function AskCertis() {
  const route = useRoute()
  const d = useDock()
  const [, section] = route.split('/')
  const onChatPage = !section || section === 'chat'
  const scopeId = pageAccount(route)
  const { seen } = useTour()
  useEffect(() => { if (onChatPage && d.open) closeDock() }, [onChatPage, d.open])
  if (onChatPage) return null
  return (
    <>
      {d.open && <ChatDock scopeId={scopeId} />}
      <button type="button" className={`ask-fab${d.open ? ' open' : ''}`} data-nav="/chat" aria-expanded={d.open} aria-controls="ask-certis"
        aria-label={d.open ? 'Close Ask Certis' : seen ? 'Ask Certis' : 'Ask Certis. New: take the guided tour'} onClick={() => (d.open ? closeDock() : openDock(scopeId))}>
        {d.open ? <Icon name="x" size={20} /> : <img src={MASCOT_IMG} alt="" />}
        {!d.open && <span className="ask-fab-label">Ask Certis</span>}
        {!d.open && !seen && <span className="ask-fab-dot" aria-hidden="true" />}
      </button>
    </>
  )
}

function ChatDock({ scopeId }) {
  const state = useStore()
  const d = useDock()
  const endRef = useRef(null)
  const panel = useRef(null)
  const chat = d.chatId ? state.chats.find((c) => c.id === d.chatId) : null
  const scope = chat ? state.accounts.find((a) => a.id === chat.scopeAccountId) : state.accounts.find((a) => a.id === scopeId)
  const working = chat?.messages.some((m) => m.status === 'working')
  const count = chat?.messages.length || 0
  const lastStatus = chat?.messages[count - 1]?.status
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'end' }) }, [count, lastStatus])
  useEffect(() => {
    panel.current?.querySelector('textarea')?.focus()
    const key = (e) => { if (e.key === 'Escape' && panel.current?.contains(document.activeElement)) { closeDock(); document.querySelector('.ask-fab')?.focus() } }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])
  const { seen } = useTour()
  // Speak replies: reads each new answer aloud with Sarvam's voice. Off unless turned on; remembered.
  const [talk, setTalk] = useState(() => { try { return localStorage.getItem('certis-speak') === '1' } catch { return false } })
  const spoken = useRef(chat?.messages[count - 1]?.id || null)
  const last = chat?.messages[count - 1]
  useEffect(() => {
    if (!last || last.role !== 'agent' || last.status !== 'done' || spoken.current === last.id) return
    spoken.current = last.id
    if (!talk) return
    const text = (last.blocks || []).filter((b) => b.type === 'text' && b.text).map((b) => b.text).join(' ')
    speak(text).catch((e) => toast(e.message))
  }, [last?.id, last?.status, talk]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => stopSpeaking(), [])
  const toggleTalk = () => {
    const next = !talk
    setTalk(next)
    try { localStorage.setItem('certis-speak', next ? '1' : '0') } catch { /* private mode */ }
    if (!next) stopSpeaking()
    toast(next ? 'Certis will read its answers aloud' : 'Certis will stay quiet')
  }
  // The tour needs the whole screen, so the chat window closes first.
  const tour = () => { closeDock(); setTimeout(() => startTour(0), 0) }
  const send = (text, attachment) => {
    const id = sendMessage({ chatId: chat?.id, text, attachment, scopeAccountId: chat ? undefined : scope?.id, stay: true })
    if (!chat) setDock({ chatId: id })
  }
  const ideas = scope
    ? [`Summarize ${scope.name}`, `What are the next steps for ${scope.name}?`, `Draft a follow-up for ${scope.name}`]
    : SUGGESTIONS.slice(0, 4)
  return (
    <section ref={panel} id="ask-certis" className="ask-dock" role="dialog" aria-label="Ask Certis">
      <header className="ask-head">
        <img src={MASCOT_IMG} alt="" className="ask-avatar" />
        <span className="ask-title"><strong>Ask Certis</strong><span className="muted">{chat ? chat.title : scope ? `About ${scope.name}` : 'Ask about your pipeline'}</span></span>
        <button type="button" className={`icon-btn ask-talk${talk ? ' on' : ''}`} aria-pressed={talk} aria-label="Speak replies" title={talk ? 'Speaking replies: on' : 'Speak replies'} onClick={toggleTalk}><Icon name="speaker" /></button>
        <button type="button" className="icon-btn" aria-label="Take the guided tour" title="Take the guided tour" onClick={tour}><Icon name="play" /></button>
        <button type="button" className="icon-btn" aria-label="New chat" onClick={() => setDock({ chatId: null })}><Icon name="plus" /></button>
        <button type="button" className="icon-btn" aria-label="Open full view" onClick={() => { closeDock(); go(chat ? `/chat/${chat.id}` : '/chat') }}><Icon name="expand" /></button>
        <button type="button" className="icon-btn" aria-label="Close Ask Certis" onClick={() => { closeDock(); document.querySelector('.ask-fab')?.focus() }}><Icon name="x" /></button>
      </header>
      <div className="ask-body">
        {!chat ? (
          <div className="ask-ideas">
            <div className="ask-tour" role="group" aria-label="Guided tour">
              <span className="ask-tour-ico" aria-hidden="true"><Icon name="play" size={14} /></span>
              <span className="grow"><strong>{seen ? 'Take the tour again' : 'New look? Take the tour'}</strong><span className="muted">A one-minute walk through what’s new and where things are.</span></span>
              <button type="button" className="btn btn-primary btn-sm" onClick={tour}>Start the tour</button>
              {!seen && <button type="button" className="link-btn ask-tour-skip" onClick={dismissTourPrompt}>Not now</button>}
            </div>
            <p className="muted">{scope ? `I can see ${scope.name}. Try:` : 'Some ideas…'}</p>
            {ideas.map((s) => <button key={s} type="button" className="idea" onClick={() => send(s)}>{s}</button>)}
          </div>
        ) : (
          <div className="thread">
            {chat.messages.map((m) => <Message key={m.id} m={m} chatId={chat.id} />)}
            <div ref={endRef} />
          </div>
        )}
      </div>
      <div className="ask-foot">
        <Composer compact inputId="ask-input" onPickChat={(id) => setDock({ chatId: id })} working={working} scope={scope} onStop={() => chat && stopReply(chat.id)} onSend={send}
          placeholder={scope ? `Ask about ${scope.name}` : 'Ask Certis'} />
        <p className="ask-note muted">Certis drafts. You approve before anything reaches a customer.</p>
      </div>
    </section>
  )
}
