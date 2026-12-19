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
