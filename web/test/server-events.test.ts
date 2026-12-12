import type { api } from "zanahoria-shared";
import { describe, expect, it } from "vitest";
import { eventJsonLd, eventSummary } from "@/lib/server-events";

const event = {
  eventPolicy: "ab".repeat(28),
  name: "</script><b>Night",
  description: "Line one\n\nline two " + "x".repeat(300),
  location: "Mar del Plata",
  imageUrl: null,
  ticketImageUrl: null,
  status: "OnSale",
  eventDate: Date.UTC(2026, 11, 20, 23),
} as unknown as api.EventDto;

describe("event link previews", () => {
  it("summarizes date, place and description in at most 200 characters", () => {
    const s = eventSummary(event);
    expect(s).toMatch(/^Dec 20, 2026, 11:00\sPM UTC · Mar del Plata\. Line one line two/);
    expect(s.length).toBeLessThanOrEqual(200);
  });

  it("cannot break out of the script tag", () => {
    const json = eventJsonLd(event);
    expect(json).not.toContain("<");
    expect(JSON.parse(json).name).toBe("</script><b>Night");
  });
});
