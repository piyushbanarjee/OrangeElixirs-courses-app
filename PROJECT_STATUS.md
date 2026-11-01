# Implementation status — 1 November 2026

## Firebase replacement in progress

The user created `orange-elixirs` and supplied its web app and Android configurations. Both local client environment files and the default Firebase CLI project now target that project. The downloaded google-services.json, Android package `com.orangeelixirs.app`, app display name `Orange Elixirs`, URI scheme and new Google web OAuth client ID are configured. The supplied Android configuration contains no type-1 Android OAuth client yet; register the actual build's SHA signing fingerprints and re-download the file before verifying native sign-in. Analytics was not enabled in application code. The existing EAS project ID and slug are preserved until its remote project is renamed together. Backend deployment and regional alignment await confirmation that the new empty default database was recreated in Mumbai. The published private admin preview has not been rebuilt or connected to this replacement project.

## Agreed direction

Android student app with the finalized orange/white interface. Google identity cannot be edited inside the app. Individual courses replace a recurring subscription: start with three courses, allow more, and configure each course's price/access days. New prices/durations must not rewrite an existing enrollment. Owner and moderators administer the platform through a separate responsive website. Bunny.net remains the media provider. Certificates and completion badges are optional future scope.

## Completed in source

- Student course-access milestone: course details, My learning, remaining access, purchase history, server-checked enrollment/media/progress, sanitized catalog metadata and expiring Bunny delivery URLs. See [APP_ACCESS_SETUP.md](APP_ACCESS_SETUP.md) for rollout and limitations. Paid checkout is deliberately unavailable until Play verification is implemented.

- Removed mobile admin dashboard, course manager, admin sign-in route, profile admin entry, hidden self-promotion, mobile uploads and moderator-only forum actions.
- Added `admin-portal/`, an independent React/Vite project and a Firebase server backend. See its README for capabilities and setup.
- Privileged server operations use a separate `staff` registry, verified Google tokens and fresh role checks. Legacy user flags have no authority. Owner and moderator permissions are separate. Mutations are recorded in an audit log.
- Replaced permissive Firestore rules; students cannot grant themselves privileges, clear bans, create notifications, spoof official identity, edit other profiles or manage courses.
- Moved Bunny secrets out of the mobile environment into ignored server-only local files. Stopped tracking `.env`. Old Git history/build credentials still require rotation.
- Centralized Google configuration. Account-specific salted PIN hashes are held in SecureStore, with a persistent five-attempt/60-second lockout and no fallback PIN. Existing installations create a new PIN once. Changing a PIN requires verification or fresh Google sign-in.
- Added a notification inbox using the existing bell/Profile entry, official community identity display, server comment counts and retry-safe reply notifications. Existing student styling and keyboard-height architecture are preserved.

## Release dependencies

Private interface preview: [Orange Elixers Studio](https://orange-elixers-studio.politepeace.chatgpt.site). Choose **Explore sample workspace** to review it without modifying live data. The preview is owner-private; sharing has not been expanded.

Verification: 50 automated tests passed (22 unit and 28 Firebase integration checks), the portal production build passed, and the updated Android bundle export passed. Browser checks from the admin extraction covered course drafts, official replies, report resolution and a 390px phone layout. The new native student screens still need real-device verification. See `admin-portal/VERIFICATION.md` for limits and dependency advisories.

Firebase CLI is not signed in. The owner has not been provisioned. Production rules/functions/hosting have not been deployed. Bunny Stream library credentials are not configured. A private sample preview can demonstrate the portal, but it is not evidence of a connected production deployment.

Use the setup instructions to authorize Firebase, initialize the intended owner, enable the required hosting services, supply server secrets, and verify real uploads/login. Do not publish paid courses until the payment/access milestone below is complete.

## Next milestone

Verified Google Play one-time purchases, account-bound receipt verification, accurate payment/order records, acknowledgement/retry handling and refund/revocation synchronization. The access/purchase-history screens and server-enforced enrollment foundation are now implemented. Genuine billing tests require a configured Play Console account and license testers. No Play account or spending commitment was created.

Other remaining work: phone push notifications, optional certificates/badges, confirm whether the original mailing-list requirement is still desired, real-device acceptance tests, and a framework-compatible dependency review before release. Automated dependency scanning does not replace device or production verification.

The original README requirements are retained as historical client input, not treated as the current implementation checklist.
