// The frame every Dashboards page shares: one row of report tabs across the top, then one title, one line,
// one filter row ("period + Add filter") and plain white cards. Layout modelled on Intercom's Reports (Mobbin).
import { useLayoutEffect, useRef, useState } from 'react'
import { useClickOutside } from './hooks.js'
import { Icon } from './icons.jsx'

export const REPORTS = [
  ['leaderboard', '/dashboards', 'Leaderboard', 'target'],
  ['overview', '/dashboards/overview', 'Overview', 'chart'],
  ['sources', '/dashboards/sources', 'Sources', 'people'],
  ['forecast', '/dashboards/forecast', 'Forecast and outcomes', 'filter'],
  ['cycles', '/dashboards/cycles', 'Sales cycles', 'clock'],
]

export function ReportNav({ active }) {
  const ref = useRef(null)
  // On narrow screens the row scrolls: keep the current tab in view.
  useLayoutEffect(() => {
    const nav = ref.current
    const on = nav?.querySelector('[aria-current="page"]')
    if (nav && on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2
  }, [active])
  return (
    <nav className="rp-tabs" aria-label="Reports" ref={ref}>
      {REPORTS.map(([k, to, label, ic]) => (
        <a key={k} href={`#${to}`} className={`rp-tab${active === k ? ' on' : ''}`} aria-current={active === k ? 'page' : undefined}>
          <Icon name={ic} size={13} /> <span>{label}</span>
        </a>
      ))}
    </nav>
  )
}

export function ReportFrame({ active, title, sub, actions, filters, children }) {
  return (
    <div className="page rp-frame">
      <ReportNav active={active} />
      <div className="rp-main">
        <header className="rp-head">
          <div className="rp-head-text"><h1 className="rp-title">{title}</h1>{sub && <p className="rp-lede">{sub}</p>}</div>
          {actions && <div className="row gap rp-head-actions">{actions}</div>}
        </header>
        {filters}
        <div className="rp-body">{children}</div>
      </div>
    </div>
  )
}

// Plain number cards: a small label, a big figure and an optional hint. Each item: [label, value, hint, href].
export function StatCards({ items }) {
  return (
    <div className="stat-cards">
      {items.map(([label, value, hint, href]) => {
        const body = <><span className="stat-label">{label}</span><strong className="stat-value">{value}</strong>{hint && <span className="stat-hint">{hint}</span>}</>
        return href ? <a key={label} href={href} className="stat-card link">{body}</a> : <div key={label} className="stat-card">{body}</div>
      })}
    </div>
  )
}

// One filter row: the period as a chip-style select, "+ Add filter" with a small window, and a chip per filter in use.
// period: { label, value, options: [[value, label]], onChange }. extra: [{ key, label, value, all, options, onChange }].
export function FilterRow({ period, extra = [], onClear, children }) {
  const [open, setOpen] = useState(false)
  const ref = useClickOutside(() => setOpen(false))
  const used = extra.filter((x) => x.value !== x.all)
  return (
    <div className="rp-filterbar" role="search" aria-label="Report filters">
      {period && (
        <label className="chip chip-select">
          <Icon name="calendar" size={12} />
          <span className="sr-only">{period.label}</span>
          <select value={period.value} onChange={(e) => period.onChange(e.target.value)} aria-label={period.label}>
            {period.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      )}
      {used.map((x) => (
        <span key={x.key} className="chip chip-on">
          {x.label}: <b>{x.options.find(([v]) => String(v) === String(x.value))?.[1]}</b>
          <button type="button" className="chip-x" aria-label={`Remove the ${x.label.toLowerCase()} filter`} onClick={() => x.onChange(x.all)}><Icon name="x" size={10} /></button>
        </span>
      ))}
      {extra.length > 0 && (
        <span className="rp-add" ref={ref}>
          <button type="button" className="chip chip-add" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((o) => !o)}><Icon name="plus" size={12} /> Add filter</button>
          {open && (
            <div className="rp-add-pop" role="dialog" aria-label="Add a filter" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }}>
              {extra.map((x) => (
                <label key={x.key} className="rp-add-row">
                  <span>{x.label}</span>
                  <select value={x.value} onChange={(e) => x.onChange(e.target.value)}>
                    {x.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
              ))}
              <div className="row between"><button type="button" className="link-btn" onClick={() => { onClear?.(); setOpen(false) }} disabled={!used.length}>Clear all</button><button type="button" className="btn btn-sm btn-primary" onClick={() => setOpen(false)}>Done</button></div>
            </div>
          )}
        </span>
      )}
      {used.length > 0 && <button type="button" className="link-btn rp-clear" onClick={onClear}>Clear all</button>}
      {children && <span className="grow" />}
      {children}
    </div>
  )
}
