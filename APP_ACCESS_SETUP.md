# Student course access milestone

The Android interface keeps the orange/white theme and four bottom tabs. Courses now has All courses/My learning, course details, original access expiry, and completion progress. Profile links to My purchases. The player and notes viewer obtain lesson URLs only after the server checks the current account's enrollment.

## What is implemented

- `studentApi`: authenticated Google-only catalog, course details, enrolled course list, purchase history, free enrollment, protected lesson URL issuance and enrollment-checked progress writes.
- Paid enrollment cannot be obtained through the free endpoint, even if a caller sends a forged price or purchase status. Genuine Google Play verification is still required before paid enrollment can be enabled.
- Course price and duration updates never rewrite existing enrollment/purchase records. Expired free enrollments can be renewed deliberately, creating a new history record. Active enrollments are not extended by repeated requests. Withdrawn enrollments require support review.
- Archived/unpublished courses remain accessible to an existing enrolled learner until their entitlement expires or is withdrawn. New learners cannot enroll in archived/draft courses.
- Forum suspensions do not revoke course access.
- Progress merges concurrent lesson completions and filters deleted lesson IDs. Cards refresh on focus and observe progress updates. Percentages cannot exceed 100% because old and duplicate IDs are ignored.
- Signed URLs expire in at most 15 minutes and never outlast the enrollment. The player refreshes its URLs and restores playback position. PDF URLs are checked separately so a notes configuration problem does not prevent watching a video.
- Direct client reads of raw course records and direct client writes of progress/enrollments/purchases are denied by Firestore rules. Client routes receive course/module IDs rather than unprotected media URLs.

## Live setup required before testing on the phone

1. Authorize the Firebase CLI for the existing project. No production deployment or billing-plan changes were performed automatically.
2. Configure `BUNNY_STORAGE_HOST` and `BUNNY_STREAM_HOST` in the backend environment, as documented in `admin-portal/README.md`. These are exact hostnames, without a URL scheme. The private signing keys below are **delivery token authentication keys**, not the Storage password or Stream upload API key.
3. Enable Token Authentication in the relevant Bunny Pull Zones and set their keys in Firebase Secret Manager:

```powershell
npx firebase functions:secrets:set BUNNY_STORAGE_TOKEN_KEY
npx firebase functions:secrets:set BUNNY_STREAM_TOKEN_KEY
```

Both bindings must exist for the studentApi deployment. An unused zone can have an empty hostname and a `disabled` placeholder secret; attempts to serve content from it fail closed. Never put these values in `EXPO_PUBLIC_` or `VITE_` variables.

**Bunny Token Authentication must actually be enabled.** Generating signed URLs alone cannot stop an old public URL from working if the CDN still permits unsigned requests. Existing builds/history may have exposed old media URLs or upload credentials; rotate credentials as part of release setup. Token auth is access control, not DRM: already downloaded notes or buffered media cannot be recalled.

4. Existing course records need explicit integer `pricePaise` and `accessDays` settings. Missing prices are never assumed free. Use the owner portal to save the intended terms. Courses priced at zero can be enrolled in now; paid courses show an honest purchases-unavailable message until billing is connected.
5. Deploy the backend first:

```powershell
npx firebase deploy --only functions:admin-portal
```

6. The app defaults to `https://asia-south1-<firebase-project-id>.cloudfunctions.net/studentApi`. Override `EXPO_PUBLIC_STUDENT_API_URL` only if using another region or an emulator. Keep the base URL free of a trailing operation path.
7. Verify the new app against that backend, then coordinate rollout of the new Firestore rules and client. The old app directly reads courses and writes progress; these operations are intentionally denied by the new rules. Do not deploy the stricter rules alone and expect an old installed client to keep working.

```powershell
npx firebase deploy --only firestore:rules
```

8. Verify on an Android device: Google/PIN sign-in, free enrollment, playback, seeking/fullscreen, PDF notes, leaving and returning to a lesson, URL refresh without losing position, app backgrounding, expiry while playing, history after expiry, and reply notifications. Confirm Bunny rejects an unsigned lesson URL.

Reference: [Bunny advanced token authentication](https://bunny.net/docs/cdn/security/token-authentication/advanced). HLS/DASH use path-based directory tokens so relative segments inherit their authentication. Each streaming lesson must have a dedicated directory; do not store different paid courses under a shared stream directory.

## Still pending

Native Google Play checkout, server purchase verification, real payment amounts/order records, account-bound purchase tokens, acknowledgement/retries, refunds/voided purchase synchronization, and billing test accounts. No simulated payment can unlock a paid course. The app can display server-created verified purchase records, but this milestone does not create paid records.

Live Firebase/Bunny checks, signed APK/device verification, phone push notifications and pre-release dependency updates remain outstanding. The current portal preview is unchanged; its deployed static copy does not deploy these Firebase functions.

## Review access and account deletion

- The student sign-in screen includes a reviewer-only email and password entry.
  Enable Firebase Email/Password when preparing the review environment. Ordinary
  password accounts cannot use the forum or course APIs. Use a distinct
  reviewer account for each store if separate credentials are needed.
- With trusted Firebase Application Default Credentials, run
  `node scripts/provision-reviewer.mjs PROJECT REVIEWER_EMAIL CHAPTER_ID`
  from `admin-portal/functions` after a review-approved PDF chapter is published.
  The script creates one account scoped to that chapter for 30 days. Keep the
  generated password out of Git and share it only in the designated store
  review form. Removing the `review_access/{uid}` grant cuts off reviewer
  access. Disable the reviewer account when review is complete.
- Students can start deletion from Profile. The external deletion page is
  `/delete-account` on the Firebase-hosted portal. Configure Apple web sign-in
  and verify both browser providers before publishing that URL in Play Console.
  The account flow currently directs Apple-linked students to remove the
  remaining Apple sign-in connection in Apple Account settings.
- Deploy the updated functions, Firestore rules and indexes, and Firebase Hosting
  together when the release environment is ready. Smoke-test deletion with a
  disposable account and verify that a disabled review grant blocks its PDF.

Run `npm run test:reviewer-storage` to exercise Auth, Firestore, and Storage
in a disposable demo project. It uses a synthetic PDF and a local download
ticket because the Storage emulator does not sign Google Cloud V4 URLs.
After live Storage setup, separately verify the deployed runtime can sign a
URL, read the PDF with that URL, and reject direct access to the object.

To enable checkout later, configure both product IDs, set the RevenueCat
webhook secret in Secret Manager, and set `ENABLE_REVENUECAT_WEBHOOK=true` in
the functions project environment before deploying that endpoint.
