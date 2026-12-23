# Android build

The Capacitor app under `apps/mobile` bundles its own React client and talks to the same FastAPI API. It includes venue and booking filters, booking detail screens, live availability, guest verification and booking, account login, owner approvals, platform booking review, hourly, daily, and monthly business analytics, offline status, Android back handling, and native sharing.

Install Node.js 22, Android Studio, Android SDK platform 36, and JDK 21. Set `VITE_SPORTIVA_API_URL` to the public HTTPS gateway. The emulator can connect to a locally running API through `http://10.0.2.2:8000` in a debug build with `SPORTIVA_MOBILE_ALLOW_HTTP=true`.

```powershell
Set-Location apps/mobile
npm ci
npm run android:sync
Set-Location android
.\gradlew.bat assembleDebug
.\gradlew.bat bundleRelease
```

For a distribution build configure `SPORTIVA_ANDROID_APP_ID`, set `VITE_SPORTIVA_API_URL` to the deployed HTTPS API, and set `SPORTIVA_MOBILE_ALLOW_HTTP=false` before syncing. Store the upload key in a secret store and use Android Studio's signed application bundle workflow.

Both the debug APK and unsigned release bundle were built and inspected locally. The debug APK uses `http://10.0.2.2:8000`. The unsigned bundle uses `https://sportiva.example` for packaging verification. A distribution build needs the deployed API and the upload key.

## Store preparation

Capture the venue list, resource and slot selection, and booking confirmation in portrait orientation using test accounts. The Android project includes default adaptive and legacy icons and a branded splash screen.

When completing the Data safety form, inventory the account email, booking contact name, booking history, and authentication session data used by the current client. Review the form against the provider and analytics configuration of the distributed build. The public privacy and account deletion flows, push notifications, invoices and QR check-in in the native client, signed distribution, and store submission remain open.
