// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Modal } from "./ui";

afterEach(cleanup);

function Host() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open it</button>
      <button type="button">Behind the dialog</button>
      {open && (
        <Modal title="Sure?" onClose={() => setOpen(false)}>
          <input aria-label="name" />
          <button type="button" autoFocus>Yes</button>
        </Modal>
      )}
    </>
  );
}

const tab = (shiftKey = false) => fireEvent.keyDown(document, { key: "Tab", shiftKey });

describe("Modal focus", () => {
  it("wraps Tab from the last control to the first, and Shift+Tab back", () => {
    render(<Host />);
    fireEvent.click(screen.getByRole("button", { name: "Open it" }));
    const close = screen.getByRole("button", { name: "Close" });
    const yes = screen.getByRole("button", { name: "Yes" });
    yes.focus();
    tab();
    expect(document.activeElement).toBe(close);
    tab(true);
    expect(document.activeElement).toBe(yes);
  });

  it("pulls focus back in when it is outside the dialog", () => {
    render(<Host />);
    fireEvent.click(screen.getByRole("button", { name: "Open it" }));
    screen.getByRole("button", { name: "Behind the dialog" }).focus();
    tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close" }));
  });

  it("gives focus back to the button that opened it, on Escape and on Close", () => {
    render(<Host />);
    const opener = screen.getByRole("button", { name: "Open it" });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);

    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(document.activeElement).toBe(opener);
  });
});
