# Vintology Android App + Add to Home Screen

## Shortcut / PWA
- Web app manifest: `src/app/manifest.ts` — name and short_name **Vintology**,
  display standalone, start_url `/`, theme/background `#0f0e0c`, icons from `public/icons/` (crown and V, no word: the phone prints the name).
- Apple home-screen title: `appleWebApp.title = "Vintology"` in `src/app/layout.tsx`.
- Users: browser menu → **Add to Home screen / Install app** → shortcut named **Vintology**.
- Download page: `/download` (footer link "Get the app").

## Android APK
- Package: `shop.vintology.app`, version 1.0.0 (versionCode 1), minSdk 24, targetSdk 34.
- Signed release APK wrapping https://vintology.shop (WebView, JS + DOM storage,
  cookies, in-app navigation for vintology.shop, external links open in system browser).
- Signing certificate SHA-256:
  `70:D2:54:FB:71:3B:CD:BA:E1:C4:A7:33:62:81:7E:27:79:E5:45:4B:A3:F0:89:1C:07:A8:C1:CB:2E:0E:F5:8C`
- Digital Asset Links: `public/.well-known/assetlinks.json` (same fingerprint) so
  vintology.shop links can open in the app once this is deployed.
- Keystore: kept **outside the repo** at `~/workspace/vintology-apk-signing/`
  on the build machine. **Never commit the keystore or its password. Losing the
  keystore means future APK updates cannot be signed as the same app** — back it up
  in a password manager / secure vault.

## Hosting the APK (deploy step — binary is not in git)
**Not hosted yet (found 2026-12-29):** `/downloads/vintology.apk` returned 404 on the live site, so the
download button was removed. Put the file in place first, then bring the button back (it is in commit
`0fe0bec`). It pointed to `/downloads/vintology.apk`. Before/at deploy, place
the signed APK there by ONE of:
1. Copy `vintology.apk` into `public/downloads/` in the deploy artifact, or
2. Upload to Cloudflare R2 and add a Worker/redirect route for
   `/downloads/vintology.apk` to the object (serve
   `Content-Type: application/vnd.android.package-archive`).
Verify after deploy: `curl -I https://vintology.shop/downloads/vintology.apk`
returns 200 with the APK content type, and
`https://vintology.shop/.well-known/assetlinks.json` returns the JSON above.

## Rebuilding
Source: `~/workspace/vintology-android/` on the build machine
(AndroidManifest.xml + MainActivity.java + launcher icons from `public/icons/`).
Built with JDK 17 + Android build-tools 34 (aapt2 → javac → d8 → zipalign → apksigner),
no Gradle. Bump versionCode/versionName for every update and sign with the same keystore.
