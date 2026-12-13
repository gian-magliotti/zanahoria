// An event whose name was never saved needs it before it can have pictures.
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { api } from "zanahoria-shared";

const m = vi.hoisted(() => ({ register: vi.fn(), upload: vi.fn() }));
vi.mock("@/lib/api", () => ({ http: { uploadEventImage: m.upload }, registerNewEvent: m.register }));

import { EventPictures } from "@/components/event-pictures";

afterEach(cleanup);
const policy = "5d3bd615".repeat(7);
const event = (name: string) => ({ eventPolicy: policy, name, imageUrl: null, ticketImageUrl: null }) as api.EventDto;

it("saves the missing name of an event", async () => {
  const onSaved = vi.fn(async () => {});
  render(<EventPictures event={event("Event 5d3bd615")} onSaved={onSaved} />);
  const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText(/Event name/), { target: { value: " LOL Night " } });
  fireEvent.click(save);
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(m.register).toHaveBeenCalledWith({ eventPolicy: policy, name: "LOL Night" });
});

it("doesn't ask for the name of an event that has one", () => {
  render(<EventPictures event={event("LOL Night")} onSaved={async () => {}} />);
  expect(screen.queryByLabelText(/Event name/)).toBeNull();
});
