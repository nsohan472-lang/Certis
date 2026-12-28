import { useEffect, useRef, useState } from 'react'
import { dismissToast, dispatch, go, openPerson, useClickOutside, useNow, useRoute, useStore, useToasts } from './hooks.js'
import { Icon, Logo } from './icons.jsx'
import { search } from './lib/store.js'
import { ChatView } from './Chat.jsx'
import { AccountsView } from './Accounts.jsx'
import { AccountDetail } from './AccountDetail.jsx'
import { OpportunitiesPage, ContactsPage, TasksPage, MeetingsPage, NotesPage, NotificationsPage, SettingsPage, DeletedPage } from './Pages.jsx'
import { CreateAccountModal } from './Accounts.jsx'
import { RecordModal } from './RecordModal.jsx'
import { CreatePersonModal, PersonOverlay, PersonPage } from './Person.jsx'
import { GroupView, GroupsPage, NewGroupModal } from './Groups.jsx'
import { DashboardsPage, DuplicatesPage, InviteModal, MessagesPage, SearchPage } from './Extras.jsx'
import { findDuplicates } from './lib/people.js'
import { StoriesPage, StoryBoard } from './Story.jsx'
import { CyclesPage } from './Cycles.jsx'
import { RivalDeal, RivalsPage } from './Rivals.jsx'
import { ArticlePage, LearnPage, PrepPage } from './Learn.jsx'
import { NewProjectPage, ProjectPage, ResourcesPage } from './Resources.jsx'
import { FestivalCompose, OutreachPage, OutreachRunner } from './Outreach.jsx'
import { REPORT_PAGES } from './Reports.jsx'
import { CelebrationWatcher, CertisBuddy, LoginMascot, MascotLayer, welcome } from './Mascot.jsx'
import { REAL_AUTH, authMessage, signInWithGoogle, signOutGoogle } from './auth.js'
import { setDrawer, useDrawer, useMedia, useNarrow } from './mobile.js'
import { GuidePage, Tour, TourPrompt, startTour, useNavTip, useTour } from './Guide.jsx'

export default function App() {
  const state = useStore()
  const route = useRoute()
  if (!state.user) return <><Login /><Toasts /></>
  const [, section, id, sub, extra] = route.split('/')
  let page
  switch (section) {
    case 'accounts': page = id ? <AccountDetail id={id} key={id} /> : <AccountsView />; break
    case 'opportunities': page = <OpportunitiesPage />; break
    case 'contacts': page = <ContactsPage />; break
    case 'tasks': page = <TasksPage />; break
    case 'meetings': page = <MeetingsPage focusId={id} />; break
    case 'notes': page = <NotesPage focusId={id} />; break
    case 'notifications': page = <NotificationsPage />; break
    case 'settings': page = <SettingsPage />; break
    case 'deleted': page = <DeletedPage />; break
    case 'groups': page = id ? <GroupView id={id} viewId={sub} key={id} /> : <GroupsPage />; break
    case 'people': page = <PersonPage id={id} key={id} />; break
    case 'search': page = <SearchPage initial={decodeURIComponent(id || '')} key={id || 'search'} />; break
    case 'messages': page = <MessagesPage />; break
    case 'duplicates': page = <DuplicatesPage />; break
    case 'dashboards': {
      const Report = REPORT_PAGES[id]
      page = id === 'cycles' ? <CyclesPage /> : Report ? <Report key={id} /> : <DashboardsPage />
      break
    }
    case 'rivals': page = id ? <RivalDeal id={id} key={id} /> : <RivalsPage />; break
    case 'guide': page = <GuidePage />; break
    case 'outreach': page = id === 'festivals' && sub ? <FestivalCompose festKey={sub} key={sub} /> : <OutreachPage tab={id || 'reminders'} key={id || 'reminders'} />; break
    case 'resources': page = id === 'new' ? <NewProjectPage accountId={sub} oppId={extra} key={`${sub || 'new'}-${extra || ''}`} /> : id ? <ProjectPage id={id} key={id} /> : <ResourcesPage />; break
    case 'learn': page = id === 'prep' ? <PrepPage accountId={sub} key={sub} /> : id ? <ArticlePage id={id} from={sub} key={`${id}-${sub || ''}`} /> : <LearnPage />; break
    case 'stories': page = id ? <StoryBoard id={id} autoplay={sub === 'play'} key={`${id}-${sub || ''}`} /> : <StoriesPage />; break
    default: page = <ChatView chatId={id} key={id || 'home'} />
  }
  return (
    <div className="shell">
      <Sidebar section={section || 'chat'} id={id} />
      <main className="main">
        <MobileBar />
        {page}
      </main>
      <PersonOverlay />
      <Tour />
      <OutreachRunner />
      <CelebrationWatcher />
      <MascotLayer />
      <Toasts />
    </div>
  )
}

function Toasts() {
  const toasts = useToasts()
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          <span>{t.text}</span>
          {t.action && <button className="toast-btn" onClick={() => { dismissToast(t.id); t.action.onClick() }}>{t.action.label}</button>}
        </div>
      ))}
    </div>
  )
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function Login() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const small = useMedia('(max-width: 860px)')
  const signIn = (user) => { dispatch({ type: 'login', user }); go('/chat') }
  const google = async () => {
    if (!REAL_AUTH) {
      signIn({ name: 'Asha Rao', email: 'asha.rao@example.in' })
      try { if (localStorage.getItem('certis-welcome-demo') === '1') welcome('Asha Rao') } catch { /* private mode */ }
      return
    }
    setBusy(true); setError('')
    try { const u = await signInWithGoogle(); signIn(u); welcome(u.name) } catch (e) { setError(authMessage(e)) } finally { setBusy(false) }
  }
  const submit = (e) => {
    e.preventDefault()
    const v = email.trim()
    if (!EMAIL_RE.test(v)) { setError('Enter a work email like name@company.in'); return }
    const local = v.split('@')[0].split(/[._-]/).filter(Boolean)
    const name = local.map((p) => p[0].toUpperCase() + p.slice(1)).join(' ')
    signIn({ name: name || 'You', email: v })
  }
  return (
    <div className="login">
      <div className="login-card">
        {small && <div className="login-mascot-sm"><LoginMascot compact /></div>}
        <div className="login-brand"><Logo size={40} /><span className="login-word">Certis</span></div>
        <h1>Welcome to Certis</h1>
        <p className="muted">Sign up or log in to continue</p>
        <button className="btn btn-block" type="button" onClick={google} disabled={busy} aria-describedby={error ? 'login-error' : undefined}>
          <span className="g-dot" aria-hidden="true">G</span> {busy ? 'Opening Google…' : 'Continue with Google'}
        </button>
        {!REAL_AUTH && <>
          <div className="or"><span>or</span></div>
          <form onSubmit={submit} className="email-row" noValidate>
            <label htmlFor="login-email" className="sr-only">Work email</label>
            <input id="login-email" type="email" placeholder="Enter your work email..." value={email}
              onChange={(e) => { setEmail(e.target.value); setError('') }} aria-invalid={!!error} aria-describedby="login-error" />
            <button type="submit" className="icon-btn" aria-label="Continue with email"><Icon name="arrowRight" /></button>
          </form>
        </>}
        {error && <p id="login-error" className="error" role="alert">{error}</p>}
        {REAL_AUTH
          ? <p className="fine">Certis records your name, email and sign-in times so the team can see who tried this prototype. Everything inside the app is synthetic demo data and stays in your browser.</p>
          : <p className="fine">By continuing, you agree to the Terms &amp; Conditions and Privacy Policy. This is a prototype with synthetic data; Google sign-in is simulated.</p>}
      </div>
      <aside className="login-hero" aria-label="Meet Certis">
        {/* the big waving Certis; on small screens the panel is hidden and the badge above waves instead */}
        {!small && <LoginMascot />}
        <p className="login-hero-title">Hi, I’m Certis.</p>
        <p className="login-hero-body">I keep your deals, people and follow-ups in one place, and I cheer when you win one.</p>
      </aside>
    </div>
  )
}

// The Beta badge sits beside the logo. Clicking it explains what beta means here.
function BetaBadge() {
  const [open, setOpen] = useState(false)
  const ref = useClickOutside(() => setOpen(false))
  return (
    <span className="beta-wrap" ref={ref}>
      <button className="beta-badge" aria-expanded={open} aria-label="Certis is in beta. What does this mean?" onClick={() => setOpen((o) => !o)} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }}>Beta</button>
      {open && (
        <div className="beta-pop" role="dialog" aria-label="About the beta">
          <strong>Certis is in beta</strong>
          <p>Case story, Dashboards and the assistant are early versions. Data here is synthetic, and Gmail, Slack and WhatsApp are simulated, not connected.</p>
          <p className="muted">Nothing reaches a customer until you approve it in Messages.</p>
        </div>
      )}
    </span>
  )
}

// Defined outside Sidebar so React keeps the same links between renders (a component defined inside
// another is remounted on every render, which swallowed clicks and dropped keyboard focus).
function Item({ tip, to, icon, label, active, badge, extra }) {
  return (
    <a href={`#${to}`} className={`nav-item ${active ? 'active' : ''}`} aria-current={active ? 'page' : undefined} data-nav={to} {...tip.bind(to)}>
      <Icon name={icon} /> <span className="grow">{label}</span>{extra}{badge ? <span className="badge" aria-label={`${badge} ${label === 'Notifications' ? 'unread' : 'waiting'}`}>{badge}</span> : null}
    </a>
  )
}

function GroupLink({ g, active }) {
  return (
    <a href={`#/groups/${g.id}`} className={`nav-item ${active ? 'active' : ''}`}>
      <span className="nav-emoji" aria-hidden="true">{g.emoji}</span> <span className="grow truncate">{g.name}</span>
    </a>
  )
}

const RAIL_LABEL = { guide: 'How to use Certis', notifications: 'Notifications', messages: 'Messages', outreach: 'Outreach', stories: 'Case story', rivals: 'Rival playbook', dashboards: 'Dashboards', learn: 'Knowledge base', resources: 'Resourcing', accounts: 'Accounts', groups: 'Groups', opportunities: 'Opportunities', contacts: 'Contacts', tasks: 'Tasks', meetings: 'Meetings', notes: 'Notes', chat: 'New chat' }

function Sidebar({ section, id }) {
  const state = useStore()
  const now = useNow()
  const [menu, setMenu] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [help, setHelp] = useState(false)
  const [newGroup, setNewGroup] = useState(false)
  const [invite, setInvite] = useState(false)
  const menuRef = useClickOutside(() => setMenu(false))
  const helpRef = useClickOutside(() => setHelp(false))
  const tip = useNavTip()
  const unread = state.notifications.filter((n) => !n.read).length
  const live = state.meetings.find((m) => m.start <= now && now - m.start < 60 * 60 * 1000)
  const initials = state.user.name.split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase()
  const narrow = useNarrow()
  const drawer = useDrawer()
  const tourOpen = useTour().open
  const navRef = useRef(null)
  // Phones and tablets: the menu closes after you pick a page (unless the tour is showing it),
  // closes on Escape, and takes focus when it opens.
  useEffect(() => { if (!tourOpen) setDrawer(false) }, [section, id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!narrow || !drawer) return
    const k = (e) => { if (e.key === 'Escape' && !tourOpen) { setDrawer(false); document.querySelector('.m-menu-btn')?.focus() } }
    window.addEventListener('keydown', k)
    if (!tourOpen) navRef.current?.querySelector('a, button')?.focus()
    return () => window.removeEventListener('keydown', k)
  }, [narrow, drawer, tourOpen])
  useEffect(() => { if (!narrow) setDrawer(false) }, [narrow])
  const drawerProps = narrow ? { id: 'main-nav', ref: navRef, inert: !drawer, 'data-open': drawer ? 'true' : 'false' } : { id: 'main-nav' }

  if (collapsed && !narrow) {
    return (
      <nav className="sidebar collapsed" aria-label="Main">
        <button className="icon-btn" onClick={() => setCollapsed(false)} aria-label="Expand sidebar"><Icon name="collapse" className="flip" /></button>
        {[['guide', 'help'], ['notifications', 'bell'], ['messages', 'inbox'], ['outreach', 'mail'], ['stories', 'film'], ['rivals', 'target'], ['dashboards', 'chart'], ['learn', 'book'], ['resources', 'briefcase'], ['accounts', 'building'], ['groups', 'people'], ['opportunities', 'rings'], ['contacts', 'person'], ['tasks', 'check'], ['meetings', 'calendar'], ['notes', 'note'], ['chat', 'chat']].map(([s, ic]) => (
          <a key={s} href={`#/${s}`} className={`icon-btn ${section === s ? 'active' : ''}`} aria-label={RAIL_LABEL[s] || s} {...tip.bind(`/${s}`)}><Icon name={ic} /></a>
        ))}
        <CertisBuddy compact />
        {tip.node}
      </nav>
    )
  }

  const pending = state.outbox.filter((d) => d.status === 'pending').length
  const dups = findDuplicates(state).length
  const shared = state.groups.filter((g) => g.visibility === 'shared')
  const priv = state.groups.filter((g) => g.visibility === 'private')

  return (
    <>
    {narrow && drawer && <button type="button" className="m-scrim" aria-label="Close menu" tabIndex={-1} onClick={() => setDrawer(false)} />}
    <nav className={`sidebar${narrow ? ' drawer' : ''}`} aria-label="Main" {...drawerProps}>
      <div className="brand"><Logo size={20} /> <span className="brand-name">Certis</span> <BetaBadge />
        {narrow && <button type="button" className="icon-btn m-close" aria-label="Close menu" onClick={() => { setDrawer(false); document.querySelector('.m-menu-btn')?.focus() }}><Icon name="x" /></button>}
      </div>
      <div className="side-top" ref={menuRef}>
        <button className="user-btn" onClick={() => setMenu((m) => !m)} aria-haspopup="menu" aria-expanded={menu}>
          <span className="avatar">{initials}</span> {state.user.name}
        </button>
        <div className="row">
          <CreateMenu />
          {!narrow && <button className="icon-btn" onClick={() => setCollapsed(true)} aria-label="Collapse sidebar"><Icon name="collapse" /></button>}
        </div>
        {menu && (
          <div className="menu user-menu" role="menu">
            <button role="menuitem" onClick={() => { setMenu(false); go('/settings') }}><Icon name="gear" /> Settings</button>
            <button role="menuitem" onClick={() => { setMenu(false); go('/deleted') }}><Icon name="trash" /> Deleted items</button>
            <button role="menuitem" onClick={() => { setMenu(false); signOutGoogle(); dispatch({ type: 'logout' }); go('/') }}><Icon name="logout" /> Log out</button>
          </div>
        )}
      </div>
      <SearchBox />
      <Item tip={tip} to="/guide" icon="help" label="How to use Certis" active={section === 'guide'} />
      <TourPrompt />
      {live && (
        <a className="live-chip" href={`#/meetings/${live.id}`}>
          <span className="truncate">{live.title}</span> <span className="now">● Now</span>
        </a>
      )}
      <Item tip={tip} to="/notifications" icon="bell" label="Notifications" active={section === 'notifications'} badge={unread} />
      <Item tip={tip} to="/messages" icon="inbox" label="Messages" active={section === 'messages'} badge={pending} />
      <Item tip={tip} to="/outreach" icon="mail" label="Outreach" active={section === 'outreach'} />
      <Item tip={tip} to="/stories" icon="film" label="Case story" active={section === 'stories'} />
      <Item tip={tip} to="/rivals" icon="target" label="Rival playbook" active={section === 'rivals'} />
      <Item tip={tip} to="/dashboards" icon="chart" label="Dashboards" active={section === 'dashboards' && id !== 'cycles'} />
      <Item tip={tip} to="/dashboards/cycles" icon="clock" label="Sales cycles" active={section === 'dashboards' && id === 'cycles'} />
      <Item tip={tip} to="/learn" icon="book" label="Knowledge base" active={section === 'learn'} />
      <Item tip={tip} to="/resources" icon="briefcase" label="Resourcing" active={section === 'resources'} />
      <Item tip={tip} to="/duplicates" icon="copy" label="Duplicates" active={section === 'duplicates'} extra={dups ? <span className="count">{dups}</span> : null} />
      <div className="nav-label">Records</div>
      <Item tip={tip} to="/accounts" icon="building" label="Accounts" active={section === 'accounts'} />
      <Item tip={tip} to="/opportunities" icon="rings" label="Opportunities" active={section === 'opportunities'} />
      <Item tip={tip} to="/contacts" icon="person" label="Contacts" active={section === 'contacts'} />
      <Item tip={tip} to="/groups" icon="people" label="Groups" active={section === 'groups' && !id} />
      <div className="nav-label">Shared with everyone</div>
      {shared.map((g) => <GroupLink key={g.id} g={g} active={section === 'groups' && id === g.id} />)}
      <div className="nav-label">Private</div>
      {priv.map((g) => <GroupLink key={g.id} g={g} active={section === 'groups' && id === g.id} />)}
      <button className="nav-item nav-btn" onClick={() => setNewGroup(true)}><Icon name="plus" /> New group</button>
      <div className="nav-label">Resources</div>
      <Item tip={tip} to="/tasks" icon="check" label="Tasks" active={section === 'tasks'} />
      <Item tip={tip} to="/meetings" icon="calendar" label="Meetings" active={section === 'meetings'} />
      <Item tip={tip} to="/notes" icon="note" label="Notes" active={section === 'notes'} />
      <div className="nav-label">Chats</div>
      <a href="#/chat" className={`nav-item ${section === 'chat' && !id ? 'active' : ''}`} data-nav="/chat" {...tip.bind('/chat')}><Icon name="plus" /> New chat</a>
      <div className="chat-list">
        {state.chats.map((c) => (
          <a key={c.id} href={`#/chat/${c.id}`} className={`nav-item ${section === 'chat' && id === c.id ? 'active' : ''}`} title={c.title}>
            <Icon name="chat" /> <span className="truncate">{c.title}</span>
          </a>
        ))}
      </div>
      <div className="side-bottom" ref={helpRef}>
        {state.importStatus && (
          <div className="import-card" role="status">
            <div className="row between"><strong>Import finished</strong><button className="icon-btn tiny" aria-label="Dismiss import status" onClick={() => dispatch({ type: 'clearImportStatus' })}><Icon name="x" size={10} /></button></div>
            <span className="muted">{state.importStatus.count} account{state.importStatus.count === 1 ? '' : 's'} imported from your file</span>
          </div>
        )}
        <CertisBuddy />
        <div className="row between">
          <button className="nav-item nav-btn" onClick={() => setInvite(true)}><Icon name="personPlus" /> Invite members</button>
          <button className="icon-btn" aria-label="Help" aria-expanded={help} onClick={() => setHelp((h) => !h)}><Icon name="help" /></button>
        </div>
        {help && (
          <div className="menu help-menu" role="dialog" aria-label="Help">
            <strong>About this prototype</strong>
            <p>The assistant runs simple rules over synthetic data. It drafts customer emails and WhatsApp messages but never sends them without your approval, and it logs every change it makes.</p>
            <p><button className="link-btn" onClick={() => { setHelp(false); startTour(0) }}>Take the guided tour</button> · <a href="#/guide" onClick={() => setHelp(false)}>How to use Certis</a></p>
            <p className="muted">Sample files to try: <a href="/sample-onboarding-checklist.txt" download>checklist</a> · <a href="/sample-accounts.csv" download>accounts CSV</a></p>
          </div>
        )}
      </div>
      {newGroup && <NewGroupModal onClose={() => setNewGroup(false)} />}
      {invite && <InviteModal onClose={() => setInvite(false)} />}
      {tip.node}
    </nav>
    </>
  )
}

// The top bar on phones and tablets: menu button, logo, notifications and Certis.
function MobileBar() {
  const narrow = useNarrow()
  const drawer = useDrawer()
  const state = useStore()
  if (!narrow) return null
  const unread = state.notifications.filter((n) => !n.read).length
  return (
    <header className="m-bar">
      <button type="button" className="icon-btn m-menu-btn" aria-label="Open menu" aria-expanded={drawer} aria-controls="main-nav" onClick={() => setDrawer(true)}>
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5.5h14M3 10h14M3 14.5h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
      </button>
      <a href="#/chat" className="m-brand" aria-label="Certis home"><Logo size={24} /><span>Certis</span></a>
      <span className="m-spacer" />
      <a href="#/notifications" className="icon-btn m-bell" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
        <Icon name="bell" />{unread > 0 && <span className="m-dot">{unread > 9 ? '9+' : unread}</span>}
      </a>
      <CertisBuddy compact />
    </header>
  )
}

function CreateMenu() {
  const [open, setOpen] = useState(false)
  const [modal, setModal] = useState(null)
  const ref = useClickOutside(() => setOpen(false))
  return (
    <div className="rel" ref={ref}>
      <button className="icon-btn" aria-label="Create new record" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Icon name="plus" /></button>
      {open && (
        <div className="menu" role="menu" style={{ top: 30, left: 0 }}>
          <button role="menuitem" onClick={() => { setOpen(false); setModal('person') }}><Icon name="person" /> Person</button>
          <button role="menuitem" onClick={() => { setOpen(false); setModal('company') }}><Icon name="building" /> Company</button>
          <button role="menuitem" onClick={() => { setOpen(false); setModal('task') }}><Icon name="check" /> Task</button>
        </div>
      )}
      {modal === 'person' && <CreatePersonModal onClose={() => setModal(null)} />}
      {modal === 'company' && <CreateAccountModal onClose={() => setModal(null)} />}
      {modal === 'task' && <RecordModal kind="task" onClose={() => setModal(null)} />}
    </div>
  )
}

const ROUTE_FOR = { account: (r) => `/accounts/${r.id}`, contact: () => '/contacts', opportunity: () => '/opportunities', meeting: (r) => `/meetings/${r.id}`, note: (r) => `/notes/${r.id}`, task: () => '/tasks' }

function SearchBox() {
  const state = useStore()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const ref = useClickOutside(() => setOpen(false))
  const groups = search(state, q)
  const pick = (kind, r) => { setOpen(false); setQ(''); go(ROUTE_FOR[kind](r)); if (kind === 'contact') openPerson(r.id) }
  const seeAll = () => { const v = q.trim(); setOpen(false); setQ(''); go(`/search/${encodeURIComponent(v)}`) }
  return (
    <div className="search" ref={ref} data-tour="search">
      <Icon name="search" />
      <input placeholder="Search" aria-label="Search records" value={q} onFocus={() => setOpen(true)}
        onChange={(e) => { setQ(e.target.value); setOpen(true) }}
        onKeyDown={(e) => { if (e.key === 'Escape') { setQ(''); setOpen(false) } if (e.key === 'Enter' && q.trim()) seeAll() }} />
      {q && <button className="icon-btn tiny" aria-label="Clear search" onClick={() => { setQ(''); setOpen(false) }}><Icon name="x" size={12} /></button>}
      {open && q.trim() && (
        <div className="menu search-results" role="listbox" aria-label="Search results">
          {groups.map((g) => (
            <div key={g.kind} className="search-group">
              <div className="nav-label">{g.label}</div>
              {g.results.length ? g.results.map((r) => (
                <button key={r.id} role="option" aria-selected="false" onClick={() => pick(g.kind, r)}>{r[g.field]}</button>
              )) : (
                <div className="empty-mini"><div>No results for "{q.trim()}"</div><div className="muted">Check the spelling or try a new search</div></div>
              )}
            </div>
          ))}
          <button className="see-all" onClick={seeAll}><Icon name="search" size={12} /> See all results for "{q.trim()}"</button>
        </div>
      )}
    </div>
  )
}
