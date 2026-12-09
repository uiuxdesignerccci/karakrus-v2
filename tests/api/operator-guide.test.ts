import { test } from "node:test";
import assert from "node:assert/strict";
import {
  contextualGuideTopics,
  operatorGuideTopics,
  searchGuideTopics,
} from "../../shared/utils/operatorGuide.ts";
import {
  ALL_PERMISSIONS,
  OPERATOR_PERMISSIONS,
  staffPageAllowed,
  type Permission,
} from "../../shared/utils/permissions.ts";

const staff = (permissions: Permission[] = [], isSuperAdmin = false) => ({
  role: "admin",
  permissions,
  isSuperAdmin,
  roomIds: [1],
});

test("guide access requires staff, including staff without operational permissions", () => {
  for (const user of [null, undefined, { role: "player" }]) {
    assert.equal(staffPageAllowed("/admin/guide", user), false);
    assert.deepEqual(operatorGuideTopics(user), []);
  }
  assert.equal(staffPageAllowed("/admin/guide", staff()), true);
  assert.deepEqual(
    operatorGuideTopics(staff()).map((topic) => topic.id),
    ["getting-started", "account-security", "troubleshooting"],
  );
});

test("operators see assigned-room tasks without management and streaming configuration", () => {
  const topics = operatorGuideTopics(staff(OPERATOR_PERMISSIONS));
  const text = JSON.stringify(topics);
  for (const title of [
    "Start betting",
    "Confirm the result and payouts",
    "Watch the staff feed",
  ])
    assert.ok(text.includes(title), title);
  for (const title of [
    "Create a staff account",
    "Configure the coin feed",
    "Edit room details",
    "Platform session history",
    "Enable automatic settlement",
  ])
    assert.ok(!text.includes(title), title);
  for (const topic of topics)
    for (const section of topic.sections)
      if (section.link)
        assert.equal(
          staffPageAllowed(section.link.to, staff(OPERATOR_PERMISSIONS)),
          true,
        );
});

test("action permissions also require the screen's viewing permissions", () => {
  const user = staff([
    "staff.reset_password",
    "roles.create",
    "audit.export",
    "streams.update",
    "invitations.create",
    "players.set_status",
  ]);
  assert.deepEqual(
    operatorGuideTopics(user).map((topic) => topic.id),
    ["getting-started", "account-security", "troubleshooting"],
  );
  const viewer = operatorGuideTopics(
    staff([
      "staff.view",
      "players.view",
      "roles.view",
      "audit.view",
      "rooms.view",
      "settings.view",
    ]),
  );
  assert.ok(viewer.some((topic) => topic.id === "staff"));
  assert.ok(!viewer.some((topic) => topic.id === "detection"));
  for (const action of [
    "Reset a staff password",
    "Export the filtered history",
    "Publish an announcement",
    "Block or unblock a player",
    "Create a role",
  ])
    assert.equal(searchGuideTopics(viewer, action).length, 0, action);
});

test("Super Admin guidance is reserved even when another role has every permission", () => {
  const regular = operatorGuideTopics(staff(ALL_PERMISSIONS));
  assert.ok(!regular.some((topic) => topic.id === "session-history"));
  assert.equal(
    searchGuideTopics(regular, "Review another staff member's sessions").length,
    0,
  );
  const root = operatorGuideTopics(staff([], true));
  assert.ok(root.some((topic) => topic.id === "session-history"));
  assert.equal(
    searchGuideTopics(root, "Review another staff member's sessions").length,
    1,
  );
  assert.equal(new Set(root.map((topic) => topic.id)).size, root.length);
});

test("search matches visible instructions and notes with trimmed case-insensitive text", () => {
  const root = operatorGuideTopics(staff([], true));
  assert.deepEqual(
    searchGuideTopics(root, "  wHeP PLAYBACK  ").map((topic) => topic.id),
    ["streaming"],
  );
  assert.deepEqual(searchGuideTopics(root, ""), root);
  assert.deepEqual(searchGuideTopics(root, "nonexistent-guide-query"), []);
  const before = operatorGuideTopics(staff(["rooms.view", "streams.update"]));
  assert.equal(searchGuideTopics(before, "Configure the coin feed").length, 1);
  const after = operatorGuideTopics(staff(["rooms.view"]));
  assert.equal(searchGuideTopics(after, "Configure the coin feed").length, 0);
});

test("contextual help maps every screen and filters by current access", () => {
  const root = operatorGuideTopics(staff([], true));
  for (const [path, first] of [
    ["/admin", "overview"],
    ["/admin/rooms/", "rooms"],
    ["/admin/rooms/1", "rounds"],
    ["/admin/players", "players"],
    ["/admin/staff", "staff"],
    ["/admin/roles", "roles"],
    ["/admin/audit", "audit"],
    ["/admin/sessions", "session-history"],
    ["/admin/settings", "account-security"],
    ["/admin/guide", "getting-started"],
  ]) {
    const contextual = contextualGuideTopics(root, path!);
    assert.equal(contextual[0]?.id, first, path);
    assert.equal(contextual.at(-1)?.id, "troubleshooting");
  }
  assert.deepEqual(
    contextualGuideTopics(operatorGuideTopics(staff()), "/admin/rooms/1").map(
      (topic) => topic.id,
    ),
    ["troubleshooting"],
  );
  assert.ok(
    !contextualGuideTopics(
      operatorGuideTopics(staff(OPERATOR_PERMISSIONS)),
      "/admin/rooms/1",
    ).some((topic) => topic.id === "vip-invitations"),
  );
});
