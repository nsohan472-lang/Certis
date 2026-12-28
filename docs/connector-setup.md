# Certis: setting up voice and the Gmail, Telegram and Slack connections

These steps switch on the voice features and the 3 connections in the live app (https://certis-beta.vercel.app). Do them in any order. Each part works by itself.

**Keys and tokens go only into Vercel's environment variables.** Never put them in the repo, the vault or a chat.

Where to add a variable: Vercel → project **certis** → Settings → Environment Variables → Add. Choose the Production environment. After you add or change a variable, redeploy: Deployments → the latest one → ⋯ → Redeploy (a push to main also redeploys).

| Variable | Used for | Needed? |
|---|---|---|
| `SARVAM_API_KEY` | Voice in Ask Certis and Create opportunity, and "Rewrite with Sarvam" in summaries | For voice |
| `CONNECTOR_OWNER_EMAILS` | The Google emails allowed to sync Telegram and Slack, separated by commas | For Telegram and Slack |
| `TELEGRAM_BOT_TOKEN` | Your Telegram bot | For Telegram |
| `SLACK_BOT_TOKEN` | Your Slack app's bot token (starts with `xoxb-`) | For Slack |
| `SARVAM_TTS_SPEAKER` | Another voice for spoken replies (default `simran_en_customer`) | Optional |

## 1. Sarvam AI (voice)

1. Sign in at https://dashboard.sarvam.ai and open **API Keys**. Create a key.
2. In Vercel, add `SARVAM_API_KEY` with that key.
3. Redeploy.

What it costs: speech-to-text is ₹0.49 a minute (30 seconds at most per recording), and spoken replies cost about ₹2 per 1,000 characters (600 characters at most per reply). The ₹100 free credit covers roughly 200 minutes of speaking to Certis. When the credit runs out, the app says "Voice is out of Sarvam credits".

The key stays on the server. The browser sends audio to `/api/voice`, which only answers people signed in with Google.

## 2. Gmail (read-only, in your browser)

Gmail needs no token in Vercel. Each person connects their own inbox, and the access lasts about an hour, in that browser tab only.

In Google Cloud console, open the project **certis-crm-bco45** (the Firebase project):

1. **APIs & Services → Library**: search for "Gmail API" and press **Enable**.
2. **Google Auth Platform → Branding** (older consoles: OAuth consent screen):
   - App name: **Certis**. This also fixes the sign-in screen that still shows certis-crm-bco45.firebaseapp.com.
   - Add a support email and a developer contact email.
3. **Data access** (or Scopes): add `https://www.googleapis.com/auth/gmail.readonly`.
4. **Audience**: keep the publishing status **Testing**. Add each Gmail account that will connect as a **test user** (up to 100).

Notes:
- Google shows "Google hasn't verified this app" for this scope. A test user presses **Continue**. That is normal for a prototype. Making it public needs Google's verification for a restricted scope, which is a long review.
- In Certis, open Settings → Connections → **Connect Gmail**. Pick the same Google account you signed in to Certis with. Then press **Sync now**. It reads the last 14 days (up to 50 messages, no promotions or social).

## 3. Telegram

1. In Telegram, open **@BotFather** and send `/newbot`. Give it a name (for example "Certis sales bot") and a username that ends in `bot`. BotFather replies with a token.
2. Send `/setprivacy`, pick your bot, and choose **Disable**. Without this the bot sees only commands in groups.
3. In Vercel, add `TELEGRAM_BOT_TOKEN` with the token, and `CONNECTOR_OWNER_EMAILS` with your Google email. Redeploy.
4. Add the bot to the customer groups you want in Certis. You can also forward a private chat to the bot.
5. In Certis, open Settings → Connections → **Connect Telegram**, then **Sync now**.

Limits to know:
- A bot cannot read your own private chats. It sees only groups it is in and messages sent to it.
- Telegram keeps new messages for the bot for 24 hours. Sync at least once a day.
- If you ever set a webhook for this bot, syncing stops (Telegram allows one or the other). Remove it with `https://api.telegram.org/bot<token>/deleteWebhook` in a browser.
- To match a chat to a person, add their Telegram username on the person's page in Certis.

## 4. Slack

1. Go to https://api.slack.com/apps → **Create New App** → **From a manifest**. Pick your workspace and paste:

   ```yaml
   display_information:
     name: Certis
     description: Reads customer channels into Certis deals. Read-only.
   features:
     bot_user:
       display_name: Certis
       always_online: false
   oauth_config:
     scopes:
       bot:
         - channels:history
         - channels:read
         - groups:history
         - groups:read
         - users:read
         - users:read.email
   settings:
     org_deploy_enabled: false
     socket_mode_enabled: false
     token_rotation_enabled: false
   ```

2. Press **Install to Workspace** and allow it.
3. Open **OAuth & Permissions** and copy the **Bot User OAuth Token** (`xoxb-…`).
4. In Vercel, add `SLACK_BOT_TOKEN` with that token. Make sure `CONNECTOR_OWNER_EMAILS` has your Google email. Redeploy.
5. In each Slack channel you want in Certis, type `/invite @Certis`.
6. In Certis, open Settings → Connections → **Connect Slack**, then **Sync now**. The first sync reads the last 14 days of up to 15 channels.

## How imported messages are handled

- A message from someone already in Certis (same email, or same Telegram username) is added to their deal straight away. A toast offers **Undo**.
- Everything else waits under **To review** in Settings → Connections, with a suggested company when the email domain or the chat name matches. You can add it to a deal, create an opportunity from it, or ignore it.
- Imported messages are kept only in that browser (like the rest of the prototype's data). Nothing is stored on a server.
- Certis only reads. It never sends anything through Gmail, Telegram or Slack.
- **Disconnect and delete** removes the connection and every message it imported.

## Who can use what on the live app

| Feature | Who |
|---|---|
| Voice and Sarvam summaries | Anyone signed in with Google |
| Gmail | Anyone signed in, with their own inbox (must be a test user while the app is in Testing) |
| Telegram and Slack | Only the emails in `CONNECTOR_OWNER_EMAILS`, because the bot and the Slack app are yours |

On localhost, the demo sign-in cannot reach these services. The buttons say "This works on the live app".
