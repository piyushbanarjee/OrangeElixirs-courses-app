# Orange Elixirs Studio

Standalone owner and viewer website. The mobile app is the learner experience; no administrative routes or upload credentials exist in it.

## What is included

- Google sign-in and server-enforced access to a separate `staff` registry (`owner` and read-only `viewer` roles).
- **Overview**: student/course counts, chapter breakdown, recent production conversions.
- **Revenue & Subscriptions**: live Firestore `count()` metrics excluding `SANDBOX` (active, expiring in 7 days, lapsed, billing issues, refunds), estimated MRR from active auto-renewing production subscriptions, RevenueCat link, per-student purchase history, and owner-only audited grant/extend and revoke actions (reason required).
- **Course**: edit course details, draft/publish/archive, drag-and-drop chapter reordering, always-visible **Free / Paid** chapter toggle, PDF uploads (10 MB limit), public free chapter publishing (`public/free/{chapterId}-{rev}.pdf`), and tester invitations.
- **Content**: plain-text editor for every `Home` section (hero title/text, learn bullets, educator, FAQ, contact, banner, pricing/config), announcements, and immutable versioned legal documents.
- **Support**: unified inbox for signed-in and guest tickets, status/category filters, SLA due-date timer, threaded replies, staff-only internal notes, audit entries, and owner-configurable resolved ticket retention period.
- **Students**, **Team access**, and **Activity log**.
- Explicit sample workspace for UI review without calling production APIs.

## Local development

Requires Node 22 and a Java runtime supported by the Firebase emulator.

```bash
npm ci
npm --prefix admin-portal ci
npm --prefix admin-portal/functions ci
cp admin-portal/.env.example admin-portal/.env.local
npm run admin:dev
```

For isolated local emulators, set `VITE_USE_EMULATORS=true` and `VITE_FIREBASE_PROJECT_ID=demo-orangeelixers`.

Open **Explore sample workspace** to explore the portal without Firebase credentials.

## Deployment: Firebase Hosting Target & Backend

The `admin-portal/` directory is the single source of truth for `firebase.json`, `.firebaserc`, `firestore.rules`, `firestore.indexes.json`, `storage.rules`, `functions/`, and `dist/`.

1. Sign into the Firebase CLI and enable Google sign-in in Firebase Auth (add the portal domain to Authentication -> Authorized domains).
2. Configure `admin-portal/functions/.env.<firebase-project-id>` from `.env.example` (set `ADMIN_ALLOWED_ORIGINS`, store product IDs, and feature flags).
3. Bootstrap the owner account using Application Default Credentials:

```bash
npm --prefix admin-portal/functions run bootstrap-owner -- actual-owner@gmail.com <firebase-project-id>
```

4. List your Firebase Hosting sites, bind the `portal` hosting target, build the portal, and deploy:

```bash
npx firebase hosting:sites:list
npx firebase --config admin-portal/firebase.json target:apply hosting portal <site-id>
npm run admin:build
npx firebase --config admin-portal/firebase.json deploy --only functions,firestore,storage,hosting
```

## Chapter Storage

- Paid chapters are stored privately at `chapters/<uuid>.pdf` (`private, no-store`) and delivered via short-lived V4 signed URLs.
- Free chapters are published to `public/free/<chapterId>-<rev>.pdf` (`public, max-age=31536000, immutable`) so guests can read them without signing in.

## Tests

From the repository root:

```bash
npm run lint
npm test
npm --prefix admin-portal test
npm --prefix admin-portal/functions test
npm run test:security
npm run admin:build
```
