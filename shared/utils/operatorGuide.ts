import { can, staffPageAllowed, type Permission } from "./permissions.ts";

type GuideUser = Parameters<typeof staffPageAllowed>[1];
interface GuideAccess {
  path?: string;
  permissions?: Permission[];
  superAdmin?: boolean;
}
export interface GuideSection extends GuideAccess {
  title: string;
  steps: string[];
  note?: string;
  link?: { label: string; to: string };
}
export interface GuideTopic extends GuideAccess {
  id: string;
  title: string;
  description: string;
  sections: GuideSection[];
}

const topics: GuideTopic[] = [
  {
    id: "getting-started",
    title: "Getting started",
    description: "Set up your account and find your way around the console.",
    sections: [
      {
        title: "Your first sign-in",
        steps: [
          "Ask your administrator for an individual staff account, your assigned role, and the rooms you will operate. Staff accounts are created by an administrator; player registration does not create a staff account.",
          "Sign in at /admin/login with your staff email address and password. Staff accounts are immediately usable and do not require a player email verification code.",
          "Open Settings → Account security to change your initial password. Use Generate strong password or choose a unique password with 10–200 characters, uppercase and lowercase letters, a number, and a symbol. Do not include your first or last name.",
        ],
        link: { label: "Open Settings", to: "/admin/settings" },
      },
      {
        title: "Find your workspace",
        steps: [
          "Use the sidebar to switch screens. On a phone, use Toggle admin navigation; on a desktop, the sidebar can be collapsed to icons.",
          "Your role controls which menus and actions appear. Room access also requires an assignment. If a menu or room is missing, ask your administrator to check both your permissions and room assignments.",
          "Use Help in the header for instructions about the current screen, or search Operator Guide for a task. Guidance reflects your current access.",
          "Open player portal opens a separate tab. Staff and player sign-ins are separate, so viewing the player portal may require a player account.",
        ],
        note: "Balances use coins. Authorized admins can give coins to players; deposits and withdrawals are not available.",
      },
    ],
  },
  {
    id: "overview",
    title: "Overview",
    description: "Understand activity across the tables you can access.",
    path: "/admin",
    sections: [
      {
        title: "Read the dashboard",
        permissions: ["dashboard.view"],
        steps: [
          "Review player counts, rooms taking bets, completed rounds, and platform fees. Super Admin sees platform totals; other staff see activity scoped to assigned rooms.",
        ],
        link: { label: "Open Overview", to: "/admin" },
      },
      {
        title: "Open a table",
        permissions: ["rooms.view"],
        steps: [
          "Choose a room name under Your tables to open its live controls and round history.",
        ],
        link: { label: "Open Rooms", to: "/admin/rooms" },
      },
      {
        title: "Review recent host activity",
        permissions: ["audit.view"],
        steps: [
          "Host activity shows the latest ten records. Open Audit Trail to filter and inspect the full history available to your account.",
        ],
        link: { label: "Open Audit Trail", to: "/admin/audit" },
      },
    ],
  },
  {
    id: "account-security",
    title: "Account security and sessions",
    description:
      "Change your password, recover access, and review your devices.",
    path: "/admin/settings",
    sections: [
      {
        title: "Change your own password",
        steps: [
          "In Settings → Account security, enter your current password and a new strong password, then choose Update password.",
          "Generate strong password can suggest a password. Save it securely before submitting. Password changes invalidate other credentials; the current browser receives a refreshed session.",
        ],
        link: { label: "Open Settings", to: "/admin/settings" },
      },
      {
        title: "Recover a sign-in blocked by another session",
        steps: [
          "Each account has one active session, valid for seven days. Sign in with your credentials to see the existing device and last activity.",
          "Choose End previous session and sign in to replace it, or cancel to keep the existing session active. Do not share staff accounts.",
          "If you forgot your password, ask an administrator with password-reset access. A password reset or account deactivation signs out the existing session.",
        ],
      },
      {
        title: "Review your session",
        steps: [
          "In Settings → Active session, review the device, approximate location, sign-in time, last activity, and expiry. Local network and Unknown locations are normal for local connections or unavailable lookups.",
          "Choose End session and confirm only when you intend to sign that device out. Ending your current session returns you to sign-in.",
          "Read Session history beneath it to see previous sign-ins and why sessions ended. Times are displayed in Asia/Manila.",
        ],
      },
    ],
  },
  {
    id: "staff",
    title: "Staff accounts",
    description: "Review staff access and manage individual operator accounts.",
    path: "/admin/staff",
    sections: [
      {
        title: "Find an account",
        steps: [
          "Open Staff and use Search staff to find a name or email. Check the role, active status, and assigned-room count.",
        ],
        note: "Super Admin is protected. Management actions cannot change its profile, role, status, assignments, or password. It changes its own password in Settings.",
        link: { label: "Open Staff", to: "/admin/staff" },
      },
      {
        title: "Create a staff account",
        permissions: ["staff.create"],
        steps: [
          "Choose Create staff account. Enter first name, last name, a unique email, a strong password, and a role. Generate strong password is available.",
          "Select the rooms this person will operate before choosing Create account. Without room assignments they cannot access rooms. Share the credentials securely and ask them to change their password in Settings.",
        ],
      },
      {
        title: "Edit account details",
        permissions: ["staff.update"],
        steps: [
          "Use Edit on an eligible account to update its name or email, then Save changes. Email addresses must be unique across player and staff accounts.",
        ],
      },
      {
        title: "Assign a role",
        permissions: ["staff.assign_role"],
        steps: [
          "Use Change role on an eligible account, choose the role, and Save changes. You cannot change your own role or delegate permissions you do not hold.",
        ],
      },
      {
        title: "Assign rooms",
        permissions: ["staff.assign_rooms"],
        steps: [
          "Use Assign rooms, select the rooms, and Save changes. You may delegate only rooms you can access; assignments outside your scope are preserved. Changes apply to subsequent requests and refresh open consoles.",
        ],
      },
      {
        title: "Reset a staff password",
        permissions: ["staff.reset_password"],
        steps: [
          "Use Reset password on an eligible account. Enter or generate a strong password and Save changes. This signs out the account's current session; share the replacement securely.",
        ],
      },
      {
        title: "Deactivate or reactivate staff",
        permissions: ["staff.set_status"],
        steps: [
          "Use Deactivate and confirm to prevent sign-in and end the current session. Use Reactivate when access should resume. Accounts are deactivated rather than deleted.",
        ],
      },
      {
        title: "Review another staff member's sessions",
        superAdmin: true,
        steps: [
          "Choose Sessions on a staff account to review its active session and history. End session and confirm to revoke that device's access.",
        ],
      },
    ],
  },
  {
    id: "roles",
    title: "Roles and permissions",
    description: "Understand and maintain the permissions assigned to staff.",
    path: "/admin/roles",
    sections: [
      {
        title: "Review roles",
        steps: [
          "Open Roles to inspect each role's permissions. Room tasks also require View assigned rooms and a room assignment. Super Admin always has all permissions and all rooms.",
        ],
        link: { label: "Open Roles", to: "/admin/roles" },
      },
      {
        title: "Create a role",
        permissions: ["roles.create"],
        steps: [
          "Choose Create role, give it a unique name, select the required permissions, and Save role. You can grant only permissions you hold. Include the viewing permissions needed to reach the relevant screens.",
        ],
      },
      {
        title: "Edit a role",
        permissions: ["roles.update"],
        steps: [
          "Choose Edit role on an eligible role, adjust its permissions, and Save role. Changes affect every staff account assigned to it and apply to subsequent requests. You cannot edit your own role or the protected Super Admin role.",
        ],
      },
      {
        title: "Delete an unused role",
        permissions: ["roles.delete"],
        steps: [
          "Use Delete role on an unused role. Assigned roles cannot be deleted; ask someone with role-assignment access to move the accounts first.",
        ],
      },
    ],
  },
  {
    id: "rooms",
    title: "Rooms and table settings",
    description:
      "Find assigned tables and configure room details between rounds.",
    path: "/admin/rooms",
    sections: [
      {
        title: "Find an assigned room",
        steps: [
          "Open Rooms and select a table name to see live video, pools, room status, and recent round history. Only assigned rooms are available unless you are Super Admin.",
        ],
        link: { label: "Open Rooms", to: "/admin/rooms" },
      },
      {
        title: "Create a room",
        permissions: ["rooms.create"],
        steps: [
          "Choose Create room. Set Room access to Public or VIP · Invitation required, enter the room name and description, betting limits, Minimum players before tossing (1–1,000; default 2), and a countdown of 5–300 seconds, choose Live toss or Virtual toss, then Create room. Room type cannot change afterward. Virtual rooms need no feeds or detector. Room creators are assigned automatically.",
        ],
      },
      {
        title: "Edit room details",
        permissions: ["rooms.update"],
        steps: [
          "Open a room → Edit settings → Room details. Update the name, access, limits, or countdown and choose Save room settings. While waiting for players, only the player minimum can change; meeting the updated minimum restarts the full countdown. Other room details are locked during betting, while a closed round awaits settlement, and while auto toss is enabled. For virtual rooms, set Auto toss pause to 5–300 seconds (default 30); mark the round as final and let it finish before editing.",
        ],
      },
    ],
  },
  {
    id: "rounds",
    title: "Running a round",
    description:
      "Follow betting, result confirmation, breaks, and the final round.",
    path: "/admin/rooms",
    sections: [
      {
        title: "Follow the room state",
        steps: [
          "Open a room and check Host controls. Rounds move from waiting to betting, optionally waiting for players, then closed and settled. The countdown closes betting only when the minimum number of distinct players are present or have bets in the current round; server time determines whether a bet is accepted.",
        ],
        link: { label: "Choose a room", to: "/admin/rooms" },
      },
      {
        title: "Start betting",
        permissions: ["rounds.start"],
        steps: [
          "Between rounds, choose Start betting. Check the countdown and pools. In live rooms, wait for betting to close before confirming a result. In virtual rooms, three fair coins animate for three seconds and the majority result settles automatically, with no invalid toss or manual confirmation. If the player minimum is not met at countdown expiry, betting stays open. Once enough join, the full countdown restarts in the same round and existing bets are preserved. Present players without coins count; guests and staff do not. Current-round bettors remain counted after leaving, losing their session, being blocked, or losing VIP access. Each player counts once, and bets from earlier rounds do not count. Leaving after a toss starts does not pause settlement.",
        ],
      },
      {
        title: "Start automatic coin tosses",
        permissions: ["rounds.start"],
        steps: [
          "In a Virtual toss room, choose Start auto toss. Betting opens immediately unless a round is already active. After each result, the configured pause runs before the next betting window. Auto toss continues even when browsers close; the server must stay running.",
        ],
      },
      {
        title: "Finish automatic coin tosses",
        permissions: ["rounds.final"],
        steps: [
          "Choose Final round and confirm to finish the auto run. During betting or tossing, this marks the current round as final and preserves its countdown and result. During the result pause, it cancels the scheduled next round. No next round opens until staff chooses Start auto toss or Start betting again. Auto runs cannot be stopped directly or interrupted with Take a break.",
        ],
      },
      {
        title: "Confirm the result and payouts",
        permissions: ["rounds.settle"],
        steps: [
          "In a live room, after betting closes, observe all three coins. Two or more matching faces decide the winner: José Rizal is Kara; Waling-waling/BSP is Krus.",
          "Choose KARA wins or KRUS wins, verify the round and result in the confirmation, then Confirm & continue. Review Round history after settlement.",
        ],
        note: "Settlement is permanent. Winning bets share 95% of the total pool; the platform fee is 5%. Losing bets return zero, including when nobody bets on the winning side.",
      },
      {
        title: "Pause between rounds",
        permissions: ["rounds.break"],
        steps: [
          "Choose Take a break between rounds. It is unavailable during betting or while a closed round needs settlement.",
        ],
      },
      {
        title: "Resume after a break",
        permissions: ["rounds.start"],
        steps: [
          "Choose Resume with a new round to open betting again after a break.",
        ],
      },
      {
        title: "Run the final round",
        permissions: ["rounds.final"],
        steps: [
          "In virtual rooms, Final round marks the active auto round as final, or cancels the next round during the result pause. After settlement, staff can restart using Start auto toss or Start betting. In live rooms, choose Final round between rounds to open the last betting window; the live room ends permanently after settlement.",
        ],
      },
    ],
  },
  {
    id: "streaming",
    title: "Video playback and streaming",
    description: "Watch live feeds and troubleshoot playback problems.",
    path: "/admin/rooms",
    sections: [
      {
        title: "Start or retry playback",
        steps: [
          "Open the room's coin video. If autoplay is blocked, choose Play. The main feed starts muted; use its sound control when needed. Video is live only, with no pause or rewind.",
          "If playback fails, read the message, check your connection, and choose Retry. A missing stream may mean the host has not begun broadcasting. A streaming-service error may need time or a maintainer's help.",
          "For playback access denied or a connection/cross-origin error, ask the host or infrastructure maintainer to check the playback URL and media service. Retry reconnects playback; it does not restart the broadcast server.",
        ],
        link: { label: "Choose a room", to: "/admin/rooms" },
      },
      {
        title: "Watch the staff feed",
        permissions: ["staff_streams.view"],
        steps: [
          "When configured, the separate staff feed appears beside the coin video. It is always muted and has its own Play and Retry controls.",
        ],
      },
      {
        title: "Configure the coin feed",
        permissions: ["streams.update"],
        steps: [
          "Open Edit settings → Streaming → Coin-toss streaming. Choose SRS · Live only, enter the HTTPS SRS WebRTC playback URL, and Save streaming settings. Off · Standby keeps the URL. Streaming settings can change during a round.",
        ],
        note: "Enter a WHEP playback URL, never a publishing key. Ask the infrastructure maintainer to configure OBS publishing and the media service; these are outside the console.",
      },
      {
        title: "Configure the staff feed",
        permissions: ["staff_streams.update"],
        steps: [
          "Open Edit settings → Streaming → Staff streaming. Select SRS · Live only, enter the Staff SRS WebRTC playback URL, and Save staff streaming settings. Off · Hidden hides the feed and retains its URL.",
        ],
        note: "The staff feed is also visible to players. The staff-feed viewing permission controls access in this console, not player visibility or previously obtained media URLs.",
      },
    ],
  },
  {
    id: "detection",
    title: "Coin detection",
    description:
      "Use the optional detector and handle results needing staff review.",
    path: "/admin/rooms",
    sections: [
      {
        title: "Configure detection between rounds",
        permissions: ["rooms.update"],
        steps: [
          "Open Edit settings → AI detection. Choose Off · Manual result or AI suggestion · Staff confirms, adjust the crop to keep all three coins inside the landing area, and Save detection settings. Settings are locked until the current round finishes.",
        ],
        note: "Detection requires a separately configured service. If the console says it is not configured, ask the infrastructure maintainer. Gemini supports staff-confirmed suggestions only.",
      },
      {
        title: "Enable automatic settlement",
        permissions: ["rooms.update", "rounds.settle"],
        steps: [
          "If the configured backend supports it, choose Automatic · Five-second review in AI detection and save between rounds. A valid result will settle automatically after the review countdown; unclear results remain closed for staff review.",
        ],
      },
      {
        title: "Review, stop, or retry detection",
        permissions: ["rounds.settle"],
        steps: [
          "After betting closes, wait for Waiting for toss before tossing all three coins. Review the captured image and each face before accepting the majority result.",
          "In staff-confirmation mode, choose Review and confirm result, check the winner, then Confirm and settle. In automatic mode, watch the five-second review countdown.",
          "Choose Stop detection if the observation is wrong. For a stopped or unavailable attempt, choose Retry for a new toss and wait for Waiting for toss again. You can instead confirm the observed majority manually with the room's result controls.",
        ],
        note: "Both detected and manual settlement are permanent. Never confirm an unclear toss; obtain a clear observation first.",
      },
    ],
  },
  {
    id: "vip-invitations",
    title: "VIP invitations",
    description:
      "Understand invitation status and control access to VIP tables.",
    path: "/admin/rooms",
    permissions: ["invitations.view"],
    sections: [
      {
        title: "Review invitations",
        steps: [
          "Open a VIP room and find VIP invitations. Pending invitations do not grant access: the player must accept at Invitations in the player portal. Invitations do not expire automatically.",
        ],
        link: { label: "Choose a VIP room", to: "/admin/rooms" },
      },
      {
        title: "Invite a verified player",
        permissions: ["players.search", "invitations.create"],
        steps: [
          "Use Search players by name or email, select the verified player, and choose Invite. Ask the player to accept the invitation in their portal.",
        ],
      },
      {
        title: "Resend an invitation",
        permissions: ["invitations.create"],
        steps: [
          "Choose Reinvite next to a declined or revoked invitation to return it to pending. The player must accept again.",
        ],
      },
      {
        title: "Revoke access",
        permissions: ["invitations.revoke"],
        steps: [
          "Choose Revoke next to the player. New bets are blocked immediately. A player with an unsettled bet can keep watching and chatting until settlement; payouts still complete. Otherwise access ends immediately.",
        ],
      },
    ],
  },
  {
    id: "chat",
    title: "Room chat and moderation",
    description:
      "Read room conversations and use the moderation tools available to you.",
    path: "/admin/rooms",
    permissions: ["chat.view"],
    sections: [
      {
        title: "Read room chat",
        steps: [
          "Open a room and scroll to Room chat. Each room retains its latest 100 messages across rounds and restarts. Messages and reactions update live, with a ten-second polling fallback.",
        ],
      },
      {
        title: "Send a message or reaction",
        permissions: ["chat.send"],
        steps: [
          "Write up to 500 characters. Enter sends; Shift + Enter adds a line. Sending is limited to five messages per ten seconds. Choose an emoji to react; choose it again to remove it or another to replace it. Reaction changes are limited to 30 per ten seconds.",
        ],
      },
      {
        title: "Delete a message",
        permissions: ["chat.delete"],
        steps: [
          "Use Delete on a message to remove it for everyone. Its reactions are removed too.",
        ],
      },
      {
        title: "Mute or unmute a player",
        permissions: ["chat.mute"],
        steps: [
          "Use Mute on a player's message to prevent sending and reacting in this room. Use Unmute on the message or mute list to restore access. Mutes persist until removed, even after messages disappear; they do not block reading or betting.",
        ],
      },
    ],
  },
  {
    id: "players",
    title: "Player management",
    description: "Inspect player profiles, activity, and account access.",
    path: "/admin/players",
    sections: [
      {
        title: "Find and inspect a player",
        steps: [
          "Open Players. Use Active players or Blocked players, search by name or email, and combine Verification and session-status filters before choosing Filter players. Reset filters clears them.",
          "Open View details for the player. Profile shows account information and permitted actions; Sessions shows devices and history; Activities shows retained gameplay and account events. Metrics remain platform-wide even when the list is filtered.",
        ],
        link: { label: "Open Players", to: "/admin/players" },
      },
      {
        title: "Block or unblock a player",
        permissions: ["players.set_status"],
        steps: [
          "Choose Block player and Confirm block to prevent sign-in and end the current session. Use Unblock player and Confirm unblock to allow sign-in again. Blocking does not erase the player's history or stop payouts for existing bets.",
        ],
      },
      {
        title: "Give coins to a player",
        permissions: ["players.give_coins"],
        steps: [
          "Choose Give coins on a player row or their profile. Enter a positive amount with at most two decimal places and choose Confirm give coins. The coins are added to the player's balance and recorded in their activities and the audit trail.",
        ],
      },
      {
        title: "End a player session",
        permissions: ["players.end_sessions"],
        steps: [
          "Open the player's details → Sessions. Choose End session for the device and Confirm end session. The player will need to sign in again; their retained history remains available.",
        ],
      },
    ],
  },
  {
    id: "payments",
    title: "Payment transactions",
    description: "Find player credit purchases and check their payment status.",
    path: "/admin/payments",
    permissions: ["payments.view"],
    sections: [
      {
        title: "Find and inspect a transaction",
        steps: [
          "Open Payments. Search by transaction reference, player name, or email. Combine status, credit bundle, test/live mode, and an inclusive creation-date range in Asia/Manila, then choose Apply filters.",
          "Use Previous and Next to browse ten transactions per page. Reset filters clears the search and filters. The URL preserves applied filters and the current page.",
          "Choose View details to inspect the player, amount breakdown, payment status, expiry, and credited time. Statuses refresh automatically. Details are read-only; this screen cannot change statuses, issue refunds, or open a player's checkout.",
        ],
        note: "Super Admin can always view Payments. Other staff require View payment transactions in their assigned role; this access applies to purchases across all players, independently of room assignments.",
        link: { label: "Open Payments", to: "/admin/payments" },
      },
    ],
  },
  {
    id: "audit",
    title: "Audit trail",
    description: "Trace administrative actions and their outcomes.",
    path: "/admin/audit",
    sections: [
      {
        title: "Find an administrative action",
        steps: [
          "Open Audit Trail. Combine text search, outcome, room, actor type, and an inclusive date range in Asia/Manila, then apply the filters. Browse the ten-record pages.",
          "Check who acted, the time, room, target, outcome, and safe failure reason. Older entries may have an unknown outcome. Room assignments restrict room history; global and authentication records are reserved for Super Admin.",
        ],
        link: { label: "Open Audit Trail", to: "/admin/audit" },
      },
      {
        title: "Export the filtered history",
        permissions: ["audit.export"],
        steps: [
          "Apply the filters, then choose Export CSV. The download includes all matching pages within your access, and the export itself is audited.",
        ],
      },
    ],
  },
  {
    id: "session-history",
    title: "Platform session history",
    description: "Review staff and player sign-ins across the platform.",
    path: "/admin/sessions",
    superAdmin: true,
    sections: [
      {
        title: "Search across accounts",
        steps: [
          "Open Sessions. Filter by account type, text, a specific account, and signed-in calendar date in Asia/Manila. Selecting an account also sets its account type.",
          "Use Show active sessions to show only current devices. Review the sign-in, last activity, expiry, end time, and end reason, and browse the remaining pages with the same filters.",
        ],
        note: "History begins with retained sessions and subsequent sign-ins. Previously deleted sessions cannot be recovered. To end a device's session, use Staff → Sessions or Players → View details → Sessions.",
        link: { label: "Open Sessions", to: "/admin/sessions" },
      },
    ],
  },
  {
    id: "announcements",
    title: "Club announcements",
    description: "Review the message displayed across the player portal.",
    path: "/admin/settings",
    permissions: ["settings.view"],
    sections: [
      {
        title: "Review portal settings",
        steps: [
          "Open Settings to review Club announcement and Game configuration. Email delivery reports whether SMTP is configured; server credentials are maintained outside the console.",
        ],
        link: { label: "Open Settings", to: "/admin/settings" },
      },
      {
        title: "Configure new player starting coins",
        permissions: ["settings.update"],
        steps: [
          "In Settings → New player starting coins, enter zero or more coins with at most two decimal places and choose Save starting coins. The default is 1,000 coins. Changes apply only to future registrations and preserve existing balances.",
        ],
      },
      {
        title: "Publish an announcement",
        permissions: ["settings.update"],
        steps: [
          "In Club announcement, enter a message of up to 240 characters and choose Save announcement. The message updates across the player portal. Save an empty message to clear it.",
        ],
      },
    ],
  },
  {
    id: "troubleshooting",
    title: "Troubleshooting access and controls",
    description:
      "Resolve missing menus, stale screens, and unavailable actions.",
    sections: [
      {
        title: "A menu, room, or action is missing",
        steps: [
          "Ask your administrator to check your role and assigned rooms. Viewing and editing permissions are separate. New staff have no room access until rooms are assigned. This guide also hides tasks outside your permissions.",
        ],
      },
      {
        title: "A screen is stale or access was denied",
        steps: [
          "Check your connection and refresh the page. Live updates have a ten-second polling fallback. Permission changes apply to the next request. If your session expired, was replaced, or was revoked, sign in again. Ask your administrator if access is still denied.",
        ],
      },
      {
        title: "A room control is disabled",
        path: "/admin/rooms",
        steps: [
          "Check the room status. Room details and detection settings wait until the round is settled; breaks and live final rounds start between rounds. Virtual auto runs finish by marking a round as final; staff can restart after it settles. A settled live final round permanently ends the table. If a control remains unavailable, ask an administrator to check the permission and round state.",
        ],
      },
      {
        title: "Report an unresolved problem",
        steps: [
          "Give your administrator the screen, room and round if relevant, the time, and the exact error message. For persistent video or detector failures, ask the infrastructure maintainer to inspect the external service. Do not include passwords, verification codes, publishing keys, or session credentials.",
        ],
      },
    ],
  },
];

function accessible(access: GuideAccess, user: GuideUser) {
  return (
    user?.role === "admin" &&
    (!access.superAdmin || user.isSuperAdmin === true) &&
    (!access.path || staffPageAllowed(access.path, user)) &&
    (!access.permissions ||
      access.permissions.every((permission) => can(user, permission)))
  );
}

export function operatorGuideTopics(user: GuideUser): GuideTopic[] {
  return topics
    .filter((topic) => accessible(topic, user))
    .map((topic) => ({
      ...topic,
      sections: topic.sections
        .filter((section) => accessible(section, user))
        .map((section) => ({
          ...section,
          link:
            section.link && staffPageAllowed(section.link.to, user)
              ? section.link
              : undefined,
        })),
    }))
    .filter((topic) => topic.sections.length > 0);
}

export function searchGuideTopics(visibleTopics: GuideTopic[], query: string) {
  const needle = query.trim().toLowerCase();
  return visibleTopics.filter((topic) =>
    [
      topic.title,
      topic.description,
      ...topic.sections.flatMap((section) => [
        section.title,
        ...section.steps,
        section.note || "",
      ]),
    ]
      .join(" ")
      .toLowerCase()
      .includes(needle),
  );
}

export function contextualGuideTopics(
  visibleTopics: GuideTopic[],
  path: string,
) {
  const screen = path.replace(/\/$/, "");
  const ids = /^\/admin\/rooms\/\d+$/.test(screen)
    ? ["rounds", "streaming", "detection", "vip-invitations", "chat", "rooms"]
    : (
        {
          "/admin": ["overview"],
          "/admin/rooms": ["rooms", "rounds"],
          "/admin/players": ["players"],
          "/admin/payments": ["payments"],
          "/admin/staff": ["staff", "roles"],
          "/admin/roles": ["roles", "staff"],
          "/admin/audit": ["audit"],
          "/admin/sessions": ["session-history"],
          "/admin/settings": ["account-security", "announcements"],
        } as Record<string, string[]>
      )[screen] || ["getting-started"];
  return [...ids, "troubleshooting"].flatMap((id) =>
    visibleTopics.filter((topic) => topic.id === id),
  );
}
