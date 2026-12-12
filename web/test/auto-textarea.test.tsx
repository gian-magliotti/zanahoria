import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { AutoTextarea } from "@/components/auto-textarea";

afterEach(cleanup);

it("follows the text height and stops at the cap", () => {
  render(<AutoTextarea aria-label="Description" maxHeight={200} defaultValue="" />);
  const el = screen.getByLabelText("Description") as HTMLTextAreaElement;
  let content = 120;
  Object.defineProperty(el, "scrollHeight", { get: () => content });
  fireEvent.input(el, { target: { value: "two\nlines" } });
  expect(el.style.height).toBe("120px");
  expect(el.style.overflowY).toBe("hidden");
  content = 900;
  fireEvent.input(el, { target: { value: "many\nlines" } });
  expect(el.style.height).toBe("200px");
  expect(el.style.overflowY).toBe("auto");
});
