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
