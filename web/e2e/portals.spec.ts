// Participant, organizer and staff portals end to end on the seeded demo event:
// buy → door check-in (twice: second is refused) → voucher redeemed at the bar.
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";

const EVENT = "Carrot Night Vol. 1";

async function signInAs(browser: Browser, label: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/login");
  await page.getByRole("button", { name: label }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  return page;
}

/** The code printed under a QR (what the staff pastes when they can't scan). */
async function manualCode(scope: Page | Locator): Promise<string> {
  await scope.getByText("Can't scan? Code for manual entry").click();
  const code = scope.locator("details code");
  await expect(code).not.toBeEmpty();
  return (await code.innerText()).trim();
}

test("menu shows each role only what it can use", async ({ browser }) => {
  const guest = await signInAs(browser, "Participant A");
  const nav = guest.locator("nav.nav");
  await expect(nav.getByRole("link", { name: "Organize" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Staff" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Platform" })).toHaveCount(0);

  const door = await signInAs(browser, "Door staff (demo event)");
  await expect(door.locator("nav.nav").getByRole("link", { name: "Staff" })).toBeVisible();

  const admin = await signInAs(browser, "Platform admin");
  await expect(admin.locator("nav.nav").getByRole("link", { name: "Platform" })).toBeVisible();
});

test("buy, check in at the door, redeem a voucher at the bar", async ({ browser }) => {
  // Participant buys a ticket.
  const guest = await signInAs(browser, "Participant A");
  await guest.goto("/");
  await guest.getByRole("link", { name: new RegExp(EVENT) }).first().click();
  await guest.getByRole("button", { name: "Buy ticket" }).click();
  await guest.getByRole("link", { name: "Open it" }).click();
  await expect(guest.getByText("2 voucher(s)")).toBeVisible();
  const policyUrl = guest.url();
  const ticketCode = await manualCode(guest.locator("section").first());

  // Door: first scan lets them in, the second is refused.
  const door = await signInAs(browser, "Door staff (demo event)");
  await door.goto("/staff");
  await door.getByRole("link", { name: new RegExp(EVENT) }).first().click();
  const doorInput = door.getByPlaceholder("Paste the code under the QR");
  await doorInput.fill(ticketCode);
  await door.getByRole("button", { name: "Check in" }).click();
  await expect(door.getByRole("status")).toContainText("Welcome! Ticket #");
  await doorInput.fill(ticketCode);
  await door.getByRole("button", { name: "Check in" }).click();
  await expect(door.getByRole("status")).toContainText(/already/i);

  // Bar: the guest shows a voucher code, the bartender scans it, the guest approves.
  await guest.goto(policyUrl);
  await guest.getByRole("button", { name: "Show code to the bartender" }).click();
  const redeemCode = await manualCode(guest.getByRole("complementary"));
  expect(redeemCode.startsWith("carrot-redeem:1:")).toBe(true);

  const bar = await signInAs(browser, "Bar staff (demo event)");
  await bar.goto("/staff");
  await bar.getByRole("link", { name: new RegExp(EVENT) }).first().click();
  await bar.getByPlaceholder("Paste the guest's voucher code").fill(redeemCode);
  await bar.getByRole("button", { name: "Redeem" }).click();

  await guest.getByRole("button", { name: "Approve" }).click();
  await expect(guest.getByText("Redeemed! Enjoy.")).toBeVisible({ timeout: 15_000 });
  await expect(guest.getByText("1 voucher(s)")).toBeVisible({ timeout: 15_000 });
  await expect(bar.getByRole("status")).toContainText("Redeemed 1 voucher(s)", { timeout: 15_000 });
});

test("organizer creates an event and sees it in their portal", async ({ browser }) => {
  const org = await signInAs(browser, "Organizer (demo event)");
  await org.goto("/organizer/new");
  await org.getByLabel("Name").fill("E2E Party");
  await org.getByLabel(/Ticket price/).fill("10");
  await org.getByLabel(/Max tickets/).fill("50");
  const day = (d: number) => new Date(Date.now() + d * 86_400_000).toLocaleDateString("en-CA");
  await org.getByLabel("Event date").fill(day(5));
  await org.getByLabel("Payout date").fill(day(6));
  await org.getByRole("button", { name: /Create event/ }).click();
  await expect(org.getByRole("heading", { name: "E2E Party" })).toBeVisible({ timeout: 15_000 });
  await org.goto("/organizer");
  await expect(org.getByText("E2E Party")).toBeVisible();
});
