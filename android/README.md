# tarteel.tv Android app (Trusted Web Activity)

A thin Android shell that opens https://tarteel.tv fullscreen in Chrome via a
Trusted Web Activity. Generated with Bubblewrap from `twa-manifest.json`.
Package id: `tv.tarteel.app`.

## Build

Needs JDK 17 and the Android SDK (`local.properties` → `sdk.dir=...`).

```sh
cd android
JAVA_HOME=~/.sdkman/candidates/java/17.0.21.0+9-tem ./gradlew assembleRelease bundleRelease
```

- APK (sideload): `app/build/outputs/apk/release/app-release.apk`
- AAB (Play Store): `app/build/outputs/bundle/release/app-release.aab`

Bump `versionCode` / `versionName` in `app/build.gradle` (and `twa-manifest.json`) for each Play upload.

## Signing

`android.keystore` (alias `tarteel`) and `keystore.env` (its passwords) are
gitignored. **Back them up** — losing them means you can't ship updates to the
same listing (unless you use Play App Signing with an upload key).

## Fullscreen verification (Digital Asset Links)

`public/.well-known/assetlinks.json` must list the SHA-256 of every signing
cert, or the app shows a browser URL bar. It lists two: Google Play's app
signing key (`C1:DF:…:EB:D4`, used for Play installs; Play Console → Protected
with Play → App signing) and this repo's upload key (`E0:64:…:5E:18`, used for
the sideloaded APK).

## Regenerating

`npx @bubblewrap/cli update` rewrites `app/build.gradle` from
`twa-manifest.json`. If you run it, re-add the `signingConfigs` block.
