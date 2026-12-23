# §26. The company's rules win over Writ's own (user decision, 2026-12-23)

- **Rule.** Where a company's voice, voice memory, format profile or visual style differs from a rule written into Writ's prompts,
  the company wins. What the writer asks for or has planned for the piece comes before both.
- **Why.** The first case was headings: Writ said "never a question", one company's voice asked for questions, and drafts switched
  between the two.
- **What stays fixed.** Facts, figures, names, quotes and links come only from the research, the notes, the piece and the writer, never from
  examples in the voice or style documents, so a rule such as "support every
  claim with hard numbers" never lets the AI make one up. The task's limits, heading levels, output fields and exact copies stay too.
- **How.** One shared text, `COMPANY_RULES_NOTE` in `supabase/functions/ai/writing/common.ts`, is added last to the prompts that
  receive the company's rules: AI draft, revise, Reads well, outline (conversation, build and structure) and image prompts. It is
  added to a company's own version of a prompt as well. The connector has the same text (`COMPANY_RULES` in
  `mcp-server/src/prompts.ts`).
- **Outline.** The outline tasks now also receive the core voice and voice memory, for headings and structure.
- **Image text.** §25 says text is never generated inside the image. That stays the default, but a company's visual style can now ask for it.
- **Not done yet.** Talking points and the SEO/GEO fixes do not receive the voice, so they cannot follow it.
