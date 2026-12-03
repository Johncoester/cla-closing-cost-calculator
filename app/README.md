# CLA Title phone app (iOS + Android)

The closing cost calculator (index.html in the repo root) packaged as a native app with Capacitor 8.

- **Same calculator, bundled:** `scripts/build-www.js` copies index.html, fee-snapshot.js, zip-county.js, img/ and portal/ into `www/`. The app works offline with the built-in fee tables and loads the live sheet + portal CLA fees when online, exactly like quotes.clatitle.com.
- **Native extras** (`src/app-bridge.js`): "Share PDF" makes a PDF of the estimate and opens the share sheet (Mail, Messages, Files, AirDrop, Print); "Copy quote" also opens the share sheet; splash screen and status bar.
- **Builds run in GitHub Actions** (`.github/workflows/mobile-app.yml`): an Android test APK and an iOS simulator build on every change; signed store builds once the store secrets are added (see the top of the workflow file).
- **Store material:** `store/LISTING.md` (text, privacy answers, review notes), `store/screenshots/`, `store/play-*.png`, `assets/icon-only.png` (1024 App Store icon). Privacy policy: `/privacy.html` in the repo root.

Commands (from `app/`): `npm ci`, `npm run sync` (rebuild www + copy into the native projects), `npm test` (browser smoke test), `npm run icons` (redraw icon/splash and regenerate every size), `node scripts/screenshots.js`.

Version: bump `version` in app/package.json for each store release (the build number is the GitHub run number).
