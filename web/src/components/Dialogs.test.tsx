// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DialogProvider, useDialogs } from "./Dialogs";

function Asker({ onAnswer }: { onAnswer: (ok: boolean) => void }) {
  const { confirm } = useDialogs();
  return <button type="button" onClick={async () => onAnswer(await confirm({ title: "Delete it?", message: "Gone for good.", confirmLabel: "Delete", danger: true }))}>ask</button>;
}

const ask = (answers: boolean[]) => {
  render(<DialogProvider><Asker onAnswer={(ok) => answers.push(ok)} /></DialogProvider>);
  fireEvent.click(screen.getByText("ask"));
};

describe("confirm dialog", () => {
  afterEach(cleanup);

  it("shows the question and answers true on the action button", async () => {
    const answers: boolean[] = [];
    ask(answers);
    expect(screen.getByRole("dialog", { name: "Delete it?" })).toBeTruthy();
    expect(screen.getByText("Gone for good.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(answers).toEqual([true]));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("answers false on Cancel", async () => {
    const answers: boolean[] = [];
    ask(answers);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(answers).toEqual([false]));
  });

  it("answers false on Escape", async () => {
    const answers: boolean[] = [];
    ask(answers);
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(answers).toEqual([false]));
  });

  it("settles the first question as false when a second one opens in the same tick", async () => {
    const answers: boolean[] = [];
    function Twice() {
      const { confirm } = useDialogs();
      return <button type="button" onClick={() => { void confirm({ title: "One?" }).then((ok) => answers.push(ok)); void confirm({ title: "Two?" }).then((ok) => answers.push(ok)); }}>twice</button>;
    }
    render(<DialogProvider><Twice /></DialogProvider>);
    fireEvent.click(screen.getByText("twice"));
    await waitFor(() => expect(answers).toEqual([false]));
    expect(screen.getByRole("dialog", { name: "Two?" })).toBeTruthy();
  });
});
