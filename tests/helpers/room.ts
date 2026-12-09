import type { Page } from "@playwright/test";

/**
 * Helpers for the player room layout: the video fills the screen, betting and
 * chat live in the bet slip (a docked sheet on phones), and history / game
 * info open as popovers from the tool group.
 */

const SIDE = { kara: "Kara", krus: "Krus" } as const;
type Side = keyof typeof SIDE;

export const slip = (page: Page) =>
  page.getByRole("region", { name: "Bet slip", exact: true });

/** Opens the bet slip if it is hidden (phones start with it closed). */
export async function openBetPanel(page: Page) {
  const launcher = page.locator(".room-bet-launcher");
  if (await launcher.isVisible()) await launcher.click();
  await slip(page).waitFor();
}

/** The chip radio for a coin amount, e.g. 10 → "10 coin chip". */
export const chip = (page: Page, coins: number) =>
  slip(page).getByRole("radio", {
    name: `${coins.toLocaleString("en-US")} coin chip`,
    exact: true,
  });

/** A side card; tapping it bets the selected chip on that side. */
export const sideCard = (page: Page, side: Side, coins: number) =>
  slip(page).getByRole("button", {
    name: `Bet ${coins.toLocaleString("en-US")} coins on ${SIDE[side]}`,
    exact: true,
  });

/**
 * Bets one chip of `coins` on a side and waits for the server's answer.
 * Returns the bet response so callers can assert on its status.
 */
export async function placeChip(page: Page, side: Side, coins: number) {
  await openBetPanel(page);
  await chip(page, coins).click();
  const response = page.waitForResponse(
    (r) => /\/api\/rooms\/\d+\/bets$/.test(r.url()) && r.request().method() === "POST",
  );
  await sideCard(page, side, coins).click();
  return response;
}

/** The "Your bet" total for the current round, as shown in the panel. */
export const yourBet = (page: Page) => slip(page).locator(".bt-total b");

/** Round label in the table bar, e.g. "Round 002". */
export const roundLabel = (page: Page) => page.locator(".room-id-meta");

/** Opens History → My bets and returns the rows of the bets table. */
export async function myBetRows(page: Page) {
  const dialog = page.getByRole("dialog", { name: "History", exact: true });
  if (!(await dialog.isVisible()))
    await page.getByRole("button", { name: "History", exact: true }).click();
  await dialog.getByRole("tab", { name: "My bets", exact: true }).click();
  return dialog.locator(".bets tbody tr");
}

/** Closes whichever popover (History / Game info) is open. */
export async function closePopover(page: Page) {
  const pop = page.locator(".room-info-pop");
  if (await pop.isVisible()) await page.keyboard.press("Escape");
  await pop.waitFor({ state: "detached" });
}

/** Opens the full how-to-play guide: Game info → Rules & payouts → guide. */
export async function openHowToPlay(page: Page) {
  await page.getByRole("button", { name: "Game info", exact: true }).click();
  const info = page.getByRole("dialog", { name: "Game info", exact: true });
  await info.getByRole("button", { name: /Rules & payouts/ }).click();
  await info
    .getByRole("button", { name: "Full how-to-play guide", exact: true })
    .click();
}
