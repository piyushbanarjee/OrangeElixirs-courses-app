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
2. Existing course records need explicit integer `pricePaise` and `accessDays` settings. Missing prices are never assumed free. Use the owner portal to save the intended terms.
3. Deploy the backend first:

```powershell
npx firebase --config admin-portal/firebase.json deploy --only functions:admin-portal
```

4. The app defaults to `https://asia-south1-<firebase-project-id>.cloudfunctions.net/studentApi`. Override `EXPO_PUBLIC_STUDENT_API_URL` only if using another region or an emulator. Keep the base URL free of a trailing operation path.
5. Verify the new app against that backend, then coordinate rollout of the new Firestore rules and client. The old app directly reads courses and writes progress; these operations are intentionally denied by the new rules. Do not deploy the stricter rules alone and expect an old installed client to keep working.

```powershell
npx firebase --config admin-portal/firebase.json deploy --only firestore:rules
```

6. Verify on an Android device: Google/Apple/PIN sign-in, PDF notes, leaving and returning to a chapter, app backgrounding, expiry while reading, history after expiry, and reply notifications.

## Still pending

Live Firebase checks, signed APK/IPA device verification, phone push notifications and pre-release dependency updates remain outstanding.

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

## Firebase App Check (Play Integrity & App Attest)

`studentApi` supports optional App Check token verification (`ENFORCE_APP_CHECK=true`), and the mobile client reads tokens from `registerAppCheckTokenProvider` in `src/config/firebase.js` (sending `X-Firebase-AppCheck` in `src/services/studentApi.js`).

Before flipping `ENFORCE_APP_CHECK=true` in production:
1. Register the Android app (`com.orangeelixirs.app`) in Firebase Console → App Check using **Play Integrity** (add both release and debug SHA-256 certificates).
2. Register the iOS app (`com.orangeelixirs.app`) in Firebase Console → App Check using **App Attest** (with DeviceCheck fallback if supporting older iOS).
3. Wire a native App Check token provider (such as `@react-native-firebase/app-check` in a custom dev client / EAS build) to `registerAppCheckTokenProvider`, verify tokens succeed against staging, and then enable `ENFORCE_APP_CHECK=true` and Firestore App Check enforcement in Firebase Console.

## Assets Audit Notes

- `assets/Reference Pages/` (~2.67 MB total) is excluded from EAS builds via `.easignore`.
- `assets/sunset-login-background.png` (~1.32 MB) is actively used in `SignUpScreen.js` and is a good candidate for lossless compression / WebP conversion.
- `assets/orange-elixirs-logo.jpeg` (~97.7 KB) and `assets/icon.png` (~22.4 KB) have no active code references and can be removed if unneeded.
