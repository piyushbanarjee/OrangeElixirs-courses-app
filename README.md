Current implementation and agreed scope: see [PROJECT_STATUS.md](PROJECT_STATUS.md).
The separate administration website is in [admin-portal](admin-portal/README.md).
The requirements and phase list below are historical client input; the current design uses individual course purchases rather than subscriptions.

This is a Courses App designed for one client
the following are his requirements

# Orange Elixers - App Requirements

## 1. Theme & Design
- Use a **light color theme**
- Primary background: **White screen**
- Keep the UI **clean, minimal, and simple**

## 2. Company Name
- **Orange Elixers**

## 3. Target Audience
- Make the platform so simple that even a **12–14 year old student** can understand and use it easily.

## 4. Core Purpose
- Help users learn through:
  - Lectures
  - Subscription-based learning content

## 5. Educational Forum
- Include a section for asking educational questions (similar to a forum/community)
- No subscription required for forum access

## 6. Subscription Plan
- Course access duration: **20 days course + 2 extra days (22 days total)**
- Price: **₹2000**

## 7. Front Page / Login Flow
- User enters:
  - Email
  - Password
- After login/signup, allow:
  - Fingerprint login
  - Password login
- Keep this page clear and simple

## 8. App Pages (Maximum 5 Pages)

### a. Login Page
- Email & password login
- Fingerprint option after first login

### b. Home Page
- Multiple options available
- Subscription access
- Forum access

### c. Subscription Page
- Purchase subscription plan

### d. Forum Page
- Separate page for discussions and questions

### e. Material / Course Page
- Learning materials for subscribed users

## 9. Navigation
- Bottom icons/navbar for easy movement between pages

## 10. Mailing List
- Add user to mailing list immediately after login/signup

## 11. Forum Safety Features
- Prevent:
  - Hate speech
  - Bad words
  - Toxic behavior
- Add moderation / filtering system

## 12. Subscriber Benefits
- Show a **Subscriber Badge** for paid users


PHASES OF PROJECT

Phase 1 — All UI with dummy data -- HISTORICAL ROADMAP
  ├── Splash Screen ✅
  ├── Sign Up Screen ✅ (UI done, login pending)
  ├── PIN Setup Screen (first time after signup)
  ├── PIN / Fingerprint Login Screen (returning users)
  ├── Home Screen
  ├── Forum Screen
  ├── Courses Screen
  ├── Course Player Screen
  └── Profile Screen

Phase 2 — Firebase + connect all screens
Phase 3 — Google Login working
Phase 4 — PIN + Biometrics working
Phase 5 — Stock Google Play subscriptions
Phase 6 — Admin Panel
Phase 7 — Testing + Launch
