# §25. Instagram image post: workflow (user decisions, 2026-11-20)

Status: agreed, not built. Nothing here is in the code yet.

- **Format.** "Instagram caption" is renamed **Instagram image post**. The caption stays the whole piece. The recipe starts from
  today's Instagram caption recipe (brief with a goal, lite contract, research from cards and manual sources, single section,
  grammar, fact and contract checks, named sign-off).
- **New step: image prompts.** After the caption, AI proposes **3 tool-neutral prompt variations** for an image generator:
  literal, metaphor, graphic. They are built from the piece's one idea, the caption and the visual style document. The writer
  edits them, then copies. The copy button copies only the prompt. Prompts are visible and editable in settings. The cost check
  and the monthly budget apply. The step can be switched on or off in the recipe, like any other.
- **Order.** Caption first, then prompts from the caption.
- **Image text.** An optional short **Image text** section, off by default, for text placed on the image. Text is added in a
  layout tool, never generated inside the image.
- **The final image.** Writ does not store it for now. No upload field.
- **Sign-off.** Unchanged, except the provenance summary says the image prompts were AI-written.
- **Visual style lives in a separate house-file document**, not inside a format's style profile, so other formats (carousel, short
  video) can use it too. The wording of the guide is in the brain (`writ/style-guide.md`, `writ/style-guide-prompts.md`).
- **Needs building.** (1) a new recipe step and its default in `public.default_recipe()`; (2) a new document kind for the visual
  style, since `context_documents.kind` is a fixed list; (3) the prompt for the step, listed in `docs/prompts.md`; (4) wiring: the
  image-prompt step receives the idea, the caption and the visual style, and no voice or memory. All schema changes go in **new**
  migrations; applied ones stay untouched.
- **Open.** The rules for the caption itself (length, first line, hashtags). The carousel and short video workflows. How the
  prompt step shows in the UI.
