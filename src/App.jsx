import { useEffect, useRef, useState } from 'react'
import { dismissToast, dispatch, go, openPerson, useClickOutside, useNow, useRoute, useStore, useToasts } from './hooks.js'
import { Icon, Logo } from './icons.jsx'
import { search } from './lib/store.js'
import { ChatView } from './Chat.jsx'
import { AccountsView } from './Accounts.jsx'
import { AccountDetail } from './AccountDetail.jsx'
import { OpportunitiesPage, ContactsPage, TasksPage, MeetingsPage, NotificationsPage, SettingsPage } from './Pages.jsx'
import { PersonOverlay, PersonPage } from './Person.jsx'
import { DashboardsPage, MessagesPage, SearchPage } from './Extras.jsx'
import { StoriesPage, StoryBoard } from './Story.jsx'
import { CyclesPage } from './Cycles.jsx'
import { FestivalCompose, OutreachPage, OutreachRunner } from './Outreach.jsx'
import { REPORT_MOVED, REPORT_PAGES } from './Reports.jsx'
const LeaderboardLanding = REPORT_PAGES.leaderboard
import { CelebrationWatcher, LoginMascot, MascotLayer, welcome } from './Mascot.jsx'
import { REAL_AUTH, authMessage, hasGoogleSession, signInWithGoogle, signOutGoogle } from './auth.js'
import { pageName, track } from './lib/track.js'
import { setDrawer, useDrawer, useMedia, useNarrow } from './mobile.js'
import { AskCertis, MsgButton, NAV_GROUPS, NotifButton, SectionTabs, colorFor, groupFor, navPathOf } from './Nav.jsx'
import { Tour, useNavTip, useTour } from './Guide.jsx'
import { BackButton, useBack } from './Flair.jsx'
import './flair.css'

export default function App() {
  const state = useStore()
  const route = useRoute()
  const back = useBack(route)
  // Groups, Duplicates and the How-to page were removed; old links land on Opportunities.
  const gone = /^\/(groups|duplicates|guide|rivals|learn|notes|resources|deleted)(\/|$)/.test(route)
  useEffect(() => { if (gone) window.location.replace('#/opportunities') }, [gone])
  // Reports that were merged or removed: send old links to the tab that holds them now.
  const moved = route.startsWith('/dashboards/') ? REPORT_MOVED[route.split('/')[2]] : null
  useEffect(() => { if (moved) window.location.replace(`#${moved}`) }, [moved])
  // A saved user with no Google session behind it (the old pretend sign-in) goes back to the login screen.
  const savedEmail = state.user?.email
  useEffect(() => {
    if (!REAL_AUTH || !savedEmail) return
    hasGoogleSession().then((ok) => { if (!ok) dispatch({ type: 'logout' }) })
  }, [savedEmail])
  const page_ = state.user ? pageName(route) : null
  useEffect(() => { if (page_) track('Page opened', { page: page_ }) }, [page_])
  if (!state.user) return <><Login /><Toasts /></>
  const [, section, id, sub, extra] = route.split('/')
  let page
  switch (section) {
    case 'accounts': page = id ? <AccountDetail id={id} key={id} /> : <AccountsView />; break
    case 'opportunities': page = <OpportunitiesPage />; break
    case 'contacts': page = <ContactsPage />; break
    case 'tasks': page = <TasksPage />; break
    case 'meetings': page = <MeetingsPage focusId={id} />; break
    case 'notifications': page = <NotificationsPage />; break
    case 'settings': page = <SettingsPage focus={id || ''} key={id || 'settings'} />; break
    case 'people': page = <PersonPage id={id} key={id} />; break
    case 'search': page = <SearchPage initial={decodeURIComponent(id || '')} key={id || 'search'} />; break
    case 'messages': page = <MessagesPage />; break
    case 'dashboards': {
      const Report = REPORT_PAGES[id]
      page = id === 'cycles' ? <CyclesPage /> : id === 'overview' ? <DashboardsPage /> : Report ? <Report key={id} /> : <LeaderboardLanding />
      break
    }
    case 'outreach': page = id === 'festivals' && sub ? <FestivalCompose festKey={sub} key={sub} /> : <OutreachPage tab={id || 'reminders'} key={id || 'reminders'} />; break
    case 'stories': page = id ? <StoryBoard id={id} autoplay={sub === 'play'} key={`${id}-${sub || ''}`} /> : <StoriesPage />; break
    case 'chat': page = <ChatView chatId={id} key={id || 'home'} />; break
    default: page = <OpportunitiesPage />
  }
  return (
    <div className="shell">
      <Sidebar section={section || 'accounts'} id={id} />
      <main className={`main${back ? ' has-back' : ''}${groupFor(route) ? ' has-sec' : ''}`}>
        <MobileBar />
        <SectionTabs route={route} />
        {back && <BackButton onBack={back} />}
        {page}
      </main>
      <PersonOverlay />
      <Tour />
      <OutreachRunner />
      <CelebrationWatcher />
      <AskCertis />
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
  const signIn = (user) => { dispatch({ type: 'login', user }); go('/opportunities') }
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
    <div className="login login-v2">
      <div className="login-card">
        {small && <div className="login-mascot-sm"><LoginMascot compact /></div>}
        <div className="login-brand"><Logo size={36} /><span className="login-word">Certis</span></div>
        <h1>Welcome to Certis</h1>
        <p className="login-lead">Your deals, people and follow-ups in one place.</p>
        <button className="btn btn-block login-google" type="button" onClick={google} disabled={busy} aria-describedby={error ? 'login-error' : undefined}>
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.8 6.1C12.3 13.6 17.6 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"/><path fill="#FBBC05" d="M10.4 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.8-6.1C1 16.6 0 20.2 0 24s1 7.4 2.6 10.7l7.8-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.4 0-11.7-4.1-13.6-9.9l-7.8 6.1C6.6 42.6 14.6 48 24 48z"/></svg>
          {busy ? 'Opening Google…' : 'Continue with Google'}
        </button>
        {!REAL_AUTH && <>
          <div className="or"><span>or</span></div>
          <form onSubmit={submit} className="email-row" noValidate>
            <label htmlFor="login-email" className="sr-only">Work email</label>
            <input id="login-email" type="email" placeholder="Work email" value={email}
              onChange={(e) => { setEmail(e.target.value); setError('') }} aria-invalid={!!error} aria-describedby="login-error" />
            <button type="submit" className="icon-btn" aria-label="Continue with email"><Icon name="arrowRight" /></button>
          </form>
        </>}
        {error && <p id="login-error" className="error" role="alert">{error}</p>}
        <p className="fine login-fine">{REAL_AUTH ? 'We note your name, sign-in time and which features you use. Everything inside is synthetic demo data.' : 'Prototype · synthetic data · simulated sign-in'}</p>
      </div>
      <aside className="login-hero login-hero-v2" aria-label="Meet Certis">
        <img className="lh-scene" src="/art/login-hero.jpg" alt="" />
        <span className="lh-shade" aria-hidden="true" />
        <div className="lh-chips" aria-hidden="true">
          <span className="lh-chip c1"><b className="ok"><Icon name="tick" size={11} /></b> Deal won · ₹3.5L</span>
          <span className="lh-chip c2"><b>3</b> follow-ups drafted</span>
          <span className="lh-chip c3"><b>11:00</b> Rollout review</span>
        </div>
        {!small && <div className="lh-buddy"><LoginMascot /></div>}
        <div className="lh-copy">
          <p className="login-hero-title">Close more. Chase less.</p>
          <p className="login-hero-body">I’m Certis. I draft, remind and cheer you on.</p>
        </div>
      </aside>
    </div>
  )
}

// The Beta badge sits beside the logo. Clicking it explains what beta means here.
// The note is fixed to the window, not the sidebar: the sidebar scrolls, so anything inside it is clipped at its edge.
function BetaBadge() {
  const [pos, setPos] = useState(null)
  const btn = useRef(null)
  const ref = useClickOutside(() => setPos(null))
  const toggle = () => {
    if (pos) { setPos(null); return }
    const r = btn.current.getBoundingClientRect()
    const width = Math.min(280, window.innerWidth - 16)
    setPos({ top: r.bottom + 8, left: Math.max(8, Math.min(r.left - 8, window.innerWidth - width - 8)), width })
  }
  useEffect(() => {
    if (!pos) return
    const close = () => setPos(null)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close, true)
    return () => { window.removeEventListener('resize', close); window.removeEventListener('scroll', close, true) }
  }, [pos])
  return (
    <span className="beta-wrap" ref={ref}>
      <button ref={btn} className="beta-badge" aria-expanded={!!pos} aria-label="Certis is in beta. What does this mean?" onClick={toggle} onKeyDown={(e) => { if (e.key === 'Escape') setPos(null) }}>Beta</button>
      {pos && (
        <div className="beta-pop" role="dialog" aria-label="About the beta" style={{ top: pos.top, left: pos.left, width: pos.width }}>
          <strong>Certis is in beta</strong>
          <p>Case story, Dashboards, voice and the assistant are early versions. The sample data is synthetic and WhatsApp is simulated. Gmail brings in real messages only after you connect it in Settings. Telegram and Slack are still being set up.</p>
          <p className="muted">Nothing reaches a customer until you approve it in Messages.</p>
        </div>
      )}
    </span>
  )
}

// Defined outside Sidebar so React keeps the same links between renders (a component defined inside
// another is remounted on every render, which swallowed clicks and dropped keyboard focus).
function Item({ tip, to, icon, label, active, badge, extra, color }) {
  return (
    <a href={`#${to}`} className={`nav-item ${active ? 'active' : ''}`} style={{ '--c': color || colorFor(to) }} aria-current={active ? 'page' : undefined} data-nav={to} {...tip.bind(to)}>
      <span className="nav-ico" aria-hidden="true"><Icon name={icon} size={14} /></span> <span className="grow">{label}</span>{extra}{badge ? <span className="badge" aria-label={`${badge} waiting`}>{badge}</span> : null}
    </a>
  )
}

// One menu group. Its header opens the section's first page; only the group holding the page you
// are on shows its items.
function NavGroup({ g, open, children, extra }) {
  return (
    <div className={`nav-group${open ? ' open' : ''}`}>
      <a href={`#${g.items[0][0]}`} className={`nav-item nav-group-btn${open ? ' current' : ''}`} style={{ '--c': g.color }} aria-current={open ? 'true' : undefined} data-group={g.id}>
        <span className="nav-ico" aria-hidden="true"><Icon name={g.icon} size={14} /></span>
        <span className="grow">{g.label}</span>
        {!open && extra}
        <Icon name="chevron" size={12} className="nav-chev" />
      </a>
      {open && <div className="nav-group-items">{children}</div>}
    </div>
  )
}

const RAIL = [['/opportunities', 'rings'], ...NAV_GROUPS.flatMap((g) => g.items.map(([p, ic]) => [p, ic]))]
const RAIL_LABEL = { '/opportunities': 'Opportunities', ...Object.fromEntries(NAV_GROUPS.flatMap((g) => g.items.map(([p, , l]) => [p, l]))) }

function Sidebar({ section, id }) {
  const state = useStore()
  const now = useNow()
  const [menu, setMenu] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const menuRef = useClickOutside(() => setMenu(false))
  const tip = useNavTip()
  const live = state.meetings.find((m) => m.start <= now && now - m.start < 60 * 60 * 1000)
  const initials = state.user.name.split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase()
  const logout = () => { setMenu(false); signOutGoogle(); dispatch({ type: 'logout' }); go('/') }
  const narrow = useNarrow()
  const drawer = useDrawer()
  const tourOpen = useTour().open
  const navRef = useRef(null)
  const path = navPathOf(`/${section}/${id || ''}`)
  const currentGroup = groupFor(path)?.id
  // Phones and tablets: the menu closes after you pick a page (unless the tour is showing it),
  // closes on Escape, and takes focus when it opens.
  useEffect(() => { if (!tourOpen) setDrawer(false) }, [section, id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!narrow || !drawer) return
    const k = (e) => { if (e.key === 'Escape' && !tourOpen && !document.querySelector('.popover')) { setDrawer(false); document.querySelector('.m-menu-btn')?.focus() } }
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
        <NotifButton compact />
        <MsgButton compact />
        {RAIL.map(([p, ic]) => (
          <a key={p} href={`#${p}`} className={`rail-btn ${path === p ? 'active' : ''}`} style={{ '--c': colorFor(p) }} aria-label={RAIL_LABEL[p]} aria-current={path === p ? 'page' : undefined} {...tip.bind(p)}><span className="nav-ico" aria-hidden="true"><Icon name={ic} size={14} /></span></a>
        ))}
        <span className="rail-spacer" />
        <a href="#/settings" className={`rail-btn ${path === '/settings' ? 'active' : ''}`} style={{ '--c': colorFor('/settings') }} aria-label="Settings" aria-current={path === '/settings' ? 'page' : undefined} {...tip.bind('/settings')}><span className="nav-ico" aria-hidden="true"><Icon name="gear" size={14} /></span></a>
        <button type="button" className="rail-btn" style={{ '--c': '#b42318' }} aria-label="Log out" onClick={logout} {...tip.bind('/logout')}><span className="nav-ico" aria-hidden="true"><Icon name="logout" size={14} /></span></button>
        {tip.node}
      </nav>
    )
  }

  const active = (p) => path === p

  return (
    <>
    {narrow && drawer && <button type="button" className="m-scrim" aria-label="Close menu" tabIndex={-1} onClick={() => setDrawer(false)} />}
    <nav className={`sidebar${narrow ? ' drawer' : ''}`} aria-label="Main" {...drawerProps}>
      <div className="brand"><Logo size={20} /> <span className="brand-name">Certis</span> <BetaBadge />
        <span className="grow" />
        {narrow
          ? <button type="button" className="icon-btn m-close" aria-label="Close menu" onClick={() => { setDrawer(false); document.querySelector('.m-menu-btn')?.focus() }}><Icon name="x" /></button>
          : <button type="button" className="icon-btn" onClick={() => setCollapsed(true)} aria-label="Collapse sidebar"><Icon name="collapse" /></button>}
      </div>
      <div className="side-top" ref={menuRef}>
        <button className="user-btn acct-chip" onClick={() => setMenu((m) => !m)} aria-haspopup="menu" aria-expanded={menu} aria-label={`Your account: ${state.user.name}`}>
          <span className="avatar acct-ava" aria-hidden="true">{initials}</span>
          <span className="acct-text" aria-hidden="true"><span className="truncate acct-name">{state.user.name}</span>{state.user.email && <span className="truncate acct-mail">{state.user.email}</span>}</span>
          <Icon name="down" size={12} className="acct-chev" />
        </button>
        <div className="top-icons">
          <NotifButton />
          <MsgButton />
        </div>
        {menu && (
          <div className="menu user-menu acct-card" role="menu" aria-label="Your account">
            <div className="acct-head">
              <span className="avatar acct-ava lg" aria-hidden="true">{initials}</span>
              <div className="acct-who"><strong className="truncate">{state.user.name}</strong>{state.user.email && <span className="muted truncate">{state.user.email}</span>}
                <span className="acct-badge"><span className="acct-dot" aria-hidden="true" /> {REAL_AUTH ? 'Signed in with Google' : 'Demo account'}</span></div>
            </div>
            <button role="menuitem" onClick={() => { setMenu(false); go('/settings') }}><Icon name="gear" /> Settings</button>
            <button role="menuitem" className="danger" onClick={logout}><Icon name="logout" /> Log out</button>
          </div>
        )}
      </div>
      <SearchBox />
      {live && (
        <a className="live-chip" href={`#/meetings/${live.id}`}>
          <span className="truncate">{live.title}</span> <span className="now">● Now</span>
        </a>
      )}
      <Item tip={tip} to="/opportunities" icon="rings" label="Opportunities" active={active('/opportunities')} />
      {NAV_GROUPS.map((g) => (
        <NavGroup key={g.id} g={g} open={g.id === currentGroup}
          extra={<span className="count" aria-hidden="true">{g.items.length}</span>}>
          {g.items.map(([p, ic, label]) => (
            <Item key={p} tip={tip} to={p} icon={ic} label={label} active={active(p)} />
          ))}
        </NavGroup>
      ))}
      <div className="side-bottom">
        {state.importStatus && (
          <div className="import-card" role="status">
            <div className="row between"><strong>Import finished</strong><button className="icon-btn tiny" aria-label="Dismiss import status" onClick={() => dispatch({ type: 'clearImportStatus' })}><Icon name="x" size={10} /></button></div>
            <span className="muted">{state.importStatus.count} account{state.importStatus.count === 1 ? '' : 's'} imported from your file</span>
          </div>
        )}
        <div className="side-foot" role="group" aria-label="Settings and log out">
          <a href="#/settings" className={`foot-btn${active('/settings') ? ' on' : ''}`} aria-label="Settings" aria-current={active('/settings') ? 'page' : undefined} {...tip.bind('/settings')}><Icon name="gear" size={15} /><span className="foot-label" aria-hidden="true">Settings</span></a>
          <button type="button" className="foot-btn out" aria-label="Log out" onClick={logout} {...tip.bind('/logout')}><Icon name="logout" size={15} /></button>
        </div>
      </div>
      {tip.node}
    </nav>
    </>
  )
}

// The top bar on phones and tablets: menu button, logo, notifications, messages and Certis.
function MobileBar() {
  const narrow = useNarrow()
  const drawer = useDrawer()
  if (!narrow) return null
  return (
    <header className="m-bar">
      <button type="button" className="icon-btn m-menu-btn" aria-label="Open menu" aria-expanded={drawer} aria-controls="main-nav" onClick={() => setDrawer(true)}>
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5.5h14M3 10h14M3 14.5h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
      </button>
      <a href="#/opportunities" className="m-brand" aria-label="Certis home"><Logo size={24} /><span>Certis</span></a>
      <span className="m-spacer" />
      <NotifButton />
      <MsgButton />
    </header>
  )
}

const ROUTE_FOR = { account: (r) => `/accounts/${r.id}`, contact: () => '/contacts', opportunity: () => '/opportunities', meeting: (r) => `/meetings/${r.id}`, task: () => '/tasks' }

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
