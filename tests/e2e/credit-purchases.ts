import { chromium, expect } from "@playwright/test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type {
  CreditCatalogue,
  CreditPurchase,
} from "../../shared/types/credits.ts";
import { Database } from "../../server/database/index.ts";
import { startTestServer } from "../helpers/server.ts";
import { startXenditMock } from "../helpers/xendit.ts";

const mock = await startXenditMock();
const server = await startTestServer(undefined, "", mock.env);
const db = new Database({ file: join(server.dataDir, "game.sqlite") });
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ||
    (existsSync("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : chromium.executablePath()),
  headless: true,
  args: ["--no-sandbox"],
});
const errors: string[] = [];
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1100 },
    colorScheme: "light",
  });
  context.setDefaultTimeout(15000);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (/hydration/i.test(message.text())) errors.push(message.text());
  });
  await context.route("https://checkout-staging.xendit.co/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<h1>Mock Xendit checkout</h1>",
    }),
  );

  await page.goto(server.url + "/buy-credits");
  await expect(
    page.getByRole("heading", { name: "Buy credits", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(6);
  await expect(
    page.getByRole("link", { name: "Sign in to buy credits", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Sign in to buy credits", exact: true })
    .click();
  await page
    .getByLabel("Email address", { exact: true })
    .fill("player_zero@local.invalid");
  await page
    .getByPlaceholder("Your password", { exact: true })
    .fill("MidnightPlayer123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(server.url + "/buy-credits");
  const wallet = page.locator(".site-actions .wallet");
  await expect(wallet).toHaveAttribute("href", "/buy-credits");
  await expect(wallet).toHaveAccessibleName(
    "Coin balance: 0 coins. Buy credits",
  );
  await page.goto(server.url + "/lobby");
  const emptyBalanceNotice = page.locator(".wallet-empty-notice");
  await expect(emptyBalanceNotice).toContainText("No coins left.");
  await expect(
    page
      .getByRole("navigation", { name: "Primary", exact: true })
      .getByRole("link", { name: "Buy credits", exact: true }),
  ).toHaveCount(0);
  await wallet.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(server.url + "/buy-credits");
  await expect(emptyBalanceNotice).toHaveCount(0);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 950 });
    await page.goto(server.url + "/lobby");
    await expect(
      emptyBalanceNotice.getByRole("link", {
        name: "Buy credits",
        exact: false,
      }),
    ).toBeVisible();
    const walletBox = await wallet.boundingBox();
    const logoBox = await page
      .locator(".site-header .brand-logo")
      .boundingBox();
    const soundBox = await page
      .locator(".site-actions .sound-toggle")
      .boundingBox();
    expect(logoBox!.x + logoBox!.width).toBeLessThanOrEqual(soundBox!.x);
    const profileBox = await page
      .locator(".site-actions")
      .getByRole("link", { name: "Your profile", exact: true })
      .boundingBox();
    expect(walletBox!.x + walletBox!.width).toBeLessThanOrEqual(profileBox!.x);
    await page.screenshot({
      path: `/tmp/kara-empty-wallet-${width}.png`,
      fullPage: false,
      animations: "disabled",
    });
    if (width === 390)
      await page.locator(".site-header").screenshot({
        path: "/tmp/kara-wallet-header.png",
        animations: "disabled",
      });
    await emptyBalanceNotice
      .getByRole("link", { name: "Buy credits", exact: false })
      .click();
    await expect(page).toHaveURL(server.url + "/buy-credits");
  }
  await page.setViewportSize({ width: 1440, height: 1100 });
  const button = page.getByRole("button", {
    name: "Continue to checkout",
    exact: false,
  });
  await expect(button).toBeDisabled();
  const bundle = page.getByRole("radio", {
    name: "1,000 credits for ₱1,000.00",
    exact: true,
  });
  await bundle.focus();
  await page.keyboard.press("Space");
  await expect(bundle).toBeChecked();
  const summary = page.getByRole("region", {
    name: "Purchase summary",
    exact: true,
  });
  await expect(summary).toContainText("₱1,025.00");
  await expect(summary).toContainText("1,000 credits");
  await expect(button).toBeEnabled();
  await expect(page.getByText("Payment method", { exact: true })).toHaveCount(
    0,
  );
  await page.screenshot({
    path: "/tmp/kara-buy-credits-desktop.png",
    fullPage: true,
    animations: "disabled",
  });

  await page
    .locator(".site-actions")
    .getByRole("button", { name: "Switch to dark mode", exact: true })
    .click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.screenshot({
    path: "/tmp/kara-buy-credits-dark.png",
    fullPage: true,
    animations: "disabled",
  });
  await page
    .locator(".site-actions")
    .getByRole("button", { name: "Switch to light mode", exact: true })
    .click();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 950 });
    await expect(summary).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `/tmp/kara-buy-credits-mobile-${width}.png`,
      fullPage: true,
      animations: "disabled",
    });
  }
  await page.setViewportSize({ width: 1440, height: 1100 });
  await button.click();
  await expect(
    page.getByRole("heading", { name: "Mock Xendit checkout" }),
  ).toBeVisible();
  expect(mock.requests).toHaveLength(1);
  expect(mock.requests[0]!.amount).toBe(1025);
  const session = [...mock.sessions.values()][0]!;
  const reference = session.reference_id;
  await page.goto(server.url + `/buy-credits/${reference}?success=true`);
  await expect(
    page.getByRole("heading", { name: "Awaiting payment", exact: true }),
  ).toBeVisible();
  const statusCard = page.getByRole("region", {
    name: "Payment status",
    exact: true,
  });
  await expect(statusCard).toContainText("Awaiting payment");
  await page
    .getByRole("link", { name: "Back to bundles", exact: true })
    .click();
  await expect(statusCard).toContainText("1,000 credits");
  await page.goto(server.url + "/lobby");
  await page.reload();
  await expect(statusCard).toContainText("Awaiting payment");
  await page.setViewportSize({ width: 320, height: 950 });
  const cardBox = await statusCard.boundingBox();
  expect(cardBox!.x).toBeGreaterThanOrEqual(0);
  expect(cardBox!.x + cardBox!.width).toBeLessThanOrEqual(320);
  expect(cardBox!.y + cardBox!.height).toBeLessThanOrEqual(950);
  await page.screenshot({
    path: "/tmp/kara-payment-status-mobile.png",
    animations: "disabled",
  });
  await statusCard.getByRole("link").focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(server.url + `/buy-credits/${reference}`);
  await expect(
    page.getByRole("heading", { name: "Awaiting payment", exact: true }),
  ).toBeVisible();
  await page.goto(server.url + "/buy-credits/history");
  const history = page.getByRole("region", {
    name: "Payment history",
    exact: true,
  });
  await expect(history).toContainText("Awaiting payment");
  await page.setViewportSize({ width: 1440, height: 1100 });
  await expect(statusCard).toBeVisible();
  await page.screenshot({
    path: "/tmp/kara-payment-status-desktop.png",
    animations: "disabled",
  });
  await expect(
    statusCard.getByRole("button", { name: "Stop payment", exact: true }),
  ).toHaveCount(0);
  const closeNotice = statusCard.getByRole("button", {
    name: "Close payment notification",
    exact: true,
  });
  await closeNotice.focus();
  await page.keyboard.press("Enter");
  await expect(statusCard).toHaveCount(0);
  await page.goto(server.url + "/lobby");
  await page.reload();
  await expect(statusCard).toHaveCount(0);
  expect(
    (await db.get<{ status: string }>(
      "SELECT status FROM credit_purchases WHERE id=?",
      reference,
    ))!.status,
  ).toBe("pending");

  async function createPending() {
    const catalogue = (await (
      await context.request.get(server.url + "/api/credits/bundles")
    ).json()) as CreditCatalogue;
    const response = await context.request.post(
      server.url + "/api/credits/purchases",
      {
        data: {
          bundleId: "100",
          quote: catalogue.bundles[0]!.quote,
          requestId: randomUUID(),
        },
      },
    );
    expect(response.status()).toBe(200);
    return (await response.json()) as CreditPurchase;
  }
  const second = await createPending();
  await page.goto(server.url + "/lobby");
  await expect(statusCard.getByRole("link")).toHaveCount(1);
  await expect(statusCard.getByRole("link")).toHaveAttribute(
    "href",
    `/buy-credits/${second.id}`,
  );
  const signIn = async (email: string) => {
    expect(
      (await context.request.post(server.url + "/api/logout")).status(),
    ).toBe(200);
    const response = await context.request.post(server.url + "/api/login", {
      data: { email, password: "MidnightPlayer123!" },
    });
    expect(response.status()).toBe(200);
    await page.goto(server.url + "/lobby");
  };
  await signIn("player@local.invalid");
  await expect(statusCard).toHaveCount(0);
  const otherPurchase = await createPending();
  await page.reload();
  await expect(statusCard.getByRole("link")).toHaveAttribute(
    "href",
    `/buy-credits/${otherPurchase.id}`,
  );
  await closeNotice.click();
  await signIn("player_zero@local.invalid");
  await expect(statusCard.getByRole("link")).toHaveAttribute(
    "href",
    `/buy-credits/${second.id}`,
  );

  const postSession = async () =>
    context.request.post(server.url + "/api/payments/xendit/webhook", {
      headers: { "x-callback-token": "test-callback-token" },
      data: {
        event: "payment_session.completed",
        business_id: "test-merchant",
        data: { payment_session_id: session.payment_session_id },
      },
    });
  mock.complete(session, { status: "PENDING", captures: [] });
  expect((await postSession()).status()).toBe(200);
  await expect(statusCard).toContainText("Confirming payment");
  await expect(statusCard.getByRole("link")).toHaveCount(2);
  await closeNotice.click();
  await expect(statusCard).toHaveCount(0);

  const stoppable = await createPending();
  await page.goto(server.url + `/buy-credits/${stoppable.id}`);
  await expect(statusCard.getByRole("link")).toHaveCount(1);
  const stop = page.getByRole("button", { name: "Stop payment", exact: true });
  await stop.click();
  const confirmation = page.getByRole("group", {
    name: "Stop this payment",
    exact: true,
  });
  await expect(confirmation).toContainText(
    "already processing may still complete",
  );
  await confirmation
    .getByRole("button", { name: "Keep payment", exact: true })
    .click();
  expect(mock.cancellations).toHaveLength(0);
  await expect(
    page.getByRole("link", { name: "Continue payment", exact: false }),
  ).toBeVisible();
  await stop.click();
  await page.setViewportSize({ width: 320, height: 950 });
  await confirmation.scrollIntoViewIfNeeded();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "/tmp/kara-stop-payment-mobile.png",
    animations: "disabled",
  });
  mock.control.cancelResult = "reject";
  await confirmation
    .getByRole("button", { name: "Stop payment", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("couldn’t confirm");
  await expect(
    page.getByRole("heading", { name: "Awaiting payment", exact: true }),
  ).toBeVisible();
  await confirmation
    .getByRole("button", { name: "Stop payment", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Checkout canceled", exact: true }),
  ).toBeVisible();
  await expect(stop).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Continue payment", exact: false }),
  ).toHaveCount(0);
  await expect(statusCard).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Checkout canceled", exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto(server.url + "/buy-credits/history");
  await expect(history).toContainText("Checkout canceled");
  const userId = (await db.get<{ id: number }>(
    "SELECT id FROM users WHERE username='player_zero'",
  ))!.id;
  expect(
    (await db.get<{ balance: number }>(
      "SELECT balance FROM users WHERE id=?",
      userId,
    ))!.balance,
  ).toBe(0);
  mock.complete(session);
  const callback = await context.request.post(
    server.url + "/api/payments/xendit/webhook",
    {
      headers: { "x-callback-token": "test-callback-token" },
      data: {
        event: "payment_session.completed",
        business_id: "test-merchant",
        data: { payment_session_id: session.payment_session_id },
      },
    },
  );
  expect(callback.status()).toBe(200);
  await expect(statusCard).toHaveCount(0);
  await expect(history.locator("tbody")).toContainText("Paid");
  await expect(page.locator(".wallet")).toContainText("1,000");
  await page.goto(server.url + `/buy-credits/${reference}`);
  await expect(
    page.getByRole("heading", { name: "Credits added", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".wallet")).toContainText("1,000");
  await page.screenshot({
    path: "/tmp/kara-buy-credits-confirmed.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.goto(server.url + "/profile");
  await expect(emptyBalanceNotice).toHaveCount(0);
  await expect(wallet).toHaveAccessibleName(
    "Coin balance: 1,000 coins. Buy credits",
  );
  await expect(
    page
      .locator(".profile-balance")
      .getByRole("link", { name: "Buy credits", exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 320, height: 950 });
  const fundedLogo = await page
    .locator(".site-header .brand-logo")
    .boundingBox();
  const fundedSound = await page
    .locator(".site-actions .sound-toggle")
    .boundingBox();
  expect(fundedLogo!.x + fundedLogo!.width).toBeLessThanOrEqual(fundedSound!.x);
  await expect(wallet).toBeVisible();
  await wallet.click();
  await expect(page).toHaveURL(server.url + "/buy-credits");
  expect(errors).toEqual([]);
  console.log(
    "Credit purchases: desktop/mobile/dark mode, keyboard checkout, notification dismissal across reloads/accounts/status changes, stop confirmation/retry, cancellation and background confirmation passed.",
  );
} finally {
  await browser.close();
  await server.stop();
  await db.close();
  await mock.stop();
}
