# Orange Elixirs Studio

Standalone owner and moderator website. The mobile app is the student experience; no administrative routes, upload credentials, or moderator controls remain in it.

## What is included

- Google sign-in and server-enforced access to a separate `staff` registry.
- Owner: create/edit courses, draft/publish/archive, chapter reordering, PDFs, planned INR price and access days, tester invitations, moderator management, activity log.
- Moderators: reports, official branded posts/replies, content removal, warnings, temporary/indefinite forum suspension and restoration.
- Audit records identify the individual moderator behind the shared public Orange Elixirs identity.
- Firebase Storage PDF uploads through the protected server (10 MB PDF limit).
- Course revision checks prevent one editing session silently overwriting another. Archiving preserves purchases and learning history.
- Reply notifications and comment counts are maintained by an idempotent Firestore trigger. The notification inbox supports read state and opening the discussion.
- Explicit sample workspace for review; sample actions never call production APIs.

## Local development

Requires Node 22 and a Java runtime supported by the Firebase emulator. Android Studio's bundled Java works on the current machine.

From this folder:

```powershell
npm ci
npm --prefix functions ci
Copy-Item .env.example .env.local
npm run dev
```

For isolated local emulators set `VITE_USE_EMULATORS=true`, `VITE_FIREBASE_PROJECT_ID=demo-orangeelixers`, and use a dummy API key and app ID.

Open **Explore sample workspace** for a working UI review without any Firebase account or hosting keys.

## Deployment: Firebase backend and hosting

The `admin-portal/` directory is the single source of truth for `firebase.json`, `.firebaserc`, `firestore.rules`, `firestore.indexes.json`, `storage.rules`, `functions/`, and `dist/`.

1. Sign into the Firebase CLI with an account authorized for the existing project.
2. Enable Google sign-in in Firebase Auth. Add the exact portal host to Authentication -> Authorized domains.
3. Copy `functions/.env.example` to `functions/.env.<firebase-project-id>` and configure `ADMIN_ALLOWED_ORIGINS`, product IDs, and feature flags.
4. Initialize the owner using trusted Google Application Default Credentials or a service-account credential held outside this repository. Run inside `functions/`:

```powershell
npm run bootstrap-owner -- actual-owner@gmail.com firebase-project-id
```

5. Build and deploy from `admin-portal/` (or from the parent repo with `--config admin-portal/firebase.json`):

```powershell
npm run admin:build
npx firebase --config admin-portal/firebase.json deploy --only functions:admin-portal,firestore:rules,hosting
```

## Chapter Storage

PDF chapters are stored privately in Firebase Storage (`chapters/<uuid>.pdf`) and delivered via short-lived V4 signed URLs.

The current version deliberately does not delete media when a chapter is removed or replaced, preventing broken references while active sessions exist.

## Tests

From the parent app repository:

```powershell
npm test
npm run test:security
npm run admin:build
npx expo export --platform android --output-dir .expo/verification-build
```

## Source layout

`src/` is the responsive React/Vite website. `functions/` is the authenticated Express/Firebase backend. `functions/domain.mjs` holds validation, `chapter-storage.mjs` handles private Firebase Storage PDF uploads/signing, and `notifications.mjs` handles reply events.
