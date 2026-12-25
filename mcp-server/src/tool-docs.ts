/**
 * What each tool and prompt does, in plain words for a person (the descriptions Claude reads are written for Claude).
 * Parameters come from the tools themselves, so they can't go stale. This file is the only part written by hand, and a test
 * fails when a tool or prompt exists without an entry here, so the reference stays complete as the server grows.
 *
 * `npm run docs:update` regenerates docs/TOOLS.md and the page in the Writ app ("Writ in Claude") from the live server.
 */

/** reads: changes nothing. saves: writes data the writer can still edit. creates: makes something new. moves the piece on: ends a step. */
export type Effect = "reads" | "saves" | "creates" | "moves the piece on";

export interface ToolDoc {
  group: string;
  /** One sentence: what it does. */
  summary: string;
  /** When Claude uses it. */
  when: string;
  effect: Effect;
}

/** The order the groups are shown in: the order of the work. */
export const GROUPS = [
  "Look things up",
  "Set up the company",
  "What the company knows",
  "Start a piece and its scope",
  "Research",
  "Outline",
  "Sections",
  "Image prompts",
  "Final checks",
  "Export",
  "Finished pieces",
] as const;

export const TOOL_DOCS: Record<string, ToolDoc> = {
  // --- Look things up
  writ_list_pieces: { group: "Look things up", effect: "reads", summary: "Lists your pieces with their code, version, title, stage and company, most recently updated first. It can also list only the finished pieces that are due for review.", when: "At the start of a chat, when you name a piece, or when you ask what is due for review." },
  writ_get_piece: { group: "Look things up", effect: "reads", summary: "A piece's brief, its scope, and its outline with each section's id, level, status and word count. It also shows the versions, the review date, and the pieces it was made from or made into.", when: "Before working on a piece, and after changing it, to see where it stands." },
  writ_get_section: { group: "Look things up", effect: "reads", summary: "Everything needed to write one section: its purpose, the outline around it, the talking points with evidence, the approved research with links, and the current text.", when: "Before drafting or checking a section." },
  writ_get_voice: { group: "Look things up", effect: "reads", summary: "How the company writes: core voice, the format's style profile, audience, positioning and the rules learned from past edits.", when: "Before drafting, so the text sounds like the company." },
  writ_get_setup: { group: "Look things up", effect: "reads", summary: "Where you stand: your companies, their formats, how much of the house file is filled in, and how many pieces each has.", when: "At the start of onboarding or a new piece." },
  writ_get_context_documents: { group: "Look things up", effect: "reads", summary: "The text of the house-file documents: ideal customer, core voice, positioning and strategy notes. It also lists the style profiles of your formats, and gives the text of one.", when: "To read or improve the house file or a style profile." },
  writ_get_research: { group: "Look things up", effect: "reads", summary: "A piece's (or one section's) research items with their status, sources and whether the quote was checked.", when: "When reviewing or reusing research." },
  writ_get_check_input: { group: "Look things up", effect: "reads", summary: "Everything one check needs, numbered the way the save tools expect: the outline's alignment check, a section's checks, or the final checks.", when: "Right before running a check." },
  writ_get_image_prompt_input: { group: "Look things up", effect: "reads", summary: "Everything needed to write a piece's image prompts: the caption, the idea, your Visual style document, and any prompts already saved.", when: "Before writing image prompts." },
  writ_check_piece: { group: "Look things up", effect: "reads", summary: "A health check: what you will see on each step of the piece in Writ right now, and anything that looks wrong or stuck.", when: "After saving an outline, reopening something or finishing a step. Claude tells you about every problem it reports." },

  writ_search_material: { group: "Look things up", effect: "reads", summary: "Searches your company's own material by words: finished pieces, cards, the house file, approved research and the source library. It says where each passage comes from, and which cards are internal.", when: "When you ask what the company has said or knows about a subject." },
  writ_list_knowledge: { group: "Look things up", effect: "reads", summary: "Lists your company's cards, voice rules or library sources. It marks a source that has no saved text.", when: "Before correcting or removing one, or to see what is there already." },
  writ_get_source: { group: "Look things up", effect: "reads", summary: "The saved text of one library source, in parts when it is long.", when: "When Claude needs the exact words of a source." },

  // --- Finished pieces
  writ_get_finished_piece: { group: "Finished pieces", effect: "reads", summary: "A signed-off piece as a whole: its text, scope and approved research, with the source and date of each fact.", when: "Before checking whether a piece is still accurate, starting a new version, or planning new pieces from it." },
  writ_confirm_still_accurate: { group: "Finished pieces", effect: "saves", summary: "Records your decision that a finished piece is still accurate, with a note on what was checked, and sets the next review date.", when: "After Claude showed what it checked, and you say that the piece still holds." },
  writ_revise_piece: { group: "Finished pieces", effect: "creates", summary: "Starts a new version of a finished piece. A small correction opens only the sections you name. A full revision starts at the scope again. The signed-off version stays as it is.", when: "When a finished piece has to change. Claude first says what the new version means, and starts it after your yes." },
  writ_save_repurpose_plan: { group: "Finished pieces", effect: "saves", summary: "Saves a plan for new pieces from finished ones: split, adapt or combine. It makes no piece, and you can change it.", when: "When you want to use a finished piece again." },
  writ_create_from_plan: { group: "Finished pieces", effect: "creates", summary: "Creates the pieces of the plan you saw, with their approved research and links to the sources. It creates all of them, or none.", when: "After you approve the plan." },

  // --- Set up the company
  writ_create_company: { group: "Set up the company", effect: "creates", summary: "Creates your company in Writ and makes you its owner. Only a client owner, or an owner or editor of one of your client's companies, can add one. A company can't be deleted from here, so the name is confirmed first.", when: "During onboarding, after you approve the name." },
  writ_add_formats: { group: "Set up the company", effect: "saves", summary: "Switches on Writ's standard formats (blog, LinkedIn, case study, carousels, scripts, newsletter and more). Formats you already have are skipped. Editors only.", when: "During onboarding, with the company." },
  writ_save_context_document: { group: "Set up the company", effect: "saves", summary: "Saves one house-file document (ideal customer, core voice, positioning, strategy notes), or the style profile of one format. It will not replace existing text unless you agreed.", when: "When you approve a house-file document drafted in chat." },

  // --- What the company knows
  writ_save_cards: { group: "What the company knows", effect: "saves", summary: "Saves insight and data cards, up to 15 at a time, or corrects saved ones. A card is internal unless you say that it can be quoted. A card that is there already is skipped. Cards are deleted only in Writ.", when: "After you approve the cards that Claude made from a transcript, notes or your own words." },
  writ_save_voice_rules: { group: "What the company knows", effect: "saves", summary: "Adds, corrects or removes the rules that every draft follows, such as \"never say leverage\". A rule that somebody changed meanwhile is left alone.", when: "When you state a rule in the chat and approve its exact text." },
  writ_save_source: { group: "What the company knows", effect: "saves", summary: "Puts a link or a text in your source library. Writ reads the page of a link itself. It can also change a source's tags, or take it out of the library, which keeps the source.", when: "When you want to keep a report, an article or a text for later pieces." },

  // --- Start a piece and its scope
  writ_start_piece: { group: "Start a piece and its scope", effect: "creates", summary: "Creates a new piece from the brief; Writ assigns its code.", when: "After you confirm the brief." },
  writ_update_brief: { group: "Start a piece and its scope", effect: "saves", summary: "Changes the brief after the start: topic, goal, audience, keyword, title and the extra fields. Not while the outline is confirmed, and not after sign-off. The scope, research and text stay as they are.", when: "When the idea changes after the piece was started." },
  writ_reopen_step: { group: "Start a piece and its scope", effect: "moves the piece on", summary: "Goes back to the scope, the research or the outline. It first says what that affects, and does it only on your yes. Nothing is deleted, but the steps have to be confirmed again.", when: "When you change your mind about an earlier step." },
  writ_save_scope: { group: "Start a piece and its scope", effect: "saves", summary: "Saves the scope draft: the one question the piece answers and the points it should include. Works only while the scope step is open.", when: "When you have agreed the scope in chat." },
  writ_confirm_scope: { group: "Start a piece and its scope", effect: "moves the piece on", summary: "Confirms the scope, which moves the piece on to research.", when: "Only after you approve the scope." },

  // --- Research
  writ_add_research: { group: "Research", effect: "saves", summary: "Saves findings Claude found with their sources, for you to review: from the web, from your cards or from your library. A source that you saw and agreed to is saved as approved, also while a section is being written. Writ then looks for each quote on its page and says whether it is there.", when: "After searching your company's material and the web, for the piece or for one section." },
  writ_check_quotes: { group: "Research", effect: "saves", summary: "Looks for quotes on the pages they come from, and says for each: found, not found, or the page could not be read. It can also put the right words in place of a wrong quote. Uses no AI.", when: "To check quotes again, or to correct one that was not found." },
  writ_review_research: { group: "Research", effect: "saves", summary: "Records your approve or reject decision on each research item.", when: "When you have reviewed the findings." },
  writ_add_expert_answer: { group: "Research", effect: "saves", summary: "Saves something you know from your own work as an insight card, and adds it to the piece's approved research. Refused, with a clear message, while someone is editing the research in Writ.", when: "When you tell Claude something only you or your company can know." },
  writ_complete_research: { group: "Research", effect: "moves the piece on", summary: "Finishes the research step, which moves the piece on to the outline.", when: "Only after you approve." },

  // --- Outline
  writ_save_outline: { group: "Outline", effect: "saves", summary: "Saves the outline: sections in order, each with a heading, a line of direction and the scope points it serves, and (for free outlines) sub-headings. For a post it saves the beats instead: a name and a line for each part. Sections you keep keep their text and research. Refused, with a clear message, while the writer is editing it in Writ.", when: "When you have agreed the outline." },
  writ_confirm_outline: { group: "Outline", effect: "moves the piece on", summary: "Confirms the outline, which moves the piece on to writing. Refused, with a clear message, while the writer is editing it in Writ.", when: "Only after you approve the outline." },
  writ_save_alignment_check: { group: "Outline", effect: "saves", summary: "Saves the outline's alignment check: whether it still matches your idea and answers the core question, with at most 6 things to look at. It only advises. Refused, with a clear message, when the outline, scope or brief changed after Claude read it, or while the writer is editing the outline in Writ.", when: "When Claude has checked the outline, before it shows it to you." },

  // --- Sections
  writ_use_research: { group: "Sections", effect: "saves", summary: "Copies approved piece research into a section so its talking points can cite it.", when: "Before preparing a section." },
  writ_save_section_points: { group: "Sections", effect: "saves", summary: "Saves a section's talking points, then has Writ finish the section's research step and confirm its brief. That moves the section to writing, so it is ready to draft. Refused, with a clear message, while the writer is editing it in Writ.", when: "When the points for a section are agreed." },
  writ_save_section_draft: { group: "Sections", effect: "saves", summary: "Saves a drafted section as an AI draft for you to review in Writ. It becomes the section's text only if you have written none (or the text is still exactly the previous AI draft, untouched), and never overwrites text you wrote, unless you say yes to it. Refused, with a clear message, while the writer is editing it in Writ.", when: "After Claude drafts a section." },
  writ_save_section_checks: { group: "Sections", effect: "saves", summary: "Saves a section's grammar, fact and scope check results, stamped with the text version they were run on.", when: "After Claude checks a section." },

  // --- Image prompts
  writ_save_image_prompts: { group: "Image prompts", effect: "saves", summary: "Saves three tool-neutral image prompts (literal, metaphor, graphic) for you to review, edit and copy on the Image prompts step. They are recorded as AI-written. One kind can be redone on its own. Works only when the step is switched on for the format.", when: "After you approve the prompts Claude wrote." },

  // --- Final checks
  writ_save_final_checks: { group: "Final checks", effect: "saves", summary: "Saves the final scope check and the final SEO/GEO check for the whole piece, with the meta title and description.", when: "Before your review of the whole piece, and again after your last change." },
  writ_mark_sections: { group: "Sections", effect: "saves", summary: "Marks sections as written, or opens them again. A section that changed after Claude read it is left alone and reported.", when: "When you approve a section's text, or want to change one that is marked as written." },
  writ_record_customer_approval: { group: "Final checks", effect: "saves", summary: "Records that the customer approved the piece, and who it was. Only for formats that ask for it.", when: "When you tell Claude that the customer approved." },
  writ_get_sign_off: { group: "Final checks", effect: "reads", summary: "The whole text, what still blocks sign-off, what is worth a look, and the record of how the piece was made.", when: "Before you sign a piece off." },
  writ_sign_off: { group: "Final checks", effect: "moves the piece on", summary: "Signs the piece off in your name. The text is final after it; a later change makes a new version. Refused when anything still blocks it, or when the text changed after Claude showed it to you. The history says that it was done through the app.", when: "Only after you say yes to signing off this piece." },

  // --- Workflows
  writ_get_workflow: { group: "Look things up", effect: "reads", summary: "The steps, the writing rules and the questions of a workflow. The same text as the commands below, for an AI app that does not show commands.", when: "Before a piece is started, written, finished or exported, in an app without commands." },

  // --- Export
  writ_export_piece: { group: "Export", effect: "saves", summary: "Gives the finished text of a signed-off piece as Markdown or HTML, the same text as the export in Writ. The export is noted in the piece's history.", when: "When you want the text of a finished piece." },
  writ_send_to_wordpress: { group: "Export", effect: "creates", summary: "Sends a signed-off piece to your company's connected WordPress site as a draft. It never publishes, and it goes only to the site that you agreed to.", when: "Only after you say yes to sending it to that site." },
};

export interface PromptDoc {
  /** How you start it in Claude. */
  command: string;
  summary: string;
  how: string;
}

export const PROMPT_DOCS: Record<string, PromptDoc> = {
  new_piece: {
    command: "/writ:new_piece",
    summary: "Takes a piece from idea to sign-off: the brief, scope, research, outline, each section's talking points and draft, the final checks and the sign-off.",
    how: "Claude does each step first, then shows it and asks you once. It only confirms a step when you approve. It signs the piece off only after you say yes to that. You can stop at any step and carry on later, here or in Writ.",
  },
  finish_piece: {
    command: "/writ:finish_piece",
    summary: "Takes a piece that has its text to sign-off: a review of the whole piece, the final checks and the sign-off.",
    how: "Give it the piece code. Use it to carry on with a piece that you started earlier, in chat or in Writ.",
  },
  keep_current: {
    command: "/writ:keep_current",
    summary: "Checks a finished piece against its sources and newer facts, then confirms it or starts a corrected version.",
    how: "Give it a piece code, or leave it out to see what is due for review. Claude shows each doubtful claim with its source. You decide: still accurate, a small correction, or a full revision.",
  },
  repurpose: {
    command: "/writ:repurpose",
    summary: "Makes new pieces from finished ones: split one into several, adapt one to another format, or combine several.",
    how: "Name the source and the format. Claude shows the whole plan with the research behind each piece, and creates the pieces only when you approve it.",
  },
  onboarding: {
    command: "/writ:onboarding",
    summary: "A guide to what you can do with Writ in Claude, then a walk through creating your company and building your house file.",
    how: "Start here if you're new. It checks where you stand and takes you through what is left, saving each document only when you approve it.",
  },
  add_knowledge: {
    command: "/writ:add_knowledge",
    summary: "Turns a transcript, notes, a link or a rule into insight cards, library sources or voice rules, and saves them to Writ.",
    how: "Paste the material or the link. Claude shows what it would save, with what is internal and what can be quoted, and saves only what you approve. The transcript itself is not kept.",
  },
  write_image_prompts: {
    command: "/writ:write_image_prompts",
    summary: "Writes three image prompts for a piece's caption, against your visual style, and saves them to Writ.",
    how: "Give it the piece code. Claude shows the three prompts, takes your changes, and saves them only when you approve. You edit and copy them on the Image prompts step in Writ.",
  },
  write_section: {
    command: "/writ:write_section",
    summary: "Drafts one prepared section from its talking points and approved research, in the company's voice, and saves it to Writ.",
    how: "Give it the piece code and the section id. It follows Writ's drafting rules: approved research only, sources linked in line, headings that organise the section.",
  },
};
