# §19. Workflows per format (modular recipes)

> **Changed on 24 Dec 2026** (see [ui-redesign.md](ui-redesign.md), "Outline step"). The Analysis step, the outline's SEO/GEO check and their settings were removed.

### 19.1 The problem (user)
A LinkedIn post doesn't need the full workflow of a blog post or a case study.

### 19.2 Decision: modular steps, with modular sub-steps (user)
Each format carries a **workflow recipe**: every step can be switched on or off, and so can the parts inside each step.

| Step | Sub-steps and settings |
|---|---|
| Brief | Fields: primary keyword, goal, audience notes, customer and approval contact, offer and call to action |
| Scope | Off / Lite (core point plus up to 2 expectations) / Full; AI thread on/off |
| Research | Web search (max searches) · search landscape · insight cards · source library · own sources · review step |
| Analysis | Tensions · insight vs. consensus · gaps and expert questions · contract suggestions |
| Outline | Off (single section) / Fixed template (headings) / Free; SEO/GEO outline check |
| Sections | Per-section research (one at a time or up front) · reuse piece research · section brief |
| Writing | By hand (always available) · AI draft allowed |
| Checks | Grammar · fact · contract · SEO · GEO · customer approval |
| Sign-off | Required · editor required · paste final version · learn from the piece |

- **Presets.** The six format templates ship as presets. A custom format starts from a base (long-form, short-form or case study) and is adjusted from there.
- **Who changes recipes (user decision).** Editors only, set per format.
- **LinkedIn thought leadership (user decision).** Keeps a *lite* scope.
- **Case studies (user decision).** A recorded customer-approval step comes before sign-off.

### 19.3 Guardrails
- **Dependencies are enforced.** For example: analysis needs research, section research needs an outline, SEO checks need a primary keyword, and a contract check needs a contract. The editor explains why something can't be switched on.
- **Loosened (user decision).** Editors may also switch off the research review step and the named sign-off. When they do:
  - research items are approved automatically, and marked as such;
  - the piece is "marked done" rather than signed off;
  - the provenance summary says plainly that research wasn't individually reviewed, or that there was no named sign-off.

  The company's "editorial record" setting still overrides this and requires an editor's sign-off.
- **Snapshot per piece (user decision).** A piece keeps the recipe it started with. Editing a format's recipe affects new pieces only. The audit trail shows the exact process each piece followed.

### 19.4 What comes next
- **History and revisions.** Signed-off pieces can be traced back, reviewed and revised.
- **Repurposing.** A new piece in a target format uses a source piece's approved research instead of new research. Its recipe decides the rest.
