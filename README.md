# Stark

تطبيق Stark للآيفون والأندرويد. يبنيه GitHub تلقائياً بكل تحديث، والملفات تطلع بقسم **Releases**:

- **Stark-android.apk**: للأندرويد (والتابلت). نزّله من التلفون ونصّبه.
- **Stark-iphone.ipa**: للآيفون، ينصب عن طريق AltStore.

المفاتيح ما تنحط هنا أبداً: تنحفظ على التلفون بس.

## Updates

- **Inside the app (most updates):** on start and when it comes back to the screen, Stark asks GitHub for the latest
  release. If only the interface changed, it downloads just the changed files (each checked against `www/release.json`),
  keeps them in a new folder, and opens from it next time. A version that fails to start is undone automatically.
- **Full updates (new native code):** Android downloads the APK and opens the system installer; iPhone opens AltStore.
- After changing anything in `www/`, run `npm run manifest` (the tests fail if `www/release.json` is stale).
  Raise `NATIVE_API` in `scripts/web-manifest.js` and both `StarkWebPlugin` files when web code needs new native code.

## Stark's server (no linking needed)

`server/` is a small Cloudflare Worker. It holds a Groq key so anyone can use the app without a key or a QR code,
and passes requests through without storing what anyone says (logs off, no chats). Each phone sends a random id it
made itself, used for rate limits and for one small record per phone: messages used today and, for subscribers, when
the subscription ends.

**Daily messages:** free phones get 40 a day (the day turns at midnight in Baghdad); a subscription code opens 200 a day
for 30 days. Codes look like `STARK-XXXX-XXXX-XXXX`; the server keeps only a hash of each one. A code can follow its
owner to a new phone up to 3 times, and a second code adds 30 days to what is left. The owner makes codes in the app
(Settings → Subscription → I'm the app's owner) with an owner key made on their phone. `PRICE` and `CONTACT` in
`server/wrangler.toml` set what the Subscription page shows. Gemini is not offered through the server: its free tier
uses prompts to improve Google's products. People can still add their own Groq key in the app's settings.

The cloud build deploys it on every push to `main` when these repository secrets exist:
- `CLOUDFLARE_API_TOKEN`: a Cloudflare API token made from the "Edit Cloudflare Workers" template.
- `STARK_SERVER_GROQ_KEY`: a Groq key just for the server (turn on Zero Data Retention in Groq's Data Controls).
- `STARK_OWNER_KEY`: the owner key from the app's owner page, so only the owner's phone can make subscription codes.

## Google, web search, files, pictures and the Today summary

- **Google (each person's own account):** Settings → Google account opens Google's page through Stark's server
  (`/google/start`, PKCE). Google sends the person back to `app.stark.assistant://google`; the server swaps the
  one-time code for tokens with the client secret it keeps (`STARK_GOOGLE_CLIENT_ID` / `STARK_GOOGLE_CLIENT_SECRET`)
  and stores nothing. The refresh token stays on the phone. Stark asks before reading each kind of data
  (Allow always / Allow this time / Don't allow) and shows every event or task before adding it.
  Google limits unverified apps to 100 users; Gmail and Drive scopes need Google's yearly security assessment beyond that.
- **Web search:** from the phone itself (DuckDuckGo's plain page, Wikipedia as a fallback); no key, nothing kept.
- **Files:** PDF (pdf.js, Apache-2.0), Word (mammoth, BSD-2) and text files are read on the phone; up to 8,000
  characters of each go to the brain with the message.
- **Pictures:** drawn on the owner's Cloudflare account with Workers AI (flux-1-schnell); 5 a day per phone free,
  20 for subscribers. If the Cloudflare token may not use Workers AI, the server deploys without pictures.
- **Today:** weather (open-meteo) for where the phone is (a typed city, the phone's location if allowed, the network,
  or the time zone), news for that country (Google News), and today's events, tasks and important mail once allowed.

Google Cloud setup for the owner: in the same project, create an OAuth client of type *Web application* with the
redirect URI `https://<your worker>/oauth/google`, then add its ID and secret as the two repository secrets above.
