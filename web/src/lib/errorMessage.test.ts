import { describe, expect, it } from "vitest";
import { errorMessage } from "./supabase";

describe("errorMessage: account scheduled for deletion", () => {
  it("replaces the banned-user error with the plain sentence", () => {
    expect(errorMessage({ message: "User is banned" }))
      .toBe("This account is scheduled for deletion. Ask your owner to cancel it.");
    expect(errorMessage(new Error("user_banned")))
      .toBe("This account is scheduled for deletion. Ask your owner to cancel it.");
  });
});
