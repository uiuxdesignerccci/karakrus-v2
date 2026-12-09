# New Features: User Stories and Delivery Tasks

Prepared: November 25, 2026 (Asia/Manila).

This backlog turns the 14 items in [NewFeatures.md](../../NewFeatures.md) into user stories with design, frontend, API, database, and integration tasks. See the [implementation review](new-features-task-breakdown.md) for further source references and analysis.

## Backlog conventions

- Each `US-XX` maps to the same item number in the original feature list.
- A user story describes the desired user outcome. Acceptance criteria describe observable behavior required to accept it.
- Tasks describe remaining implementation, review, or verification work. Existing functionality should be reused and checked rather than rebuilt.
- All checkboxes are initially unchecked because this document does not record a completed delivery or test run.
- Implementation statuses are based on source review, not runtime certification. Application code and databases are unchanged by this document.
- API paths and database models marked **proposed** do not exist yet; finalize them during implementation planning.
- Where a story needs no new endpoint or table, its API/database tasks explicitly call for reuse or verification.

Task IDs use `D` for design, `FE` for frontend, `API` for server APIs, `DB` for database, and `INT` for integration and end-to-end verification. Prefix every task with its story number when creating tickets, for example `US-01-FE1`.

## Story overview

| ID    | User story                                            | Primary user                | Source-based status                                        |
| ----- | ----------------------------------------------------- | --------------------------- | ---------------------------------------------------------- |
| US-01 | Register and verify a player account                  | New player                  | Core implemented                                           |
| US-02 | Manage individual operator accounts                   | Authorized administrator    | Core implemented                                           |
| US-03 | Control staff access by role and room                 | Authorized administrator    | Implemented; Support/Observer presets need definition      |
| US-04 | Review and recover account sessions                   | Player or staff member      | Core implemented                                           |
| US-05 | Understand how to join and whether play is available  | Visitor or returning player | Homepage built; status/error handling incomplete           |
| US-06 | Deposit, withdraw, and track payments                 | Player                      | Not implemented; separate cash-product milestone           |
| US-07 | Understand and recover from video playback problems   | Player or operator          | Core implemented                                           |
| US-08 | Use the app across devices and assistive technologies | Player or staff member      | Responsive baseline exists; accessibility review remains   |
| US-09 | Trace administrative actions and outcomes             | Authorized administrator    | Core implemented                                           |
| US-10 | Monitor operational health in one place               | Authorized operations staff | Business overview exists; operations monitoring incomplete |
| US-11 | Chat with others in an accessible room                | Player                      | Core implemented                                           |
| US-12 | Navigate clear and consistent page layouts            | Player or staff member      | Design baseline exists; redesign targets need definition   |
| US-13 | Find guidance relevant to the current task            | Staff member                | Core implemented                                           |
| US-14 | Enter and play in an authorized VIP room              | Invited player              | Invitation-based implementation exists                     |

## US-01 — Player Registration

**User story:** As a new player, I want to create an account and verify my email so that I can sign in and join the game rooms.

**Current implementation:** Registration, 18+ birthdate validation using Manila dates, password validation/suggestions, email OTP, resend limits, and post-verification sign-in exist. See the [auth form](../app/components/auth/Form.vue) and [registration API](../server/api/register.post.ts).

### Design

- [ ] **D1:** Review desktop/mobile registration and verification layouts, field order, password instructions, age acknowledgement, and the route back to sign-in.
- [ ] **D2:** Specify invalid-field, duplicate-account, expired/incorrect OTP, resend-wait, email-delivery failure, loading, and success presentations.

### Frontend

- [ ] **FE1:** Reuse `/register` and the shared auth form; verify field labels, date limits, password suggestions, validation feedback, and disabled submission during requests.
- [ ] **FE2:** Verify transitions between registration and OTP verification, resend feedback, preserved input after recoverable errors, and lobby navigation after success.

### API

- [ ] **API1:** Review/reuse `POST /api/register`, `/api/verify`, and `/api/resend-otp`; verify server validation, duplicate handling, expiry, attempt limits, throttling, and safe error responses.

### Database

- [ ] **DB1:** Reuse `users`, `otps`, `sessions`, and `session_history`; verify case-insensitive uniqueness, password/OTP hashes, single-use OTP consumption, session issuance, and initial demo balance. No new table is required.

### Integration

- [ ] **INT1:** Verify frontend → registration API → persisted account → SMTP email → verification → authenticated lobby, including resend after a delivery problem.
- [ ] **INT2:** Run relevant existing registration/auth checks and verify invalid birthdates, weak passwords, duplicate accounts, expired/reused OTPs, and failure recovery against disposable data.

### Acceptance criteria

- Given valid adult registration details, when the player completes email verification, then the account is verified and the player reaches the lobby signed in.
- Given invalid or duplicate details, when registration is submitted, then useful errors are shown and no duplicate account is created.
- Given an invalid, expired, or already consumed OTP, when verification is attempted, then verification fails and the player can follow the applicable resend flow within its limits.

## US-02 — Operator Account Management

**User story:** As an authorized administrator, I want to create and manage individual operator accounts so that each operator has attributable access that can be changed without editing configuration files.

**Current implementation:** Staff creation, profile editing, role/room assignments, password reset, activation/deactivation, and session revocation exist. See the [staff page](../app/pages/admin/staff.vue).

### Design

- [ ] **D1:** Review the staff list and create/edit forms for clear identity, role, room assignments, account status, and available actions on desktop/mobile.
- [ ] **D2:** Define password-reset and deactivation confirmations, protected-account explanations, loading/error states, and success feedback.

### Frontend

- [ ] **FE1:** Reuse the staff page/editor; verify forms submit the intended profile, role, room selections, and validated password without exposing secrets in notifications.
- [ ] **FE2:** Verify action visibility, confirmation handling, updated account status, list refresh, and session-management entry points.

### API

- [ ] **API1:** Reuse `GET/POST /api/admin/staff`, staff options, and `PUT /api/admin/staff/:id/:action`; verify validation, unique email, delegation restrictions, Super Admin protection, and audit coverage.

### Database

- [ ] **DB1:** Reuse `users`, `staff_roles`, `staff_rooms`, sessions/history, and `audit`; verify transactional consistency when assignments, password/status changes, and session invalidation occur. Preserve retained account history.

### Integration

- [ ] **INT1:** Create an operator through the interface, sign in as that operator, change access, reset the password, deactivate/reactivate, and verify open consoles refresh appropriately.
- [ ] **INT2:** Verify old credentials/sessions fail after reset or deactivation and unauthorized administrators cannot change protected accounts or delegate excess access.

### Acceptance criteria

- Given sufficient management permission, when an administrator creates an operator with a role and rooms, then that account can sign in with exactly that access.
- Given an active operator, when its password is reset or account deactivated, then previous sessions cannot continue authenticated actions.
- Given insufficient permission or a protected account, when management is attempted, then the server rejects the change and the interface explains the failure.

## US-03 — Role-Based Access

**User story:** As an authorized administrator, I want to assign staff roles and room access so that administrators, operators, support staff, and observers can perform only their permitted work.

**Current implementation:** Custom roles, permissions, assigned rooms, server enforcement, and permission-aware navigation exist. Admin/Operator are seeded; Support/Observer are configurable custom roles without seeded presets. See the [permission catalog](../shared/utils/permissions.ts) and [role page](../app/pages/admin/roles.vue).

**Decision needed:** Agree the Support/Observer permission matrix and whether those roles must be installation defaults.

### Design

- [ ] **D1:** Define a role matrix showing permitted pages/actions, room-scoped access, platform-wide access, and viewing prerequisites for each intended role.
- [ ] **D2:** Review permission groups, role names, assignment controls, protected-role explanations, and access-denied presentation.

### Frontend

- [ ] **FE1:** Reuse the role editor and staff assignment controls; verify permission selection, role creation/editing, and deletion confirmation for unused roles.
- [ ] **FE2:** Verify menus, action controls, direct-route behavior, and role labels reflect current permissions after access changes.

### API

- [ ] **API1:** Reuse role CRUD and permission endpoints; verify direct requests cannot bypass permissions, room scope, self-role restrictions, delegation limits, or Super Admin protection.

### Database

- [ ] **DB1:** Reuse `staff_roles`, `role_permissions`, `staff_rooms`, and user role references. Configure Support/Observer through existing tools; add idempotent seeds only if required, preserving customized roles and existing assignments.

### Integration

- [ ] **INT1:** Verify role changes propagate from the editor through persisted permissions to navigation, server requests, assigned rooms, and operator guide visibility.
- [ ] **INT2:** Exercise the agreed role matrix with direct-route/API denial cases and deletion of both used and unused roles.

### Acceptance criteria

- Given a staff role and room assignments, when its user signs in, then the available pages and successful server actions match the agreed matrix.
- Given a removed permission or room assignment, when the next protected action occurs, then access is denied even if the page was already open.
- Given a role assigned to staff or a protected Super Admin change, when deletion/modification is attempted, then the invalid change is rejected without losing assignments.

## US-04 — Session Management

**User story:** As a player or staff member, I want to review my active session and end an old session after verifying my credentials so that I can recover access to my account.

**Current implementation:** One active session per account, login conflict/replacement, device/activity/expiry/location details, revocation, and session history exist. See [session management](../server/utils/sessions.ts) and [session interface](../app/components/SessionList.vue).

### Design

- [ ] **D1:** Review active-session/history layouts and login conflict details, including current device, approximate location, last activity, expiry, and recorded end reason.
- [ ] **D2:** Make cancel, replacement, ending the current session, unknown legacy details, and expired-session feedback clear.

### Frontend

- [ ] **FE1:** Reuse login recovery, `/sessions`, staff Settings, and authorized staff/player session views; verify confirmation and account-appropriate navigation.
- [ ] **FE2:** Verify filters/pagination in history, busy/error handling, session list refresh, and removal of authenticated UI after current-session revocation.

### API

- [ ] **API1:** Reuse login replacement, session list/revocation/history, and administrative session endpoints; verify credentials, ownership, staff/player permissions, and Super Admin restrictions.

### Database

- [ ] **DB1:** Reuse `sessions` and `session_history`; verify the one-active-session constraint, atomic history/credential changes, expiry cleanup, and accurate end reasons. No new session model is needed.

### Integration

- [ ] **INT1:** Use two browsers to verify conflict → cancel preserves the first session, while conflict → confirmed replacement invalidates it and signs in the second browser.
- [ ] **INT2:** Verify logout, password reset, revocation, deactivation, and expiry through API requests and open pages, including live refresh/polling and separate player/admin cookies.

### Acceptance criteria

- Given an existing session, when valid credentials are submitted elsewhere, then the user sees the existing session before choosing replacement.
- Given a conflict prompt, when the user cancels, then the previous session remains active; when replacement is confirmed, then only the new session remains active.
- Given an ended session, when its credentials are reused, then protected requests fail and retained history shows the appropriate end reason.

## US-05 — Player Landing Page

**User story:** As a visitor or returning player, I want clear joining instructions, room navigation, and trustworthy service status so that I know how to start and whether play is available.

**Current implementation:** The homepage has branded content, signup/login/lobby links, room previews, statistics, and instructions. Explicit room-fetch errors and meaningful service status remain incomplete. See the [homepage](../app/pages/index.vue).

**Dependency:** Reuse operational status definitions from US-10.

### Design

- [ ] **D1:** Design an onboarding sequence for registration → verification → sign-in → room entry, with primary actions for guests and signed-in players.
- [ ] **D2:** Define service availability, maintenance, last-checked timestamps, room previews, loading, no-room, stale, and request-failed states.

### Frontend

- [ ] **FE1:** Extend the existing homepage/header with agreed onboarding/status content and account-aware actions using current components.
- [ ] **FE2:** Render room-fetch failures with Retry, distinguish failures from genuinely empty rooms, and display unknown/stale status when checks cannot be refreshed.

### API

- [ ] **API1:** Reuse room/config endpoints and integrate a **proposed** `GET /api/status` from US-10 with a sanitized summary and timestamps. Do not interpret the current basic `/api/health` response as full dependency health.

### Database

- [ ] **DB1:** Reuse `rooms` and `settings`; extend existing settings only if persistent maintenance content is required. No landing-page table or transient health-history table is needed for this story.

### Integration

- [ ] **INT1:** Connect homepage content, account state, room data, Retry, and the shared public status contract without exposing private diagnostics.
- [ ] **INT2:** Verify guest/player navigation and API failure, maintenance, stale-check, no-room, and available-room scenarios on mobile/desktop.

### Acceptance criteria

- Given a new visitor, when the homepage loads, then the visitor can find registration, sign-in, instructions, and room navigation.
- Given failed room loading, when the error is returned, then the page shows a recoverable error rather than claiming there are no rooms.
- Given unavailable or stale status data, when the page renders, then availability is shown as unknown/stale or degraded according to the agreed contract, with its check time.

## US-06 — Payment Gateway Integration

**User story:** As a player, I want to deposit funds, request withdrawals, and track transaction outcomes so that I can understand and manage my funds accurately.

**Current implementation:** Not implemented. Current balances and gameplay use coins, with configurable starting coins and admin grants. Payment UI, APIs, callbacks, and a financial ledger are absent. See the [application scope](../README.md).

**Decisions needed:** Confirm the addition of payments to coin balances, provider, supported currency/methods, limits/fees, refunds, payout authorization, and applicable provider/launch requirements. This story is a separate milestone and can be split into deposit, withdrawal, and reconciliation delivery stories.

### Design

- [ ] **D1:** Design balance, deposit, withdrawal, confirmation, transaction history/detail, pending/failed outcomes, and admin reconciliation screens.
- [ ] **D2:** Specify fees, reserved/available balances, ambiguous provider outcomes, support references, and the distinction between cash and coins if both remain.

### Frontend

- [ ] **FE1:** Build agreed financial pages/forms with validated amounts, currency labels, pending/error states, and secure provider checkout transitions where applicable.
- [ ] **FE2:** Show transaction history and verified status, preserve recoverable input, prevent accidental repeated submission, and expose reconciliation controls only to authorized staff.

### API

- [ ] **API1:** Create **proposed** deposit, withdrawal, transaction list/detail, and staff reconciliation contracts with ownership checks, server-controlled amounts, limits, idempotency keys, and safe errors.
- [ ] **API2:** Integrate provider requests/callbacks with verified authenticity, duplicate/out-of-order event handling, and controlled transaction-state transitions. A browser redirect cannot authorize crediting funds.
- [ ] **API3:** Reserve payout funds atomically; finalize or release reservations from verified outcomes and reconcile indeterminate requests before retrying. Add payment permissions and audit actions.

### Database

- [ ] **DB1:** Design **proposed** wallets, immutable ledger entries, payment transactions, provider-event receipts, and payout reservations after choosing the provider. Define currency/minor-unit amounts, references, uniqueness, relationships, and status transitions.
- [ ] **DB2:** Add compatible migrations, types, fixtures, and import updates where applicable. Ensure all cash-affecting gameplay and payment changes use transactional accounting; never turn seeded demo balances into cash implicitly.

### Integration

- [ ] **INT1:** Connect player/admin pages → payment APIs → ledger/reservations → provider sandbox → verified events → displayed balances/history, keeping provider credentials server-side.
- [ ] **INT2:** Verify deposits, payouts, bets/refunds, reversals, concurrent debits, duplicate events, timeouts, restart recovery, and reconciliation. Preserve the current coin workflow until the cash workflow is explicitly enabled.

### Acceptance criteria

- Given a pending deposit, when a verified successful provider outcome is processed, then funds are credited exactly once and the transaction history reflects the result.
- Given a withdrawal request, when funds are reserved, then simultaneous requests cannot spend them; verified success/failure finalizes or releases the reservation correctly.
- Given a duplicate event or ambiguous timeout, when processing/reconciliation occurs, then no duplicate credit/payout occurs and the transaction remains traceable.
- Given an existing player account, when payment functionality is introduced, then its starting coins never become cash without an explicitly defined migration policy.

## US-07 — Video Playback Diagnostics

**User story:** As a player or operator, I want useful playback error messages and recovery controls so that I can tell what action to take when live video does not play.

**Current implementation:** Standby, offline, unavailable/denied stream, server error, timeout, WebRTC failure, autoplay handling, and Retry/Play controls exist. See the [WebRTC player](../app/components/game/RtcPlayer.vue) and [error messages](../app/utils/streamErrors.ts).

### Design

- [ ] **D1:** Review diagnostic overlays and wording for main/staff feeds, including standby, connecting, blocked autoplay, unavailable stream, offline, denied access, and timeout.
- [ ] **D2:** Keep Retry, Play, and audio controls readable and reachable at intended player sizes without obscuring essential room controls.

### Frontend

- [ ] **FE1:** Reuse existing player components and shared error mapping; verify each error displays the correct recovery action and accessible status/alert feedback.
- [ ] **FE2:** Verify retry, source changes, room navigation, visibility changes, and unmount clean up old connections and do not leave stale errors or video.

### API

- [ ] **API1:** Reuse room/stream settings APIs and direct external WHEP playback. Verify settings permissions, HTTPS source validation, safe room responses, and external error mapping; no new playback proxy is required.

### Database

- [ ] **DB1:** Reuse stream provider/WHEP fields on `rooms`; verify saved settings survive restart and turning a feed off preserves its URL. On-screen diagnostics need no new table.

### Integration

- [ ] **INT1:** Verify room settings → saved source → player connection → OBS/SRS broadcast, including both main and staff feeds and manual autoplay recovery.
- [ ] **INT2:** Exercise simulated HTTP/network failures and actual deployment playback on intended browsers/networks. Confirm generic browser errors do not claim a diagnostic certainty the browser cannot provide.

### Acceptance criteria

- Given an unavailable stream or playback failure, when the player detects it, then the message explains the known failure and offers an appropriate next step.
- Given a recoverable error, when the service becomes available and Retry is selected, then a new connection can play without reloading the entire room.
- Given blocked autoplay, when Play is selected, then playback can start; leaving the room closes the old connection.

## US-08 — Responsive and Accessible Interface

**User story:** As a player or staff member using a phone, keyboard, zoom, or assistive technology, I want usable controls and readable content so that I can complete core tasks on my device.

**Current implementation:** Responsive styles, mobile navigation, admin drawer, labels, alert/status regions, reduced-motion support, and some mobile tests exist. Full accessibility remains unverified. See [shared styles](../app/assets/css/main.css).

**Dependency:** Coordinate shared layout changes with US-12 and feature-specific flows with their owning stories.

### Design

- [ ] **D1:** Review core screens at 320px, 390px, tablet, and desktop widths; specify reflow, content order, touch targets, navigation, and table behavior.
- [ ] **D2:** Review keyboard sequence, focus visibility/return, labels, error associations, contrast, zoom, screen-reader feedback, and reduced motion.

### Frontend

- [ ] **FE1:** Fix confirmed responsive/semantic issues in shared and affected feature components; include the player menu's expanded state and controlled navigation association.
- [ ] **FE2:** Verify keyboard forms/actions, dialog focus, readable error messages, and restrained live announcements across auth, betting, chat, and admin screens.

### API

- [ ] **API1:** Reuse existing contracts and map errors, loading, validation, session expiry, and permission denial into accessible frontend feedback. Presentation changes alone need no new endpoint.

### Database

- [ ] **DB1:** Keep viewport/focus/navigation state local; responsive and semantic corrections need no migration. Add persisted preferences only if a separate explicit requirement needs them.

### Integration

- [ ] **INT1:** Verify shared changes across player/auth/admin layouts during routing, form submission, live updates, dialogs, and expired sessions.
- [ ] **INT2:** Complete mobile, keyboard, zoom/reflow, reduced-motion, and screen-reader checks for critical journeys; retain focused regression coverage for confirmed issues.

### Acceptance criteria

- Given an agreed small-screen width, when core pages are used, then essential content/actions remain reachable without unintended clipping or page-wide overflow.
- Given keyboard-only operation, when a user completes a core task, then controls have understandable names, visible focus, and predictable focus movement.
- Given validation errors or important asynchronous outcomes, when they occur, then affected users can perceive the result and recover without relying on color alone.

## US-09 — Operator Audit Trail

**User story:** As an authorized administrator, I want to search administrative actions and their outcomes so that I can investigate who changed what, when, and whether it succeeded.

**Current implementation:** Actor snapshots, timestamps, room/target, outcome, safe failure reasons, filters, pagination, and permission-controlled CSV export exist. See [audit recording](../server/utils/audit.ts) and the [audit interface](../app/components/admin/AuditTrail.vue).

**Decision needed:** Agree retention/archive requirements before introducing automatic deletion.

### Design

- [ ] **D1:** Review audit table/detail content and filter layout for actor, action, outcome, target, room, and Manila dates on mobile/desktop.
- [ ] **D2:** Define empty/loading/error, restricted export, export progress, historical unknown outcomes, and safe failure-detail presentation.

### Frontend

- [ ] **FE1:** Reuse `/admin/audit` and the Overview preview; verify applied filters, pagination, date feedback, and readable outcome labels.
- [ ] **FE2:** Verify CSV download matches applied filters and export controls reflect both viewing/export permissions, with useful failure feedback.

### API

- [ ] **API1:** Reuse audit list/export and shared recording helpers; verify administrative success/failure coverage, export auditing, date boundaries, room scope, and exclusion of secrets.

### Database

- [ ] **DB1:** Reuse `audit`; verify actor names remain understandable after account changes. Document retention/backups and add cleanup/index changes only for agreed retention or measured query needs.

### Integration

- [ ] **INT1:** Perform representative staff, role, room, session, invitation, and moderation actions; find their outcomes through the screen and filtered export.
- [ ] **INT2:** Verify scoped staff cannot obtain global/unassigned-room records, and exported CSV preserves text while neutralizing spreadsheet formulas.

### Acceptance criteria

- Given an audited administrative action, when its result is recorded, then authorized staff can identify the actor, time, target, and outcome without seeing secrets.
- Given filters and room restrictions, when the audit list or CSV is requested, then both apply the same authorized scope.
- Given a user without export permission, when export is attempted directly or through the page, then it is rejected.

## US-10 — Operations Dashboard

**User story:** As authorized operations staff, I want a consolidated view of service health, room connectivity, connected players, and background-task status so that I can recognize problems and respond quickly.

**Current implementation:** Overview shows business/game metrics and audit activity. Basic liveness and room/detector data exist; consolidated dependency health, viewer presence, and task freshness are incomplete. See [Overview](../app/components/admin/Overview.vue), [health](../server/api/health.get.ts), and [maintenance](../server/plugins/game.ts).

**Decisions needed:** Define connected players (sessions, recently active users, or unique room viewers), check intervals, stale thresholds, and staff/public visibility.

### Design

- [ ] **D1:** Design an operations section within Overview for dependency health, room media state, clearly labeled player counts, and task last-success/error information.
- [ ] **D2:** Specify healthy/degraded/unavailable/unknown/stale states, disabled optional services, timestamps, refresh, scoped access, and next actions.

### Frontend

- [ ] **FE1:** Build agreed operations cards/tables using existing Overview components; separate business totals from live operational values.
- [ ] **FE2:** Add bounded refresh behavior, last-known/stale presentation, error recovery, and role/room-aware panels; share public summary semantics with US-05.

### API

- [ ] **API1:** Define a **proposed** `GET /api/admin/operations` and public status contract with permissions, room scope, safe summaries, timestamps, bounded checks, and timeouts. Keep existing liveness lightweight.
- [ ] **API2:** Instrument maintenance/detection task attempts, success, error, and duration. If live viewers are required, add authenticated per-room presence/heartbeat handling with room checks, idle expiry, and multi-tab deduplication.

### Database

- [ ] **DB1:** Reuse existing business/detection data and `settings` for agreed maintenance announcements. Keep current health/presence transient for the single-instance baseline; add bounded history only if historical reporting is required.

### Integration

- [ ] **INT1:** Connect app/database/media/detector checks, task instrumentation, and agreed presence tracking to staff panels and the sanitized homepage summary. Configuration alone must not imply working playback.
- [ ] **INT2:** Simulate service failures, stuck tasks, stale checks, idle/disconnected viewers, multiple tabs, restart, and permission restrictions; verify displayed counts/statuses match their definitions.

### Acceptance criteria

- Given a failed or timed-out dependency check, when status refreshes, then the affected service shows the agreed degraded/unavailable/unknown state and check time.
- Given a failed or overdue maintenance task, when its freshness threshold is exceeded, then the dashboard surfaces the issue rather than reporting normal operation.
- Given a displayed player count, when users connect, idle, disconnect, or open multiple tabs, then the count follows its documented definition.
- Given restricted staff access, when operational data is requested, then unauthorized platform/room details are excluded.

## US-11 — Live Chat per Room

**User story:** As a player, I want to send messages and reactions to others in my accessible game room so that I can participate in the room conversation while playing.

**Supporting need:** Authorized staff can delete messages and mute/unmute players to manage the conversation.

**Current implementation:** Persistent text chat, reactions, live updates/polling, send limits, moderation, mutes, and latest-100 message retention exist. See the [chat component](../app/components/game/Chat.vue).

### Design

- [ ] **D1:** Review message list, avatars, reactions, composer, character guidance, moderation, and mute feedback on desktop/mobile.
- [ ] **D2:** Define scrolled-history behavior, new messages, failed-send drafts, connection recovery, rate limiting, and revoked/expired access states.

### Frontend

- [ ] **FE1:** Reuse chat controls; verify Enter sends, Shift+Enter adds a line, failed sends retain drafts, and automatic scrolling respects reading position.
- [ ] **FE2:** Verify reaction state/counts, accessible moderation actions, persistent mute feedback, and loading/empty/error handling.

### API

- [ ] **API1:** Reuse message, reaction, moderation, and room-event endpoints; verify authentication, room/VIP access, staff permissions, length limits, rate limits, and mute enforcement on every relevant request.

### Database

- [ ] **DB1:** Reuse `room_messages`, `room_reactions`, and `room_mutes`; verify latest-100 retention, reaction cleanup, restart persistence, and retained mutes after messages disappear. No new chat table is needed.

### Integration

- [ ] **INT1:** Verify two-player messaging/reactions, staff moderation, room-scoped live invalidations, persisted-history reload, and polling fallback.
- [ ] **INT2:** Verify room isolation, literal text rendering, failed sends, limits, expired sessions, and VIP access removal, including settlement grace behavior from US-14.

### Acceptance criteria

- Given two authorized users in the same room, when one sends a valid message/reaction, then the other sees the persisted result through live updates or fallback refresh.
- Given a muted player, when sending/reacting is attempted, then it is rejected while reading/betting follows the player's normal room access.
- Given a user without room access, when messages/events are requested, then room content is not disclosed; reconnecting authorized users receive retained history.

## US-12 — Layout Redesign

**User story:** As a player or staff member, I want clear navigation and consistent page organization so that I can find information and complete routine actions with less confusion.

**Current implementation:** Branded player pages, shared styles/components, auth/player/admin layouts, and permission-aware navigation exist. Further redesign requires specific target problems. See [admin layout](../app/layouts/admin.vue) and [shared theme](../app/app.config.ts).

**Decision needed:** Identify affected screens, observed usability issues, and any reference designs. Coordinate accessibility with US-08.

### Design

- [ ] **D1:** Map key player/staff journeys and identify concrete navigation, hierarchy, density, spacing, form, or table problems before changing layouts.
- [ ] **D2:** Produce desktop/mobile specifications for agreed screens, including navigation, primary/secondary actions, content order, shared patterns, permissions, and loading/empty/error/success states.

### Frontend

- [ ] **FE1:** Update existing shared layouts/components first: headers, navigation, headings, forms, panels, tables, and status feedback using current Nuxt UI/theme patterns.
- [ ] **FE2:** Apply agreed page-specific changes while preserving routing, permissions, form behavior, responsive operation, and live updates.

### API

- [ ] **API1:** Reuse current contracts; document any missing field/filter requirement under its owning feature before adding an endpoint or query. Keep business rules on the server.

### Database

- [ ] **DB1:** Make no schema changes for visual styling alone. For agreed new persisted content/settings, define the owning model/migration under the related feature and preserve current data.

### Integration

- [ ] **INT1:** Verify redesigned components work with actual data, validation, mutation feedback, permission-limited accounts, live refresh, and supported/legacy navigation paths.
- [ ] **INT2:** Review agreed desktop/mobile screens and run relevant critical journeys: sign-in, join room, bet, run/settle round, manage staff, inspect audit.

### Acceptance criteria

- Given an agreed target page, when its redesign is delivered, then its navigation, content hierarchy, and primary actions match the reviewed specification.
- Given a restricted account or loading/error state, when the page renders, then the layout remains understandable and does not expose unavailable actions as usable.
- Given an existing critical workflow, when performed through redesigned pages, then its successful behavior and failure recovery are preserved.

## US-13 — In-App Operator Guide

**User story:** As a staff member, I want searchable instructions and help relevant to my current screen so that I can complete routine work and troubleshoot problems within my permissions.

**Current implementation:** Searchable topics, topic links, contextual Help, and permission-filtered guidance exist. Content is maintained in source, without a dedicated guide API/table. See [guide content](../shared/utils/operatorGuide.ts) and [Help panel](../app/components/admin/GuideHelp.vue).

### Design

- [ ] **D1:** Review guide search, topic navigation, article structure, contextual Help, and mobile topic selection.
- [ ] **D2:** Define no-results/unavailable-topic feedback and keyboard/focus behavior between Help, article links, and task screens.

### Frontend

- [ ] **FE1:** Reuse `/admin/guide` and existing Help/article components; verify search, deep links, topic selection, and current-screen mapping.
- [ ] **FE2:** Update instructions to match delivered workflows and screen labels, including operations status and any changed roles/layouts.

### API

- [ ] **API1:** Reuse authenticated account/access state and permission refresh; verify guidance follows current access. Do not create a guide-content API unless in-app content editing becomes an explicit requirement.

### Database

- [ ] **DB1:** Keep static topics in shared source and reuse role/access data. No guide-content database is required for this story.

### Integration

- [ ] **INT1:** Follow representative guide instructions in the app; verify page links, control names, prerequisites, and permission-dependent sections match actual behavior.
- [ ] **INT2:** Verify search, deep links, unknown/restricted topics, live permission changes, contextual Help, keyboard navigation, and mobile use.

### Acceptance criteria

- Given signed-in staff, when they search for a supported task, then relevant available guidance appears with accurate instructions and usable links.
- Given a restricted role, when the guide/help opens, then instructions and links respect its current permissions and viewing prerequisites.
- Given a changed staff workflow, when it is delivered, then its guide instructions match the shipped controls and behavior.

## US-14 — VIP Game Room

**User story:** As an invited player, I want to accept access to a VIP room and play with its dedicated settings so that I can participate in an exclusive room I am authorized to join.

**Supporting need:** Authorized staff can invite/revoke players while preserving settlement for already placed bets.

**Current implementation:** Public/VIP rooms, invitations, acceptance/decline, reinvitation/revocation, locked cards, separate room settings, and settlement grace exist. VIP tiers/automatic eligibility are absent. See [room access rules](../server/utils/access.ts) and [invitation management](../server/api/admin/rooms/[id]/invitations.post.ts).

**Decision needed:** Confirm that an accepted invitation defines eligibility; define additional membership or VIP-only rules only if required.

### Design

- [ ] **D1:** Review VIP indicators, locked cards, invitation badge/list, accept/decline controls, staff invitation management, and per-room settings.
- [ ] **D2:** Specify pending, accepted, declined, revoking, revoked, inaccessible-room, and post-settlement navigation states.

### Frontend

- [ ] **FE1:** Reuse room editor/cards and invitations pages; verify visibility selection, invitation actions/status, and allowed room entry.
- [ ] **FE2:** Show immediate betting restriction during revocation, retain permitted in-round content, and display settlement/return-to-lobby when access ends.

### API

- [ ] **API1:** Reuse room, invitation, bet/chat/event, and settlement endpoints; verify invitation ownership, eligible player selection, staff room scope, duplicate transitions, room privacy, and revocation grace.

### Database

- [ ] **DB1:** Reuse `rooms.visibility`, `room_invitations`, per-room settings, bets/rounds, and chat records; verify invitation transitions and revoke-round association persist correctly. Invitation-only access needs no membership-tier table.

### Integration

- [ ] **INT1:** Verify staff invite → player notification/list → accept/decline → room entry → play with saved settings, including restart persistence and reinvitation.
- [ ] **INT2:** Verify pending/unauthorized access, public/VIP switching, revocation with/without unsettled bets, blocked new bets, preserved payouts, and final removal. If playback URL revocation is required, integrate media-server enforcement separately.

### Acceptance criteria

- Given a pending invitation, when the player has not accepted, then restricted room details and gameplay remain inaccessible.
- Given an accepted invitation, when the player enters, then the room uses its saved settings and normal game rules.
- Given revoked access with an unsettled bet, when the round continues, then new bets are blocked, permitted grace access remains until settlement, and payouts complete before access ends.
- Given revoked access without an unsettled bet, when the next protected room request occurs, then access is denied immediately.

## Delivery dependencies

| Order              | Stories/work                                                  | Required outcome                                                                             |
| ------------------ | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1                  | US-03, US-10, US-12, US-14 decisions                          | Agreed access matrix, presence/status definitions, redesign scope, and VIP eligibility       |
| 2                  | Shared design for US-08/US-12 and affected feature pages      | Reviewable layouts, states, and interaction behavior                                         |
| 3                  | US-10 with US-05                                              | Operational status collected once and presented appropriately to staff/players               |
| 4                  | Role configuration and focused frontend/accessibility changes | Agreed roles and usable task flows                                                           |
| 5                  | Integration verification for existing features                | Recorded success/failure-path evidence for each story                                        |
| 6                  | US-13 updates and documentation closeout                      | Guidance and implementation statuses match delivered behavior                                |
| Separate milestone | US-06                                                         | Agreed financial product/provider, accounting model, sandbox integration, and reconciliation |

Existing feature verification can run while operational/design work proceeds. Page design does not require creating unnecessary API endpoints or database tables.

## Definition of done

- [ ] Story decisions affecting scope are recorded and acceptance criteria are met.
- [ ] Design specifications cover relevant desktop/mobile layouts, access levels, and content states.
- [ ] Frontend forms/actions use typed contracts, present useful feedback, and handle session expiry and failed requests.
- [ ] APIs enforce validation, permissions, ownership/room access, and safe errors independently of UI visibility.
- [ ] Required database changes preserve existing data and support the project's PostgreSQL/SQLite workflows, including import changes where needed.
- [ ] Multi-record mutations use appropriate transaction/concurrency protection and administrative activity is audited without secrets.
- [ ] Frontend, APIs, persistence, live updates, and external services work together; relevant restart and recovery paths are verified.
- [ ] Relevant existing checks pass; uncovered substantive behavior has focused regression coverage.
- [ ] Applicable SMTP/media/detector/payment behavior is verified in its intended environment.
- [ ] Operator guidance and documentation match the delivered feature, with remaining limitations recorded.

Use the [README validation instructions](../README.md#validation) for existing checks. No runtime checks were executed when authoring this backlog.
