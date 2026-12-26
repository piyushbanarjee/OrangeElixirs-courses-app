# Device Migration Guide (`OrangeElixirs-courses-app`)

This guide is written so an AI agent or developer on a new machine can clone and run the full monorepo with minimal friction.

> **Important:** Because this is a **private** repository, local environment files (`.env`, `admin-portal/.env.local`, `admin-portal/functions/.env.local`, `admin-portal/functions/.env.orange-elixirs`) have been committed here temporarily for migration. Do **not** make this repository public while those files are tracked.

---

## 1. Repository Layout

| Path | Stack | Purpose |
| --- | --- | --- |
| `./` | Expo SDK 54 / React Native 0.81 | Android & iOS student app |
| `admin-portal/` | React 19 + Vite 6 | Owner & admin web portal |
| `admin-portal/functions/` | Node 22 / Firebase Functions v2 | `studentApi`, `adminApi`, `purchaseWebhook`, `completeAccountDeletions` |
| `scripts/purge-forum-data.mjs` | Node script | One-time Firestore cleanup (dry run by default; `--execute` to delete). Do **not** run without approval. |

- **Current active branch:** `main` (forum removed; auto-renewing monthly subscription via RevenueCat; owner-managed `app_content`, `announcements`, and immutable `legal_docs/{type}/versions/{n}`).
- **Archive branch:** `archive/forum-version` (frozen snapshot from `3a2156e` with `FORUM_ARCHIVE_NOTES.md`). **Do not merge or deploy it as-is.**

---

## 2. Files Already Committed

No need to recreate these after cloning:
- `.env` — mobile Firebase & Google Web Client ID config
- `google-services.json` — Android Firebase config
- `GoogleService-Info.plist` — iOS Firebase config
- `admin-portal/.firebaserc` — points to Firebase project `orange-elixirs`
- `admin-portal/.env.local` — Vite Firebase & API URL config
- `admin-portal/functions/.env.local` & `admin-portal/functions/.env.orange-elixirs` — functions local env config (note: `BUNNY_*` entries are legacy/unused and can be ignored)

*Intentionally omitted:* `admin-portal/functions/.secret.local` (only contained unused legacy `BUNNY_STORAGE_PASSWORD` and `BUNNY_STREAM_API_KEY`).

---

## 3. Prerequisites on the New Machine

Reference versions from the source machine:
- **Node.js:** `v22.23.2` (use Node 22 LTS)
- **npm:** `10.9.8`
- **Git:** latest
- **Java JDK 17 or 21:** required for `npm run test:security` (Firebase Firestore Emulator)
- **Android Studio / Xcode:** only needed for local native builds (`expo run:android` / `expo run:ios`)

---

## 4. Bootstrap Commands (Run in Repo Root)

```bash
npm ci
npm --prefix admin-portal ci
npm --prefix admin-portal/functions ci
```

Verify everything works:

```bash
npm test
npm run admin:build
npm run test:security
```

---

## 5. CLI Logins & External Secrets (Cannot Be Committed)

1. **Firebase CLI:**
   ```bash
   npx firebase login
   ```
2. **EAS CLI (for mobile builds):**
   ```bash
   npx eas login
   ```
3. **Firebase Secret Manager (production Cloud Functions):**
   These live in Google Cloud / Firebase Secret Manager, not in git:
   - `REVENUECAT_WEBHOOK_SECRET`
   - `REVENUECAT_API_KEY` (RevenueCat v1 secret API key for `POST /purchases/sync`)
   - `APPLE_PRIVATE_KEY` (if using Apple Sign-In token revocation on account deletion)

   Set/update via:
   ```bash
   npx firebase --config admin-portal/firebase.json functions:secrets:set REVENUECAT_WEBHOOK_SECRET
   npx firebase --config admin-portal/firebase.json functions:secrets:set REVENUECAT_API_KEY
   npx firebase --config admin-portal/firebase.json functions:secrets:set APPLE_PRIVATE_KEY
   ```

4. **Remaining `.env` / EAS Secrets to Fill In for Subscriptions & Release:**
   These are **not** in the committed `.env` yet (fill in locally or in EAS Secrets before running production builds):
   - `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`
   - `EXPO_PUBLIC_REVENUECAT_IOS_KEY`
   - `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`
   - `EXPO_PUBLIC_APPLE_PASS_PRODUCT_ID`
   - `EXPO_PUBLIC_GOOGLE_PASS_PRODUCT_ID`
   - `EXPO_PUBLIC_REVENUECAT_ENTITLEMENT_ID` (optional)
   - `EXPO_PUBLIC_APP_ENV` (`production` in prod builds)
   - `EXPO_PUBLIC_REVENUECAT_TEST_STORE_KEY` & `EXPO_PUBLIC_TEST_PASS_PRODUCT_ID` (dev/Test Store only)
   - `EXPO_PUBLIC_STUDENT_API_URL` (optional; defaults to `https://asia-south1-orange-elixirs.cloudfunctions.net/studentApi`)
   - `EXPO_PUBLIC_SUPPORT_EMAIL` (optional placeholder override)
   - `EXPO_PUBLIC_PRIVACY_POLICY_URL` (optional placeholder override)

---

## 6. Common Dev Commands

- **Mobile dev client:** `npm start` (or `npx expo start --dev-client`)
- **Admin portal dev server:** `npm run admin:dev` (runs at `http://127.0.0.1:5173`)
- **Admin portal production build:** `npm run admin:build`
- **Deploy Firestore rules & indexes:** `npx firebase --config admin-portal/firebase.json deploy --only firestore`
- **Deploy Cloud Functions:** `npx firebase --config admin-portal/firebase.json deploy --only functions`

---

## 7. Quick Prompt for the Agent on the New Device

> Read `MIGRATION.md`. Run `npm ci`, `npm --prefix admin-portal ci`, and `npm --prefix admin-portal/functions ci`, then verify with `npm test`, `npm run admin:build`, and `npm run test:security`. Confirm the app config and local `.env` files are already present, and list any missing CLIs or secrets I need to sign into.
