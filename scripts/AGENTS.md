# scripts
- AdMob patch scripts confine edits to one method via `scripts/admob-patch-lib.js` when an anchor repeats; `verify-admob-patches.js` checks per-method placement and that re-running the chain changes no file, so a first-match patch cannot land in the wrong scope.
- Android app code may read `BuildConfig` only while `android/app/build.gradle` keeps `buildFeatures.buildConfig = true` (AGP 8 default is off); `native.mjs verify` enforces this and the namespace match.
