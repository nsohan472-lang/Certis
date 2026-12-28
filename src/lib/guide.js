// What each area of Certis is for, in one place. The sidebar hover tips and
// the guided tour (started from Ask Certis) both read from here, so they never disagree.

export const NAV_HINTS = {
  '/notifications': 'Updates on your deals, tasks and meetings that need you. The number shows how many are unread.',
  '/messages': 'Customer emails and WhatsApp messages the assistant drafted. Nothing is sent until you approve it here. Approved messages with a send time wait under Scheduled.',
  '/outreach': 'Automatic reminder emails to clients (meetings, quiet deals, proposals, check-ins) and festive greetings for Indian and international festivals. Certis drafts them; you approve each one in Messages.',
  '/stories': 'Replay a client’s journey as a storyboard: every email, chat, call, meeting and stage change in order, with the warning signs and how it ended.',
  '/rivals': 'See how rivals such as Deloitte, Accenture, EY, TCS and Infosys win deals like yours (synthetic data), move by move and by day, plus the edge cases to watch and a counter-move you can draft.',
  '/dashboards': 'Key reports: lead sources, closures by source, the sales leaderboard, funnel and forecast, win and loss, sales cycles, and a private sales-cost report. Plus your pipeline and this week’s activity.',
  '/dashboards/cycles': 'How long deals take to close in each industry, stage by stage. Estimate a close date and see which open deals are running long.',
  '/learn': 'Articles and playbooks to learn from, plus a training plan and readiness check for each upcoming call.',
  '/resources': 'Plan the people a client project needs: add the client and project, list the roles, and assign employees who are free. Shows cost against the deal and any double booking.',
  '/accounts': 'The companies you sell to and the people there. Switch between Companies and People at the top. Open a company to see its deals, emails, meetings and notes.',
  '/opportunities': 'Every deal, with its stage, value and expected close date.',
  '/contacts': 'The people at your accounts, with their role, email and phone.',
  '/tasks': 'Your to-dos and follow-ups with due dates. The assistant can create them from a meeting.',
  '/meetings': 'Past and upcoming meetings, with notes, recaps and next steps.',
  '/notes': 'Notes you or the assistant wrote, linked to accounts and people.',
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
    id: 'records', target: '.rec-switch', route: '/accounts', title: 'Companies and people, together',
    what: 'Records now has two items. Companies & people holds both: switch between them here.',
    steps: [
      'Companies lists the businesses you sell to. Open one to see its deals, emails and meetings.',
      'People lists everyone at those companies. Click a name to open their details.',
      'The numbers at the top count up your companies, people, open pipeline and this week’s touchpoints.',
    ],
  },
  {
    id: 'deals', target: '.stage-strip', route: '/opportunities', title: 'Filter deals by stage',
    what: 'Opportunities, the second Records item, shows every deal. Click a stage to see only the deals there.',
    steps: [
      'Click Discovery, Demo, Proposal, Negotiation, Won or Lost. Click again, or “Show all stages”, to clear it.',
      'Change a deal’s stage in its row. Move one to Won for a small celebration.',
      'On a won deal, “Plan resources” starts staffing the project.',
    ],
  },
  {
    id: 'back', target: '.back-btn', route: '/opportunities', title: 'Back, on every page',
    what: 'Every page has a Back button at the top left. It takes you to the page you came from.',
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
    id: 'rivals', target: '.rv-board', route: '/rivals', title: 'Learn how rivals win',
    what: 'The Rival playbook ranks who beats us (Deloitte, Accenture, EY, TCS, Infosys, or no decision) on synthetic data.',
    steps: [
      'Pick a rival on the left to see its playbook: its moves in order, the warning signs and what works against it.',
      'Open an open deal’s playbook to see the rival’s timeline and draft a counter-move. Drafts wait in Messages.',
      'Case story, also under Insights, replays a client’s journey scene by scene.',
    ],
  },
  {
    id: 'learn', target: '[data-nav="/learn"]', route: '/learn', title: 'Train before a call',
    what: 'Enablement holds the Knowledge base and Resourcing.',
    steps: [
      'Each open deal gets a short training plan and a readiness check. The ring shows how much you have read.',
      'Resourcing plans the team for a won project and checks the cost against the deal.',
    ],
  },
  {
    id: 'work', target: '[data-nav="/outreach"]', route: '/outreach', title: 'My work, now with Outreach',
    what: 'My work holds your day: Tasks, Meetings, Notes, and Outreach, which moved in here.',
    steps: [
      'Tasks and Meetings open with today’s count and what is overdue.',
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
