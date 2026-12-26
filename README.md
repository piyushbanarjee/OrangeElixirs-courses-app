Current implementation and agreed scope: see [PROJECT_STATUS.md](PROJECT_STATUS.md).
The separate administration website is in [admin-portal](admin-portal/README.md).
The forum feature has been removed for legal/compliance reasons (archived at `archive/forum-version`).
Paid access uses an auto-renewing monthly subscription via RevenueCat.

# Orange Elixirs — Courses App

- **Mobile app:** Expo SDK 54 / React Native 0.81 (Android + iOS)
- **Backend:** Firebase Auth, Firestore, Storage, Cloud Functions v2 (`admin-portal/functions/`)
- **Admin portal:** React + Vite (`admin-portal/`)
- **Payments:** RevenueCat auto-renewing monthly subscriptions verified via webhook and `POST /purchases/sync`
- **Core screens:** Sign-in (Google / Apple / reviewer), PIN & optional biometric lock, Home, Course details & chapter list, Protected PDF viewer, Purchase history, Notifications, Profile, Settings, Legal & policies.

See [APP_ACCESS_SETUP.md](APP_ACCESS_SETUP.md) for deployment, App Check, reviewer provisioning, and device verification notes.
