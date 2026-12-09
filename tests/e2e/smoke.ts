import { chromium, expect, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { startTestServer } from "../helpers/server.ts";
import { closePopover, myBetRows, placeChip, sideCard } from "../helpers/room.ts";
import {
  BIRTHDATE_ERROR,
  PASSWORD_REQUIREMENTS,
  PASSWORD_PERSONAL_INFORMATION_ERROR,
  latestRegistrationBirthdate,
  registrationPasswordError,
} from "../../shared/utils/registration.ts";
const instance = process.env.SMOKE_URL ? null : await startTestServer();
const base = process.env.SMOKE_URL || instance!.url;
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ||
    (existsSync("/usr/bin/chromium")
      ? "/usr/bin/chromium"
      : chromium.executablePath()),
  headless: true,
  args: ["--no-sandbox"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
});
context.setDefaultTimeout(15000);
async function visit(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator('[data-ready="true"]')).toBeAttached();
}
const errors: string[] = [];
context.on("page", (page) => {
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (message) => {
    if (/hydration/i.test(message.text())) {
      console.log("HYDRATION", page.url(), message.text());
      errors.push(page.url() + ": " + message.text());
    }
  });
});
try {
  console.log("Checking landing and player sign-in…");
  const player = await context.newPage();
  await visit(player, base);

  await expect(
    player.getByRole("heading", { name: "Three coins. Two sides. Your call." }),
  ).toBeVisible();
  await player
    .getByRole("button", { name: /How it works$/ })
    .click();
  await expect(player.getByRole("dialog")).toBeVisible();
  await player.keyboard.press("Escape");
  await expect(player.getByRole("dialog")).toHaveCount(0);
  await player.screenshot({
    path: "/tmp/kara-landing-desktop.png",
    fullPage: true,
  });
  await visit(player, base + "/login");
  await expect(
    player.getByRole("button", {
      name: "Generate strong password",
      exact: true,
    }),
  ).toHaveCount(0);
  await player.getByLabel("Email address", { exact: true }).fill("player@local.invalid");
  await player
    .getByLabel("Password", { exact: true })
    .fill("MidnightPlayer123!");
  await player
    .getByRole("button", { name: "Show password", exact: true })
    .click();
  await expect(player.getByLabel("Password", { exact: true })).toHaveAttribute(
    "type",
    "text",
  );
  await player
    .getByRole("button", { name: "Hide password", exact: true })
    .click();
  await expect(player.getByLabel("Password", { exact: true })).toHaveAttribute(
    "type",
    "password",
  );
  await expect(player.getByLabel("Password", { exact: true })).toHaveValue(
    "MidnightPlayer123!",
  );
  await player.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(player).toHaveURL(/\/lobby$/);
  console.log("Checking admin sign-in and room creation…");
  const admin = await context.newPage();
  await visit(admin, base + "/admin");
  await expect(admin).toHaveURL(/\/admin\/login$/);
  await admin
    .getByLabel("Email address", { exact: true })
    .fill("admin@local.invalid");
  await admin.getByLabel("Password", { exact: true }).fill("MidnightAdmin123!");
  await admin.getByRole("button", { name: "Sign in", exact: true }).click();
  await admin.getByRole("button", { name: "Create room", exact: true }).click();
  await admin
    .getByLabel("Room name", { exact: true })
    .fill("Browser smoke table");
  await admin
    .getByLabel("Short description")
    .fill("A complete two-portal browser check.");
  // One player is enough here; the minimum-player rule has its own test.
  await admin
    .getByLabel("Minimum players before tossing", { exact: true })
    .fill("1");
  await admin.getByLabel("Betting countdown").fill("8");
  await admin
    .getByRole("dialog")
    .getByRole("button", { name: "Create room", exact: true })
    .click();
  await expect(admin).toHaveURL(/\/admin\/rooms\/\d+$/);
  const roomId = admin.url().split("/").pop();
  await visit(player, base + "/rooms/" + roomId);
  await expect(
    player.getByRole("link", { name: /^Coin balance:/ }),
  ).toBeVisible();
  console.log("Checking betting, automatic close, and settlement…");
  await admin
    .getByRole("button", { name: "Start betting", exact: true })
    .click();
  await visit(player, base + "/rooms/" + roomId);
  await expect(sideCard(player, "kara", 10)).toBeEnabled();
  expect((await placeChip(player, "kara", 10)).status()).toBe(201);
  await expect(player.getByRole("status").filter({ hasText: "10 coins on KARA" })).toBeVisible();
  await expect(
    admin.getByText("Which side won the three-coin toss?", { exact: true }),
  ).toBeVisible({ timeout: 15000 });
  await admin.getByRole("button", { name: /KARA wins/ }).click();
  await admin
    .getByRole("button", { name: "Confirm & continue", exact: true })
    .click();
  // Settled bets show their payout under History → My bets.
  await expect((await myBetRows(player)).first()).toContainText("9.5");
  await closePopover(player);
  await admin
    .getByRole("button", { name: "Take a break", exact: true })
    .click();
  await expect(player.locator(".room-id-status")).toHaveText("On a break");
  await admin
    .getByRole("button", { name: "Edit settings", exact: true })
    .click();
  await admin.getByLabel("Short description").fill("Edited through Nuxt UI.");
  await admin
    .getByRole("button", { name: "Save room settings", exact: true })
    .click();
  await expect(admin.getByRole("dialog")).toHaveCount(0);
  await expect(
    player.getByRole("heading", { name: /Browser smoke table/ }),
  ).toBeVisible();
  await admin.screenshot({
    path: "/tmp/kara-admin-desktop.png",
    fullPage: true,
  });
  await player.screenshot({
    path: "/tmp/kara-game-desktop.png",
    fullPage: true,
  });
  console.log("Checking search, settings, and responsive layouts…");
  await visit(player, base + "/lobby");
  await player
    .getByRole("searchbox", { name: "Search for a table" })
    .fill("Does not exist");
  await expect(player.getByText(/No tables match right now/)).toBeVisible();
  await visit(admin, base + "/admin/settings");
  await admin
    .getByLabel("Announcement", { exact: true })
    .fill("Welcome to Midnight Gold.");
  await admin.getByRole("button", { name: "Save announcement" }).click();
  await expect(player.locator(".announcement")).toHaveText(
    "Welcome to Midnight Gold.",
  );
  await admin.getByLabel("Announcement", { exact: true }).fill("");
  await admin.getByRole("button", { name: "Save announcement" }).click();
  await player.setViewportSize({ width: 390, height: 844 });
  await visit(player, base);

  await player.screenshot({
    path: "/tmp/kara-landing-mobile.png",
    fullPage: true,
  });
  expect(
    await player.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await player.getByRole("button", { name: "Open menu" }).click();
  await player.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Lobby", exact: true }).click();
  await expect(
    player.getByRole("searchbox", { name: "Search for a table" }),
  ).toBeVisible();
  await visit(player, base + "/rooms/" + roomId);
  await player.screenshot({
    path: "/tmp/kara-game-mobile.png",
    fullPage: true,
  });
  expect(
    await player.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await admin.setViewportSize({ width: 390, height: 844 });
  await visit(admin, base + "/admin");
  await expect(
    admin.getByRole("heading", { name: "Welcome back, Room." }),
  ).toBeVisible();
  expect(
    await admin.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await admin.screenshot({
    path: "/tmp/kara-admin-mobile.png",
    fullPage: true,
  });
  await admin
    .getByRole("button", { name: "Menu", exact: true })
    .click();
  await admin
    .getByRole("navigation", { name: "Admin" })
    .getByRole("link", { name: "Settings", exact: true })
    .click();
  await expect(admin).toHaveURL(/\/admin\/settings$/);
  await expect(admin.getByLabel("Announcement", { exact: true })).toBeVisible();
  console.log("Checking legacy bookmarks and registration…");
  await visit(player, base + "/#/room/" + roomId);
  await expect(player).toHaveURL(new RegExp("/rooms/" + roomId + "$"));
  await visit(admin, base + "/admin.html#/room/" + roomId);
  await expect(admin).toHaveURL(new RegExp("/admin/rooms/" + roomId + "$"));
  if (instance) {
    const signup = await context.newPage();
    await visit(signup, base + "/register");
    await signup.getByLabel("First name", { exact: true }).fill("Nuxt");
    await signup.getByLabel("Last name", { exact: true }).fill("Member");
    const birthdate = signup.getByLabel("Birthdate · 18 years or older", { exact: true });
    await expect(birthdate).toHaveAttribute(
      "max",
      latestRegistrationBirthdate(),
    );
    await birthdate.fill("2020-01-01");
    await signup
      .getByLabel("Email address", { exact: true })
      .fill("nuxt-browser@example.com");
    const password = signup.getByLabel("Password", { exact: true });
    await password.fill("a-strong-password");
    await signup
      .getByRole("button", { name: "Create account", exact: true })
      .click();
    await expect(
      signup.getByText(
        "Please confirm you are 18 or older.",
      ),
    ).toBeVisible();
    await expect(
      signup.getByText(BIRTHDATE_ERROR, { exact: true }),
    ).toBeVisible();
    await expect(
      signup.getByText(PASSWORD_REQUIREMENTS, { exact: true }),
    ).toBeVisible();
    await birthdate.fill("2000-01-01");
    await signup.getByRole("checkbox").check();
    for (const value of ["NuxtMember123!", "Orbit23!2000"]) {
      await password.fill(value);
      await signup
        .getByRole("button", { name: "Create account", exact: true })
        .click();
      await expect(
        signup.getByText(PASSWORD_PERSONAL_INFORMATION_ERROR, { exact: true }),
      ).toBeVisible();
    }
    await password.fill("Orbit23!Delta");
    await signup.getByLabel("First name", { exact: true }).fill("Orbit");
    await signup
      .getByRole("button", { name: "Create account", exact: true })
      .click();
    await expect(
      signup.getByText(PASSWORD_PERSONAL_INFORMATION_ERROR, { exact: true }),
    ).toBeVisible();
    await signup.getByLabel("First name", { exact: true }).fill("Nuxt");
    const generate = signup.getByRole("button", {
      name: "Generate strong password",
      exact: true,
    });
    await generate.click();
    const generated = await password.inputValue();
    expect(generated).toHaveLength(20);
    expect(
      registrationPasswordError({
        password: generated,
        firstName: "Nuxt",
        lastName: "Member",
        birthdate: "2000-01-01",
      }),
    ).toBeUndefined();
    await expect(
      signup.getByText(PASSWORD_PERSONAL_INFORMATION_ERROR, { exact: true }),
    ).toHaveCount(0);
    await expect(signup).toHaveURL(/\/register$/);
    await generate.click();
    expect(await password.inputValue()).not.toBe(generated);
    await signup
      .getByRole("button", { name: "Create account", exact: true })
      .click();
    await expect(
      signup.getByRole("heading", { name: "Check your inbox." }),
    ).toBeVisible();
    await signup.getByLabel("Digit 1 of 6").fill("000000");
    await signup
      .getByRole("button", { name: "Verify & enter", exact: true })
      .click();
    await expect(signup.getByRole("alert")).toContainText(
      "Incorrect verification code.",
    );
    const code = /nuxt-browser@example.com: verification code (\d{6})/.exec(
      instance.output(),
    )?.[1];
    expect(code).toBeTruthy();
    await signup.getByLabel("Digit 1 of 6").fill(code!);
    await signup
      .getByRole("button", { name: "Verify & enter", exact: true })
      .click();
    await expect(signup).toHaveURL(/\/lobby$/);
    await expect(
      signup.getByRole("heading", { name: "Your table awaits, Nuxt." }),
    ).toBeVisible();
  }
  expect(errors).toEqual([]);
  console.log(
    "PASS: desktop/mobile layout, help dialog, player/admin login in one browser, room creation, live bets, countdown, settlement, break, search, settings, session isolation. No browser errors.",
  );
} finally {
  await browser.close();
  await instance?.stop();
}
