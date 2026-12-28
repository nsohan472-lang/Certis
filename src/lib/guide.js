// What each area of Certis is for, in one place. The sidebar hover tips, the
// guided tour and the "How to use Certis" page all read from here, so they
// never disagree.

export const NAV_HINTS = {
  '/guide': 'A step-by-step guide to everything Certis can do. Start the guided tour from here.',
  '/notifications': 'Updates on your deals, tasks and meetings that need you. The number shows how many are unread.',
  '/messages': 'Customer emails and WhatsApp messages the assistant drafted. Nothing is sent until you approve it here. Approved messages with a send time wait under Scheduled.',
  '/outreach': 'Automatic reminder emails to clients (meetings, quiet deals, proposals, check-ins) and festive greetings for Indian and international festivals. Certis drafts them; you approve each one in Messages.',
  '/stories': 'Replay a client’s journey as a storyboard: every email, chat, call, meeting and stage change in order, with the warning signs and how it ended.',
  '/rivals': 'See how competitor types usually win deals like yours, move by move and by day, plus the edge cases to watch and a counter-move you can draft.',
  '/dashboards': 'Key reports: lead sources, closures by source, the sales leaderboard, funnel and forecast, win and loss, sales cycles, and a private sales-cost report. Plus a snapshot of one group.',
  '/dashboards/cycles': 'How long deals take to close in each industry, stage by stage. Estimate a close date and see which open deals are running long.',
  '/learn': 'Articles and playbooks to learn from, plus a training plan and readiness check for each upcoming call.',
  '/resources': 'Plan the people a client project needs: add the client and project, list the roles, and assign employees who are free. Shows cost against the deal and any double booking.',
  '/duplicates': 'People and companies that appear twice. Review them and merge each pair into one record.',
  '/accounts': 'The companies you sell to. Open one to see its deals, people, emails, meetings and notes.',
  '/opportunities': 'Every deal, with its stage, value and expected close date.',
  '/contacts': 'The people at your accounts, with their role, email and phone.',
  '/groups': 'Lists of people you work on together, such as a dealer pipeline or an event list, each with its own views.',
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
    id: 'welcome', title: 'Welcome to Certis',
    what: 'Certis is a CRM with an assistant that does the busywork for you. This tour shows what each area does, in about two minutes.',
    steps: [
      'Use Next and Back, or the left and right arrow keys.',
      'Each step opens the page it describes, so you see it for real.',
      'Press Esc to leave at any time.',
    ],
    tip: 'You can restart the tour from “How to use Certis” in the sidebar.',
  },
  {
    id: 'chat', target: '[data-nav="/chat"]', route: '/accounts', title: 'Ask the assistant',
    what: 'The round Certis button at the bottom right opens a chat on any page. Type a question or a job in plain words, and the assistant works on your records.',
    steps: [
      'Open the chat. On an account page it already knows which account you mean.',
      'Pick one of the ideas, or type your own, such as “Summarize my active opportunities”.',
      'Read the answer. It shows which records it used and what it changed.',
      'Any customer email or WhatsApp message it writes goes to Messages first.',
    ],
  },
  {
    id: 'messages', target: '[data-nav="/messages"]', route: '/messages', title: 'Approve before anything is sent',
    what: 'Every customer message waits here for you. Nothing reaches a customer without your approval.',
    steps: [
      'Open a draft and read it.',
      'Edit the subject or text if you need to.',
      'Choose “Approve & send”, or “Discard”. Each action is logged.',
      'A draft with a send time is approved now and waits under Scheduled until then.',
    ],
  },
  {
    id: 'outreach', target: '[data-nav="/outreach"]', route: '/outreach', title: 'Remind and greet clients',
    what: 'Outreach drafts reminder emails when they are due, and festive greetings when you ask. Nothing goes out until you approve it.',
    steps: [
      'Under Automatic reminders, turn rules on or off and set their timing, such as 24 hours before a meeting.',
      'Under Festive greetings, pick a festival, choose who to greet, check the message and pick the send time.',
      'Approve the drafts in Messages. Approved ones go out at their send time.',
    ],
    tip: 'Use “Who gets what” to stop reminders or greetings for anyone who asks.',
  },
  {
    id: 'notifications', target: '[data-nav="/notifications"]', route: '/notifications', title: 'See what needs you',
    what: 'Updates on deals, tasks and meetings collect here. The number on the bell next to your name shows how many are unread. Click the bell for a quick look.',
    steps: [
      'Start your day here.',
      'Open an update to go straight to the record it is about.',
    ],
  },
  {
    id: 'records', target: '[data-nav="/accounts"]', route: '/accounts', title: 'Keep your records in one place',
    what: 'Accounts, Opportunities, Contacts and Groups hold your customer data.',
    steps: [
      'Open Accounts and pick a company to see its whole history.',
      'Use Opportunities to track each deal’s stage, value and close date.',
      'Add a person, company or task with the + button at the top of the sidebar.',
    ],
  },
  {
    id: 'stories', target: '[data-nav="/stories"]', route: '/stories', title: 'Replay a client’s story',
    what: 'Case story turns everything that happened with a client into a storyboard you can read or play.',
    steps: [
      'Filter by outcome, stage, channel, owner or last activity.',
      'Open a story to see its scenes, warning signs and ending.',
      'Press Play to run it scene by scene.',
    ],
  },
  {
    id: 'rivals', target: '[data-nav="/rivals"]', route: '/rivals', title: 'Learn how rivals win',
    what: 'Rival playbook shows how each type of competitor closed deals like yours, and where your deal is now.',
    steps: [
      'Pick an open deal or a domain at the top.',
      'Read each rival’s moves by day, with “This deal is here” marked.',
      'Check the edge cases marked “Showing now”, then draft a counter-move email for approval.',
    ],
    tip: 'Rivals are competitor types, not named companies.',
  },
  {
    id: 'dashboards', target: '[data-nav="/dashboards"]', route: '/dashboards', title: 'Check the numbers',
    what: 'Dashboards hold the key reports: where leads come from, what closes, who is leading, the forecast and why deals are lost.',
    steps: [
      'Open a key report from the cards, or the tabs at the top.',
      'Filter by date, source, industry, company size, team or salesperson. Filters stay as you move between reports.',
      'Select a source to see its leads, switch any chart to a table, or export the report as a CSV file.',
    ],
    tip: 'Sales cost is private: request access, and Finance and HR approve it for a limited time.',
  },
  {
    id: 'cycles', target: '[data-nav="/dashboards/cycles"]', route: '/dashboards/cycles', title: 'Plan with sales cycles',
    what: 'Sales cycles shows how long deals take to close in each industry, stage by stage.',
    steps: [
      'Filter by deal size or by when the deals closed.',
      'Compare days to close by industry. Switch to the table view for exact numbers.',
      'Estimate a close date, then check which open deals are running long or stuck.',
    ],
  },
  {
    id: 'learn', target: '[data-nav="/learn"]', route: '/learn', title: 'Train before a call',
    what: 'The knowledge base holds playbooks for every stage, industry and rival, and tells you whether you are ready for your next call.',
    steps: [
      'Find your next call under “Prepare for your next calls” and open its training plan.',
      'Read the articles the plan picks for that deal’s stage, industry and likely rival.',
      'Pass the readiness check (80% or more) to be marked “Ready for the call”.',
    ],
    tip: 'Browse or search the library any time, and check yourself at the end of each article.',
  },
  {
    id: 'resources', target: '[data-nav="/resources"]', route: '/resources', title: 'Staff the project',
    what: 'Resourcing lists the people each client project needs, and who is free to do it.',
    steps: [
      'Choose “New project”, add the client (existing or new) and the project dates.',
      'Add each role it needs: level, skills, allocation and dates.',
      'Assign people from the suggestions, fix any double booking, then request and confirm the staffing.',
    ],
    tip: 'Link the deal to see the resource cost against its value, and the margin left.',
  },
  {
    id: 'daily', target: '[data-nav="/tasks"]', route: '/tasks', title: 'Stay on top of follow-ups',
    what: 'Tasks, Meetings and Notes hold the day-to-day work.',
    steps: [
      'Tick off tasks as you finish them.',
      'Open a meeting to read its notes and recap.',
      'Ask the assistant to “Generate tasks from my last meeting”.',
    ],
  },
  {
    id: 'search', target: '[data-tour="search"]', title: 'Find anything fast',
    what: 'Search looks across accounts, people, deals, meetings and notes.',
    steps: [
      'Type a name or a word in Search.',
      'Pick a result, or press Enter to see all of them.',
      'Merge repeated people and companies in Duplicates.',
    ],
  },
  {
    id: 'done', title: 'You are ready',
    what: 'A good daily routine with Certis:',
    steps: [
      'Check Notifications and approve drafts in Messages, including automatic reminders.',
      'Ask the assistant to prep your meetings and draft follow-ups.',
      'Before a big call, read the client’s Case story and the Rival playbook.',
      'Before each call, finish its training plan in the Knowledge base.',
      'Use Sales cycles to set realistic close dates.',
    ],
    tip: 'Open “How to use Certis” in the sidebar any time to see these steps again.',
  },
]

// The areas, in tour order, with a link for the guide page.
export const GUIDE_AREAS = TOUR_STEPS.filter((s) => s.target)
export const DAILY_ROUTINE = TOUR_STEPS[TOUR_STEPS.length - 1].steps

export const GUIDE_LINK = {
  chat: ['/chat', 'Open the assistant'], messages: ['/messages', 'Open Messages'], outreach: ['/outreach', 'Open Outreach'], notifications: ['/notifications', 'Open Notifications'],
  records: ['/accounts', 'Open Accounts'], stories: ['/stories', 'Open Case story'], rivals: ['/rivals', 'Open Rival playbook'],
  dashboards: ['/dashboards', 'Open Dashboards'], cycles: ['/dashboards/cycles', 'Open Sales cycles'], learn: ['/learn', 'Open the Knowledge base'], resources: ['/resources', 'Open Resourcing'], daily: ['/tasks', 'Open Tasks'],
  search: ['/search', 'Open Search'],
}
