// AI tasks for the writing half of a piece: analysis, outline, section
// briefs, optional drafting, and the checks that run on the writer's text.
// Each task receives only the context blocks it is wired to.
//
// The tasks live in ./writing/, one file per part of the workflow. This file lists them and re-exports what the rest of the app reads.

import type { Prepared } from "./prepared.ts";
import type { AiBody } from "../_shared/schemas.ts";
import { applyOutlineChanges, BLOCK_TYPES, normaliseLevels } from "../_shared/outline.ts";

// Still exported from here, where the rest of the app reads them.
export { applyOutlineChanges, BLOCK_TYPES, normaliseLevels };
export * from "./writing/alignment.ts";
export * from "./writing/analysis.ts";
export * from "./writing/outline.ts";
export * from "./writing/section.ts";
export * from "./writing/checks.ts";
export * from "./writing/seo.ts";
export * from "./writing/repurpose.ts";
export * from "./writing/learn.ts";
export * from "./writing/images.ts";
import { prepareAlignment } from "./writing/alignment.ts";
import { prepareAnalysis, prepareAnalysisFix, prepareAnalysisVerify } from "./writing/analysis.ts";
import { prepareBrief, prepareDraft, prepareRevise, prepareSectionPoints, prepareVoice } from "./writing/section.ts";
import { prepareContractCheck, prepareFacts, prepareGrammar, prepareProse } from "./writing/checks.ts";
import { prepareImagePrompts } from "./writing/images.ts";
import { prepareLearn } from "./writing/learn.ts";
import { prepareBeats } from "./writing/beats.ts";
import { prepareOutline, prepareOutlineBuild, prepareStructure } from "./writing/outline.ts";
import { prepareRepurpose } from "./writing/repurpose.ts";
import { prepareSeoFix, prepareSeoGeo, prepareSeoVerify } from "./writing/seo.ts";

export const WRITING_TASKS: Record<string, (userId: string, body: AiBody) => Promise<Prepared>> = {
  alignment_check: prepareAlignment,
  analysis: prepareAnalysis,
  analysis_fix: prepareAnalysisFix,
  analysis_verify: prepareAnalysisVerify,
  seo_geo_verify: prepareSeoVerify,
  outline_suggest: prepareOutline,
  outline_build: prepareOutlineBuild,
  section_brief: prepareBrief,
  section_points: prepareSectionPoints,
  section_draft: prepareDraft,
  section_revise: prepareRevise,
  section_voice: prepareVoice,
  image_prompts: prepareImagePrompts,
  grammar_check: prepareGrammar,
  fact_check: prepareFacts,
  prose_check: prepareProse,
  contract_check: prepareContractCheck,
  learn_voice: prepareLearn,
  seo_geo_check: prepareSeoGeo,
  outline_structure: prepareStructure,
  beats_suggest: prepareBeats,
  seo_fix: prepareSeoFix,
  repurpose_plan: prepareRepurpose,
};
