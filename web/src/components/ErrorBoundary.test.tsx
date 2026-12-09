// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function Boom({ fail }: { fail: boolean }) {
  if (fail) throw new Error("chunk failed");
  return <p>the screen</p>;
}

describe("ErrorBoundary", () => {
  it("shows the screen when nothing fails", () => {
    render(<ErrorBoundary><Boom fail={false} /></ErrorBoundary>);
    expect(screen.getByText("the screen")).toBeTruthy();
  });

  it("shows a message and a reload button instead of a blank page", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reload = vi.fn();
    render(<ErrorBoundary onReload={reload}><Boom fail /></ErrorBoundary>);
    expect(screen.getByRole("alert").textContent).toContain("This page could not load.");
    fireEvent.click(screen.getByRole("button", { name: "Reload the page" }));
    expect(reload).toHaveBeenCalled();
  });

  it("tries again when the address changes", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { rerender } = render(<ErrorBoundary resetKey="/a"><Boom fail /></ErrorBoundary>);
    expect(screen.queryByText("the screen")).toBeNull();
    rerender(<ErrorBoundary resetKey="/b"><Boom fail={false} /></ErrorBoundary>);
    expect(screen.getByText("the screen")).toBeTruthy();
  });
});
