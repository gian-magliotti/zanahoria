// Help icon next to section titles: closed by default, opens on click with an
// explanation of each field, closes with Escape or a second click.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { InfoTip } from "@/components/info-tip";

afterEach(cleanup);

const items = [
  { term: "Ticket price", text: "What a buyer pays you per ticket." },
  { term: "Payout date", text: "From this day the money can be split." },
];

describe("InfoTip", () => {
  it("explains each field on click and closes with Escape", () => {
    render(<InfoTip label="On-chain rules" items={items} />);
    const btn = screen.getByRole("button", { name: "About On-chain rules" });
    expect(screen.queryByText("What a buyer pays you per ticket.")).toBeNull();
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Ticket price")).toBeTruthy();
    expect(screen.getByText("From this day the money can be split.")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText("Ticket price")).toBeNull();
  });

  it("a second click closes it", () => {
    render(<InfoTip label="After the event" items={items} />);
    const btn = screen.getByRole("button", { name: "About After the event" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(screen.queryByText("Payout date")).toBeNull();
  });

  it("opens as a pop-up outside the section, locks the page scroll and gives the focus back", () => {
    const { container } = render(<InfoTip label="Entry" items={items} />);
    const btn = screen.getByRole("button", { name: "About Entry" });
    fireEvent.click(btn);
    const dialog = screen.getByRole("dialog", { name: "Entry" });
    expect(container.contains(dialog)).toBe(false);
    expect(document.documentElement.classList.contains("modal-open")).toBe(true);
    const close = screen.getByRole("button", { name: "Close help" });
    expect(document.activeElement).toBe(close);
    fireEvent.click(close);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.documentElement.classList.contains("modal-open")).toBe(false);
    expect(document.activeElement).toBe(btn);
  });
});
