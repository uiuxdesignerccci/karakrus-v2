# New Features: Implementation Review and Task Breakdown

Review date: November 25, 2026 (Asia/Manila).

Source: [original NewFeatures.md](../../NewFeatures.md). This document expands its 14 features into page/layout design, API, database, integration, and verification tasks.

## How to use this document

- **Implemented** means the relevant code exists. It does not mean deployment behavior was verified during this review.
- **Partial** means an implementation exists but does not cover the entire original description.
- **Not implemented** means the feature requires new application behavior.
- Unchecked tasks below represent remaining work or verification, including verification of existing implementations. They do not mean every component must be built again.
- Endpoint names marked **proposed** and database names marked **proposed** are planning suggestions, not existing implementations.
- Reuse current pages, APIs, components, and tables where possible. Add migrations only when new persisted data is required.

This is a source-based planning document. No application code was changed and no runtime tests were executed to establish these statuses.

## Feature overview

| #   | Feature                             | Current status                    | Main remaining work                                    | Suggested priority |
| --- | ----------------------------------- | --------------------------------- | ------------------------------------------------------ | ------------------ |
| 1   | Player Registration                 | Implemented                       | End-to-end verification and deployed email delivery    | P1: verify         |
| 2   | Operator Account Management         | Implemented                       | Account lifecycle and permission verification          | P1: verify         |
| 3   | Role-Based Access                   | Implemented; presets incomplete   | Define/configure Support and Observer                  | P1                 |
| 4   | Session Management                  | Implemented                       | Verify recovery, revocation, and history               | P1: verify         |
| 5   | Player Landing Page                 | Partial; homepage already built   | Onboarding, error states, public service status        | P1                 |
| 6   | Payment Gateway Integration         | Not implemented                   | Separate financial workflow and provider integration   | Separate milestone |
| 7   | Video Playback Diagnostics          | Implemented                       | Real media delivery and recovery verification          | P1: verify         |
| 8   | Responsive and Accessible Interface | Partial                           | Whole-flow accessibility and mobile verification       | P1                 |
| 9   | Operator Audit Trail                | Implemented                       | Coverage verification and retention decision           | P1: verify         |
| 10  | Operations Dashboard                | Partial; business overview exists | Dependency health, presence, maintenance status        | P1                 |
| 11  | Live Chat per Room                  | Implemented                       | Verify isolation, moderation, and reconnect behavior   | P1: verify         |
| 12  | Layout Redesign                     | Existing design baseline          | Define target screens and concrete usability changes   | P2                 |
| 13  | In-App Operator Guide               | Implemented                       | Content verification and updates for changed flows     | P2: maintain       |
| 14  | VIP Game Room                       | Implemented for invitations       | Confirm eligibility policy and verify access lifecycle | P1: verify         |

P1 means the first delivery/verification pass; P2 follows that pass. These are recommendations, not agreed deadlines or effort estimates.

## Shared implementation approach

### Page and layout design

- Use existing Nuxt UI components, branding, layouts, and shared styles.
- For each affected page, define desktop/mobile composition, primary actions, navigation, and permission-dependent visibility.
- Include loading, empty, error, success, disabled, unauthorized, and session-expired states where applicable.
- Review keyboard operation, focus handling, labels, contrast, and reduced motion.
- Items 8 and 12 own shared accessibility/layout changes; feature sections own their specific flow and content. Avoid duplicate redesign work.

### API creation and integration

- Reuse `useApi`, account composables, live invalidations, `defineApiHandler`, server authorization, and room access helpers.
- Define typed request/response contracts, validation rules, permission requirements, status codes, and retry behavior before introducing new endpoints.
- Keep permission enforcement on the server even when the interface hides an action.
- Refresh relevant data after mutations, handle expired sessions, and preserve user input on failed requests where appropriate.
- Audit administrative mutations and relevant failures without logging secrets.

### Database creation and integration

- PostgreSQL is the deployment backend; SQLite supports standalone development/tests. Each instance uses one backend.
- Use the existing database helpers and transaction patterns. Update both supported schemas when adding persisted application data.
- Preserve existing users, balances, rooms, sessions, and history through additive migrations.
- Review foreign keys, uniqueness, indexes, retention, and transaction boundaries for the affected model.
- Update shared/private types, fixtures, seeds, and SQLite import behavior when the schema changes. Do not create tables for static content or transient browser state.

Relevant foundations: [PostgreSQL schema](../server/database/postgres.ts), [SQLite schema](../server/database/sqlite.ts), [SQLite importer](../server/database/import-sqlite.ts), [API helpers](../server/utils/api.ts), [public types](../shared/types/game.ts).

## 1. Player Registration

**Current status:** Implemented. The app collects first name, last name, birthdate, email and password. It includes an 18+ birthdate check using Manila dates, password validation and suggestions, OTP verification/resending, duplicate-account checks, and session creation after verification.

**Existing implementation**

- Page/components: `/register`, `/login`, `app/components/auth/Form.vue`, `PasswordInput.vue`.
- APIs: `POST /api/register`, `POST /api/verify`, `POST /api/resend-otp`, `POST /api/login`.
- Database: `users`, `otps`, `sessions`, `session_history`.
- Evidence: [registration handler](../server/api/register.post.ts), [validation rules](../shared/utils/registration.ts), [auth form](../app/components/auth/Form.vue).

**Detailed tasks**

- [ ] **F01-UI — Review registration/verification design.** Check field grouping, password requirements, age acknowledgement, OTP instructions, resend feedback, mobile spacing, and error focus. Reuse the existing auth layout.
- [ ] **F01-API — Verify registration contracts.** Check required fields, duplicate-account responses, invalid birthdates, OTP expiry/attempt limits, and resend throttling. Add behavior only for confirmed gaps.
- [ ] **F01-DB — Verify persistence and uniqueness.** Confirm case-insensitive email constraints, hashed passwords/OTP values, one-use OTP consumption, and the intended initial demo balance. No new table is needed for the original feature.
- [ ] **F01-INT — Verify email and account integration.** Exercise signup through SMTP delivery, verification, session creation, and lobby navigation. Confirm users can recover from failed delivery through the existing resend flow.
- [ ] **F01-QA — Complete acceptance verification.** Valid adults can register and verify; underage, duplicate, weak-password, incorrect-code, expired-code, and rate-limit cases receive useful errors without corrupting account state.

**Suggestion:** Treat self-service forgotten-password recovery as a separate feature if required; it is not part of the original registration item.

## 2. Operator Account Management

**Current status:** Implemented. Staff can be created, edited, assigned roles/rooms, activated/deactivated, and have passwords reset. Reset/deactivation revokes sessions. Super Admin is protected.

**Existing implementation**

- Page/components: `/admin/staff`, `AdminStaffEditor`.
- APIs: `GET/POST /api/admin/staff`, `GET /api/admin/staff/options`, `PUT /api/admin/staff/:id/:action` for profile, status, password, role, and rooms.
- Database: `users`, `staff_roles`, `staff_rooms`, `sessions`, `session_history`, `audit`.
- Evidence: [staff page](../app/pages/admin/staff.vue), [creation API](../server/api/admin/staff.post.ts), [management actions](../server/api/admin/staff/[id]/[action].put.ts).

**Detailed tasks**

- [ ] **F02-UI — Review staff management layout.** Make role, status, assigned rooms, edit, reset, and session actions understandable on desktop/mobile. Clearly identify protected accounts and destructive confirmations.
- [ ] **F02-API — Verify lifecycle endpoints.** Validate email uniqueness, password requirements, allowed actions, delegation limits, protected accounts, and success/failure audit entries.
- [ ] **F02-DB — Verify atomic management changes.** Confirm account, role/room assignments, session revocation, and audit writes remain consistent. Reuse existing tables; no additional account model is needed.
- [ ] **F02-INT — Verify account lifecycle in the interface.** Create an operator, sign in, edit assignments, reset the password, deactivate, and reactivate. Confirm list updates and access changes reach open consoles.
- [ ] **F02-QA — Complete acceptance verification.** Staff can be managed without configuration edits; reset/deactivation ends old access; unauthorized staff cannot change protected accounts or grant access they do not hold.

**Suggestion:** Continue deactivating accounts rather than deleting them so retained activity remains attributable.

## 3. Role-Based Access

**Current status:** The permission system and custom role management are implemented. Admin and Operator are seeded; Super Admin is protected. Support and Observer can be created but are not seeded presets.

**Existing implementation**

- Page/layout: `/admin/roles`, permission-aware admin navigation and route middleware.
- APIs: `GET/POST /api/admin/roles`, `PUT/DELETE /api/admin/roles/:id`, `GET /api/admin/permissions`.
- Database: `staff_roles`, `role_permissions`, `staff_rooms`, `users.staff_role_id` and Super Admin flag.
- Evidence: [permission catalog](../shared/utils/permissions.ts), [server access checks](../server/utils/rbac.ts), [role editor](../app/pages/admin/roles.vue).

**Detailed tasks**

- [ ] **F03-POLICY — Define the role matrix.** List allowed pages, platform-wide data, room access, mutations, and exports for Admin, Operator, Support, and Observer.
- [ ] **F03-UI — Review role/permission design.** Group permissions by task, explain viewing prerequisites, and show the difference between role permissions and room assignments. Reuse the existing editor.
- [ ] **F03-API — Verify server enforcement.** Check direct API requests, assignment restrictions, role deletion while in use, self-role changes, and Super Admin protection.
- [ ] **F03-DB — Configure role data.** Create Support/Observer through the existing interface. Add idempotent seed data only if these must be installation defaults; preserve existing customized roles and permissions.
- [ ] **F03-INT — Verify navigation and live updates.** Confirm permission changes affect available menus, direct page access, API requests, and contextual guide content.
- [ ] **F03-QA — Complete acceptance verification.** Each role passes its agreed matrix, including denial cases and rooms outside its assignment.

**Suggestion:** Begin Observer with viewing permissions only. Define Support from actual duties, especially because player management permissions apply platform-wide.

## 4. Session Management

**Current status:** Implemented. Accounts have one active session, login conflict recovery, device/activity/expiry details, approximate location, revocation, and retained history.

**Existing implementation**

- Pages/components: `/sessions`, `/admin/settings`, `/admin/sessions`, staff/player detail session views, `SessionList`, `SessionHistory`.
- APIs: login conflict/replacement; `GET /api/sessions`; `DELETE /api/sessions/:id`; self/staff/player history endpoints; Super Admin session search.
- Database: `sessions`, `session_history`, related `users` records.
- Evidence: [login handler](../server/api/login.post.ts), [session utility](../server/utils/sessions.ts), [session interface](../app/components/SessionList.vue).

**Detailed tasks**

- [ ] **F04-UI — Review session/recovery design.** Explain the existing device, last activity, approximate location, expiry, and consequences of replacement/revocation. Keep cancel and confirm actions clear.
- [ ] **F04-API — Verify ownership and administrative access.** Check self-service, staff management restrictions, player-session permissions, and Super Admin history access.
- [ ] **F04-DB — Verify history consistency.** Confirm replacement, logout, reset, revocation, deactivation, and expiry retain the correct end reason while invalidating credentials. Preserve the one-active-session constraint.
- [ ] **F04-INT — Verify two-browser behavior.** Cancel preserves the first browser; replacement signs it out; polling/live refresh updates stale screens. Check separate player/admin cookies.
- [ ] **F04-QA — Complete acceptance verification.** Users recover from stale sessions after credential verification, and ended sessions cannot make authenticated requests.

**Suggestion:** Keep one active session unless simultaneous-device support becomes an explicit requirement.

## 5. Player Landing Page

**Current status:** Partial. The homepage is already designed with a hero, room previews/statistics, instructions, signup/login links, and lobby navigation. Service-health presentation and explicit room-fetch error handling remain gaps.

**Existing implementation**

- Page/components: `/`, `PlayerHeader`, room cards, game rules dialog.
- APIs: `GET /api/rooms`, `GET /api/config`; `/api/health` is a basic liveness response, not dependency health.
- Database: existing `rooms` and `settings` data; no landing-page table.
- Evidence: [homepage](../app/pages/index.vue), [room loading](../app/composables/useRooms.ts).

**Detailed tasks**

- [ ] **F05-UI — Design onboarding and status sections.** Explain registration → verification → sign-in → room entry. Include service status, last checked time, room availability, and useful help/navigation.
- [ ] **F05-UI-STATES — Add distinct content states.** Handle room loading, no rooms, request failure, Retry, maintenance, signed-out visitors, and returning players. Do not show failed requests as genuine zero activity.
- [ ] **F05-API — Add public status integration.** Reuse the health model from item 10. A proposed `GET /api/status` should expose only a sanitized summary and timestamps, with unknown/stale states when checks fail.
- [ ] **F05-DB — Reuse existing data.** Load room data from current APIs. If a persistent maintenance announcement is needed, extend the existing settings model; transient health results do not require a page-content table.
- [ ] **F05-INT — Connect status and navigation.** Wire Retry, refresh behavior, signed-in calls to action, and correct error feedback through existing composables.
- [ ] **F05-QA — Complete acceptance verification.** Guests understand how to join; players can reach rooms; unavailable services are represented accurately without exposing private infrastructure details.

**Suggestion:** Implement this together with item 10 to share status definitions and avoid two independent monitoring systems.

## 6. Payment Gateway Integration

**Current status:** Not implemented. Existing balances use coins, with configurable starting coins and admin grants. There are no deposit/withdrawal pages, payment APIs, provider callbacks, or financial ledger tables.

**Existing foundation:** `users.balance`, betting/settlement transactions, authentication, permissions, and audits. These are useful patterns but do not constitute a payment system. See [README scope](../README.md) and [settlement logic](../server/utils/settlement.ts).

**Detailed tasks — separate product milestone**

- [ ] **F06-SCOPE — Define the payment product.** Decide provider, supported transaction types/currency, amounts, fees, limits, refunds, withdrawal authorization, and how a cash product relates to existing coin balances. Confirm provider support and applicable launch requirements before real-money operation.
- [ ] **F06-UI — Design financial pages.** Define player balance, deposit, withdrawal, confirmation, transaction history/detail, pending/failed states, and admin reconciliation screens. Keep coin and cash balances visibly distinct if both remain.
- [ ] **F06-DB — Create the financial model.** Proposed records include wallets, ledger entries, payment transactions, provider-event receipts, and payout reservations. Define foreign keys, currency/minor-unit amounts, unique provider references, idempotency keys, status transitions, and reconciliation fields. Finalize schema after provider selection.
- [ ] **F06-API-DEPOSIT — Create deposit endpoints.** Proposed `POST /api/payments/deposits`, `GET /api/payments/transactions`, and transaction detail endpoints must authorize ownership, validate server-controlled amounts, and create provider requests without trusting client success messages.
- [ ] **F06-API-WEBHOOK — Integrate provider events.** Verify provider authenticity, persist event identity, deduplicate callbacks, and apply ledger/status updates transactionally. A repeated or delayed event must not credit funds twice.
- [ ] **F06-API-WITHDRAW — Create payout handling.** Proposed withdrawal endpoints reserve funds atomically, enforce limits/authorization, submit provider requests, and finalize or release reservations according to verified outcomes. Handle indeterminate provider responses without unsafe retries.
- [ ] **F06-INT — Integrate balances and gameplay.** Route every cash-affecting bet, payout, refund, deposit, withdrawal, and reversal through the agreed financial accounting model. Never convert starting coins into cash implicitly.
- [ ] **F06-OPS — Integrate administration.** Define payment permissions, audit actions, provider credentials, pending transaction recovery, reconciliation, and support guidance. Keep secrets server-side.
- [ ] **F06-QA — Complete sandbox acceptance.** Test duplicate/out-of-order events, rejected payouts, concurrent debits, timeouts, restart recovery, refunds/reversals, and ledger/balance agreement before enabling real transactions.

**Suggestion:** Agree the provider and financial model first. Payment screens and a provider SDK alone do not complete this feature.

## 7. Video Playback Diagnostics

**Current status:** Implemented. The player handles offline conditions, unavailable streams, denied access, media-service errors, timeouts, WebRTC failure, autoplay restrictions, and Retry/Play actions.

**Existing implementation**

- Components: `GameRtcPlayer`, `GameStream`, `GameStreams`, admin stream settings.
- APIs: room details and `PUT /api/admin/rooms/:id/stream`, `PUT /api/admin/rooms/:id/staff-stream`; playback connects directly to the configured media service.
- Database: stream provider and WHEP URL fields on `rooms`.
- Evidence: [player](../app/components/game/RtcPlayer.vue), [error mapping](../app/utils/streamErrors.ts), [stream validation](../server/utils/stream.ts).

**Detailed tasks**

- [ ] **F07-UI — Review diagnostic overlays.** Ensure connecting, standby, missing broadcast, denied access, server failure, offline, timeout, unsupported browser, and blocked autoplay states explain the next action.
- [ ] **F07-API — Verify source and playback integration.** Validate settings permissions and HTTPS URLs; confirm playback errors map correctly from the external WHEP service. Reuse existing APIs rather than adding a playback proxy.
- [ ] **F07-DB — Verify stream persistence.** Confirm both feeds survive restart and turning a feed off retains its configured URL. No diagnostics table is required for on-screen errors.
- [ ] **F07-INT — Verify recovery and cleanup.** Retry, source changes, room navigation, visibility changes, and component unmount must not leave stale media connections.
- [ ] **F07-QA — Complete acceptance verification.** Exercise simulated failures and real OBS/SRS playback on intended devices/networks, including muted autoplay and manual Play.

**Suggestion:** Add a non-sensitive copyable diagnostic summary only if support needs it. Browser errors cannot always identify a precise network or cross-origin cause.

## 8. Responsive and Accessible Interface

**Current status:** Partial. Responsive styles, mobile navigation, an admin drawer, labels, alert/status regions, reduced-motion styling, and several mobile tests exist. Complete accessibility has not been verified.

**Existing implementation:** [shared CSS](../app/assets/css/main.css), [player header](../app/components/PlayerHeader.vue), [admin layout](../app/layouts/admin.vue), auth/game/admin components. Existing feature APIs and tables provide the underlying data.

**Detailed tasks**

- [ ] **F08-UI-MOBILE — Review responsive page designs.** Inspect registration, landing/lobby, room/betting/chat, staff, roles, sessions, audit, settings, and help at 320px, 390px, tablet, and desktop widths. Identify clipping, overflow, and unreachable actions.
- [ ] **F08-UI-A11Y — Review interaction/accessibility.** Check keyboard order, visible focus, modal focus return, form errors, labels, headings, contrast, zoom/reflow, touch targets, and reduced motion.
- [ ] **F08-UI-FIX — Implement specific findings.** For example, expose the player mobile menu's expanded state with `aria-expanded` and associate it with the navigation element.
- [ ] **F08-API — Review asynchronous feedback.** Ensure current API errors are rendered as understandable errors; important success/failure states are announced without excessively announcing polling updates. New endpoints are not required for layout changes.
- [ ] **F08-DB — Keep presentation state local.** No migration is needed for responsive styling, semantics, or focus behavior. Persist preferences only if an explicit requirement introduces them.
- [ ] **F08-INT — Integrate shared accessibility changes.** Apply corrected navigation, form feedback, and focus behavior across the player, auth, and admin layouts; verify route changes, live updates, and dialogs remain usable together.
- [ ] **F08-QA — Complete accessibility acceptance.** Verify critical tasks with keyboard and screen reader, then retain focused browser checks for confirmed regressions.

**Suggestion:** Track mobile layout and accessibility as separate completion checks, coordinated with item 12.

## 9. Operator Audit Trail

**Current status:** Implemented. Records include actor identity, time, room/target, outcome, and safe failure reasons. The interface supports filters, pagination, and permission-controlled CSV export.

**Existing implementation**

- Page/components: `/admin/audit`, overview audit preview, `AdminAuditTrail`.
- APIs: `GET /api/admin/audit`, `GET /api/admin/audit/export`; administrative handlers write events.
- Database: `audit`, with actor snapshots and outcome fields.
- Evidence: [audit recording](../server/utils/audit.ts), [query rules](../server/utils/auditQuery.ts), [audit interface](../app/components/admin/AuditTrail.vue).

**Detailed tasks**

- [ ] **F09-UI — Review audit page layout.** Make actor, action, target, room, outcome, time zone, filters, pagination, and export access clear on desktop/mobile.
- [ ] **F09-API — Verify action and failure coverage.** Review staff, roles, rooms, rounds, streams, invitations, moderation, settings, sessions, and exports. Exclude passwords, OTPs, credentials, and request bodies.
- [ ] **F09-DB — Define retention and archive needs.** Existing records have no automatic deletion policy. Agree retention before adding cleanup, and review indexes only against actual query needs.
- [ ] **F09-INT — Verify scope and export.** Applied filters and room assignments must match between screen/export; exports require both audit viewing and export permission and must be audited.
- [ ] **F09-QA — Complete acceptance verification.** Check actor-name retention, failed actions, Manila date boundaries, CSV quoting/formula neutralization, and records outside assigned rooms.

**Suggestion:** Prioritize audit coverage and retention over additional charts.

## 10. Operations Dashboard

**Current status:** Partial. Overview shows players, rooms taking bets, completed rounds, demo fees, and recent audit activity. It does not consolidate dependency health, active viewer presence, stream connectivity, or background-task status. Current `/api/health` is a basic liveness response.

**Existing implementation**

- Page/components: `/admin`, `AdminOverview`, room controls and detection panels.
- APIs: `GET /api/admin/dashboard`, `GET /api/health`, room/detection endpoints.
- Database: current business metrics use `users`, `rooms`, `bets`, `rounds`, and `audit`; detection attempts already have persisted records.
- Evidence: [overview](../app/components/admin/Overview.vue), [dashboard API](../server/api/admin/dashboard.get.ts), [health API](../server/api/health.get.ts), [maintenance loop](../server/plugins/game.ts).

**Detailed tasks**

- [ ] **F10-METRICS — Define operational meanings.** Separate signed-in accounts, recently active accounts, room viewers, betting participants, and open event connections. Define healthy/degraded/unavailable/unknown states and freshness thresholds.
- [ ] **F10-UI — Design the operations section.** Extend Overview with dependency status, room media status, clearly labeled player counts, maintenance last-success/error, refresh controls, and timestamps. Include optional-detector-disabled and stale-data states.
- [ ] **F10-API — Create operational status contracts.** Proposed `GET /api/admin/operations` should enforce appropriate access and room scoping, bound dependency checks with timeouts, and return safe summaries. Keep liveness lightweight; expose a sanitized public summary for item 5.
- [ ] **F10-RUNTIME — Instrument service/task status.** Record last attempt, success, error, and duration for game/session maintenance and detection reconciliation. Reuse detector capability checks. A configured stream URL alone must not imply healthy playback.
- [ ] **F10-PRESENCE — Integrate player presence if live viewers are required.** Add authenticated per-room identity/heartbeat tracking with idle expiry and multi-tab deduplication. Existing subscriber counts alone cannot represent unique viewers. Any new heartbeat endpoint must recheck room access.
- [ ] **F10-DB — Choose minimum persistence.** Keep current health/presence transient for the existing single-instance deployment. Reuse `settings` for persistent maintenance announcements. Add a bounded health-history model only if historical uptime is required; exclude expired presence after restart.
- [ ] **F10-INT — Wire panels and refresh.** Connect operational data to Overview and the public status summary. Preserve known results with stale indicators during failures and respect role/room scope.
- [ ] **F10-QA — Complete acceptance verification.** Simulate database/media/detector failure, stuck/failed maintenance, idle/disconnected players, multi-tab presence, and stale checks. Counts must match their labels and failures must not appear healthy.

**Suggestion:** Start with service status and task freshness. Add room presence only after agreeing what “connected players” means. Distributed presence/events are a separate change if deployment moves beyond one app instance.

## 11. Live Chat per Room

**Current status:** Implemented. Chat supports persistent messages, reactions, live invalidations with polling fallback, keyboard sending, rate limits, deletion, and room mutes.

**Existing implementation**

- Component: `GameChat` in player/admin room screens.
- APIs: `GET/POST /api/rooms/:id/messages`, `POST /api/rooms/:id/reactions`, `POST /api/admin/rooms/:id/moderation`, room-scoped `/api/events`.
- Database: `room_messages`, `room_reactions`, `room_mutes`; latest 100 messages retained per room.
- Evidence: [chat component](../app/components/game/Chat.vue), [message API](../server/api/rooms/[id]/messages.post.ts), [rate limiting](../server/utils/chat.ts).

**Detailed tasks**

- [ ] **F11-UI — Review chat layout/states.** Check scroll behavior, composer placement, character limits, Enter/Shift+Enter, reaction controls, moderation actions, mute feedback, and failed-send drafts on mobile/desktop.
- [ ] **F11-API — Verify room-scoped authorization.** Recheck sessions, VIP access, chat permissions, rate limits, and mute state for reads, sends, reactions, moderation, and live subscriptions.
- [ ] **F11-DB — Verify retention/persistence.** Confirm the latest-100 policy, reaction cleanup when messages disappear, mute persistence, and restart behavior. No additional chat tables are needed for the original feature.
- [ ] **F11-INT — Verify live recovery.** Reconnect must reload persisted history, polling must recover without SSE, and permission/session changes must stop unauthorized reads/writes.
- [ ] **F11-QA — Complete acceptance verification.** Test two rooms/two accounts, isolation, moderation, rate limits, literal text rendering, draft preservation, and revocation during VIP settlement grace.

**Suggestion:** Keep attachments and typing indicators outside this feature unless explicitly requested.

## 12. Layout Redesign

**Current status:** A substantial design already exists: branded player screens, shared styles/components, admin sidebar, responsive layouts, and permission-aware navigation. Additional redesign needs a concrete target.

**Existing implementation:** [admin layout](../app/layouts/admin.vue), [player layout](../app/layouts/default.vue), [auth layout](../app/layouts/auth.vue), [theme defaults](../app/app.config.ts), [shared styles](../app/assets/css/main.css).

**Detailed tasks**

- [ ] **F12-DISCOVERY — Define affected pages and problems.** Record concrete issues in navigation, content hierarchy, forms, tables, room controls, and mobile task completion. Agree what a successful redesign improves.
- [ ] **F12-DESIGN — Produce page/layout specifications.** Cover landing/lobby, auth, player room, admin Overview, staff, roles, sessions, audit, settings, and guide as applicable. Specify desktop/mobile composition, primary actions, content order, and all relevant states.
- [ ] **F12-UI — Implement shared changes first.** Update existing headers, navigation, forms, tables, panels, spacing, and state components before page-specific adjustments. Coordinate accessibility work with F08.
- [ ] **F12-API — Preserve or deliberately extend contracts.** Reuse existing endpoints. If a screen needs new data/filtering, define that requirement in the owning feature and update its typed API contract rather than embedding business logic in the layout.
- [ ] **F12-DB — Map new data requirements explicitly.** Styling/layout needs no new tables. Add schema changes only for agreed persisted content/settings, through the feature that owns them.
- [ ] **F12-INT — Connect redesigned pages.** Verify page routing, active navigation, forms, mutation feedback, loading/errors, permissions, live refresh, and legacy links.
- [ ] **F12-QA — Complete design acceptance.** Verify sign-in, room entry, betting, round operation, account management, and audit review on agreed screen sizes with no inaccessible or missing actions.

**Suggestion:** Deliver targeted usability changes in small groups of related screens instead of rebuilding every page without a defined problem.

## 13. In-App Operator Guide

**Current status:** Implemented. Searchable guide topics, direct topic links, contextual Help, and permission-filtered instructions cover the current operational workflows.

**Existing implementation**

- Page/components: `/admin/guide`, `AdminGuideHelp`, `AdminGuideArticle`.
- API: no dedicated guide-content endpoint; the guide uses current authenticated account/access state.
- Database: no guide-content table; topics are maintained in shared source.
- Evidence: [guide content/access rules](../shared/utils/operatorGuide.ts), [guide page](../app/pages/admin/guide.vue), [contextual help](../app/components/admin/GuideHelp.vue).

**Detailed tasks**

- [ ] **F13-UI — Review guide/help design.** Check search, topic navigation, direct links, empty/unavailable states, contextual help, mobile presentation, and keyboard focus.
- [ ] **F13-CONTENT — Validate instructions.** Compare steps, labels, prerequisites, and troubleshooting against current screens, API behavior, and permission rules.
- [ ] **F13-API — Verify access integration.** Confirm account/permission refresh updates available topics and links. A new content API is unnecessary unless editing guide content in-app becomes a requirement.
- [ ] **F13-DB — Keep static content in source.** Reuse existing role/access data. No guide database is needed for the original feature.
- [ ] **F13-INT — Update guide alongside features.** Add instructions for new operational status, role presets, changed layouts, and any future payment workflow when delivered.
- [ ] **F13-QA — Complete acceptance verification.** Different roles see only applicable guidance; search/deep links work; unavailable topics are handled; changed permissions update content.

**Suggestion:** Include guide updates in the completion criteria for changes to staff workflows.

## 14. VIP Game Room

**Current status:** Implemented for invitation-based eligibility. Rooms have public/VIP visibility, invitations, acceptance/decline, revocation/reinvitation, locked lobby cards, and per-room limits/countdowns/streams. Membership tiers are not implemented.

**Existing implementation**

- Pages/components: player `/invitations`, player/admin room pages, room editor, invitation management, locked cards.
- APIs: room create/update/read; `GET/POST /api/admin/rooms/:id/invitations`; `GET /api/invitations`; `POST /api/invitations/:id`; bets/chat/settlement access checks.
- Database: `rooms.visibility`, `room_invitations`, existing room settings, `bets`, `rounds`, and chat tables.
- Evidence: [room access](../server/utils/access.ts), [invitation management](../server/api/admin/rooms/[id]/invitations.post.ts), [player invitation response](../server/api/invitations/[id].post.ts).

**Detailed tasks**

- [ ] **F14-POLICY — Confirm eligibility.** Decide whether an accepted invitation satisfies VIP status. Define membership tiers, automatic eligibility, invitation expiry, or VIP-only rules only if required.
- [ ] **F14-UI — Review VIP designs.** Check public/VIP room editing, locked room cards, pending invitation badges, accept/decline actions, staff invitation lists, revoked access, and post-settlement navigation.
- [ ] **F14-API — Verify lifecycle and access enforcement.** Confirm verified-player selection, invitation ownership, room-scoped staff permissions, duplicate invitations, reinvitation, visibility changes, and protected room/bet/chat responses.
- [ ] **F14-DB — Verify invitation state transitions.** Check pending/accepted/declined/revoking/revoked states and round association. Reuse room settings for dedicated limits/countdowns/streams; no membership table is needed for invitation-only access.
- [ ] **F14-INT — Verify revocation during betting.** Stop new bets immediately, preserve viewing/chat for eligible unsettled bets, complete payouts, then remove access and show the player's settlement summary.
- [ ] **F14-QA — Complete acceptance verification.** Pending invitations grant no access; unauthorized responses hide restricted fields; revocation and visibility changes behave consistently; restart preserves invitation state.

**Suggestion:** Keep accepted invitations as the eligibility rule unless tiers are needed. App authorization cannot revoke a previously disclosed playback URL by itself; media-server support is needed if stream access must also expire.

## Delivery order and dependencies

| Phase    | Work                                                                                    | Dependencies / completion evidence                                                                |
| -------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1        | Confirm role matrix, VIP eligibility, operations metrics, and affected redesign screens | Recorded decisions for F03, F10, F12, F14                                                         |
| 2        | Define shared layouts/states and operational API contracts                              | F08/F12 design specifications and F10 status definitions                                          |
| 3        | Implement operations status and landing-page integration                                | F10 service/task instrumentation and F05 public presentation                                      |
| 4        | Configure roles and implement focused mobile/accessibility/layout fixes                 | Agreed access matrix and observed usability findings                                              |
| 5        | Verify existing registration, staff, sessions, video, audit, chat, and VIP flows        | Feature acceptance evidence; new tests only for uncovered behavior                                |
| 6        | Update operator guidance and close completed items                                      | Guide matches delivered screens/permissions; statuses distinguish implementation and verification |
| Separate | Plan and implement payments                                                             | Product/provider decisions, financial schema, sandbox integration, and reconciliation tests       |

Design specifications can be reviewed before implementation; existing feature verification can proceed while new operational work is built. Payments do not block improvements to the current demo app.

## Shared acceptance checklist

- [ ] Affected pages have defined desktop/mobile layouts and useful loading, empty, error, success, and permission states.
- [ ] UI actions integrate with the documented API contract; mutations handle failure and refresh dependent data.
- [ ] Server validation, account permissions, room access, and session handling are enforced independently of UI visibility.
- [ ] Required schema changes preserve existing records and work with both supported database backends.
- [ ] Financial and other multi-record mutations use appropriate transactions and concurrency controls.
- [ ] Relevant data survives restart; retention and cleanup behavior is documented.
- [ ] Administrative changes/failures are audited without secrets.
- [ ] Relevant existing API/database/browser checks run successfully; new behavior has focused coverage where needed.
- [ ] Deployment-only integrations such as SMTP, OBS/SRS, detector, and any payment provider are verified in their intended environment.
- [ ] Guide/docs and feature statuses match the delivered behavior.

## Existing verification commands

Choose checks appropriate to each implementation change. These commands were not run for this documentation task.

```sh
npm run typecheck
npm test
npm run test:browser
npm run format:check
```

`npm test` builds the app and runs API/database suites. PostgreSQL coverage requires a disposable server configured through `TEST_DATABASE_URL`; absent configuration can skip PostgreSQL checks. Browser tests require the built app and browser dependencies. Check the [README validation instructions](../README.md#validation) before running against any existing instance.

## Open decisions

1. What exact permissions should Support and Observer receive, and should they be seeded defaults?
2. Does VIP mean accepted invitation only, or is a membership policy required?
3. Does “connected players” mean active sessions, recent activity, or unique room viewers?
4. Which services must appear in public status versus staff-only diagnostics?
5. Which screens have concrete redesign targets or reference designs?
6. What audit retention period and historical health reporting are needed?
7. Is payment integration a planned addition of payments to coin balances, and what provider/currency/workflow is intended?

These decisions refine implementation scope; they do not block verification of existing features.
