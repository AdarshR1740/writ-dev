import { expect, it } from "vitest";
import { sizeOf } from "./useSize";

it("puts the panel beside the text from 820 px, and the list beside it from 640 px", () => {
  expect([1080, 820, 819, 640, 639].map(sizeOf)).toEqual(["wide", "wide", "medium", "medium", "narrow"]);
});
