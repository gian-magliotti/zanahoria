// A wallet found by email is shown to the organizer (name, email, short key
// hash) and only becomes the staff row's wallet once they confirm it.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StaffRow } from "@/lib/event-form";

const PKH = "ab".repeat(28);
const lookupUser = vi.hoisted(() => vi.fn());
vi.mock("@/lib/config", () => ({ NETWORK: "preprod" }));
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  http: { lookupUser, inviteResult: vi.fn(), createInvite: vi.fn() },
}));

import { StaffEditor } from "@/components/staff-editor";
import { ApiError } from "@/lib/api";

afterEach(cleanup);

let latest: StaffRow[] = [];
function Harness() {
  const [rows, setRows] = useState<StaffRow[]>([{ pkh: "", percent: "10", name: "", role: "" }]);
  latest = rows;
  return <StaffEditor rows={rows} onChange={(u) => setRows(u)} errors={[]} touched={false} />;
}

describe("staff editor: add by email", () => {
  it("shows the wallet found and waits for the organizer to confirm it", async () => {
    lookupUser.mockResolvedValue({ walletPkh: PKH, displayName: "Juan", email: "juan@example.com" });
    render(<Harness />);
    const input = screen.getByPlaceholderText(/juan@gmail.com/);
    fireEvent.change(input, { target: { value: "juan@example.com" } });
    fireEvent.blur(input);
    const add = await screen.findByRole("button", { name: "Add this wallet" });
    expect(screen.getByText("Juan")).toBeTruthy();
    expect(screen.getByTitle(PKH).textContent).toBe("ababab…abab");
    expect(latest[0]!.pkh).toBe("");
    fireEvent.click(add);
    await waitFor(() => expect(latest[0]!.pkh).toBe(PKH));
    expect(latest[0]!.name).toBe("Juan");
    expect(screen.getByText(/Juan \(juan@example.com\) · wallet ababab…abab/)).toBeTruthy();
  });

  it("an unknown or unverified email points to the invite link", async () => {
    lookupUser.mockRejectedValue(new ApiError(404, "No Carrot account has verified that email. Send them an invite link instead."));
    render(<Harness />);
    const input = screen.getByPlaceholderText(/juan@gmail.com/);
    fireEvent.change(input, { target: { value: "maria@example.com" } });
    fireEvent.blur(input);
    await waitFor(() => expect(latest[0]!.issue).toMatch(/invite link/));
    expect(screen.queryByRole("button", { name: "Add this wallet" })).toBeNull();
    expect(latest[0]!.pkh).toBe("");
  });
});
