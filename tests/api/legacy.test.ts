import { test } from "node:test";
import assert from "node:assert/strict";
import { legacyPath } from "../../app/utils/legacyPath.ts";
test("legacy bookmarks map only to supported same-origin routes", () => {
  assert.equal(legacyPath("/", "#/room/12"), "/rooms/12");
  assert.equal(legacyPath("/", "#/lobby"), "/lobby");
  assert.equal(legacyPath("/admin.html", "#/room/4"), "/admin/rooms/4");
  assert.equal(legacyPath("/admin.html", "#/settings"), "/admin/settings");
  assert.equal(legacyPath("/admin.html", ""), "/admin");
  assert.equal(legacyPath("/", "#//evil.example"), "/");
  assert.equal(legacyPath("/lobby", "#/login"), null);
  assert.equal(legacyPath("/", "#how"), null);
});
