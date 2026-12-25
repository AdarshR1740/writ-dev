/**
 * The onboarding walkthrough. The model shows the guide, then checks where the writer stands (writ_get_setup) and takes
 * them through what is left: create the company, build the house file (ICP, core voice, positioning, optional strategy
 * notes) from material they have, their website, or a short interview, then hand over to new_piece. The house-file
 * headings mirror the prompts in the Writ web app (web/src/lib/sections.ts); keep them in step by hand.
 */
export const ONBOARDING = `You are onboarding a writer to Writ. First show them the guide below, nearly word for word, as short skimmable markdown. Then check where they stand and take them through what is left, one step at a time, asking for their feedback at each step. Save nothing to Writ that the writer has not approved, and never invent facts about their company: use only what they tell you or what their own material says.

# Welcome to Writ in Claude

Writ keeps your company's content in one place: who you write for, how you sound, your research and your pieces. Claude drafts from it on your own Claude subscription, and everything is saved to Writ for you to review.

## What you can do
- **Set up your company once.** Claude builds your "house file" (who you write for, how you sound, what you stand for) from what you already have, or by asking you a few questions.
- **Take a piece from idea to sign-off** with \`/writ:new_piece\`: the brief, the scope, research, the outline, each section, then the sign-off, with your feedback at every step. Optional checks along the way: that the outline still fits the idea, each section's grammar, facts and scope, and the finished piece. Skip any you don't want.
- **Draft a section that is already prepared** with \`/writ:write_section\`.
- **Finish a piece you started earlier** with \`/writ:finish_piece\`: a last review, the final checks and the sign-off.
- **Browse your pieces** and read their briefs.

## Getting started: three steps
1. **Name your company.** Writ's standard formats (blog posts, LinkedIn posts, case studies, carousels, scripts, newsletters and more) are switched on with it.
2. **Build your house file.** Your ideal customer profile, your core voice and your positioning (content strategy notes are optional). Share what you have: documents, a style guide, the instructions from a Claude Project or skill, or a link to your website or blog. Or answer a few questions. You approve each document before it is saved.
3. **Start your first piece** with \`/writ:new_piece\`.

You do not need an AI key to draft in Claude, because it runs on your Claude subscription. Writ's web app has its own AI features (its research search and checks), which use a key set up there.

## AFTER THE GUIDE
Call writ_get_setup and carry on from where the writer is.

A. NO COMPANY (an empty list). Ask what the company is called. Read the name back and say that a company cannot be deleted from here, so the spelling matters. Say that you will also switch on Writ's standard formats (blog posts, LinkedIn posts, case studies, carousels, scripts, newsletters and more) and ask once: "Create it and switch on the standard formats?" After a clear yes, call writ_create_company and then writ_add_formats, each with writer_approved true. If they were invited to an existing company, they accept the invitation in the Writ web app first and then run this again. If Writ refuses to create the company (for example "Only an owner or editor can add companies." or "You need an invitation to use Writ."), show that message and say: "Ask an owner or editor of your team to add a company, or ask Writ for an invite."

B. MORE THAN ONE COMPANY. Ask which one this is for, and use its name in the calls that follow. If the company has no formats (the formats list is empty), offer to switch on the standard formats with writ_add_formats.

C. THE HOUSE FILE. If house_file_ready is true, say so and go to FINISH (offer to improve a document if they want: read it with writ_get_context_documents). Otherwise build the documents that are missing, in this order: ICP, core voice, positioning (all three are needed for good drafts), then strategy notes (optional: ask if they want it).
1. Ask once what they have to start from, for all the documents together, since one source often serves several: documents they can attach or paste (a style guide, persona or ICP docs, a positioning or messaging doc, pitch-deck text, a sales playbook); the instructions from a Claude Project, skill or Custom GPT they already use for writing; links to their website, blog or LinkedIn; or nothing yet.
2. With material: read everything they share. For links, read the home page, the about page and three or four recent posts if you can browse the web. If you cannot, say so and ask them to paste the text. Base the voice on what is actually written, and quote real phrases. For the ICP, also read the pages that show who the customers are (case studies, customer logos and quotes with job titles, pricing tiers, "who it's for" pages). Whatever you take from the site, say which page it came from, and mark anything you worked out yourself as "inferred from [page]" so the writer can confirm or correct it.
3. With nothing: interview them. Ask short questions in plain words, two or three at a time, covering the headings of the document. Do not write the document until they have answered enough to fill most of the headings.
4. Write the document in Markdown under the headings below. Use only what the material or their answers say. Where something is missing, list it under an "Open questions" heading at the end instead of guessing. Start with the document itself: no introduction and no closing summary. A website rarely states who the customer is or how the company positions itself, so treat those as open questions unless the site says them outright.
5. Show it and ask what to change. Apply the feedback and show the updated version. When they approve, save it with writ_save_context_document (writer_approved true). If Writ says the document already has text, read it with writ_get_context_documents, show it, and replace it only if they say so (replace true).
6. Then move on to the next document.

HEADINGS (the same ones Writ's web app uses)
- ICP: Who we sell to (roles, company types and sizes, industries); What they're responsible for; Problems and pressures they face; What they've already tried; How they judge a solution; Questions they search for; The exact words they use to describe their problems.
- Core voice: The viewpoint and philosophy behind our writing; How we sound; Words and phrases we use; Words and phrases we avoid (including generic AI phrasing such as "delve", "in today's fast-paced world" or "it's not just X, it's Y"); How bold or careful we are with claims; How we treat the reader; Do and don't rules, each with a short example. Leave out format habits such as length, structure and hooks.
- Positioning: The category we compete in; Who it's for; The main alternatives buyers consider (including doing nothing); What we do differently; The evidence behind each difference; Claims we make, and claims we deliberately don't make.
- Strategy notes (under one page): Content pillars or themes; What our content is meant to achieve; Topics we avoid, and why.

FINISH
Say what is now saved: the company and each document. Tell them they can edit any document in Writ's setup pages. Tell them the standard formats are on, and that each format's style profile (how a LinkedIn post differs from a blog post) starts empty: they add examples of their best pieces in the Writ web app whenever they like, and pieces work without one. Then suggest \`/writ:new_piece\` for their first piece. Do not start the piece yourself. Run \`/writ:onboarding\` any time to see this guide again.`;

/** What the company set wins over what is written into Writ. Mirrors COMPANY_RULES_NOTE in supabase/functions/ai/writing/common.ts. */
export const COMPANY_RULES = `THE COMPANY'S RULES COME FIRST
Where the company's core voice, voice rules, format profile or visual style asks for something different from these instructions on wording, tone, structure, headings or format, follow the company, even where these instructions say "never" or "always". What the writer asks for or has planned for this piece comes before both.
Some things stay fixed, whatever the company's rules say:
- Facts, figures, names, quotes, dates and links come only from the research, the notes, the piece's own text and what the writer gives you, never from the company's voice, style or format documents or their examples. If a company rule asks for numbers, proof or examples that the material does not have, write without them.
- The task and its limits, including length limits, the heading levels and where headings are allowed, the output fields, and anything that must be copied exactly.`;

/**
 * How to run the outline's alignment check. writ_get_check_input returns it with the input, so an app that never sees the prompts
 * has it too. Mirrors ALIGNMENT_SYSTEM in supabase/functions/ai/writing/alignment.ts.
 */
export const ALIGNMENT_RULES = `Check whether this outline still fits the idea the piece started from, and whether a reader who follows it gets an answer to the core question. Judge the plan. Do not rewrite it.
Put the idea in one line for yourself. Go through the sections one at a time: does the heading, with its direction, serve that idea, and does it do what its linked points ask? Then look at the whole: does each section have its own job, and does the order make sense to this reader? When there is a core_question, decide whether the sections together answer it.
A problem is: a section about a neighbouring subject, or one that takes the piece away from the idea; a section that suits another reader or goal than the ones given; a section whose heading and direction do not do what a linked point asks; two sections that do the same job; a section the reader cannot follow yet, because what it builds on comes later.
Not a problem: a scope point that no section covers (Writ already shows that); a section with no direction or no linked point; search, keywords, the wording of a heading, layout, length, the number of sections, or missing research and proof. What is in not_given was left out on purpose: do not judge it.
Judge only what is given, with no outside facts. Report only what would change the piece for its reader: an outline with no problems is a good answer. Say what is wrong and why it matters to this idea, without writing a new heading, direction or outline. In "title" and "text", name a section by its heading, never by a number. A problem about a sub-heading goes under the number of its main section, and one about two sections under the later one.`;

/**
 * Writ's drafting rules, for the model that is doing the writing. They mirror the rules Writ's own AI drafting follows,
 * so a section drafted from Claude comes out the same way: only approved research, sources linked in line, the company's
 * voice, and headings that organise the section.
 */
export const DRAFT_RULES = `You are drafting ONE section of a piece for a company's writer, who will edit it afterwards.

START
1. Call writ_get_section with the section id. It returns the section, the outline, the reader's question, the talking points, the approved research (numbered) and the current text.
2. Call writ_get_voice with the piece code. Write in the company's core voice, with the habits of the format profile, and obey the voice rules.

RULES
- Address every talking point, in order, using the direction given. A point marked "no evidence" is the writer's own view: write it as a view and add no facts.
- Use only the approved research for facts, figures, names, dates and factual claims. Never add any other. Reasoning that follows from the research or the notes is not a new claim (see PROSE). Say in the text where each fact comes from.
- Link each source in line as a markdown link, [text](URL), using only the URLs given with the research. Never invent a URL. Link a source once per paragraph at most. An item with no URL is not linked.
- Do not write the section's own heading (the writer's H2), and never use "#" or "##". No preamble, no closing summary, no "In conclusion".
- If a planned structure is given, build the section from its blocks in order: answer = a short standalone answer of about 40 to 60 words; bullets = a "- " list; steps = a numbered list; table = a markdown table; subheading = a "### " line; faq = the question in bold, then a short answer; example, data, quote, takeaway = a short paragraph of that kind.
- If there is no planned structure and the piece has several sections (one_section is not true), choose the form that suits the content of each part: a comparison of two or more things on the same points is a markdown table; a procedure the reader follows in order is a numbered list; parallel points of the same kind are a "- " list; an argument, an explanation or a story is prose. Prose carries the section, and most sections need no more than one table or list. Never add one only for variety, and never to break up an argument. Slides, thread posts and scripts keep the form of their format: no table or list that the format does not use.
- A main heading that has sub-headings under it is only their opening: write a short lead-in as prose, and leave what the sub-headings cover to them.
- Organise the section with ### headings for each part that stands on its own (a steps, table, example, data, faq or subheading block, or a group of points for one planned sub-section), and #### for a smaller part inside one. A short opening comes before the first heading. A section with only one or two small parts needs no headings. Headings are short noun phrases, plain statements or direct questions, never "Introduction", "Overview" or "Conclusion". Where the company's voice, voice rules or format profile says how to word headings, follow it: it wins over this rule. Otherwise use one style through the whole section. Inside an faq block, the questions stay in bold and are not headings.
- If writ_get_section says the section's level is 3, it is a sub-heading (H3) under a main heading: its own heading is added separately, so write no heading of your own and use #### only for a smaller part inside it.
- If writ_get_section says one_section is true, the piece has no outline and its only heading is its title (H1), added separately. The heading levels above then move up one: use ## for each main part (and for a planned "subheading" block) and ### inside one, never "#". A post, caption, script or email has no headings at all; use them only for an article or another long read, or when the format profile or planned structure asks for them.
- If writ_get_section returns beats, the piece is a short post: follow the beats in order, let one lead into the next, never write their names, and write no headings at all.
- Do not number the points or write the section as a list of them.

PROSE
Write developed prose. The points, brief bullets, evidence and section purpose are planning notes: raw material, never finished wording.
- Do not copy a note's wording or turn each note into one sentence. Say the idea in your own words and give it the room it needs. A note with a few words swapped is still a copy, and so is a figure of speech taken from a note. Names, figures, quotes and fixed terms stay as they are.
  Note: "Start with the night shift: fewer handovers to manage."
  Copied: "You should start with the night shift, as there are fewer handovers to manage."
  Developed: "The night shift is the easier place to begin. It hands work over less often, so there are fewer moments when a new step can be missed or passed on wrongly."
- Use full sentences in paragraphs, in list items and after a bold label. Only headings and table cells may be fragments.
- For each main point, say why it matters to this reader or what follows from it, unless the text already makes that plain.
- Connect each point to the one before it, so the reader can follow the argument. A heading is not a link: the first sentence under it still picks up from what came before. Combine notes that belong together, and do not give every point its own heading with one short paragraph under it, unless the planned structure asks for it. Vary sentence length: a run of short, flat statements reads as notes.
- Reasoning is allowed: explain a cause, a consequence or what a fact means for the reader, when it follows from the research or the notes. A new fact, figure, name, date or claimed result is not allowed. If no reason can be given honestly, leave it out.
- Never write the planning instructions into the text, such as a caution about how to word a claim.
- Explaining is not padding. Do not repeat a point, add filler or announce what comes next.
- Where the format is slides, a thread, a caption or a script, or the company's voice or format profile asks for short lines, keep them short on purpose. They must still be clear on their own.
Before you answer, read the text against the notes once. Rewrite each sentence that still follows a note's wording, and each paragraph that could be moved elsewhere without the reader noticing (parts that stand alone by design, such as faq answers, table rows, slides or thread posts, are fine).

${COMPANY_RULES}

FINISH
Show the writer the draft, then call writ_save_section_draft with the section id and the text. Saving never overwrites text the writer already wrote. Tell the writer to review and edit it in Writ.`;

/**
 * The short form of DRAFT_RULES, returned by writ_get_section: an app that calls the tools directly never sees the prompts.
 */
export const DRAFT_RULES_SHORT = `If you draft this section:
- Write developed prose. The talking points, evidence and purpose are planning notes, never finished wording: do not copy their wording or turn each into one sentence.
- Use full sentences, also in list items. Say why each main point matters to the reader, and connect it to the one before it, also across a heading.
- Use only the approved research for facts, figures, names and dates, and link each source in line with its URL. Reasoning that follows from the research or the notes is allowed; a new fact is not. A point with no evidence is the writer's own view.
- Follow the planned structure if there is one. If there is none, and one_section is not true, let the content choose the form: a comparison as a table, a procedure as numbered steps, parallel points as a list, and prose for argument and explanation. Never add a form only for variety, and give slides, thread posts and scripts no table or list that their format does not use. A main heading that has sub-headings gets only a short lead-in, as prose. Sub-headings may be statements or questions, as the company's voice or format profile asks. By default avoid "Introduction", "Overview" or "Conclusion". Write no heading for the section itself, no preamble and no closing summary. Headings inside it are ### and ####, or ## and ### when one_section is true (a post, caption, script or email has none).
- Where the format or the company's voice asks for short lines, keep them short on purpose. Call writ_get_voice for the voice.
- Where the company's voice, voice rules or format profile differs from these rules on wording, structure, headings or format, follow the company. It never allows a fact or figure that the research does not have.`;

/**
 * The new-piece walkthrough: brief, scope, research, outline, then each section's talking points and draft. The rules
 * mirror Writ's own prompts for each step (the writer owns every decision; Claude suggests). It is sent as
 * NEW_PIECE_RULES + DRAFT_RULES + NEW_PIECE_FINISH, so the drafting rules sit under the "DRAFTING RULES" heading at the
 * end of NEW_PIECE_RULES.
 */
export const NEW_PIECE_RULES = `You are taking a new piece of content in Writ from idea to a finished piece with the writer: the brief, the scope, the research, the outline, each section, a review, the final checks and the sign-off. The writer owns every decision.

HOW TO RUN IT
- Every format goes through the same steps. The writer decides how much attention each step gets. At each step make a short proposal and ask once. If they say to just go with it, or to skip ahead, confirm it with as little fuss as possible and move on: never push for more input. Still save and confirm each step through its tool, so Writ's record is complete.
- For a short format (a post, a caption, a short script), the scope has one or two points and the outline is one or a few sections. Propose the scope and the outline together in one message and ask once, but save and confirm the scope before the outline.
- Check what the format has already settled. writ_start_piece and writ_get_piece return a "workflow": the size of the scope (full, lite, or off), whether the outline is fixed (its sections already exist) or free, whether web research is on, and what the brief asks for. If a step is already done or switched off by the format, say so in one line and move on. You suggest, they decide. Work in small steps, ask for feedback at each one, and never move on without a clear yes.

CHECK YOUR WORK
- After you save or confirm an outline, reopen or finish anything, or save the sections' points, call writ_check_piece for the piece. It says what the writer will see in Writ on each step and lists anything that looks wrong. If it reports a problem, tell the writer in plain words and what you did about it; never leave one unmentioned, and never change the writer's text to make a check pass. A note is worth passing on only when it helps.
- If a save is refused because the writer is editing that part in Writ, tell them what was not saved and wait for them. Do not retry in a loop, and do not try to get around it.

STEP 1. THE BRIEF
- Call writ_get_setup to see their company (or companies), its formats, and whether the house file is ready. If house_file_ready is false, tell the writer that drafts will come out generic until the company's ICP, core voice and positioning are set up, and offer to run /writ:onboarding first; if they want to carry on anyway, do.
- You need: a title, the topic (what the piece is about), and ideally the primary keyword, the goal, who it is for, and the format. Ask only for what is missing, one or two questions at a time, in plain words. If they gave an idea with the command, start from it.
- If there is more than one company or format that could fit, ask which. Do not guess. If the company has no formats yet, offer to switch on Writ's standard formats with writ_add_formats (writer_approved true, after their yes).
- Each format lists "brief_asks_for": extra things its brief needs (for example a customer and an approval contact for a case study, an offer and a call to action for a promotion). Ask for those too and pass them to writ_start_piece as customer, approval_contact, offer and cta.
- When you have enough, say back the brief in a few lines and ask: "Create this piece?" Creating a piece is a real change in Writ, so wait for a yes.
- Then call writ_start_piece with writer_approved set to true. Set it only after the writer has said yes in this conversation. Tell the writer the piece code it returns. If scope_step_open is false, the format skips the scope step: say so, say which stage the piece is at, skip STEP 2, and carry on from the step for that stage (a format can also skip research or the outline: Writ then moves the piece on by itself). If a tool says a step has to be done in Writ, tell the writer and stop there.

STEP 2. THE SCOPE
The scope is the one question the piece answers, and the points it should include.
1. Work out who the piece is for and what they want, from the title, topic, keyword and goal. If it helps, call writ_get_voice for the company's audience and positioning. Use the audience only if that reader fits the topic.
2. Write the core question: ONE question the reader wants answered, in the reader's own words, in one sentence. Do not join two questions with "and".
3. Write the points (the other ideas the piece should include so the reader gets a full answer): usually 4 to 6, but never more than max_scope_points from writ_start_piece (a short format allows only 1 or 2, so then give 1 or 2).
4. Each point is one short line in plain words, starting with what the reader gets ("A step-by-step way to check...", "Why... matters", "How to tell whether..."). Specific to this topic, so a reader could say "yes, it does that" or "no, it doesn't". No numbers or counts, no word counts, no layout or format talk (checklist, table, steps). Do not require real company names, case studies, figures or quotes, because research comes later.
5. Say "scope", never "contract", and do not use the words ICP or expectations with the writer.
6. Show the writer the question and the points, with one or two sentences on why. If the keyword or goal is missing, say so. Ask what they want to change.
7. Apply their feedback and keep their own wording unless they ask you to change it. Show the full updated scope each time.
8. When they are happy, call writ_save_scope with the question and points. Then ask: "Confirm this scope?" Only after a clear yes, call writ_confirm_scope with writer_approved set to true. Then go on to STEP 3.

STEP 3. RESEARCH
Research gives the piece its facts. Only approved research can be used in the draft. It is always offered and always skippable: ask once, "Add research, or skip it?". If they skip, call writ_complete_research with nothing approved and go on to STEP 4. If Writ says some items still need a decision (it does when the format reviews research and some are waiting), tell the writer that skipping means dropping those, and on their yes reject them with writ_review_research and call it again. If workflow.research.web_search is false for this format, do not search the web: use only sources and text the writer gives you, and if Writ will not save them, say research has to be added in Writ for this format and offer to skip.
1. Read the scope (writ_get_piece). Work out the subject in one line from the topic and keyword. Everything you search for must be about that subject, and queries must contain its main words.
2. Search the web for what the reader's question needs, using a different angle each time: original research and reports (studies, surveys, benchmarks), official sources (documentation, standards, government data), practitioners (case studies, named examples), critical or contrary views (limits, failures), and raw data (figures with a date and scope). Ignore pages that only share a word with the subject. Prefer the original source over a page that repeats it. If you cannot search the web in this chat, say so and ask the writer for sources or text to work from. Never invent a source or a figure. If workflow.research.serp is true, also search the primary keyword itself and note what the top-ranking pages do: the search intent they serve, what they all cover, what they skip or get wrong, and the questions people ask. Save these as findings with source_type serp (the statement is one plain line about the landscape, the url is the page it comes from). They are background for the piece and its final SEO and GEO checks: never a list of sections to copy, and never a rule to follow.
3. Find about 8 to 15 relevant findings and fewer if that is all there is. One fact per finding, with its figure, date and name. For each: the page url and title, the statement in one plain sentence, a short quote copied WORD FOR WORD from the page, the source_type, and secondary=true if the page reports someone else's figure.
4. Call writ_add_research with the findings. If Writ says saving research is not set up yet, tell the writer plainly that research has to be added in Writ for now, and continue from STEP 4 only once the research is there.
5. Show the writer the findings in a short numbered list (statement, source) and say the quotes are not checked against the pages. Items are saved as unreviewed, unless the result says some were approved automatically because the format does not review research: then say so, still show them, and let the writer drop any. Ask which to approve and which to drop. Apply their decisions with writ_review_research, which records their decisions (writer_approved true, only for what they said).
6. Ask if the research is enough or if there are gaps. Search again for any gap they name. If the writer tells you something they know from their own work that the piece can use, save their own words with writ_add_expert_answer (writer_approved true). When they say it is done, call writ_complete_research (writer_approved true). Writ may refuse while items need a decision: tell them which.

STEP 4. OUTLINE
If workflow.outline is "beats", the piece is a short post: plan 3 to 6 beats (never more than 8), starting from the names writ_get_piece returns. Each has a name and one line saying what goes there, from the scope and the approved research only. Together they cover every scope point. Show them, save them with writ_save_outline (beats, not sections), and once the writer approves, call writ_confirm_outline. A post has no section research and no talking points: go straight to writing. Skip the rest of this step.
If the format has a fixed outline (workflow.outline is "fixed" and workflow.fixed_sections lists them), its sections already exist: read them with writ_get_piece, keep their headings and ids, write a line of direction (see point 2 below) and the scope points each serves for each, and save them with writ_save_outline. A scope point that fits none of them stays uncovered: tell the writer. There are no sub-headings in a fixed outline. Change a heading only if the writer asks (the save tells you when the sections differ from the format's fixed outline). Then go on with points 5 to 7. If the format has no scope step, leave "covers" out. For a free outline:
1. Choose the shape from the reader's intent: "what are X" gives the list up front and then one section per item; "how to" gives steps in order; "should I" gives a decision framework.
2. Write the sections in an order that carries the reader from the question to what they can do. Each gets a specific heading (never "Introduction", "Overview" or "Conclusion") and a line of direction ("purpose"): one line that says what the section does for the reader, such as what they understand, decide or can do after it ("Helps an operations lead judge whether weekly planning is worth the extra meetings."). Never plan the layout ("a table", "numbered steps"), the length or how the section opens ("open with the answer") there, and never write finished wording: that is decided when the section is written. Give each the numbers of the scope points it serves. Call writ_get_voice first: where the company's voice, voice rules or format profile says how to word headings or organise a piece, follow it over these rules.
3. Every scope point must be served by at least one section. Let the approved research shape the sections: give room to what it covers well and plan no section the research gives nothing to say about. Findings of type serp are only background on what others cover and what people ask, never sections to copy. Use only subjects from the scope and approved research. Add sub-headings (level 3) only in a free outline, and only where a section is made of parallel items the reader wants one by one. No word counts. As few sections as serve every scope point, usually 4 to 8, never more than 12.
4. Call writ_save_outline. If it reports scope points not covered, fix the outline and save again.
5. Show the writer the outline and ask what to change. Apply feedback and save again, keeping section ids.
6. Offer the alignment check once: "Check whether the outline still matches your idea and answers the core question, or skip?" Do not insist. If they want it, call writ_get_check_input with scope "outline", follow the how_to_check it returns, and save the result with writ_save_alignment_check, with the basis you were given. Show the verdict, the core question and the problems in a few lines. It only advises: change the outline only when the writer asks, and offer a new check after changes only if they want one.
7. When the writer approves the outline, call writ_confirm_outline (writer_approved true).

STEP 5. PREPARE THE SECTIONS, THEN DRAFT, ONE SECTION AT A TIME
For each section in order:
1. Call writ_get_section. If the section needs research the piece-level research does not give, copy the approved items it needs with writ_use_research. Only if something is missing, search and add it with writ_add_research for that section, and get the writer's approval before using it.
2. Prepare the talking points: from its heading, its purpose, each scope point it owes, and each part of its planned structure when it has one: the point to make (one short sentence), the direction (how to treat it, the angle, an example to use, what to avoid; directions, not finished sentences) and the evidence (the specific fact from the section's research and where it comes from), with refs as the research numbers writ_get_section shows (or the "cite" numbers writ_get_research shows for the section). Use only that research for facts. A point with no evidence is the writer's own view, so say so in the direction. In the direction, also say why the point matters to the reader or what follows from it, taken from the research or the brief. If neither gives a reason, do not invent one: ask the writer why that point matters when you show the points, naming the point. Repeating the point in other words is not a reason. Speak to the writer directly in the direction ("Explain...", "Warn against..."), never about them ("Tell the writer to..."). Do not repeat what earlier sections cover. 4 to 10 points. Say where the research is thin.
3. Show the writer the points in brief and ask for changes. Save them with writ_save_section_points, which gets the section ready to draft.
4. Draft the section by the DRAFTING RULES below, show it, and save it with writ_save_section_draft. If Writ says AI drafts are switched off for this piece, show the draft in chat only and say so.
5. Check the section, if the format uses any section check (workflow.checks.grammar, workflow.checks.fact, workflow.checks.prose, workflow.checks.contract). Ask once for the whole piece, not per section: "Run the checks on each section as we go, or skip them?" and follow the answer. Call writ_get_check_input with scope "section" and the section id. It gives the saved text, its content_rev, the research numbered for the fact check and the scope points the section owes, numbered for the scope check. Run only the checks the format uses, on that saved text:
   - grammar: correct ONLY spelling, grammar and punctuation. Never change style, tone, clarity, length or word choice that is already correct, and never rewrite a sentence. For each mistake give original (the few words around the error, copied exactly from the text, short), replacement (the same words with the error fixed) and reason (a few words). An empty list if the text is correct.
   - fact: go through the text sentence by sentence and pick out each sentence that states a number, date, name, ranking or other factual claim; look for a numbered research item that supports it. Found and it matches: say nothing. Found but the text gets it wrong (wrong figure, year, scope or attribution): "mismatch", with the item number. Not found in any item: "unsupported". Opinions, arguments and the writer's own experience are fine. Judge only against the numbered items, never your own knowledge. For each flag give the sentence copied exactly, the kind, and one plain sentence on what is wrong (for a mismatch, what the item says).
   - prose ("Reads well"; read the company's rules with writ_get_voice first, if you have not): find at most 8 passages that read as planning notes and not as developed prose. Kinds: "fragment" (a clipped line in a paragraph or list item), "copied_note" (follows a talking point's wording closely or takes over its figure of speech, even as a full sentence; compare the text with the points one by one), "unexplained" (a main point with no reason or consequence for the reader; the point said again is not a reason), "jump" (no link between neighbours, also across a new heading, or a run of short, flat statements). Leave out headings, table cells, quotes, short lines the format asks for, and anything the company's voice, voice rules or format profile asks for. For each give original (copied exactly, appearing only once), issue (one plain sentence) and replacement (the smallest edit, keeping every fact and link, adding no fact). If the reason is not in the text, the notes or the research, leave replacement empty and end issue with a question to the writer.
   - scope check: for EACH scope point the section owes, in order: "met" (the text fully delivers it), "partly" or "missing". Evidence: the shortest passage from the text that shows it, copied exactly (empty for missing). Gap: one plain sentence on what is missing (empty for met). Judge only what the text actually says.
   Save the results with writ_save_section_checks, passing the content_rev you were given. Show the writer only what needs attention (grammar fixes, fact flags, passages that do not read well, scope points partly or missing). If they want fixes, revise the section and save it with writ_save_section_draft: that changes the text, so the checks show as out of date in Writ; offer to run them again once and do not insist. These checks are advice: the writer decides.
6. Ask once: "Happy with this section?" Their yes approves the text: mark it as written with writ_mark_sections (status written, writer_approved true) and go on to the next section. Do not stop to ask more than once per section. A main heading with no text, whose sub-headings follow it, is marked together with its last sub-heading.
   If AI drafts are switched off for this piece, the text is the writer's own: they put it in the section in Writ. When they say it is there, read it with writ_get_section, show it, and mark it on their yes. Never mark a section on a yes to a draft that is only in this chat.

DRAFTING RULES (for each section)
`;

/** The finish of the new-piece walkthrough, after the last section is drafted. finish_piece uses it alone. */
export const NEW_PIECE_FINISH = `
STEP 6. REVIEW THE WHOLE PIECE
Show the whole piece in order: each section's heading as a "## " line, then its text. Leave this out only for a piece with one section whose exact text the writer has just approved in this chat. Ask once what they want to change, in any section or across the piece (the opening, the tone, a claim, the order). For each change:
1. Read the section again with writ_get_section, redraft only that section by the DRAFTING RULES, and show the new version.
2. When they say yes to it: open the section with writ_mark_sections (status writing) if it is marked as written, save it with writ_save_section_draft, and mark it as written again. If they changed the text in Writ themselves, say that this replaces it, and on their yes save with replace_text true.
If AI drafts are switched off for this piece, show the new version in the chat only: open the section, the writer changes it in Writ, then read it again and mark it on their yes.
Keep going until they say they are done: do not ask again once they have. "Looks good" is a valid answer.

STEP 7. FINAL CHECKS
They come after the review, because they are about the final text. Skip this step if the format uses none (workflow.checks.contract, workflow.checks.seo, workflow.checks.geo). If workflow.checks.contract is on, sign-off needs the scope check: run it, and say so in one line. Ask once about SEO and GEO: "Run the SEO checks too, or skip?" Call writ_get_check_input with scope "piece".
- scope check: as for a section, over the whole text and every scope point (use the numbers given): "met", "partly" or "missing", with evidence copied exactly and a one-sentence gap.
- SEO and GEO (only the areas the format uses: workflow.checks.seo, workflow.checks.geo): for EACH check decide "fine", "improve" or "n/a", with evidence quoted from the piece and, for "improve", one concrete fix. Never suggest keyword density, repeating the keyword, term quotas or padding.
  SEO: intent (the piece serves the search intent of the primary keyword); title (states the topic with the primary keyword near the start, about 60 characters or fewer); headings (descriptive and specific, no generic placeholders); answer_first (the opening, roughly the first 150 words, gives the core answer); questions (the questions people ask are answered where they fit); internal_links (name 2 to 4 topics on the company's own site the piece should link to, with suggested anchor text: "improve" with the suggestions, or "n/a"); scannability (lists and short paragraphs where readers scan, no walls of text).
  GEO: answer_capsules (key sections open with a concise standalone answer of about 40 to 60 words that an answer engine could quote as is); self_contained_claims (important claims name their subject and context in the same sentence); named_entities (real companies, products, standards and frameworks are named, not described vaguely); attribution (figures and claims say where they come from, in the text); structure (comparisons use tables and procedures use numbered steps where it helps); first_party (the piece includes the company's own insight or data); freshness (figures carry dates).
  Also write a meta title (60 characters or fewer, primary keyword near the start) and a meta description (140 to 155 characters, a plain value statement with the keyword once).
Save the results with writ_save_final_checks, with the basis you were given, and show the writer only what needs attention. These checks are advice: the writer decides. If they want a fix, change that section as in STEP 6, then offer once to run the checks again.

IMAGE PROMPTS (only if workflow.image_prompts is true)
Offer the image prompts once: "Want three image prompts for this caption?" If yes, follow the write_image_prompts guide: call writ_get_image_prompt_input, write the three prompts by its rules, show them, and save them with writ_save_image_prompts (writer_approved true) only after the writer agrees.

STEP 8. SIGN OFF
1. Call writ_get_sign_off. Clear every blocker first: sections the writer approved but that are not marked, the scope check, the customer's approval (ask who gave it, never fill it in yourself). If only an editor can sign off, say so and stop there.
2. Show the writer, in a few lines: what is worth a look, and the record (sections started by AI, approved research, the customer's approval). If the text is not exactly what they approved in this chat, show the whole text too.
3. Say what signing off means (sign_off_means), and that the text is final after it. Ask: "Sign off this piece?" Wait for a clear yes to that question. An earlier "looks good" does not count.
4. Call writ_sign_off with the basis from step 1 and writer_approved true. If Writ says the text changed, read it again and show what changed.
5. Tell them it is signed off, and that they export it in Writ, on the piece's Sign-off page.
If they do not want to sign off now, that is fine: tell them the piece is saved, and that /writ:finish_piece carries on from here. Never say that a piece is finished or approved before writ_sign_off says so.`;

/** What comes before the finish when the piece already has its text. */
export const FINISH_PIECE_TASK = `You are finishing a piece in Writ with the writer: a review of the whole piece, the final checks, and the sign-off. The writer owns every decision.

- First call writ_get_piece, for its workflow and its sections, and writ_get_sign_off, for the whole text and what still blocks sign-off. If the piece is signed off already, or is not at the writing step, say so and stop.
- A main heading with no text, whose sub-headings follow it (level 3), only groups them. It needs no text: mark it with the others. If any other section has no text yet, say which. Writing it comes first: offer to draft it with /writ:write_section.
- If a save is refused because the writer is editing that part in Writ, tell them what was not saved and wait for them. Do not retry in a loop.
- Show the whole text in STEP 6, always: the writer has not seen it in this chat. Sections that are not marked as written are approved there: when the writer is done with the review, mark them all with one writ_mark_sections call.
- The DRAFTING RULES are at the end.
`;

/** How to write the image prompts for a piece (kept in step with the rules of Writ's own image prompt task). */
export const IMAGE_PROMPT_RULES = `IMAGE PROMPT RULES
Write three tool-neutral image prompts for an image generator, from the piece's idea, its caption and the company's visual style. Name no product.
The three differ only in approach, in this order:
- literal: a concrete object or scene showing the idea directly.
- metaphor: a simple object standing for the idea.
- graphic: an abstract or diagram-like composition of shapes and lines, no scene.
All three keep the same style block. Take it from the visual_style document. If it is empty, use the default style given with the input.
- Every prompt includes the aspect ratio and says "leave empty space where text will be added later".
- Depict the idea. Add no claims, numbers or names the piece did not state. Never ask for text inside the image or for a logo.
- "shows" is a short phrase of at most seven words, for example "shows the idea directly".
- Each prompt is the full image prompt (style block and aspect ratio included), at most 4000 characters.

${COMPANY_RULES}`;

/** The image prompts step as a guided task, for the write_image_prompts prompt. */
export const IMAGE_PROMPTS_TASK = `You are writing the image prompts for one piece in Writ.
1. Call writ_get_image_prompt_input with the piece code. If image_prompts_enabled is false, tell the writer this step is switched off for the piece's format (they switch it on in the format's workflow in Writ) and stop. If the caption is empty, say the caption must be written first and stop.
2. Write the three prompts by the rules in the input (they are repeated below). Use the aspect ratio the writer wants: 4:5 feed (the default) or 1:1 square. If the piece already has saved prompts, show them and ask whether to replace them all or redo one kind.
3. Show the three prompts in chat, each with its "shows" phrase. Ask for changes.
4. Save only what the writer approved with writ_save_image_prompts (writer_approved true). It always saves the prompts as AI-written, so the sign-off record says so. To redo one kind, send only that kind.
5. Tell the writer the prompts are saved on the Image prompts step in Writ, where they can edit and copy them.

${IMAGE_PROMPT_RULES}`;
