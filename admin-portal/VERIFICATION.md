# Verification — 1 November 2026

- 22 unit tests passed: account-isolated PIN storage and lockout, INR conversion, course validation, role separation, suspension duration, Bunny signature secrecy/PDF validation, learning progress, access expiry, sanitized metadata and signed media URLs.
- 28 Firebase emulator tests passed: client rule denials/allowed operations, admin and student API authentication, revoked/expired enrollment checks, paid/free separation, private purchase history, concurrent progress/enrollment writes, immutable purchase terms, safe archiving, official attribution, moderation records, and duplicate/self/nested reply notifications.
- Production Vite build passed.
- Android Metro export passed after the student course-access, history, player and notes changes. This is a bundle check, not a signed APK/device test.
- Browser sample-workspace checks passed: create a draft and lesson, save a course, review a report, reply to a specific comment as Orange Elixers, resolve a report, and responsive navigation at a 390px phone viewport. Sample operations never touched the live database.
- Portal dependency audit: no known advisories after the targeted Firebase networking patch. New backend server dependencies were updated; six moderate transitive glob/minimatch advisories remain. The older Android/CLI dependency graph also reports advisories, including critical ones; a compatible framework/tooling update remains necessary before release. No forced downgrade or major mobile framework migration was attempted.

Not verified live: Google sign-in on the final hosting domain, Bunny account/real uploads, Firebase production deployment, Android biometrics/SecureStore on a device, Google Play billing, or phone push delivery. Firebase CLI currently has no signed-in deployment account. The private web preview demonstrates the interface; it is not the deployed Firebase backend.
