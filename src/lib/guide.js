// What each area of Certis is for, in one place. The sidebar hover tips and
// the guided tour (started from Ask Certis) both read from here, so they never disagree.

export const NAV_HINTS = {
  '/notifications': 'Updates on your deals, tasks and meetings that need you. The number shows how many are unread.',
  '/messages': 'Customer emails and WhatsApp messages the assistant drafted. Nothing is sent until you approve it here. Approved messages with a send time wait under Scheduled.',
  '/outreach': 'Automatic reminder emails to clients (meetings, quiet deals, proposals, check-ins) and festive greetings for Indian and international festivals. Certis drafts them; you approve each one in Messages.',
  '/stories': 'Replay a client’s journey as a storyboard: every email, chat, call, meeting and stage change in order, with the warning signs and how it ended.',
  '/dashboards': 'Key reports: lead sources, closures by source, the sales leaderboard, funnel and forecast, win and loss, sales cycles, and a private sales-cost report. Plus your pipeline and this week’s activity.',
  '/dashboards/cycles': 'How long deals take to close in each industry, stage by stage. Estimate a close date and see which open deals are running long.',
  '/resources': 'Plan the people a client project needs: add the client and project, list the roles, and assign employees who are free. Shows cost against the deal and any double booking.',
  '/opportunities': 'Your deals, people and companies in one place. Switch between Deals, People and Companies at the top, and create a person or an opportunity (with a new company if needed) from any of them.',
  '/tasks': 'Tasks and meetings in one place. Switch between your to-dos (with due dates) and your past and upcoming meetings. The assistant can turn meeting notes into tasks.',
  '/meetings': 'Tasks and meetings in one place. Switch between your to-dos (with due dates) and your past and upcoming meetings.',
  '/chat': 'The full chat view. Start a conversation with the assistant. Ask about your pipeline, or have it draft messages and update records.',
}

export const hintId = (path) => `hint${path.replace(/[^a-z]/gi, '-')}`

// One tour step = one area. `target` is a CSS selector for what to spotlight;
// `route` is the page to open behind it. A step without a target is a centred card.
export const TOUR_STEPS = [
  {
    id: 'welcome', title: 'A quick tour of the new Certis',
    what: 'Certis has a cleaner menu and livelier pages. This tour shows what is where, in about a minute.',
    steps: [
      'Use Next and Back, or the left and right arrow keys.',
      'Each step opens the page it describes, so you see it for real.',
      'Press Esc to leave at any time.',
    ],
    tip: 'Start the tour again any time from Ask Certis, at the bottom right.',
  },
  {
    id: 'records', target: '.rec-switch', route: '/opportunities', title: 'Deals, people and companies',
    what: 'Opportunities is your home. Switch between your deals, the people you sell to and their companies here.',
    steps: [
      'Deals lists every opportunity. People and Companies list who you sell to.',
      '“Create opportunity” adds a deal, and can add a new company in the same form.',
      '“Create person” adds someone on their own. Open any company to see its deals, emails and meetings.',
    ],
  },
  {
    id: 'deals', target: '.stage-strip', route: '/opportunities', title: 'Filter deals by stage',
    what: 'On Deals, click a stage to see only the deals there.',
    steps: [
      'Click Discovery, Demo, Proposal, Negotiation, Won or Lost. Click again, or “Show all stages”, to clear it.',
      'Change a deal’s stage in its row. Move one to Won for a small celebration.',
      'On a won deal, “Plan resources” starts staffing the project.',
    ],
  },
  {
    id: 'back', target: '.back-btn', route: '/contacts', title: 'Back, on every page',
    what: 'Every page apart from your Deals home has a Back button at the top left. It takes you to the page you came from.',
    steps: [
      'Press Back to step back through the pages you opened.',
      'If you opened a page from a link, Back goes to its section instead.',
    ],
  },
  {
    id: 'dashboards', target: '[data-nav="/dashboards"]', route: '/dashboards', title: 'Check the numbers',
    what: 'Insights starts with Dashboards: key reports with filters, a chart or table view, and export.',
    steps: [
      'Pick a report card: lead sources, closures, leaderboard, funnel, win and loss.',
      'The Leaderboard puts the top three on a podium.',
      'Sales cost is private: ask for access with a reason.',
    ],
  },
  {
    id: 'cycles', target: '.cy-race-btn', route: '/dashboards/cycles', title: 'Race the industries',
    what: 'Sales cycles shows how long deals take to close in each industry, stage by stage.',
    steps: [
      'Press “Race the industries” to watch the bars fill day by day, with medals for the fastest.',
      'Select an industry to see its detail, or estimate a close date for a new deal.',
    ],
  },
  {
    id: 'resources', target: '[data-nav="/resources"]', route: '/resources', title: 'Plan your team',
    what: 'Enablement holds Resourcing: plan the people a client project needs.',
    steps: [
      'Add the client and project, list the roles, and assign people who are free.',
      'It checks the team’s cost against the deal and flags double bookings.',
      'Case story, under Insights, replays a client’s journey scene by scene.',
    ],
  },
  {
    id: 'work', target: '.rec-switch', route: '/tasks', title: 'Tasks & meetings, then Outreach',
    what: 'My work holds your day: Tasks & meetings on one page, and Outreach.',
    steps: [
      'Switch between Tasks and Meetings at the top. Each shows today’s count and what is overdue or next.',
      'Outreach drafts automatic reminders and festive greetings for your clients.',
    ],
  },
  {
    id: 'approve', target: '[data-nav="/messages"]', title: 'Nothing is sent without you',
    what: 'The bell and inbox beside your name hold your updates and the messages waiting for approval.',
    steps: [
      'Open the inbox to read each draft, edit it, then approve or discard it.',
      'Every approval is logged.',
    ],
  },
  {
    id: 'ask', target: '[data-nav="/chat"]', title: 'Ask Certis',
    what: 'The Certis button at the bottom right opens a chat on any page, and this tour.',
    steps: [
      'Ask a question or give a job in plain words, such as “Summarize my active opportunities”.',
      'On a company page it already knows which company you mean.',
    ],
    tip: 'That’s the tour. Press Finish to start working.',
  },
]
