# Certis CRM: flows prototype

A working CRM prototype. It began as a rebuild of the 7 Lightfield web flows on Mobbin (log in, log out, chat with a suggested idea, chat with a doc, search, filter accounts, create an account). It then gained the folk web flows the first build lacked: groups, pipeline boards, views, the person panel, custom fields, enrich, recap, bulk email with an approval queue, duplicates, full-page search, dashboards and team invites. The teardowns are `../../03-research/lightfield-flows.md` and `../../03-research/folk-flows.md`.

- Synthetic data only. Phone numbers use the `+91 00000` range, which no real Indian number uses.
- The assistant runs deterministic rules (`src/lib/agent.js`) and makes no model call.
- Nothing reaches a customer without a person's approval. Emails and WhatsApp messages, including every draft from Email all and from the assistant, wait in **Messages** until someone clicks Approve & send. Sending is simulated.
- Every change the assistant makes is logged on the record, with Undo where it can be undone (Enrich and Enrich all included).
- **Case story** (`#/stories`) is separate from Dashboards. Dashboards are basic visual reports. A case story tells one client's journey as a storyboard, from first contact to the current status, using Gmail, Slack, WhatsApp, calls, meetings, notes and deal-stage changes.
  - The list page starts with filters: client or person name, outcome, stage, channel, owner and last activity.
  - Each story has numbered scenes (one per deal stage), warning signs and things that helped, which are flagged from the messages and from silences of more than 10 days.
  - Each story ends with "Why we lost", "What made it work" or "Where things stand".
  - "Run the story" plays it scene by scene, with play, pause, step, speed and keyboard controls.
  - Gmail, Slack and WhatsApp history is simulated. Anything done in Certis (calls, approved messages, meetings, notes, stage changes) joins the story live.
  - Sample clients include a lost deal (Deccan Spice Exports) and a won deal (Orbit Tiles & Ceramics). Scene illustrations were generated with Higgsfield (`public/story/`).
- **Sales cycles** (`#/dashboards/cycles`, a tab of Dashboards and its own sidebar item) shows how long deals take to close in each domain: fintech, automotive, FMCG and agri, logistics, IT and engineering services, manufacturing, banking and finance, pharma and life sciences.
  - The headline states the finding.
  - One bar per domain is split by stage, with the middle half of won deals marked.
  - Each domain has a detail view: where the time goes, win rate, buying group, how deal size changes the cycle, and what held deals up.
  - A close-date estimator works for any deal, and an open-deals check shows On track / Running long / Stuck in stage.
  - Open case stories show the typical cycle for their domain.
  - The deal history is synthetic (seeded, `src/lib/cycles.js`) and is not an industry benchmark. Deals won or lost in Certis join it live.
- **Rival playbook** (`#/rivals`, deal view `#/rivals/<account>`) shows how rival types closed deals like ours, and what could still go wrong in each open deal. The rival types are a low-cost local CRM, a global enterprise suite, a WhatsApp-first startup, and no decision.
  - The overview shows who beats us and where in the deal each rival strikes. Each rival has a card: how they close, the signs they are in a deal, and what worked against them.
  - For each open deal it shows:
    - the likely rival from similar past deals, and their moves by day with "this deal is here" marked;
    - eight edge cases, such as a last-minute undercut, a silent buyer, a single contact, a pilot that never converts, a re-tender, a financial-year freeze, or a bundled free CRM. Each is flagged "Showing now" only when the deal's case story shows the sign. A financial-year freeze whose forecast close falls in January to March shows "Watch", with the reason;
    - a counter-move email that is only drafted and waits in Messages for approval. Each draft is tagged by deal and edge case, so the same one is never queued twice. The button is disabled when the contact has no email.
  - Deals lost in Certis with a known rival count in the "who beats us" shares.
  - Rivals are archetypes, not real companies. The history is synthetic (`src/lib/rivals.js`, tagged on top of the Sales cycles history).
- **Knowledge base** (`#/learn`) helps the sales team learn and train before a call:
  - The library has 19 articles in 5 collections: Start here, Stage playbooks (Discovery to Negotiation), Industry primers (8 industries, using the same figures as Sales cycles), Rival playbooks (the 4 rival types) and Objections and edge cases. It can be searched and filtered, and each article ends with a "Check yourself" quiz. Full marks marks the article as read.
  - **Prepare for your next calls** lists each open deal with its next call and a status: *Train before the call*, *Training in progress* or *Ready for the call*.
  - **Call prep** (`#/learn/prep/<account>`) shows:
    - a verdict saying what is left to do;
    - a brief of the deal so far (last touch, likely rival, warning signs);
    - a training plan picked for the deal's stage, next stage, industry, likely rival and the warning signs showing now, with the reason for each pick;
    - a readiness check with one question per article. Its edge-case question is about a sign the deal actually shows. Scoring 80% or more marks the deal ready, and the attempt is logged on the account.
  - Open it from the sidebar, from "Call prep" on an account, or from the tour.
  - The articles are an internal playbook written for this prototype (`src/lib/learn.js`, `src/Learn.jsx`).
- **Resourcing** (`#/resources`) lets a salesperson or engagement manager plan the people a client project needs:
  - **New project** (`#/resources/new`):
    - client details: an existing client, or a new client with industry, city and primary contact (name, email, phone);
    - project details: an optional linked deal, the name, the dates, the engagement manager and scope notes.
  - **Project page** (`#/resources/<id>`):
    - each role needed: level, skills, allocation, dates, the person assigned or "Open", and its cost;
    - **Assign**, which suggests people with the same role and matching skills, and shows how much of their time is free;
    - warnings when anyone is booked over 100% across projects;
    - the resource cost against the deal value, and the margin left (flagged below 30%);
    - Request, then Confirm staffing. Confirming needs every role filled, and each step is logged on the account.
  - **Plan resources shortcut on won deals.** It appears next to each won deal on Opportunities, in the "marked Won" toast, in the account's opportunity list and at the end of a won case story. It opens a new project with the client and the deal already filled in (`#/resources/new/<account>/<deal>`). Once a project exists, the shortcut reads "View resourcing".
  - **Team availability** shows each person's booking this week and their peak over the next 30 days.
  - The team of 14 is synthetic, and the costs are estimates from a day-rate card (`src/lib/resources.js`, `src/Resources.jsx`).
- **Key reports** (Dashboards tabs, `#/dashboards/<report>`; cards on the Dashboards overview). They share one filter bar: date range, source, industry, company size (MSME bands), team and salesperson. The filters stay as you move between reports. Most charts have a Chart/Table switch. The team, salaries and about 1,400 leads over 18 months are synthetic, from a fixed seed; deals in Certis join live, with the contact's Channel as the lead source.
  - **Lead sources** (`/sources`): leads, qualified, won, revenue, cost per lead and per win, revenue per ₹1 of channel cost, first-reply time and a 12-month trend for each source. Select a source to see its leads. Export as CSV.
  - **Closures by source** (`/closures`): share of leads against share of revenue won, deals won each month, a heatmap of win rate by source and industry, and the latest wins.
  - **Leaderboard** (`/leaderboard`): rank by revenue, deals won, target reached, win rate, activity or first-reply time. Shows movement against the previous period, highlights your own row and has team totals.
  - **Funnel and forecast** (`/funnel`): the drop-off at each step, this or next quarter's forecast against target (won, weighted pipeline, best case), and sales velocity.
  - **Win and loss** (`/winloss`): loss reasons, the stage where deals are lost, and the win rate by quarter.
  - **Sales cost to closures** (`/sales-cost`, private): sales salary against closures for medium manufacturing companies.
    - It opens only after a request with a reason is approved by Finance and HR, for 1 or 7 days.
    - The prototype lets you act as the approver.
    - Each view is logged; access expires or can be ended; the report can't be exported.
  - The CRM research behind these is in `03-research/dashboard-research.md` (`src/lib/reports.js`, `src/Reports.jsx`).
- **Outreach** (`#/outreach`) has two parts. Certis drafts every message, but nothing reaches a client until a person approves it in Messages, and each send is logged on the person.
  - **Automatic reminders** (`#/outreach`). Four rules, each with an on/off switch, a timing and an editable email:
    - a meeting reminder (24 hours before, by default);
    - a follow-up when a Discovery or Demo deal has had no contact for 5 days;
    - a proposal follow-up after 7 quiet days in Proposal or Negotiation;
    - a check-in 30 days after a win.
  - While Certis is open, it checks the rules every 30 seconds and drafts due reminders into Messages. Each reminder is drafted once: a discarded one is not made again. "Draft now" drafts an upcoming reminder early. A "Notify the team" switch posts drafted and sent messages in Notifications.
  - **Festive greetings** (`#/outreach/festivals`). A 2027 calendar of 26 Indian and international festivals, filtered by Indian / International and the next 90 days or the rest of the year.
    - Moon-based dates are flagged as able to move by a day. Durga Puja, Chhath and Guru Nanak Jayanti are flagged as approximate.
    - Writing a greeting takes three steps: who to greet, the message, and when it goes out.
    - Who to greet: clients, prospects, or people in the festival's regions, plus an optional group. Lost deals, people without an email, opted-out people and anyone already greeted are left out, with the reason shown.
    - The message: a suggested greeting with {first}, {company} and {me}, a live preview, and a warning if it reads like a sales pitch.
    - When it goes out: the festival morning at 9 AM, a time you pick, or on approval.
  - Certis never guesses religion or community from a name. Regional festivals go by state, which comes from the person's or company's city.
  - **Who gets what** (`#/outreach/people`) turns automatic reminders and festive greetings off for each person.
  - **Scheduled sending.** Approving a draft with a later send time moves it to a new Scheduled tab in Messages. It goes out at that time (simulated), or you can cancel the schedule.
  - Festival dates were checked against published 2027 calendars. See the case notes for the sources.
- **Help for new users:**
  - Hover over or tab to a sidebar item (Case story, Rival playbook, Dashboards, Sales cycles and the rest) to see what it is for. Screen readers get the same text through `aria-describedby`.
  - **How to use Certis** (`#/guide`) explains each area step by step and gives a daily routine.
  - The **guided tour** (15 steps) opens each page in turn and highlights it in the sidebar. Use Next and Back, the arrow keys, or Esc. Start it from the "New to Certis?" prompt (shown on the first visit), the guide page, or the Help menu.
  - All of this text is in `src/lib/guide.js`; the components are in `src/Guide.jsx`.
- The **Beta** badge sits beside the logo. Clicking it explains what is in beta.
- Logo (27 Dec 2026): `public/brand/certis-mark.svg`, an indigo rounded tile with a white C and an emerald check that leaves through the C's opening. It is drawn by hand as an SVG so it stays sharp at every zoom level. Two Recraft vector concepts from Higgsfield set the direction. PNG exports: `favicon.png` (64), `brand/certis-mark.png` (256), `brand/apple-touch-icon.png` (180). The first logo options are kept in `public/brand/option-1..4.png`. The tagline "Be Certain" was removed.
- **Certis, the mascot** (`src/Mascot.jsx`, rules in `src/lib/mascot.js`): an original panda with round glasses, an indigo scarf and a check badge, made with Higgsfield (Seedream for the still; a 4-second Seedance 2.0 Mini clip at 720p for the cheer). The user's Pinterest pin is a Freepik stock vector, so it served as a concept only and was never used as an image input.
  - It pops up for winning moves only: a deal moved to Won, a call readiness check passed, or a project team confirmed. A watcher compares each new state with the last one, so this works from any screen and from chat.
  - The card sizes itself: `clamp()` widths and a container query. On roomy screens it is a tall card in the bottom-right corner. On short or narrow screens (640 px or less) it becomes a short strip centred at the bottom.
  - It closes after 8 seconds (paused while hovered or focused), or with × or Escape. It never takes focus, and it is announced through a polite live region. With reduced motion it shows the still image, not the video.
  - Settings → "Certis, the mascot" turns it off (saved in `localStorage` as `certis-mascot`) and has a "Show me" preview. Certis also appears on the login page and on How to use Certis.

```
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (store, people, story, cycles, rivals)
npm run build && npx vite preview --port 4317
npm run e2e        # browser suite against :4317, uses installed Google Chrome
```

Sample files to try: `public/sample-onboarding-checklist.txt` (chat with a doc) and `public/sample-accounts.csv` (Import CSV).

Where things are: `src/lib/store.js` (accounts, deals, tasks, reducer), `src/lib/people.js` (people, groups, fields, outbox, duplicates, recap), `src/Person.jsx` (person panel and its modals), `src/Groups.jsx` (groups, board, table, bulk actions), `src/Extras.jsx` (search, Messages, duplicates, dashboards, invites), `src/lib/story.js` (story events, chapters, signals) and `src/Story.jsx` (case story list, storyboard, player), `src/lib/cycles.js` and `src/Cycles.jsx` (sales cycles), `src/lib/rivals.js` and `src/Rivals.jsx` (rival playbook), `src/lib/guide.js` and `src/Guide.jsx` (hover descriptions, guide page, guided tour), `src/lib/learn.js` and `src/Learn.jsx` (knowledge base and call prep), `src/lib/resources.js` and `src/Resources.jsx` (resourcing), `src/lib/outreach.js` and `src/Outreach.jsx` (reminder rules, festival calendar, greetings, automation runner), `src/lib/reports.js` and `src/Reports.jsx` (key reports and the private sales-cost report).
