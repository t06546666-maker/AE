# Android update-success notice

The root app calls `useAppUpdateSuccess` after session restoration. Android's `AppUpdateStatus` plugin reads the installed package's first-install and last-update times and version code. A fresh install is not treated as an upgrade. The plugin persists the acknowledged version in private app preferences only after the visible foreground app requests the message through the existing toast system.

The native plugin is explicitly registered in MainActivity. Browser sessions and older installed apps that do not have the plugin are skipped. Missing native access or storage failure cannot interrupt sign-in, checkout or other app use. Foreground retries and a per-session set prevent duplicate messages, including React StrictMode replay. No update-policy endpoint or force-update switch is changed.

The message is `AE updated successfully`. It is not an AAB installer, an enforcement change or a notification broadcast.

Release preparation: the main repository's Gradle version value is not the live Play release number. The live tracks were read on 25 Dec 2026: production v145/1.2.18, internal v151/1.2.24. The next signed AAB must use a version code above 151, retain the verified v151 source/features, and include these new hook/helper/native files and the two App/MainActivity insertions. Do not rebuild the old production app by changing only the filename. No new AAB is created by this source change.

Validation: `tests/app-update-success.cjs` covers lifecycle behavior and optional JDK/Android SDK compilation; `tests/app-updates.cjs` preserves role-scoped controls and the production-availability requirement. `npm run check` verifies types and server syntax.
