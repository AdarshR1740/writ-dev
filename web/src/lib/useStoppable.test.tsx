// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StoppedError } from "./supabase";
import { useStoppable } from "./useStoppable";
import { StopButton, StopNotice } from "../components/ui";

let signalSeen: AbortSignal | null = null;

function Demo({ fail }: { fail?: boolean }) {
  const s = useStoppable();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function run() {
    setBusy(true);
    const signal = s.begin();
    signalSeen = signal;
    try {
      await new Promise((_, reject) => signal.addEventListener("abort", () => reject(fail ? new Error("boom") : new StoppedError())));
    } catch (e) {
      if (!s.handleStop(e, "Stopped the demo. Nothing changed.")) setErr((e as Error).message);
    } finally { setBusy(false); }
  }
  return <div><button type="button" onClick={run}>go</button>{busy && <StopButton onClick={s.stop} />}<StopNotice>{s.notice}</StopNotice><span>{err}</span></div>;
}

describe("useStoppable", () => {
  afterEach(cleanup);

  it("shows the stop notice (as a status) when the action is stopped", async () => {
    render(<Demo />);
    fireEvent.click(screen.getByText("go"));
    fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Stopped the demo"));
  });

  it("does not treat another error as a stop", async () => {
    render(<Demo fail />);
    fireEvent.click(screen.getByText("go"));
    fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
    await waitFor(() => expect(screen.getByText("boom")).toBeTruthy());
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("aborts a running action when the page is left", async () => {
    const { unmount } = render(<Demo />);
    fireEvent.click(screen.getByText("go"));
    await screen.findByRole("button", { name: "Stop" });
    unmount();
    expect(signalSeen?.aborted).toBe(true);
  });
});
