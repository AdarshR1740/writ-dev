// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// A call that waits until it is stopped, like a slow AI run.
vi.mock("../lib/supabase", async () => {
  const real = await vi.importActual<typeof import("../lib/supabase")>("../lib/supabase");
  return {
    ...real,
    callFunction: vi.fn((_name: string, _body: unknown, opts?: { signal?: AbortSignal }) =>
      new Promise((_resolve, reject) => opts?.signal?.addEventListener("abort", () => reject(new real.StoppedError())))),
  };
});

import { AiAction } from "./ui";

describe("AiAction stop", () => {
  afterEach(cleanup);

  it("shows Stop while running and a notice naming the action after it is pressed", async () => {
    const onDone = vi.fn();
    render(<AiAction label="Write the outline" payload={{ task: "x" }} onDone={onDone} />);
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Write the outline" }));
    fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
    await waitFor(() => expect(screen.getByText(/Stopped "Write the outline"/)).toBeTruthy());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    expect(onDone).not.toHaveBeenCalled();
  });
});
