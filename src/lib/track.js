// Usage analytics with Mixpanel: which features get used, on the live app only.
// Only an action name, a random id for this browser and a few fixed words are sent.
// Never names, emails, deal details or message text. No library, so nothing is collected automatically.
/* global __MIXPANEL_TOKEN__ */
const TOKEN = typeof __MIXPANEL_TOKEN__ === 'string' ? __MIXPANEL_TOKEN__ : ''
const ON = !!TOKEN && typeof location !== 'undefined' && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)

let id
function browserId() {
  if (id) return id
  try { id = localStorage.getItem('certis-anon') } catch { /* private mode */ }
  if (!id) {
    id = crypto.randomUUID()
    try { localStorage.setItem('certis-anon', id) } catch { /* private mode */ }
  }
  return id
}

export function track(event, props = {}) {
  if (!ON) return
  try {
    const data = [{ event, properties: { ...props, token: TOKEN, distinct_id: browserId(), time: Date.now(), $insert_id: crypto.randomUUID() } }]
    // ip=0 tells Mixpanel not to work out a location from the address.
    fetch('https://api.mixpanel.com/track?ip=0', { method: 'POST', keepalive: true, body: new URLSearchParams({ data: JSON.stringify(data) }) }).catch(() => {})
  } catch { /* analytics must never break the app */ }
}

// The events behind a change to the app's data. `before` is the state the change was applied to.
export function eventsFor(action, before) {
  if (action.type === 'login' && !before.user) return [['Signed in']]
  if (action.type === 'approveDraft') return [['Message approved']]
  if (action.type === 'createRecord' && action.kind === 'opportunity') return [['Deal created']]
  if (action.type === 'updateRecord' && action.kind === 'opportunity' && action.patch?.stage) {
    const was = before.opportunities.find((o) => o.id === action.id)?.stage
    if (was !== action.patch.stage) return [['Deal stage changed', { stage: action.patch.stage }]]
  }
  return []
}

// Which page, without the id of the company or person on it.
export function pageName(route) {
  const [, section, sub] = route.split('/')
  return section === 'dashboards' ? `dashboards/${sub || 'leaderboard'}` : section || 'opportunities'
}
