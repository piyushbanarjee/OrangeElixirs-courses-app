# Forum Archive Notes

## 1. Archive Header
- **Branch:** `archive/forum-version`
- **Source Commit:** `3a2156edac8684c3b6ccdc593ce95fa5265ff09e` (`3a2156e`, 22 December 2026)
- **Purpose:** Frozen snapshot of the `orangeelixirs-courses-app` repository immediately prior to removing the community forum feature, preserved for potential future restoration if the client decides to re-enable student discussions.
- **WARNING: Do NOT merge or deploy this branch as-is.** This snapshot contains critical regulatory, legal, privacy, moderation, abuse, security, and Firestore cost blockers that were unresolved at `3a2156e`.

---

## 2. Legal & Regulatory Blockers (Must Solve Before Re-Enabling)

### B6 — SEBI Exposure (Education-Only Compliance)
- **Rule / Risk:** Effective **1 July 2026**, education-only financial providers may not use security price data from the previous **30 days**, and using older historical data is not permission to recommend stocks or give investment advice.
- **Gaps at `3a2156e`:**
  - User-generated forum posts and replies can freely post stock tips, buy/sell calls, price targets, and performance claims.
  - No lawyer sign-off on forum guidelines or every PDF chapter.
- **Required Before Re-Enabling:**
  - Have a securities lawyer review forum rules, moderation policies, and every published PDF chapter.
  - Explicitly ban calls, stock tips, price targets, and performance claims across user posts and official replies.
  - Hold posts matching financial-tip/call patterns for moderation review rather than publishing immediately.
  - Never embed live price widgets, tickers, or recent (< 30 day) price charts.
  - Enforce identical educational-only compliance rules on official/staff replies.

### B7 — Children's Data / India DPDP Rules
- **Rule / Risk:** The brief targeted **12–14 year olds**. Under India's **DPDP Rules** (verifiable parental consent obligations taking effect **13 May 2027**), processing personal data of anyone under **18** requires verifiable parental consent.
- **Gaps at `3a2156e`:**
  - No age gate or 18+ declaration anywhere in onboarding.
  - Real Google account display names and profile photos (`photoURL`) were stored and shown publicly in forum threads by default.
- **Required Before Re-Enabling:**
  - Launch strictly as **18+** with an explicit age declaration during onboarding and matching **18+** store age ratings on Google Play and Apple App Store (or implement compliant verifiable parental consent before collecting data from minors).
  - Do not display Google profile photos (`photoURL`) in forum posts, comments, or profiles.

### B8 — Required Forum Contacts, SLA & Terms (IT Rules 2021 + Apple UGC Guidelines)
- **Gaps at `3a2156e`:**
  - Missing published Grievance Officer name and contact details.
  - Missing disclosed **24-hour acknowledgement** and **7-day resolution** SLA for user complaints/moderation reports.
  - Missing published privacy policy explicitly covering user-generated content (UGC), retention periods, children's data rules, and account/data deletion.
  - Missing Apple App Store UGC developer/moderation contact info.
  - Terms acceptance prompt was shown only when creating a new top-level post (`ForumComposerScreen.js`), **not** before posting replies/comments (`ForumThreadModal.js`), and was **not strictly enforced server-side** via `termsAcceptedAt` before accepting writes.
- **Required Before Re-Enabling:**
  - Publish Grievance Officer identity/email, 24h/7d SLA, UGC privacy policy, and Apple-compliant support contact in both the app and public web URLs.
  - Enforce `users/{uid}.termsAcceptedAt` server-side on **all** UGC write routes (posts, replies, edits).

---

## 3. Technical & Moderation Blockers

### B1 — "Hide" Does Not Hide Replies or Prevent Direct Reads
- **What Is Broken at `3a2156e`:**
  - Admin Portal's `/content/hide` sets `hidden: true` on `forum_posts/{id}` or `comments/{id}`.
  - `ForumScreen` (`getThreadedComments()`) and `ForumThreadModal` ignore `hidden === true`, so hidden replies continue rendering.
  - Hidden posts can still be opened directly via notifications or deep links (`Course` / `Forum` params).
  - Firestore rules (`firestore.rules`) allow any `signedIn()` student to read `forum_posts` and `comments` directly, exposing hidden text even if filtered in UI.
- **Required Fix:**
  - Move original content on hide into a server-only `moderation_vault` collection (denied in client Firestore rules) and blank/mask public `title`/`preview`/`text` fields on the public document.
  - Filter `hidden === true` consistently in all client lists, thread loaders, notification handlers, and deep-link handlers.
  - Add an **Unhide / Restore** moderator action in the Admin Portal that restores from `moderation_vault`.

### B2 — Bad-Word Filter Trivially Bypassed & High False Positives
- **What Is Broken at `3a2156e`:**
  - Word splitting only lowercases and splits on `[^a-z]+`, which:
    - Misses obfuscations and variants: `fucking`, `f u c k`, `fuuck`, `f.u.c.k`, `sh1t`, `@ss`, zero-width spaces, Cyrillic homoglyphs, `madarchod`, `behenchod`, Devanagari abuse, English racial slurs, self-harm (`kill yourself`), and Telegram tip advertisements containing phone numbers/links.
    - False-positives legitimate phrases such as `"the sex ratio in India"` and `"my dog is a kutta"`.
  - Display name reservation misses `"Оrange Elixirs"` (Cyrillic `О`), `"Owner"`, `"SEBI Advisor"`, `"Support Team"`, and `"fuckboy"`.
- **Required Fix:**
  - Centralize moderation in a **single server-side normalized module** using Unicode **NFKC** normalization, confusable/homoglyph mapping, leetspeak translation, zero-width character stripping, and repeated-character / whitespace collapse.
  - Maintain reviewed **English** and **Hindi/Hinglish** (Latin and Devanagari) profanity/slur/self-harm lists.
  - Implement a **2-tier action model**: automatic rejection vs. **hold-for-moderator-review** (for borderline phrases/financial claims).
  - Block external URLs, phone numbers, UPI IDs, Telegram handles/links, and WhatsApp links in student submissions.
  - Apply the exact same normalized filter consistently across post titles, post bodies, replies, edits, and display names.

---

## 4. High-Severity Forum Abuse & Cost Issues

- **H5 — Silent Bait and Switch:**
  - Post edits had no rate limit or edit revision history, and the `(Edited)` indicator never rendered in the mobile UI because the app formatted `createdAt` instead of tracking/rendering `editedAt`.
  - **Required Fix:** Persist `editedAt`, archive previous text in an edit revision log, rate-limit edits and deletes, and re-run full server-side content moderation on every edit.

- **H6 — Reports Do Nothing by Themselves:**
  - A single user could spam-report the same post or reply repeatedly (`POST /reports`), inflating the moderation queue with no aggregation or automated protection.
  - **Required Fix:** Enforce **1 report per user per target item** (deterministic report/vote doc ID), store aggregate report counts, auto-hide into `moderation_vault` when distinct established-account reports cross a threshold, and trigger moderator alerts.

- **H7 — New Accounts Have Full Posting Rights Immediately:**
  - Current rate limit (`5 posts / 10 min`) permits **720 posts/day per account** starting at minute zero.
  - **Required Fix:** Add daily post/reply caps, stricter cooldowns during the first 24 hours of account age, hold new accounts' initial posts for review, and reject duplicate/spam text payloads.

- **H8 — Deleted Accounts Return Clean / Evidence Erased:**
  - Deleting an account wipes `users/{uid}` and scrubs `reports`, allowing suspended/abusive users to recreate an account cleanly and erasing moderation evidence.
  - **Required Fix:** Store a **keyed HMAC hash** of the underlying provider ID (`google.com` / `apple.com` subject ID) for banned users to block re-registration abuse, and retain necessary moderation/abuse report evidence for a disclosed legal retention window.

- **C2 — Live Forum Feed Cost Trap:**
  - Real-time `onSnapshot` listeners pushed every post update (including every single `likes` increment) to every connected client, while also executing up to **20** per-post like-status reads on feed load and **30** per-comment like-status reads per thread open (~**7,000,000** Firestore reads for 1,000 concurrent viewers experiencing 1 like/sec over 2 hours).
  - **Required Fix:** Fetch the forum feed once via paginated API/query with explicit pull-to-refresh (no live listener on the main feed); keep live listeners scoped strictly to an actively open thread (if needed); and skip per-item `likes/{uid}` lookups whenever `likes === 0`.

---

## 5. Non-Forum Items Also Open at `3a2156e`

The items below were also open at commit `3a2156e`. Most code items have already been fixed on the active `main` branch (starting at `40a3003`), so **do NOT re-introduce regressions from `3a2156e` if cherry-picking later**:

- **Already fixed on `main` (`40a3003`):**
  - **B3:** App Store `SANDBOX` purchases granted a 24h access window (`environment: 'SANDBOX'`), excluded from owner revenue metrics.
  - **H1–H4:** Added `POST /purchases/sync`, isolated `runRestore` messaging, ignored `$RCAnonymousID:` transfers (`204`), persisted `processed_events` idempotency markers, and prevented redelivered webhook events from resurrecting `refunded` receipts.
  - **H9–H10:** Made `/account/session` profile creation idempotent regardless of `auth_time`, and tightened `firestore.rules` to verified `google.com`, `apple.com`, or active `course_reviewer` accounts.
  - **C1:** `mediaVersionForChapter` hashes `pdfUrl` only (course metadata edits no longer invalidate cached student PDFs).
  - **C3:** Built Express apps/handlers once at module scope in `admin-portal/functions/index.js`, raised `maxInstances` to `10`, and replaced `PdfViewerScreen.js` 60-second polling with an `accessExpiresAt` timer + `AppState` resume check.
  - **M1, M5, M6, M8, M10:** Partial chapter state merge on reorder/toggle in `CoursesPanel.jsx`; safe `decodeURIComponent` in `deepLinks.mjs`; early `rawBody`/`content-length` size rejection in `index.js`; `allowBackup: false`, opt-in biometrics, and escalating PIN lockouts (`60s -> 300s -> 900s`); `expired`/`transferred` labels in `PurchaseHistoryScreen.js` and elimination of the 1-second timer in `CourseDetailsScreen.js`.
- **Still requires manual dashboard/ops setup (not code-only):**
  - **B4:** Configure RevenueCat / App Store Connect / Google Play product types to match time-limited/non-renewing course pass semantics.
  - **B5:** Configure production `eas.json` / EAS environment variables, register production Android SHA-1 & SHA-256 certificates in Firebase, and provision a staging Firebase project.

---

## 6. Re-Introduction Checklist

Before merging forum code back into `main` or shipping it to production:

1. **Legal & Compliance Sign-Off (B6, B7, B8):**
   - [ ] Securities lawyer sign-off on forum rules, hold-for-review patterns, and all PDF chapters (no < 30-day price data or stock tips).
   - [ ] Implement 18+ age gate/declaration and update Play Console / App Store age ratings (**18+**), removing Google `photoURL` display.
   - [ ] Publish Grievance Officer details, 24h/7d SLA, updated UGC privacy policy, and server-side `termsAcceptedAt` enforcement for both posts and replies.
2. **Moderation & Content Hiding (B1, B2):**
   - [ ] Implement `moderation_vault` with blanked public text on hide, client filtering across all feeds/deep links, and an Admin Unhide action.
   - [ ] Deploy unified server-side normalized moderation (NFKC, confusables, leetspeak, zero-width stripping, repeat collapse), EN + HI/Hinglish word lists, 2-tier reject/hold queue, and link/phone/UPI/Telegram/WhatsApp blocking for students.
3. **Abuse & Identity Hardening (H5–H8):**
   - [ ] Track `editedAt` + edit revision history, enforce edit/delete rate limits, and re-moderate edits.
   - [ ] Deduplicate reports (1 per user per target), auto-hide on threshold, and alert moderators.
   - [ ] Enforce new-account cooling periods, daily caps, first-post review holds, and duplicate-post blocking.
   - [ ] Implement HMAC-keyed ban identifiers for deleted accounts and compliant report-evidence retention.
4. **Read-Cost Optimization (C2):**
   - [ ] Remove real-time `onSnapshot` listeners from the main forum feed (use paginated fetch + pull-to-refresh) and skip `likes/{uid}` lookups when `likes === 0`.
5. **Staging & Verification:**
   - [ ] Deploy to a dedicated staging Firebase project and verify all unit tests (`npm test`), admin portal build/tests, and Firebase Emulator security tests (`npm run test:security`) pass before merging into `main`.
