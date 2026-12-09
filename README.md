# Kara Krus

A full-stack **Nuxt 4** application using TypeScript, Vue single-file components, Nitro server routes, PostgreSQL for deployment, and Node's built-in SQLite driver for standalone local development. The player portal includes registration with email OTP, a searchable live lobby, host video, betting, return estimates, and bet history. The admin console includes room management, countdown controls, result confirmation, breaks, final rounds, announcements, password changes, and an audit trail. Rooms also support moderated live chat and accepted invitations for VIP access.

Balances use coins. Admins can give coins to players. Players can purchase six credit bundles through Xendit-hosted checkout at `/buy-credits`; one credit adds one coin. Purchases are disabled until configured, and test payments add demo coins only. See the [credit purchase setup guide](docs/credit-purchases.md) for prerequisites, fees, channel activation, webhook setup, and reconciliation. Withdrawals are not implemented.

## Frontend / backend split

This repo merges two projects into one Nuxt 4 app (`app/`, `server/`, `shared/`, `public/`):

- **Backend and behaviour** come from `kara-krus`: `server/`, `shared/`, the database layer, auth/OTP, sessions, RBAC, audit, streaming, coin detection, tests and infra.
- **UI** comes from `karakrus`: the purple/orange design (`app/assets/css/main.css`), layouts, header/footer, home, lobby, auth, room, invitations, profile and the admin shell.
- The admin console (overview, rooms, players, staff, roles, audit, sessions, settings, operator guide) also uses the `karakrus` UI: plain Vue components styled by `main.css`, wired to the backend APIs. Nuxt UI and Tailwind are no longer used; `@nuxtjs/color-mode` drives the light/dark toggle.

## Run locally

Requires **Node.js 24+** and npm.

```sh
npm ci
npm run dev
```

Open **http://localhost:3000** for the player portal or **http://localhost:3000/admin** for the admin console. One Nuxt process serves both the pages and `/api` endpoints. Set `PORT` to change the listening port.

Development accounts, seeded only when absent:

| Portal | Email address                                     | Password             |
| ------ | ------------------------------------------------- | -------------------- |
| Player | `player@local.invalid`                            | `MidnightPlayer123!` |
| Player | `player_zero@local.invalid` (starts with 0 coins) | `MidnightPlayer123!` |
| Admin  | `admin@local.invalid` (email)                     | `MidnightAdmin123!`  |

Player and admin sessions have separate HttpOnly cookies, so both portals can be used in the same browser. New players receive 1,000 coins by default. Change **Settings → New player starting coins** for future registrations; existing balances are preserved. **Players → Give coins** adds coins to a player and records the grant in their activity and the audit trail. Staff need both `players.view` and `players.give_coins`; existing staff roles must be explicitly granted the new permission. The `player_zero` development account starts with zero coins and is never reset on restart. Three rooms are seeded in a waiting state. Start betting from the admin console, then place bets from the player portal before the countdown expires.

## Sessions and operator audit

Players register and sign in with email; usernames are no longer collected, accepted for authentication, or exposed by account APIs. Public chat uses full names and keeps emails private. The legacy database username column and `ADMIN_USERNAME` upgrade selector remain internal for compatibility.

Player sign-in offers **Password** and **One-time PIN**. Enter an existing player email to request a six-digit emailed PIN, then enter it in the six boxes (typing, paste and one-time-code autofill are supported). A successful PIN also verifies an unverified player email. Unknown player emails and blocked accounts receive an error before PIN entry. PINs expire after ten minutes, allow five incorrect attempts, and can be resent after sixty seconds. A new code replaces the previous registration/sign-in code; each code is restricted to its requested purpose. Staff continue using email and password. Without SMTP in development, codes appear in the server terminal.

Each account has one active session. On player and admin/staff sign-in, **Save login info** remembers the email on this device and keeps the session active for 30 days. Without it, sign-in uses a browser-session cookie with a seven-day server limit; browser session restoration may retain that cookie after reopening. Saved account names are separate for each portal, remain after sign-out, and are cleared by unchecking the option. Passwords are never saved by the app. Registration, verification, password recovery, password changes, and API login requests that omit `rememberMe` retain the existing seven-day persistent session behavior.

Signing in from another browser verifies your credentials and shows the existing device and last activity before you choose **End previous session and sign in**. Cancel leaves the existing session active. Players manage their session at `/sessions`; staff use **Settings**. Super Admin can view and end staff sessions from **Staff → Sessions**. Player and admin cookies remain separate, so different player and staff accounts can use the same browser.

Players can select **Forgot password?** on `/login` and enter their registered email. Active, verified players receive a temporary password valid for 30 minutes; responses do not disclose whether an address is registered. Requests are limited to five per minute per IP and one email per minute per account. Requesting recovery leaves the old password and sessions working. Signing in with the temporary password consumes it, disables the old password, and signs out existing sessions. A separate HttpOnly recovery cookie permits only choosing a new password; normal account access starts after the new password passes the registration rules. Resending invalidates previous recovery credentials. Expired recovery requires another request. Ordinary player password changes use the same strength and personal-information rules and cancel pending recovery. Without Gmail configuration in development, temporary passwords appear in the server terminal.

Session details include browser/device, sign-in time, last activity (updated at most once per minute), and expiry. For new sessions, the server uses the sign-in IP transiently to look up approximate city, region, and country with [ipapi.co](https://ipapi.co/api/), then stores only the resulting location label. IP addresses and precise coordinates are not saved in session records. Private/local addresses show **Local network**; failed lookups and older sessions show **Unknown**. Geolocation failures do not block sign-in. Revoking a session rejects subsequent authenticated requests, and open screens refresh through live updates or the ten-second polling fallback. Password changes, password resets, and account deactivation continue to revoke existing credentials.

Players and staff can review **Session history** beneath their active session. History records sign-in, last activity, expiry, end time, and whether a session was signed out, replaced, revoked, expired, or ended by a password/account change. Super Admin has a **Sessions** navigation entry at `/admin/sessions` to search history across admins/staff and players and filter by account type. Super Admin can combine account type and text search with a specific player or staff/admin account, a signed-in calendar date (Asia/Manila), and the **Show active sessions** switch. Selecting an account sets its matching account type; filters are preserved through pagination. Other accounts can see only their own history; Super Admin can also review a staff account from **Staff → Sessions**. History starts with retained sessions and subsequent sign-ins; previously deleted sessions cannot be recovered.

Direct connections use the socket address and ignore `X-Forwarded-For`. Behind a reverse proxy, set `SESSION_TRUSTED_PROXIES` to its exact IPs/CIDRs (comma-separated); only trusted hops are followed, from right to left. The proxy must maintain the forwarding header correctly, and app access should be restricted to that proxy. Do not trust an entire public network. Compose forwards this setting to the app; localhost Docker connections generally show **Local network**.

On upgrade, expired sessions are removed and each account keeps the session with the latest expiry (token order breaks ties); other devices must sign in again. Retained cookies remain valid, and historical device/activity details display as unknown. SQLite-to-PostgreSQL import applies the same rule and reports `sessions` retained and `discarded_sessions` removed.

**Overview → Host activity** shows the latest 10 audit records. Open **Audit Trail** at `/admin/audit` for the full history, with 10 records per page and filters for text, outcome, room, actor type, and an inclusive date range in Asia/Manila. Entries cover successful and failed administrative changes, staff login/logout, password changes, and staff session recovery/revocation; they retain actor names at the time of the action and include safe failure reasons.

**Export CSV** downloads all records matching the applied filters across all pages. Export requires both **View activity logs** (`audit.view`) and **Export audit trail** (`audit.export`), assignable in **Roles → Audit trail**. Super Admin has both automatically; other roles must be granted export explicitly, including the default Admin role. Export respects room assignments, quotes CSV fields, neutralizes spreadsheet formulas, and records the export in the audit log. `audit.view` and room assignments restrict room history; global and authentication entries are reserved for Super Admin. Historical outcomes remain unknown. Automated detector and other system actions have distinct identities. Passwords, OTPs, session credentials, and request bodies are excluded; ordinary reads are not logged. Audit records have no automatic deletion policy.

## Staff access

Staff sign in at `/admin/login` with their email and password. On upgrade, the admin matching `ADMIN_USERNAME` becomes the single protected Super Admin, keeping its existing email (normally `admin@local.invalid`) and password. If admins exist but none matches, startup stops with a configuration error. Other existing admins get the Admin role with no room assignments until assigned by Super Admin. Fresh installations use `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

Super Admin has every permission and access to every room. Its profile, role, status, and assignments cannot be changed through management APIs, and other staff cannot reset its password. It can change its own password in Settings. Default Admin and Operator roles can be edited; custom roles can be created in Roles. The complete permission catalog is in `shared/utils/permissions.ts`.

Admin starts with all operational permissions plus staff/role viewing and room assignment. Operator starts with room viewing, round controls, staff-feed viewing, and chat reading/sending. Room permissions apply only in assigned rooms; Players management is platform-wide. New staff have no room access unless rooms are selected; room creators are assigned automatically. Admin may delegate only rooms it can access, preserving assignments outside its scope. Management cannot grant permissions the actor does not hold, edit its own role, or change Super Admin. Changes apply on subsequent requests and refresh open consoles. Scoped dashboards count distinct players who have bet in assigned rooms; global staff/role audit entries are reserved for Super Admin.

Staff creation requires first name, last name, email, password, and a role. Email must be unique across all accounts. Staff accounts are immediately usable; player OTP registration is separate. Staff passwords use the player strength rules (10–200 characters, uppercase, lowercase, number, symbol) and cannot include their first or last name. Creation, reset, and personal password forms offer secure password suggestions. Deactivation and password reset sign out existing sessions. Accounts are deactivated rather than deleted, and only unused roles can be deleted.

The existing staff video feed remains visible to players; `staff_streams.view` controls viewing within the staff console. Playback URLs are still public at the configured media server; role and room checks protect application access, not previously obtained media URLs.

## In-app operator guide

Signed-in staff can open **Operator Guide** at `/admin/guide` from the admin navigation, or use **Help** in the header for instructions about the current screen. Search covers available topic titles and instructions; links such as `/admin/guide?topic=rounds` open a specific article. Topics and individual task instructions follow current permissions, including viewing prerequisites and Super Admin restrictions, and update when staff access changes.

The guide covers first sign-in, account security and session recovery, navigation, staff and role management, rooms and rounds, streaming and optional coin detection, VIP invitations, chat moderation, players, announcements, audit history, and troubleshooting. Help links navigate to existing screens without performing administrative actions. Both views share the content in `shared/utils/operatorGuide.ts`; update it when workflows or labels change.

## Player management

Open **Players** at `/admin/players` for platform-wide account metrics and separate **Active players** and **Blocked players** tabs. Filter by name, email, verification, and session status. Active means unblocked, including unverified accounts; signed-in counts reflect unexpired sessions. Metrics remain platform-wide when filtering the paginated list.

Player profiles are read-only. The detail panel includes current and historical sessions plus retained gameplay and access activities, with times in Asia/Manila. Activities include bets/results/payouts, sign-ins/session endings, and staff block/unblock/session-revocation actions. Missing historical records cannot be recovered.

**Roles → Players** provides `players.view`, `players.set_status`, and `players.end_sessions`. Viewing includes profiles, metrics, sessions, and activities; blocking and ending sessions also require viewing. These permissions apply to all players, independently of assigned rooms. Super Admin has access automatically. Existing roles require explicit grants; fresh default Admin roles include these permissions and Operator roles do not.

Blocking immediately signs the player out and prevents sign-in. Balances are preserved and existing bets settle normally. Unblocking allows a fresh sign-in without restoring old sessions. Ending a session alone allows the player to sign in again. Both controls require confirmation and record a staff audit entry. Player creation, profile editing, balance changes, and deletion are unavailable.

## Run locally with Docker on macOS

Install and start Docker Desktop with Linux containers. The app image builds natively on Apple Silicon and Intel Macs; Node and npm are only needed inside Docker.

If upgrading an existing SQLite setup, complete the [SQLite import](#import-an-existing-sqlite-database-into-postgresql) before starting the app below.

From the repository root:

```sh
docker compose config --quiet
docker compose up --build -d --wait
docker compose logs -f app
```

Open **http://localhost:3500** or **http://localhost:3500/admin**. The development accounts listed above work on a fresh volume. This runs the built app in local demo mode, with HTTP session cookies and OTP codes in the app logs when SMTP is absent. It is intended for local use. The app port binds only to the Mac's loopback interface.

An optional root `.env` can set `DOCKER_PORT`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `MAIL_FROM`, and `POSTGRES_PASSWORD`; Compose passes these explicitly. `DOCKER_PORT` changes the Mac port only (default 3500); local npm commands still use `PORT` (default 3000). Admin credentials seed a new database and do not replace an existing account. The container always uses its own `/app/.data` directory, independent of a host `DATA_DIR` setting, and local demo mode even if the root `.env` sets `NODE_ENV=production`.

Compose runs PostgreSQL 18 and stores its data in `kara-local_postgres_data`. It supplies the app’s `DATABASE_URL` and waits for the database health check. PostgreSQL is also reachable from your computer at `127.0.0.1:5432`, with database `kara_krus`, user `kara`, and the password from `POSTGRES_PASSWORD` (default `kara-local-password`). Connect with `psql -h 127.0.0.1 -p 5432 -U kara -d kara_krus -W` or use those settings in your database client. The old `kara-local_app_data` SQLite volume is retained for backup/import, but new writes go to PostgreSQL. Both volumes survive rebuilds, container recreation, and `docker compose down`. Existing SQLite files are not imported automatically: follow the migration instructions **before first app startup** to retain them. Avoid `docker compose down --volumes` unless you intend to delete the local databases.

Set `POSTGRES_PASSWORD` before initializing a new volume; changing it later does not change an existing PostgreSQL role password. Use URL-safe characters because Compose embeds it in the connection URL. Direct npm commands can use a separate `DATABASE_URL`; Compose always targets its own database service.

After source changes, rebuild; source files are not mounted for hot reload:

```sh
docker compose up --build -d --wait
docker compose ps
docker compose down
```

### Optional local OBS streaming

Follow the [Local Mac test instructions](docs/streaming-setup.md#local-mac-test) to configure `infra/streaming/.env`: use `STREAM_HOST=localhost`, `APP_ORIGIN=http://localhost:3500` (adjust for your app port), the Mac's reachable LAN IPv4 for `PUBLIC_IP`, a private `WHIP_PUBLISH_TOKEN`, `HTTP_PORT=18080`, and `HTTPS_PORT=18443`.

From the repository root, include the optional streaming file on every combined-stack command:

```sh
docker compose -f compose.yaml -f compose.streaming.yaml config --quiet
docker compose -f compose.yaml -f compose.streaming.yaml up --build -d --wait
docker compose -f compose.yaml -f compose.streaming.yaml logs -f
docker compose -f compose.yaml -f compose.streaming.yaml cp proxy:/data/caddy/pki/authorities/local/root.crt /tmp/kara-streaming-root.crt
docker compose -f compose.yaml -f compose.streaming.yaml down
```

The include reuses the existing streaming stack and its own environment file; app-only startup does not require streaming settings. Root environment values and exported shell variables take precedence over included environment defaults, so keep streaming settings in `infra/streaming/.env` and avoid conflicting exported values. Use `config --quiet` to validate without printing the publishing token.

Import the public root certificate into macOS Keychain Access and explicitly trust it, then restart OBS and your browser. Publishing/playback URLs and room settings are listed in the streaming guide. WebRTC needs the configured media ports reachable. This combined stack uses `kara-local` volumes, separate from a stack previously started directly in `infra/streaming`; stop that stack first if its ports are occupied. Stopping the combined stack preserves its app, media, and certificate volumes.

## Project layout

```text
app/
  app.vue                 # UApp, layouts, and page outlet
  app.config.ts           # Shared Nuxt UI component defaults
  assets/css/main.css     # Brand tokens, artwork, and responsive layouts
  components/
    branding/             # Logo, coins, and hero artwork
    auth/                 # Registration/login form and password input
    rooms/                # Lobby, room cards, and status
    game/                 # Betting, countdown, host stream, and rules
    admin/                # Dashboard, room editor, and host controls
  composables/            # Typed API, portal accounts, rooms, and live refresh
  layouts/                # Player, authentication, and admin layouts
  middleware/             # Admin route protection
  pages/                  # File-based player and admin routes
  plugins/                # Browser-only SSE and legacy bookmark support
  utils/                  # Coin formatting, errors, and legacy URL mapping
server/
  api/                    # Method-specific Nitro API handlers
  middleware/             # Session resolution and response headers
  plugins/                # Countdown/cleanup lifecycle and graceful shutdown
  database/               # PostgreSQL/SQLite adapters, schema migrations, import
  utils/                  # Database access, sessions, OTP/email, game rules, events
  types/                  # Private database records and request context
shared/types/             # Public API and game types
tests/                   # API integration and browser regression suites
```

Pages use `<script setup lang="ts">`. SSR is enabled; browser-only video, animations, and live subscriptions start after mounting. Portal account state is isolated per Nuxt request and per portal. The admin sidebar becomes a drawer on mobile.

Player routes: `/`, `/login`, `/register`, `/lobby`, `/rooms/:id`, `/invitations`.
Admin routes: `/admin`, `/admin/login`, `/admin/rooms`, `/admin/rooms/:id`, `/admin/staff`, `/admin/roles`, `/admin/settings`.
Old `/#/…` and `/admin.html#/…` bookmarks redirect in the browser to their corresponding clean routes.

## Configuration and persistent data

Copy `.env.example` to `.env` to customize the port, initial administrator, SMTP, and database directory. Nuxt loads `.env` in development; `npm start` explicitly loads it for the built server.

- `PORT`: listening port, default 3000.
- `DOCKER_PORT`: Docker host port, default 3500; the container listens on 3000.
- `DATABASE_URL`: PostgreSQL connection URL; when present, all application records use PostgreSQL. Connection/schema errors stop startup and never fall back to SQLite.
- `DATA_DIR`: SQLite directory, default `.data`; used only when `DATABASE_URL` is absent in development/tests.
- `ADMIN_USERNAME`: identifies the existing admin to promote to the protected Super Admin during the RBAC upgrade.
- `ADMIN_EMAIL`, `ADMIN_PASSWORD`: initial Super Admin credentials for fresh installations. Existing accounts keep their stored email and password; password changes are made in Settings.
- `GMAIL_USER`, `GMAIL_APP_PASSWORD`: Gmail address and Google App Password for verification email delivery through Nodemailer. Both must be set together; partial configuration stops startup.
- `MAIL_FROM`: optional sender, default `Kara Krus <GMAIL_USER>`. Use the authenticated account or a configured Gmail alias; Gmail may rewrite other sender addresses.
- `NODE_ENV=production`: requires `DATABASE_URL`, Gmail credentials and an initial administrator password of at least 16 characters; development player seeding is disabled and cookies require HTTPS.

To enable Gmail SMTP, turn on Google 2-Step Verification and [create an App Password](https://support.google.com/accounts/answer/185833). Set `GMAIL_USER` to the sending account and `GMAIL_APP_PASSWORD` to that App Password, not your normal Google password. Spaces in Google's displayed App Password are removed automatically. Nodemailer uses Gmail's SMTP preset (`smtp.gmail.com`, port 465, TLS) and reuses the transporter. See [Nodemailer's Gmail guide](https://nodemailer.com/guides/using-gmail) for sending limits and account restrictions. Existing deployments using `SMTP_URL` must replace it with these Gmail variables; `SMTP_URL` is no longer supported.

Without `DATABASE_URL`, the existing `.data/game.sqlite` database is reused directly. Startup applies additive, idempotent schema upgrades for VIP visibility, invitations, chat messages, and room mutes without resetting accounts, balances, rooms, or sessions. Existing rooms remain public. Back up the directory before replacing a deployed instance. Keep it private and persistent across deployments.

With both Gmail credentials absent in development, OTP codes appear only in the server terminal. They expire after ten minutes, permit five attempts, and cannot be reused. Resend requests are throttled. Production startup fails if the PostgreSQL URL, required email configuration, or administrator credentials are absent.

### Which data belongs in each database?

Each app instance uses **one backend**, so related records and coin transactions stay together. SQLite is the standalone development/test equivalent of PostgreSQL, not a second production datastore or fallback.

| Data/models                                                         | Deployed app / Compose | Standalone local app / tests |
| ------------------------------------------------------------------- | ---------------------- | ---------------------------- |
| Users, password hashes, coin balances                               | PostgreSQL             | SQLite                       |
| Sessions, OTP hashes, expiry and attempt counts                     | PostgreSQL             | SQLite                       |
| Room names/descriptions, countdown duration, bet limits, visibility | PostgreSQL             | SQLite                       |
| Coin/staff stream providers, video IDs and playback URLs            | PostgreSQL             | SQLite                       |
| Room status, active round, closing time and pools                   | PostgreSQL             | SQLite                       |
| Bets, payouts, completed rounds, fees                               | PostgreSQL             | SQLite                       |
| Announcements/settings, admin audit history                         | PostgreSQL             | SQLite                       |
| VIP invitations, retained chat, reactions, room mutes               | PostgreSQL             | SQLite                       |
| SSE connections, login/chat rate-limit counters                     | Process memory         | Process memory               |

`RoomSettings` is the shared settings model; settings and runtime fields remain in the `rooms` table. Credentials for publishing/SMTP/database connections remain in private environment configuration. Video recordings and streaming media remain in the streaming stack’s storage.

### Import an existing SQLite database into PostgreSQL

Stop the app that writes SQLite and back up its **entire data directory**, including any WAL files, before importing. Keep it stopped until verification and cutover finish. The importer reads a consistent, read-only snapshot, preserves IDs, password/session/OTP hashes, balances, settings and history, handles legacy room columns, validates foreign keys and numeric values, checks counts and exact financial totals, and restores generated-ID sequences. Any import error rolls back all copied records. Unsupported source tables/columns are rejected rather than discarded.

The destination must have **empty application tables**. Run the importer before starting the app, since startup seeds accounts and rooms. Schema migrations alone are allowed. Import is explicit and is never performed automatically on startup.

For a separately reachable PostgreSQL server (Node.js 24+ and `npm ci` required):

```sh
# Put the destination connection string in the root .env as DATABASE_URL.
npm run db:import:sqlite -- /absolute/path/to/game.sqlite
# Start only after a successful import.
npm run build
npm start
```

For SQLite already in the existing Compose `app_data` volume:

```sh
docker compose stop app
# Back up app_data before continuing.
docker compose up -d --wait db
docker compose build app
docker compose run --rm --no-deps --entrypoint node app .output/scripts/import-sqlite.mjs /app/.data/game.sqlite
docker compose up -d --wait app
```

To import a host file instead, add `-v "$PWD/.data:/import"` to the `compose run` options and use `/import/game.sqlite` as the source. The image includes a standalone importer; no npm installation is required inside the runtime container. A previously started app may already have seeded PostgreSQL; use a fresh destination instead of deleting or merging existing records.

After import, verify the reported counts, sign in with an existing account, check balances/history, room and streaming settings, then restart the app and verify again. Preserve the SQLite backup. Rollback before accepting new PostgreSQL writes means stopping the app and restarting the old SQLite-backed version with its original data; writes made after cutover are not copied back automatically. Back up PostgreSQL separately with `pg_dump` (for Compose, `docker compose exec -T db pg_dump -U kara kara_krus > kara-backup.sql`).

## Game and video behavior

- A host opens betting for 5–300 seconds. Each room requires **2 players** by default; configure **Minimum players before tossing** from 1–1,000 in room settings. Counted players are distinct accounts either currently present in the room or with bets in the current round. Present players without coins count. A current-round bettor keeps counting after leaving, logout, session expiry, blocking, or VIP access removal; their accepted bet remains in the round. Multiple tabs and bets count the player only once. Bets from earlier rounds never count. Guests and admins do not count.
- If the countdown ends below this combined player minimum, the room waits and keeps accepting bets. When enough players join, the full betting countdown restarts in the same round with existing bets and pools preserved. The count is checked again before tossing. Started tosses finish normally even if players leave. Staff may change only the player minimum while waiting, including during auto toss.
- Players see the joined count and how many more are needed on desktop, mobile, and fullscreen. Presence refreshes every ten seconds; a crashed/disconnected tab expires within thirty seconds. Multiple tabs count once. Presence resets after server restart and is excluded from SQLite imports.
- Players can bet on either side multiple times. Balances, bets, and settlement use database transactions and integer hundredths of a coin.
- The host confirms the actual coin toss after betting closes. The winning side shares 95% of the total pool proportionally; the 5% fee is rounded up once, and remaining hundredths are allocated using largest remainders with bet ID as the tie-breaker.
- Losing bets return zero, including when nobody bets on the winning side. Duplicate settlement is rejected.
- Breaks occur between rounds. A final round announces the last flip. Live rooms end permanently; virtual rooms wait for staff to start betting or auto toss again.
- Live invalidations use `/api/events` with polling fallback. Countdown closure, session cleanup, and heartbeats are owned by a Nitro lifecycle plugin and stop during graceful shutdown.

Open **Edit settings → Streaming** in a room to access its **Coin-toss streaming** panel with **Off · Standby** or **SRS · Live only** and one HTTPS WHEP playback URL. OBS publishes through authenticated WHIP; viewers receive live WebRTC with no pause, rewind, seeking, or delayed fallback. The main feed starts muted with a mute/unmute button. A separate **Staff streaming** panel adds an optional narrow, always-muted live feed beside the coin video, including on phones. Both offer Play for blocked autoplay and Retry after errors. Turning a feed Off retains its URL. Saved YouTube and legacy-video sources switch to standby on upgrade. Publishing and video delivery run separately from Nuxt using SRS and Caddy; the optional `legacy-rtmp` Compose profile preserves RTMP live encoding. See the [setup guide](docs/streaming-setup.md) for configuration and upgrades without deleting stored volumes.

See [streaming implementation and API](docs/streaming-implementation.md) and [self-hosting SRS with Docker](docs/streaming-setup.md) for admin instructions, playback behavior, deployment, costs, and limitations.

## VIP rooms and room chat

Choose **Public** or **VIP · Invitation required** when creating or editing a room. Settings can change only between rounds, except that staff can change the player minimum while a round waits for players. VIP rooms use the same betting limits, countdown, video, and payout rules as public rooms. All admins can access every room.

From a VIP room’s admin screen, search verified players by name or email and invite them. Players receive a pending badge in the header and accept or decline at `/invitations`; pending invitations do not grant access and do not expire. Admins can revoke invitations or resend declined/revoked invitations. Other players see only locked room cards with the name and description, and restricted pools/participants are excluded from lobby totals.

Revoking access blocks new bets immediately. A player with an unsettled bet can keep watching and chatting until that round settles, then sees their own settlement summary with a return-to-lobby action. Payouts still complete normally. Without an unsettled bet, access ends immediately. Switching a room to public allows everyone to view it; existing invitation states remain available if it later becomes VIP again.

Room chat uses a scrollable chatbox with message bubbles, name-initial avatars, and an anchored composer. Press Enter to send or Shift + Enter for a new line. Signed-in players can read and send text in rooms they can access. Chat retains the latest 100 messages per room across rounds and restarts, with plain text limited to 500 characters and five sends per ten seconds per account per room. Admins can send messages, delete them for everyone, and mute/unmute players in each room. Players and admins can choose one reaction per message (👍 ❤️ 😂 🎉 🔥 😮); choosing another replaces it, and clicking a selected reaction removes it. Counts update live and persist across restarts. Reactions are limited to 30 changes per ten seconds per account per room, and are removed with deleted or expired messages. Mutes persist until removed, block sending and reacting, and do not affect reading or betting. The admin mute list remains available after messages disappear.

Room-scoped SSE events contain invalidations only; message reads recheck sessions and room access. Reconnection reloads persisted history, with a ten-second polling fallback. Video access is enforced when returning room details; protecting an external stream URL after disclosure requires support from its hosting provider.

## Validation

Portal background music uses `public/audio/background-music.mp3` for the selected Denis-Pavlov-Music track. Music loops after the first player interaction, pauses in rooms and admin pages, and resumes across player pages. Its mute and 0–100% volume controls are separate from sound effects and saved locally; the default slider setting is 50%. Playback is capped at half volume: slider 100% produces 50% output, and slider 50% produces 25% output. On mobile, the music controls are inside the navigation menu. `npm run test:music` checks this behavior with the bundled MP3, or an explicitly reported WAV fixture while the MP3 is missing.

Set `NUXT_PUBLIC_BACKGROUND_AUDIO_ENABLED` in `.env` to control music and sound effects when the tab is hidden: `true` (default) allows background playback; `false` pauses music, stops active effects, and blocks new effects until the tab is visible again. Music resumes from its paused position, respecting mute and volume settings. Restart the app after changing it (recreate the app container for Docker Compose); no rebuild is needed for the production server. Browsers and mobile operating systems may still suspend background playback. Run `npm run test:audio:visibility` to check both settings.

```sh
npm run typecheck
npm test
npm run test:browser
npm run format:check
```

`npm test` builds Nuxt and runs API and database regressions against disposable Nitro instances and SQLite databases. PostgreSQL tests run when `TEST_DATABASE_URL` is set; otherwise they are explicitly skipped. SQLite API tests ignore an inherited `DATABASE_URL`. The suite covers authentication/OTP, access control, atomic debits, exact payouts, duplicate settlement, timer expiry, final rounds, losses without refunds, coin grants, starting coins, announcements, origin rejection, request-size limits, SSE, SSR, production startup guards, and database/session reuse after restart. VIP/chat regressions also cover invitation ownership, locked response fields, grace access, settlement/losses, room isolation, moderation, rate limits, message retention, SSE reconnection, expired sessions, and upgrading an older database. Development OTP output is captured by the test process; no test-only API endpoints are exposed.

Run PostgreSQL API, concurrency, restart, and current/legacy import regressions with a **disposable PostgreSQL server**:

```sh
# Set TEST_DATABASE_URL to a test server in the environment, then:
npm run build
npm run test:database
```

The test role must be able to create/drop databases; each test creates an isolated database and removes it afterward. Do not use a production server. Tests cover exact balances under simultaneous debits, duplicate settlement rejection, transaction rollback/isolation, persistent room/stream settings, sessions, VIP/chat/moderation, importer rollback, and continued generated IDs.

The browser suite runs against a disposable built server by default, so run `npm run build` first if needed. It covers both portals in one browser, registration/OTP, room creation/editing, a full round, mobile navigation, legacy bookmarks, and hydration errors. A second browser suite covers accepted VIP invitations, two-player chat, moderation, failed-send drafts, deferred access removal, mobile layouts, and polling fallback using its own disposable instance. Set `SMOKE_URL` to use an already running demo instance; this creates test activity there. Set `CHROMIUM_PATH` if Chromium is installed outside Playwright's default location. Screenshots are written to `/tmp/kara-*.png`.

`npm run test:audio` checks audio behavior headlessly. Run `npm run test:audio:background` separately on a desktop with a display to verify real tab switching, background countdown/toss timing, result deduplication, mute, and logout. This check opens a Chromium window and uses actual browser visibility instead of a test getter.

```sh
npx playwright install chromium
```

## Build and deploy

```sh
npm run build
npm start
```

Deploy `.output` to a **single persistent Node.js instance** with Node.js 24+, a PostgreSQL `DATABASE_URL`, database backups, and an HTTPS reverse proxy that forwards the original host and allows SSE streaming without buffering. Server credentials remain private; the `NUXT_PUBLIC_BACKGROUND_AUDIO_ENABLED` playback setting is exposed to the browser. Preserve `PORT` and the existing environment variable names when upgrading.

### Player notifications and browser push

Signed-in players have a header bell and `/notifications` inbox with unread counts, saved history, and read actions. Invitations, newly created public rooms, final rounds, personal bet results, VIP access changes, staff coin grants, and room session endings are saved transactionally. Final-round recipients are authorized current viewers and players with unsettled bets; room-ended alerts reuse that audience. VIP invitations serve as private room announcements. Every personal result aggregates the player's bets in a round and stays readable after leaving or losing VIP access. Ordinary rounds and countdowns do not generate alerts; upgrades do not backfill old activity.

Browser push is optional. Install dependencies, run `npx web-push generate-vapid-keys` once, then configure `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` (a real contact `mailto:` or HTTPS URL) on the server. Keep keys stable and the private key secret. The app remains usable without these settings; device-alert controls explain when push is unavailable. The only new public configuration is the VAPID public key. No email alerts are sent.

Use HTTPS in deployment (localhost is permitted for development). Players enable device alerts from their notifications page through a browser permission prompt. On iPhone/iPad, add the site to the Home Screen, launch it there, then enable alerts. Unsupported browsers and denied permission still retain the inbox. The push service worker never caches pages or API data. Device payloads and lock-screen alerts contain only generic text; room names, results, and coin amounts are shown after signing in. Clicking an alert opens the inbox.

Subscriptions are scoped to the current player session and removed automatically on logout, replacement, password change, revocation, deactivation, or expiry. Closing the app preserves push while the session remains valid. Only events created after subscription are queued. A separate worker sends up to ten queued alerts per batch without blocking game maintenance, retries transient failures up to five attempts with backoff, and removes expired endpoints. Queues survive restarts; a crash after provider acceptance can redeliver the same alert, whose stable notification tag replaces the prior device alert. Provider delivery and device settings can delay alerts; saved inbox history is authoritative. Verify real closed-app delivery on the deployed HTTPS origin with VAPID configured.

PostgreSQL does not make the app multi-instance ready: SSE connections and rate limits remain process-local. Multiple-instance deployments still require distributed events/rate limiting and coordinated timers. External SMTP delivery and real broadcast sources must be validated in the deployment environment. The Xendit integration does not make this demo a licensed real-money platform: live collections require the approvals and operational controls in the [credit purchase guide](docs/credit-purchases.md).

## Optional three-coin detection

The optional detector starts after betting closes. Use Gemini's free tier for initial trials with staff-confirmed suggestions and one cropped image per toss, or YOLOX/OpenCV with a model trained on your actual coins. YOLOX also supports automatic settlement with a five-second review. Select the backend in the detector environment. See [Gemini setup and operation](docs/coin-detection.md#gemini-free-tier-setup) and [actual-coin training](docs/coin-training.md). The root `compose.vision.yaml` overlay integrates the detector with the app; CPU-only builds support macOS and Ubuntu.

### Virtual toss rooms

Choose **Virtual toss** when creating a room. The type is permanent; existing rooms remain **Live toss**. Virtual rooms use no table/operator feeds or detector. Staff starts a betting window, and the server generates three independent fair coin faces when betting closes. A 4.5-second 3D animation drops metallic coins from above onto felt, with independent impacts and smaller successive bounces. About half of rounds include one coin rolling briefly on its rim, occasionally two, before wobbling flat. Drop and rolling profiles repeat for the same room and round; the final bounce lands on the server-locked face. The renderer loads on demand, caps mobile resolution, and pauses rendering when hidden or idle. Devices without WebGL 2, or with a lost graphics context, use the lightweight angled tabletop animation instead. Locked coin faces become available only after betting closes, so the animation lands correctly the first time. Stopped coins stay unchanged when settlement arrives; there is no second reveal flip. Face labels and the majority result appear when the toss finishes, with the win confirmation following settlement. All three faces are saved in round history. There are no invalid tosses or staff-selected outcomes.

**Start auto toss** opens betting immediately (or continues after the current round). Each result is displayed for **30 seconds** by default before the next betting countdown. Configure **Auto toss pause** from **5–300 seconds** in room settings while automation is stopped and no round is active. **Final round** finishes the auto run. During betting or tossing, it marks that same round as final; during the result pause, it marks the completed round as final and cancels the next scheduled round. The round settles normally, then no further round starts until staff chooses **Start auto toss** or **Start betting** again. There is no Stop auto toss action, and breaks cannot interrupt an auto run. Starting requires Start betting permission; marking final requires Start final round permission, along with room assignment.

Scheduling and outcomes are persisted and recover after server restarts without rerolling coins or catching up missed rounds. The server must remain running for automation. Normal maintenance ticks may add roughly one second to transition times.

### Personal round effects

Players in live and virtual rooms see a three-second result effect after confirmed settlement. Wins show a shower of spinning gold coins and a coin emblem; losses retain a subdued ripple, and historical refunds use a neutral notice. Any bet on the winning side triggers a win, even when bets on both sides produce a net loss; total stakes and returned coins are shown separately. Non-bettors see no personal effect. Results aggregate every bet in the round, independently of the 50-row history display.

New bet-result notifications also show the full-screen effect elsewhere in the player app, with the source room and round. Room updates and notifications share one queue, deduplicated by player, room, and round. Simultaneous results play sequentially; hidden tabs wait until visible. Effects dismiss after three seconds, with Escape, or through the close button, without marking notifications as read. Logout and account changes clear the queue. Initial inbox loading, saved history, pagination, and read actions do not replay effects. Other incoming alerts use small envelope, room, clock, completion, shield, or coin animations inside their toasts. Reduced motion keeps static symbols and readable cards, and both result overlays and toasts follow native fullscreen. No sound or balance changes are driven by these animations.
