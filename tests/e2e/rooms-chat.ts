import { chromium, expect, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { startTestServer } from "../helpers/server.ts";
import { placeChip, sideCard, slip } from "../helpers/room.ts";

const server = await startTestServer();
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ||
    (existsSync("/usr/bin/chromium")
      ? "/usr/bin/chromium"
      : chromium.executablePath()),
  headless: true,
  args: ["--no-sandbox"],
});
const errors: string[] = [];
async function pageFor(username: string, password: string, admin = false) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  context.setDefaultTimeout(15000);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (/hydration|useAsyncData.*incompatible/i.test(message.text()))
      errors.push(message.text());
  });
  await page.goto(server.url + (admin ? "/admin/login" : "/login"));
  await page
    .getByLabel("Email address", { exact: true })
    .fill(admin ? "admin@local.invalid" : username === "player" ? "player@local.invalid" : "chat-browser@example.com");
  await page.locator('input[autocomplete="current-password"]').fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(admin ? /\/admin$/ : /\/lobby$/);
  return page;
}
async function send(page: Page, text: string) {
  await page.getByLabel("Message", { exact: true }).fill(text);
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("");
}
try {
  console.log("Checking VIP invitations and locked cards…");
  const admin = await pageFor("admin", "MidnightAdmin123!", true);
  const player = await pageFor("player", "MidnightPlayer123!");
  await admin.getByRole("button", { name: "Create room", exact: true }).click();
  await admin
    .getByLabel("Room name", { exact: true })
    .fill("VIP browser table");
  await admin.getByLabel("Short description").fill("Private invitation test");
  await admin.getByLabel("Betting countdown").fill("8");
  await admin
    .getByRole("combobox", { name: "Room access" })
    .selectOption("vip");
  await admin
    .getByRole("dialog")
    .getByRole("button", { name: "Create room", exact: true })
    .click();
  await expect(admin).toHaveURL(/\/admin\/rooms\/\d+$/);
  const id = admin.url().split("/").pop()!;
  await expect(
    player.locator(".room-card").filter({ hasText: "VIP browser table" }),
  ).toContainText("accepted invitation");
  await player.goto(server.url + "/rooms/" + id);
  await expect(player.getByRole("alert")).toContainText("accepted invitation");
  await expect(player.getByLabel("Room chat")).toHaveCount(0);
  const invitations = admin.getByRole("region", {
    name: "VIP invitations",
    exact: true,
  });
  const filters = invitations.getByRole("group", {
    name: "Filter invitations by status",
  });
  const inviteButton = invitations.getByRole("button", {
    name: "Invite player",
    exact: true,
  });
  const inviteDialog = admin.getByRole("dialog", {
    name: "Invite a player",
    exact: true,
  });
  const search = inviteDialog.getByLabel("Search players by name or email");
  await expect(invitations).toContainText("Your guest list starts here");
  await inviteButton.click();
  await expect(search).toBeFocused();
  await search.press("Tab");
  await expect(
    inviteDialog.getByRole("button", { name: "Cancel", exact: true }),
  ).toBeFocused();
  await search.fill("no_such_vip_guest");
  await expect(inviteDialog).toContainText("No matching verified players");
  await admin.route("**/api/admin/players?search=search_failure", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Player search is unavailable." }),
    }),
  );
  await search.fill("search_failure");
  await expect(inviteDialog.getByRole("alert")).toContainText(
    "Player search is unavailable",
  );
  await expect(
    inviteDialog.getByText("No matching verified players", { exact: false }),
  ).toHaveCount(0);
  await admin.unroute("**/api/admin/players?search=search_failure");
  await search.fill("player");
  await inviteDialog
    .getByRole("button", { name: "Invite Alex Reyes", exact: true })
    .click();
  await expect(inviteDialog).not.toBeVisible();
  await expect(inviteButton).toBeFocused();
  await expect(invitations.getByRole("status")).toContainText(
    "Invitation sent to Alex Reyes",
  );
  await expect(
    filters.getByRole("button", { name: "Pending 1", exact: true }),
  ).toBeVisible();
  await filters
    .getByRole("button", { name: "Accepted 0", exact: true })
    .click();
  await expect(invitations).toContainText("No invitations with this status");
  await invitations
    .getByRole("button", { name: "Show all invitations", exact: true })
    .click();
  await inviteButton.click();
  await search.fill("player");
  await expect(
    inviteDialog.getByRole("button", { name: "Invite Alex Reyes", exact: true }),
  ).toBeDisabled();
  await expect(inviteDialog).toContainText("Already invited");
  await search.press("Escape");
  await expect(inviteDialog).not.toBeVisible();
  // A failed withdrawal keeps the confirmation open and leaves the guest invited.
  await invitations
    .getByRole("button", {
      name: "Withdraw invitation for Alex Reyes",
      exact: true,
    })
    .click();
  const withdrawal = admin.getByRole("dialog", {
    name: "Withdraw invitation?",
    exact: true,
  });
  await expect(
    withdrawal.getByRole("button", { name: "Cancel", exact: true }),
  ).toBeFocused();
  await admin.route(`**/api/admin/rooms/${id}/invitations`, async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Please try again." }),
      });
    } else await route.continue();
  });
  await withdrawal
    .getByRole("button", { name: "Confirm withdrawal", exact: true })
    .click();
  await expect(withdrawal.getByRole("alert")).toContainText("Please try again");
  await admin.unroute(`**/api/admin/rooms/${id}/invitations`);
  await withdrawal
    .getByRole("button", { name: "Confirm withdrawal", exact: true })
    .click();
  await expect(withdrawal).not.toBeVisible();
  await filters
    .getByRole("button", { name: "Inactive 1", exact: true })
    .click();
  await expect(invitations).toContainText("Revoked");
  await invitations
    .getByRole("button", { name: "Reinvite Alex Reyes", exact: true })
    .click();
  await expect(
    filters.getByRole("button", { name: "All 1", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await player.goto(server.url + "/invitations");
  await player.getByRole("button", { name: "Accept invitation" }).click();
  await player.getByRole("link", { name: "Open room", exact: true }).click();
  await expect(
    player.getByRole("heading", { name: "VIP browser table", exact: true }),
  ).toBeVisible();
  await expect(
    filters.getByRole("button", { name: "Accepted 1", exact: true }),
  ).toBeVisible();
  await invitations.screenshot({
    path: "/tmp/kara-vip-invitations-desktop.png",
  });
  await admin
    .getByRole("button", { name: "Switch to dark mode", exact: true })
    .click();
  await expect(admin.locator("html")).toHaveClass(/dark/);
  await invitations.screenshot({ path: "/tmp/kara-vip-invitations-dark.png" });
  await admin
    .getByRole("button", { name: "Switch to light mode", exact: true })
    .click();
  await admin.setViewportSize({ width: 390, height: 844 });
  await invitations.scrollIntoViewIfNeeded();
  expect(
    await admin.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await invitations.screenshot({
    path: "/tmp/kara-vip-invitations-mobile.png",
  });
  await inviteButton.click();
  await expect(search).toHaveValue("");
  await search.fill("player");
  await expect(inviteDialog).toContainText("Already invited");
  await inviteDialog.screenshot({
    path: "/tmp/kara-vip-invite-dialog-mobile.png",
  });
  await search.press("Escape");
  await admin.setViewportSize({ width: 1440, height: 1000 });

  // Register a second player through the real OTP flow, in an isolated cookie jar.
  const secondContext = await browser.newContext();
  const registration = await secondContext.request.post(
    server.url + "/api/register",
    {
      data: {
        password: "Orbit23!Delta",
        firstName: "Chat",
        lastName: "Member",
        birthdate: "2000-01-01",
        email: "chat-browser@example.com",
      },
    },
  );
  expect(registration.status()).toBe(201);
  const code = /chat-browser@example.com: verification code (\d{6})/.exec(
    server.output(),
  )?.[1];
  expect(code).toBeTruthy();
  expect(
    (
      await secondContext.request.post(server.url + "/api/verify", {
        data: { email: "chat-browser@example.com", code },
      })
    ).status(),
  ).toBe(200);
  const second = await secondContext.newPage();
  second.setDefaultTimeout(15000);
  second.on("pageerror", (error) => errors.push(error.message));
  await inviteButton.click();
  await search.fill("chat-browser@example.com");
  await inviteDialog
    .getByRole("button", { name: "Invite Chat Member", exact: true })
    .click();
  await second.goto(server.url + "/invitations");
  await second.getByRole("button", { name: "Accept invitation" }).click();
  await second.getByRole("link", { name: "Open room", exact: true }).click();
  console.log(
    "Checking two-player chat, plain text, moderation and failed drafts…",
  );
  const messageInput = player.getByLabel("Message", { exact: true });
  await messageInput.fill("Line one");
  await messageInput.press("Shift+Enter");
  await expect(messageInput).toHaveValue("Line one\n");
  await messageInput.fill("<b>Room hello</b>");
  await messageInput.press("Enter");
  await expect(messageInput).toHaveValue("");
  await expect(second.getByRole("log")).toContainText("<b>Room hello</b>");
  await expect(second.getByRole("log").locator("b")).toHaveCount(0);
  const original = second
    .getByRole("log")
    .locator("article")
    .filter({ hasText: "<b>Room hello</b>" });
  await expect(
    original.getByRole("img", { name: "Alex Reyes's avatar" }),
  ).toBeVisible();
  await expect(
    player
      .getByRole("log")
      .locator("article")
      .filter({ hasText: "<b>Room hello</b>" }),
  ).toHaveClass(/chat-message-own/);
  await original
    .getByRole("button", {
      name: "Add reaction to message from Alex Reyes",
      exact: true,
    })
    .click();
  await second
    .getByRole("button", { name: "Choose 👍 reaction", exact: true })
    .click();
  const playerReaction = player.getByRole("button", {
    name: "React with 👍 to message from Alex Reyes",
    exact: true,
  });
  await expect(playerReaction).toHaveText("👍1");
  await expect(playerReaction).toHaveAttribute("aria-pressed", "false");
  await playerReaction.click();
  await expect(
    original.getByRole("button", {
      name: "React with 👍 to message from Alex Reyes",
      exact: true,
    }),
  ).toHaveText("👍2");
  await second.reload();
  await expect(
    second.getByRole("button", {
      name: "React with 👍 to message from Alex Reyes",
      exact: true,
    }),
  ).toHaveAttribute("aria-pressed", "true");
  await second
    .getByRole("button", {
      name: "React with 👍 to message from Alex Reyes",
      exact: true,
    })
    .click();
  await expect(playerReaction).toHaveText("👍1");
  await send(second, "Hello from the second player");
  await expect(player.getByRole("log")).toContainText(
    "Hello from the second player",
  );
  await admin
    .getByRole("button", { name: "Mute Alex Reyes", exact: true })
    .first()
    .click();
  await expect(player.getByLabel("Message", { exact: true })).toBeDisabled();
  await expect(
    player.getByText("You are muted in this room.", { exact: false }),
  ).toBeVisible();
  await admin
    .getByRole("button", { name: "Delete message from Alex Reyes", exact: true })
    .first()
    .click();
  await admin.getByRole("button", { name: "Confirm deletion" }).click();
  await expect(second.getByRole("log")).not.toContainText("<b>Room hello</b>");
  await expect(
    player.getByRole("button", {
      name: "Add reaction to message from Chat Member",
      exact: true,
    }),
  ).toBeDisabled();
  await admin
    .getByRole("button", { name: "Unmute Alex Reyes", exact: true })
    .click();
  await expect(player.getByLabel("Message", { exact: true })).toBeEnabled();
  await player.route(`**/api/rooms/${id}/messages`, async (route) => {
    if (route.request().method() === "POST")
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Temporary test failure" }),
      });
    else await route.continue();
  });
  await player.getByLabel("Message", { exact: true }).fill("Keep this draft");
  await player
    .getByRole("button", { name: "Send message", exact: true })
    .click();
  await expect(player.getByRole("alert")).toContainText(
    "Temporary test failure",
  );
  await expect(player.getByLabel("Message", { exact: true })).toHaveValue(
    "Keep this draft",
  );
  await player.unroute(`**/api/rooms/${id}/messages`);
  await send(player, "Keep this draft");

  console.log("Checking deferred removal and settlement summary…");
  await admin
    .getByRole("button", { name: "Start betting", exact: true })
    .click();
  await expect(sideCard(player, "kara", 10)).toBeEnabled();
  expect((await placeChip(player, "kara", 10)).status()).toBe(201);
  await expect(
    player.getByRole("status").filter({ hasText: "coins on KARA" }),
  ).toBeVisible();
  await admin
    .getByRole("button", { name: "Revoke access for Alex Reyes", exact: true })
    .click();
  const revokeDialog = admin.getByRole("dialog", {
    name: "Revoke room access?",
    exact: true,
  });
  await expect(revokeDialog).toContainText("Existing bets will still settle");
  await revokeDialog
    .getByRole("button", { name: "Confirm revoke access", exact: true })
    .click();
  await expect(invitations).toContainText("Access ends after round #1 settles");
  await expect(
    player.getByRole("alert").filter({ hasText: "access ends" }),
  ).toBeVisible();
  // Revoked access: the side cards stop taking chips.
  await expect(slip(player).locator(".bt-closed")).toContainText(
    "Additional bets disabled",
  );
  await expect(sideCard(player, "kara", 10)).toBeDisabled();
  await expect(player.getByLabel("Message", { exact: true })).toBeEnabled();
  await admin
    .getByRole("button", { name: /KARA wins/ })
    .click({ timeout: 15000 });
  await admin
    .getByRole("button", { name: "Confirm & continue", exact: true })
    .click();
  await expect(
    player.getByRole("heading", { name: "Round #1 settled" }),
  ).toBeVisible();
  await expect(
    player.getByRole("status").filter({ hasText: "Round #1 settled" }),
  ).toContainText("Your return: 9.5 coins");
  await expect(
    filters.getByRole("button", { name: "Ending access 0", exact: true }),
  ).toBeVisible();
  await expect(
    invitations.getByRole("button", { name: "Reinvite Alex Reyes", exact: true }),
  ).toBeVisible();
  await invitations.screenshot({
    path: "/tmp/kara-vip-invitations-desktop.png",
  });
  await expect(player.getByLabel("Room chat")).toHaveCount(0);
  await player
    .getByRole("link", { name: "Return to lobby", exact: true })
    .click();

  console.log("Checking mobile chat and polling fallback…");
  await second.setViewportSize({ width: 390, height: 844 });
  await second.route("**/api/events?**", (route) => route.abort());
  await second.reload();
  // Phones: chat floats over the video once the watch-mode switch is on.
  await second.locator(".room-chat-switch").click();
  await expect(second.locator(".room-chat-switch")).toHaveAttribute("aria-pressed", "true");
  await send(admin, "Polling delivers this message");
  await expect(second.getByRole("log")).toContainText(
    "Polling delivers this message",
    { timeout: 15000 },
  );
  expect(
    await second.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await second
    .getByRole("button", {
      name: "Add reaction to message from Room Host",
      exact: true,
    })
    .click();
  await second
    .getByRole("button", { name: "Choose 🎉 reaction", exact: true })
    .click();
  await expect(
    admin.getByRole("button", {
      name: "React with 🎉 to message from Room Host",
      exact: true,
    }),
  ).toContainText("1");
  await second.screenshot({
    path: "/tmp/kara-chat-mobile.png",
    fullPage: true,
  });
  await admin.screenshot({ path: "/tmp/kara-vip-admin.png", fullPage: true });
  await second.goto(server.url + "/invitations");
  expect(
    await second.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
  console.log(
    "PASS: VIP acceptance, privacy, chatbox, avatars, keyboard sending, live reactions, moderation, drafts, deferred removal, mobile and polling fallback.",
  );
} finally {
  await browser.close();
  await server.stop();
}
