// @vitest-environment jsdom
import { cleanup, screen } from "@testing-library/react";
import { render as baseRender } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { MiniMarkdown } from "../lib/miniMarkdown";
import privacyRaw from "../../../PRIVACY.md?raw";
import termsRaw from "../../../TERMS.md?raw";
import { PrivacyPage, TermsPage } from "./LegalPage";

afterEach(cleanup);

describe("legal pages", () => {
  it("shows the privacy notice with its table and the admin access section", () => {
    baseRender(<MemoryRouter><PrivacyPage /></MemoryRouter>);
    expect(screen.getByRole("heading", { level: 1, name: "Writ privacy notice" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Writ admin access" })).toBeTruthy();
    expect(screen.getAllByRole("columnheader").map((c) => c.textContent)).toEqual(["Data", "Why", "Who can see it"]);
  });

  it("shows the terms and links to the privacy notice inside the app", () => {
    baseRender(<MemoryRouter><TermsPage /></MemoryRouter>);
    expect(screen.getByRole("heading", { level: 1, name: "Writ terms of service" })).toBeTruthy();
    const links = screen.getAllByRole("link", { name: "privacy notice" });
    expect(links[0].getAttribute("href")).toBe("/privacy");
  });
});

describe("MiniMarkdown", () => {
  it("never makes a link from an unsafe address", () => {
    baseRender(<MemoryRouter><MiniMarkdown source={"[x](javascript:alert(1)) and **bold**"} /></MemoryRouter>);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(screen.getByText("bold").tagName).toBe("STRONG");
  });
});

describe("notice source files", () => {
  // The renderer knows only a few constructs. This fails when a notice uses one it would show as plain text.
  it.each([["PRIVACY.md", privacyRaw], ["TERMS.md", termsRaw]])("%s uses only what the page can show", (_name, text) => {
    const unsupported = text.split("\n").filter((l) => /^#{3,}\s|^\s*\d+[.)]\s|^\s*>|^\s*[*+]\s|`|<[a-z]/i.test(l));
    expect(unsupported).toEqual([]);
  });
});
