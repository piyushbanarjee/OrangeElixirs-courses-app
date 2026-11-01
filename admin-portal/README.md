# Orange Elixers Studio

Standalone owner and moderator website. The Android app is the student experience; no administrative routes, upload credentials, or moderator controls remain in it.

## What is included

- Google sign-in and server-enforced access to a separate `staff` registry.
- Owner: create/edit courses, draft/publish/archive, unlimited catalog growth, lesson reordering, videos/PDFs, individual INR prices and access days, Google Play product references, moderator management, activity log.
- Moderators: reports, official branded posts/replies, content removal, warnings, temporary/indefinite forum suspension and restoration.
- Audit records identify the individual moderator behind the shared public Orange Elixers identity.
- Bunny Stream direct, signed TUS video uploads; Bunny Storage PDF uploads through the protected server (10 MB PDF limit).
- Course revision checks prevent one editing session silently overwriting another. Archiving preserves purchases and learning history.
- Reply notifications and comment counts are maintained by an idempotent Firestore trigger. The Android notification inbox supports read state and opening the discussion.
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

The existing public Firebase configuration was copied to the ignored `.env.local` on this machine. No private key belongs in a `VITE_` variable. `VITE_ADMIN_API_URL=/api` works behind Firebase Hosting; for Vite development set the full deployed function endpoint or emulator endpoint:

```text
http://127.0.0.1:5001/demo-orangeelixers/us-central1/adminApi
```

For isolated local emulators set `VITE_USE_EMULATORS=true`, `VITE_FIREBASE_PROJECT_ID=demo-orangeelixers`, and use a dummy API key and app ID. This connects browser authentication to the local Auth emulator; it must never be enabled for production.

Open **Explore sample workspace** for a working UI review without any Firebase account or hosting keys. Sample courses and people are clearly labeled and reset on reload.

## Deployment: Firebase backend and hosting

The parent repository's `firebase.json` deploys this project's `functions/` backend and `dist/` website alongside the shared `firestore.rules`. This keeps rules coordinated with the Android app. The front end is a separate package and can be opened, built and maintained independently.

1. Sign into the Firebase CLI with an account authorized for the existing project. Confirm the project before any deployment. Production Cloud Functions require an appropriately enabled billing plan; no billing changes were made automatically.
2. Enable Google sign-in in Firebase Auth. Add the exact portal host to Authentication → Authorized domains. Add localhost explicitly if testing Google sign-in locally.
3. Copy `functions/.env.example` to `functions/.env.<firebase-project-id>` and fill the nonsecret Bunny zone/library IDs, CDN hostnames (without `https://`), storage region endpoint, and permitted portal origins. Default Firebase Hosting origins are already permitted. Add the Sites preview origin only if connecting that preview to the live backend.
4. Store the Bunny Storage zone password and Bunny Stream library API key using Firebase Secret Manager:

```powershell
# Run from the parent app repository
npx firebase functions:secrets:set BUNNY_STORAGE_PASSWORD
npx firebase functions:secrets:set BUNNY_STREAM_API_KEY
```

Both secret bindings must exist to deploy the combined API. If Stream is not enabled yet, leave the library ID/host empty and store a noncredential placeholder for its secret; video uploads remain disabled and existing video URLs still work. Replace that placeholder with the actual library key when Stream is enabled.

5. Initialize the owner using trusted Google Application Default Credentials or a service-account credential held outside this repository. The intended owner must have signed in with Google at least once. Run inside `functions/`:

```powershell
npm run bootstrap-owner -- actual-owner@gmail.com firebase-project-id
```

This creates one authoritative owner in `staff`. It refuses to replace a different existing owner. **Do not migrate the old users.role/isAdmin flags automatically:** students previously had a self-promotion shortcut. Verify the intended owner independently. The owner then grants moderator access from Team access. Staff cannot grant themselves access.

6. Build and deploy from the parent repository:

```powershell
npm run admin:build
npx firebase deploy --only functions:admin-portal,firestore:rules,hosting
```

Deploy the updated Android app together with these rules. Old clients contain privileged writes and client-maintained comment counters that the new rules deliberately reject. Deploy the comment trigger before distributing the new client so counts and notifications continue to update.

## Bunny.net

Existing lesson URLs are preserved. No files, zones, libraries, or accounts were deleted or created automatically.

PDFs use your existing Storage zone. The old public Bunny variables were relocated to ignored server-only local files for emulator use; production uses Secret Manager. **Rotate the old zone password before release:** removing it from current source cannot revoke old builds or Git history.

Large video uploads use Bunny Stream's signed TUS API rather than exposing a Storage password or sending the whole video through Cloud Functions. This requires a Stream library and its own delivery hostname/key. Upload completion is separate from encoding completion: use **Check processing** before publishing a lesson. Existing HTTPS video URLs can be entered directly if continuing with Storage-hosted files.

The current version deliberately does not delete media when a lesson is removed or replaced. This prevents breaking existing enrollments or another course referencing the same file. Review unused files in Bunny before cleaning them up. Keep video encoding and storage charges visible in the owner's Bunny account.

Reference: [Bunny's signed resumable upload protocol](https://bunny.net/docs/stream/tus-resumable-uploads).

## Tests

From the parent app repository:

```powershell
npm test
npm run test:security
npm run admin:build
npx expo export --platform android --output-dir .expo/verification-build
```

The security suite uses `demo-orangeelixers`, never the live Firebase project. It verifies role escalation denial, profile privacy, forum restrictions, official identity, course revision conflicts, preservation of enrollments, moderation notifications, and reply-trigger deduplication.

## Deliberately not claimed as complete

- Google Play checkout, purchase verification and refund/voided-purchase synchronization remain the next payment milestone. Price/product fields do not themselves charge a student or create a paid enrollment.
- The student-access service now separates catalog metadata from lesson URLs and checks enrollment expiry before issuing signed Bunny URLs. Raw catalog documents and progress writes are no longer directly accessible to student clients. Read the parent project's `APP_ACCESS_SETUP.md` before deploying the coordinated app/backend/rules changes. Bunny token authentication and its delivery keys must be configured before protected playback works.
- Push notifications to the phone are not configured. The implemented inbox notifications appear when the app is opened.
- Certificates, badges and mailing-list integration are not part of this extraction.
- Real Google account login on the final domain, Bunny uploads, and Firebase production deployment need the authorized accounts/configuration. Local passing tests cannot certify those services or real-device biometrics.

## Source layout

`src/` is the responsive React/Vite website. `functions/` is the authenticated Express/Firebase backend. `functions/domain.mjs` holds validation, `bunny.mjs` hosts media integration, and `notifications.mjs` handles reply events. The Android app only reads courses and operates its student forum/profile/progress/inbox flows.
