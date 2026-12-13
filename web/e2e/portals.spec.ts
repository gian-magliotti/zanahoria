// Participant, organizer and staff portals end to end on the seeded demo event:
// buy → door check-in (twice: second is refused) → voucher redeemed at the bar.
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";

const EVENT = "Wild Crumb"; // the demo event with two voucher types (backend/src/demo-events.ts)

async function signInAs(browser: Browser, label: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/login");
  await page.getByRole("button", { name: label }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  return page;
}

/** The code printed under a QR (what the staff pastes when they can't scan). */
async function manualCode(scope: Page | Locator): Promise<string> {
  await scope.getByText("Testing without a camera? Copy the code").click();
  const code = scope.locator("details code");
  await expect(code).not.toBeEmpty();
  return (await code.innerText()).trim();
}

// Everyone who signed in keeps a page open that asks for news: left open, the last
// tests ran out of browser resources (net::ERR_INSUFFICIENT_RESOURCES).
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close()));
});

test("clicking the empty page selects nothing, and text can still be selected", async ({ page }) => {
  await page.goto("/");
  const selected = () => page.evaluate(() => window.getSelection()?.toString() ?? "");
  // Retried: right after the load, the page may not be listening to clicks yet.
  await expect(async () => {
    await page.mouse.dblclick(20, 300);
    expect(await selected()).toBe("");
  }).toPass({ timeout: 10_000 });
  await page.locator("main p").first().dblclick({ position: { x: 20, y: 10 } });
  expect(await selected()).not.toBe("");
  await page.mouse.click(20, 300);
  expect(await selected()).toBe("");
});

test("menu shows each role only what it can use", async ({ browser }) => {
  const guest = await signInAs(browser, "Participant A");
  const nav = guest.locator("nav.nav");
  await expect(nav.getByRole("link", { name: "Organize" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Scan tickets" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Platform" })).toHaveCount(0);

  const door = await signInAs(browser, "Door staff");
  await expect(door.locator("nav.nav").getByRole("link", { name: "Scan tickets" })).toBeVisible();

  const admin = await signInAs(browser, "Platform admin");
  await expect(admin.locator("nav.nav").getByRole("link", { name: "Platform" })).toBeVisible();
});

test("buy, check in at the door, redeem a voucher at the bar", async ({ browser }) => {
  // Participant buys a ticket.
  const guest = await signInAs(browser, "Participant A");
  await guest.goto("/events");
  await guest.getByRole("link", { name: new RegExp(EVENT) }).first().click();
  await guest.getByRole("button", { name: "Buy ticket" }).click();
  await guest.getByRole("link", { name: "Open it" }).click();
  await guest.waitForURL(/\/me\/tickets\//);
  for (const voucher of ["1 × BREAD", "1 × COFFEE"]) await expect(guest.getByText(voucher, { exact: true }).first()).toBeVisible();
  const policyUrl = guest.url();
  const ticketCode = await manualCode(guest);

  // Door: first scan lets them in, the second is refused.
  const door = await signInAs(browser, "Door staff");
  await door.goto("/staff");
  await door.getByRole("link", { name: new RegExp(EVENT) }).first().click();
  await door.getByText("Testing without a camera?").click();
  const doorInput = door.getByPlaceholder("Paste the code under the QR");
  await doorInput.fill(ticketCode);
  await door.getByRole("button", { name: "Check in" }).click();
  await expect(door.getByRole("status")).toContainText("Welcome! Ticket #");
  await doorInput.fill(ticketCode);
  await door.getByRole("button", { name: "Check in" }).click();
  await expect(door.getByRole("status")).toContainText(/already/i);

  // Bar: the guest shows a voucher code, the bartender scans it, the guest approves.
  await guest.goto(policyUrl);
  await guest.getByRole("button", { name: "Show code to the staff" }).click();
  const redeemCode = await manualCode(guest);
  expect(redeemCode.startsWith("carrot-redeem:1:")).toBe(true);

  const bar = await signInAs(browser, "Bar staff");
  await bar.goto("/staff");
  await bar.getByRole("link", { name: new RegExp(EVENT) }).first().click();
  await bar.getByText("Testing without a camera?").click();
  await bar.getByPlaceholder("Paste the guest's voucher code").fill(redeemCode);
  await bar.getByRole("button", { name: "Redeem" }).click();

  await guest.getByRole("button", { name: "Approve" }).click();
  await expect(guest.getByText("Redeemed! Enjoy.")).toBeVisible({ timeout: 15_000 });
  await expect(guest.getByText("1 × BREAD", { exact: true })).toHaveCount(0, { timeout: 15_000 });
  await expect(guest.getByText("1 × COFFEE", { exact: true }).first()).toBeVisible();
  await expect(bar.getByRole("status")).toContainText("Redeemed 1 × BREAD", { timeout: 15_000 });
});

test("organizer creates an event and sees it in their portal", async ({ browser }) => {
  const org = await signInAs(browser, "Organizer");
  await org.goto("/organizer/new");
  await org.getByLabel("Name").fill("E2E Party");
  await org.getByLabel(/Ticket price/).fill("10");
  await org.getByLabel(/Tickets for sale/).fill("50");
  await org.getByRole("button", { name: "+ MERCH" }).click();
  await org.getByLabel("Amount of voucher 1").fill("2");
  await expect(org.getByText("Every ticket includes 2 × DRINK, 1 × MERCH.")).toBeVisible();
  const day = (d: number) => new Date(Date.now() + d * 86_400_000).toLocaleDateString("en-CA");
  await org.getByLabel("Event date").fill(`${day(5)}T21:00`);
  await org.getByLabel("Payout date").fill(`${day(6)}T21:00`);
  await org.getByRole("button", { name: /Create event/ }).click();
  await expect(org.getByRole("heading", { name: "E2E Party" })).toBeVisible({ timeout: 15_000 });
  await org.goto("/organizer");
  await expect(org.getByText("E2E Party")).toBeVisible();
});

test("signed-out visitors are sent to sign in, and come back after", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/organizer/new");
  await expect(page).toHaveURL(/\/login\?next=%2Forganizer%2Fnew$/);
  await page.getByRole("button", { name: "Organizer" }).click();
  await expect(page).toHaveURL(/\/organizer\/new$/);
});

test("organizer adds staff with an invite link, staff accepts, event is created", async ({ browser }) => {
  const org = await signInAs(browser, "Organizer");
  await org.goto("/organizer/new");
  await org.getByRole("button", { name: "Start over" }).click({ timeout: 2_000 }).catch(() => undefined);
  await org.getByLabel("Name").first().fill("Invite Party");
  await org.getByLabel(/Ticket price/).fill("10");
  await org.getByLabel(/Tickets for sale/).fill("20");
  const day = (d: number) => new Date(Date.now() + d * 86_400_000).toLocaleDateString("en-CA");
  await org.getByLabel("Event date").fill(`${day(5)}T21:00`);
  await org.getByLabel("Payout date").fill(`${day(6)}T21:00`);
  await org.getByLabel("Choose event cover").setInputFiles("../backend/assets/demo/wild-crumb-cover.jpg");
  await org.getByLabel("Choose ticket image").setInputFiles("../backend/assets/demo/wild-crumb-ticket.jpg");
  await expect(org.getByAltText("Ticket image preview")).toBeVisible();
  await org.getByRole("button", { name: "+ Add staff" }).click();
  await org.getByLabel("Role").fill("Door");
  await org.getByRole("button", { name: "Invite by link" }).click();
  const link = await org.locator(".staff-row input[readonly]").inputValue();
  expect(link).toMatch(/\/invite\/[A-Za-z0-9_-]+$/);

  // The invited person opens the link, signs in and accepts.
  const staff = await (await browser.newContext()).newPage();
  await staff.goto(link);
  await expect(staff.getByText(/invited you to work at their event as Door/)).toBeVisible();
  await staff.getByRole("link", { name: "Sign in to accept" }).click();
  await staff.getByRole("button", { name: "Participant B" }).click();
  await staff.getByRole("button", { name: "Accept invite" }).click();
  await expect(staff.getByText("Invite accepted.")).toBeVisible();

  // The organizer's form fills the wallet in by itself.
  await expect(org.getByText(/✓ Accepted/)).toBeVisible({ timeout: 15_000 });
  await org.getByRole("button", { name: /Create event/ }).click();
  await expect(org.getByRole("heading", { name: "Invite Party" })).toBeVisible({ timeout: 15_000 });

  await staff.goto("/staff");
  await expect(staff.getByText("Invite Party")).toBeVisible();

  // Both pictures were uploaded: the cover on the event page, the other one for the tickets.
  await staff.goto("/events");
  await staff.getByRole("link", { name: /Invite Party/ }).first().click();
  const cover = staff.getByAltText("Cover of Invite Party");
  await expect.poll(() => cover.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(400);
  await staff.waitForURL(/\/events\/[0-9a-f]+/);
  const picture = await staff.request.get(`/api${new URL(staff.url()).pathname}/ticket-image`);
  expect(picture.headers()["content-type"]).toBe("image/jpeg");
});

test("pages of other people show the 403 page", async ({ browser }) => {
  const guest = await signInAs(browser, "Participant B");
  await guest.getByRole("link", { name: "Events", exact: true }).click();
  await guest.getByRole("link", { name: new RegExp(EVENT) }).first().click();
  await guest.waitForURL(/\/events\//);
  const policy = new URL(guest.url()).pathname.split("/")[2]!;
  for (const [path, why] of [
    [`/organizer/${policy}`, /Only the organizer/],
    [`/staff/${policy}`, /Only the staff/],
    ["/admin", /Only the platform team/],
  ] as const) {
    await guest.goto(path);
    await expect(guest.getByText("403", { exact: true })).toBeVisible();
    await expect(guest.getByText(why)).toBeVisible();
    // Short page: the footer still sits at the bottom of the screen.
    const gap = await guest.evaluate(() => innerHeight - document.querySelector("footer")!.getBoundingClientRect().bottom);
    expect(Math.abs(gap)).toBeLessThan(2);
  }
});

test("a shared event link has its own title, description and big image", async ({ page, request }) => {
  await page.goto("/events");
  await page.getByRole("link", { name: new RegExp(EVENT) }).first().click();
  await page.waitForURL(/\/events\//);
  const html = await (await request.get(page.url())).text();
  expect(html).toContain('<meta name="twitter:card" content="summary_large_image"');
  expect(html).toMatch(new RegExp(`og:title" content="${EVENT}`));
  const image = await request.get(`${page.url()}/opengraph-image`);
  expect(image.headers()["content-type"]).toBe("image/png");
});

test("on a phone the sections live behind the menu button", async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 375, height: 760 } })).newPage();
  await page.goto("/");
  const link = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "How it works" });
  await expect(link).toBeHidden();
  await page.getByRole("button", { name: "Menu" }).click();
  await expect(link).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(link).toBeHidden();
  await page.getByRole("button", { name: "Menu" }).click();
  await link.click();
  await expect(page).toHaveURL(/\/how-it-works$/);
  await expect(link).toBeHidden();
});

test("the home leads to the events page, which can be searched", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Browse events" }).click();
  await expect(page).toHaveURL(/\/events$/);
  await expect(page.getByRole("heading", { level: 1, name: "Events" })).toBeVisible();
  const event = page.getByRole("link", { name: new RegExp(EVENT) });
  const search = page.getByRole("searchbox", { name: "Search events" });
  await search.fill("mendoza");
  await expect(event.first()).toBeVisible();
  await search.fill("no such event");
  await expect(event).toHaveCount(0);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(event.first()).toBeVisible();
});

test("a cancelled event: no resale, the seller unlists, then refund and burn together", async ({ browser }) => {
  const seller = await signInAs(browser, "Participant A");
  await seller.goto("/events");
  await seller.getByRole("link", { name: /Mutant Ink/ }).first().click();
  await seller.getByRole("button", { name: "Buy ticket" }).click();
  await seller.getByRole("link", { name: "Open it" }).click();
  await seller.waitForURL(/\/me\/tickets\//);
  const ticketUrl = seller.url();
  const policy = new URL(ticketUrl).pathname.split("/")[3]!;
  await seller.getByLabel(/Price \(ADA\)/).fill("5");
  await seller.getByRole("button", { name: "List for resale" }).click();
  await expect(seller.getByText("Listed for resale.", { exact: true })).toBeVisible();

  const org = await signInAs(browser, "Organizer");
  org.on("dialog", (d) => void d.accept());
  await org.goto(`/organizer/${policy}`);
  await org.getByRole("button", { name: "Cancel event" }).click();
  await expect(org.getByText(/Event cancelled/)).toBeVisible();

  // Nobody can buy the listed ticket any more.
  const buyer = await signInAs(browser, "Participant B");
  await buyer.goto(`/events/${policy}`);
  await expect(buyer.getByText(/Closed: the event was cancelled/)).toBeVisible();
  await expect(buyer.getByRole("button", { name: "Buy", exact: true })).toHaveCount(0);

  // The seller is told to unlist before claiming.
  await seller.goto("/me/tickets");
  await expect(seller.getByText(/claim your refund, and unlist it/)).toBeVisible();
  await seller.goto(ticketUrl);
  await expect(seller.getByRole("button", { name: /^Claim refund \(/ })).toBeDisabled();
  await seller.getByRole("button", { name: "Unlist my ticket" }).click();
  await seller.getByRole("button", { name: "Claim refund and burn the ticket" }).click();
  await expect(seller.getByText(/Refund claimed and ticket burned/)).toBeVisible();
  await seller.goto("/me/tickets");
  await expect(seller.getByText("Burned", { exact: true })).toBeVisible();
});

test("the organizer changes the event's cover, and everyone sees the new one", async ({ browser }) => {
  const org = await signInAs(browser, "Organizer");
  await org.goto("/organizer");
  await org.getByRole("link", { name: /Ghost Arcade/ }).first().click();
  await org.waitForURL(/\/organizer\/[0-9a-f]+/);
  const policy = new URL(org.url()).pathname.split("/")[2]!;
  const cover = org.getByRole("img", { name: "Event cover preview" });
  const before = await cover.getAttribute("src");
  await expect(org.getByRole("button", { name: "Save pictures" })).toBeDisabled();
  await org.getByLabel("Change event cover").setInputFiles("public/apple-touch-icon.png");
  await org.getByRole("button", { name: "Save pictures" }).click();
  await expect(org.getByText(/Saved\. Everyone sees the change/)).toBeVisible();
  await expect(cover).not.toHaveAttribute("src", before!);
  const after = (await cover.getAttribute("src"))!;
  expect(after).toContain("/image?v=");

  const guest = await signInAs(browser, "Participant A");
  await guest.goto(`/events/${policy}`);
  await expect(guest.locator(`img[src="${after}"]`)).toBeVisible();
  await org.setViewportSize({ width: 375, height: 812 });
  if (process.env.SHOT) await org.screenshot({ path: process.env.SHOT, fullPage: true });
});
