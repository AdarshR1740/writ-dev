import { describe, expect, it } from "vitest";
import { shownWords, timesIn, wordsOf } from "./passages";

describe("wordsOf", () => {
  it("gives the words as they show, without Markdown signs", () => {
    expect(wordsOf("## A *title*\n\nOne **bold** [link](https://a.example)\nline.\n\n- a\n- b\n\n> said\n\n| H | I |\n| --- | --- |\n| 1 | 2 |"))
      .toBe("A title One bold link line. a b said H I 1 2");
  });
});

describe("shownWords", () => {
  it.each([
    ["In a survey, **64% of pilots** stopped.", "In a survey, 64% of pilots stopped."],
    ["cut **in the middle", "cut in the middle"],
    ["- Budget: “unclear”.\n- It’s late.", "Budget: “unclear”. It’s late."],
    ["2026. Then it grew.", "2026. Then it grew."],
    ["It is 2\\*\\*10, **not", "It is 2**10, not"],
    ["5 \\* 3 and snake\\_case", "5 * 3 and snake_case"],
  ])("reads %j as people see it", (passage, words) => expect(shownWords(passage)).toBe(words));
});

describe("timesIn", () => {
  it.each([
    ["formatted in the text, plain in the passage", "Let it **release an order** now.", "release an order now", 1],
    ["formatted in the passage, plain in the text", "Let it release an order now.", "**release an order** now", 1],
    ["with one of its two signs", "Let it **release an order** now.", "it **release an", 1],
    ["cut after a sign", "Let it **release an order**, now.", "an order**, now", 1],
    ["with a link", "See [the rule](https://a.example/x) first.", "See [the rule](https://a.example/x) first", 1],
    ["with an email link", "Write to [jo@x.example](mailto:jo@x.example) today.", "Write to jo@x.example today.", 1],
    ["escaped by the editor", "Use snake\\_case &lt;now&gt;.", "Use snake_case <now>.", 1],
    ["in a list item", "- One owner\n- Two rules", "- Two rules", 1],
    ["over two items", "- One owner\n- Two rules", "One owner\n- Two rules", 1],
    ["in a quote", "> He said so.\n> Twice.", "said so. Twice", 1],
    ["in a table", "| Tool | Cost |\n| --- | --- |\n| A | 10 |", "A | 10", 1],
    ["over two paragraphs", "Costs fell.\n\nWe won.", "Costs fell.\n\nWe won.", 1],
    ["starting with a year", "It began in 2026. Then it grew.", "2026. Then it grew.", 1],
    ["not when only its year changed", "It fell. In 2027. Revenue fell.", "2026. Revenue fell.", 0],
    ["starting with a list number", "1. One owner\n2. Two rules", "2. Two rules", 1],
    ["with other quote marks", "It’s “done”.", "It's \"done\".", 1],
    ["twice", "We won. We won.", "We won.", 2],
    ["not there", "We won.", "We lost.", 0],
    ["empty", "We won.", " ", 0],
  ])("finds a passage %s", (_, text, passage, times) => expect(timesIn(text, passage)).toBe(times));

  it("is quick with a very long run of spaces", () => {
    const start = performance.now();
    timesIn("Some text.", `a${" ".repeat(200_000)}b`);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
