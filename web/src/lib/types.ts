export type Role = "owner" | "editor" | "member";
export type Provider = "anthropic" | "openai" | "gemini" | "local";
export type TaskType = "extract" | "research" | "reason" | "write";
export type DocKind = "icp" | "positioning" | "strategy_notes" | "core_voice" | "format_profile" | "visual_style";
export type CardType = "story" | "opinion" | "data_point" | "technical_detail" | "customer_quote" | "lesson";
export type Citation = "public" | "internal";

export interface Company {
  id: string;
  name: string;
  role: Role;
}

export interface Member {
  user_id: string;
  role: Role;
  profiles: { email: string; display_name: string | null; deletion_requested_at?: string | null; erase_after?: string | null; client_role?: "owner" | "member" | null } | null;
}

export interface Invitation {
  id: string;
  email: string;
  role: Role;
  token: string;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
}

export interface ContextDocument {
  id: string;
  company_id: string;
  kind: DocKind;
  format_id: string | null;
  content: string;
  version: number;
  updated_at: string;
}

export interface ContextInput {
  id: string;
  document_id: string;
  origin: "paste" | "upload" | "url";
  label: string;
  source_url: string | null;
  content: string;
  created_at: string;
  merged_at: string | null;
}

export interface Proposal {
  id: string;
  document_id: string;
  base_version: number;
  proposed_content: string;
  summary: string;
  status: "pending" | "accepted" | "rejected";
  created_at: string;
}

export interface Format {
  id: string;
  name: string;
  template_key: string | null;
  description: string;
  recipe: unknown;
}

export interface CardFields {
  type: CardType;
  claim: string;
  detail: string;
  source_who: string;
  source_where: string;
  source_date: string;
  citation: Citation;
  tags: string[];
  value: string | null;
  unit: string | null;
  period: string | null;
  sample_size: string | null;
}

export interface Card extends CardFields {
  id: string;
  origin: "manual" | "import" | "extraction";
  created_at: string;
  updated_at: string;
}

export interface ProviderKey {
  provider: Provider;
  key_hint: string;
  base_url: string | null;
  is_active: boolean;
  created_at: string;
}

export interface Estimate {
  model: string;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number | null;
  month_spent?: number;
  month_budget?: number | null;
  month_after?: number | null;
  budget_hard_limit?: boolean;
}

export const CARD_TYPE_LABELS: Record<CardType, string> = {
  story: "Story",
  opinion: "Opinion",
  data_point: "Data point",
  technical_detail: "Technical detail",
  customer_quote: "Customer quote",
  lesson: "Lesson",
};

export const PROVIDER_LABELS: Record<Provider, string> = {
  anthropic: "Anthropic (Claude)",
  openai: "OpenAI (ChatGPT)",
  gemini: "Google (Gemini)",
  local: "Local model (OpenAI-compatible)",
};

export const TASK_TYPE_LABELS: Record<TaskType, { name: string; detail: string }> = {
  extract: { name: "Extracting", detail: "Insight cards, tagging, format checks" },
  research: { name: "Research", detail: "Search and source summaries" },
  reason: { name: "Reasoning", detail: "Style profiles, contracts, outlines, analysis" },
  write: { name: "Writing", detail: "Consolidating documents, drafting" },
};

// Must match supabase/functions/_shared/models.ts
export const DEFAULT_MODELS: Record<Provider, Partial<Record<TaskType, string>>> = {
  anthropic: {
    extract: "claude-haiku-5-5",
    research: "claude-sonnet-5-5",
    reason: "claude-sonnet-5-5",
    write: "claude-opus-5-5",
  },
  openai: {
    extract: "gpt-5-nano",
    research: "gpt-5-mini",
    reason: "gpt-5-mini",
    write: "gpt-5",
  },
  gemini: {},
  local: {},
};

export type Stage = "contract" | "research" | "outline" | "writing" | "done";
export type SourceType = "card" | "original_research" | "official" | "practitioner" | "critical" | "data" | "serp" | "web";
export type ImagePromptKind = "literal" | "metaphor" | "graphic";

export interface ImagePromptVariant {
  kind: ImagePromptKind;
  shows: string;
  prompt: string;
  edited: boolean;
}

export interface ImagePromptsData {
  format: "4:5" | "1:1";
  variants: ImagePromptVariant[];
  generated_at: string;
  model: string;
  cost_usd: number;
}

/** The last alignment check of an outline. The same shape as in supabase/functions/ai/writing/alignment.ts, which makes it. */
export interface Alignment {
  checked_at: string;
  verdict: "matches" | "mostly" | "pulls_away";
  /** Null when the piece has no core question. */
  core_question: { status: "answered" | "partly" | "not_answered"; text: string } | null;
  problems: { section_id: string; title: string; text: string }[];
  /** What the piece does not have, so the check could not use it. */
  skipped: ("goal" | "core_question" | "points")[];
  /** What outline_basis() gave when the check read the piece. A different answer now means the result is out of date. */
  basis: { outline: string; scope: string };
}

export interface Piece {
  id: string;
  company_id: string;
  code: string;
  version: number;
  lineage_id: string;
  revised_by: string | null;
  review_due_at: string | null;
  last_reviewed_at: string | null;
  origin_notes: string;
  title: string;
  topic: string;
  primary_keyword: string;
  format_id: string | null;
  goal: string;
  audience_notes: string;
  section_timing: "just_in_time" | "up_front";
  stage: Stage;
  analysis: Analysis | null;
  recipe: unknown;
  image_prompts?: ImagePromptsData | null;
  brief_extra: { customer?: string; approval_contact?: string; offer?: string; cta?: string };
  customer_approval: { approver: string; note: string; recorded_at: string } | null;
  outline_confirmed_at: string | null;
  outline_alignment?: Alignment | null;
  final_check: { checked_at: string; results: CheckResult[] } | null;
  final_text: string | null;
  seo_geo_outline: import("../components/SeoGeoPanel").SeoGeoResult | null;
  seo_geo_final: import("../components/SeoGeoPanel").SeoGeoResult | null;
  memory_check: import("../components/MemoryPanel").MemoryResult | null;
  signed_off_by: string | null;
  signed_off_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Expectation {
  id: string;
  text: string;
}

export interface Contract {
  piece_id: string;
  core_question: string;
  expectations: Expectation[];
  confirmed_at: string | null;
}

export interface ThreadMessage {
  id: string;
  role: "writer" | "ai";
  content: string;
  payload: {
    core_question?: string;
    expectations?: string[];
    sections?: { heading: string; purpose: string; expectations: number[]; level?: number; depth?: string }[];
    /** What a web lookup found for this reply, and the pages it came from. */
    web?: { findings?: string; sources: { url: string; title: string }[] };
  } | null;
  created_at: string;
}

export interface Source {
  id: string;
  url: string | null;
  title: string;
  published: string;
  origin: "search" | "url" | "paste";
  in_library: boolean;
  tags: string[];
  last_checked: string;
  snapshot?: string | null;
}

export interface ResearchItem {
  id: string;
  piece_id: string;
  scope: "piece" | "section";
  source_id: string | null;
  card_id: string | null;
  statement: string;
  quote: string;
  source_type: SourceType;
  secondary: boolean;
  quote_status: "cited" | "verified" | "unverified";
  status: "unreviewed" | "approved" | "rejected";
  edited: boolean;
  created_at: string;
  sources: Pick<Source, "id" | "url" | "title" | "published" | "in_library"> | null;
}

export const STAGES: { key: Stage; label: string }[] = [
  { key: "contract", label: "Scope" },
  { key: "research", label: "Research" },
  { key: "outline", label: "Outline" },
  { key: "writing", label: "Writing" },
  { key: "done", label: "Sign-off" },
];

export const SOURCE_TYPE_LABELS: Record<SourceType, string> = {
  card: "Your insight",
  original_research: "Original research",
  official: "Official",
  practitioner: "Practitioner",
  critical: "Critical view",
  data: "Data",
  serp: "Search landscape",
  web: "Web",
};

export interface BriefBullet {
  text: string;
  refs: string[];
}

export interface CheckResult {
  expectation_id: string;
  text: string;
  status: "met" | "partly" | "missing";
  evidence: string;
  gap: string;
}

export interface FactFlag {
  sentence: string;
  kind: "unsupported" | "mismatch";
  issue: string;
  item_id: string | null;
}

/** A passage that reads as planning notes. An empty replacement means only the writer can supply what is missing. */
export interface ProseFlag {
  kind: "fragment" | "copied_note" | "unexplained" | "jump";
  original: string;
  issue: string;
  replacement: string;
}

export interface Section {
  id: string;
  piece_id: string;
  position: number;
  /** 2 for a main heading (H2), 3 for a sub-heading (H3) under the main heading above it. */
  level: 2 | 3;
  /** How much the writer wants this to say. Guidance for drafting, never a cut-off. */
  depth: "short" | "standard" | "deep";
  heading: string;
  purpose: string;
  expectation_ids: string[];
  status: "research" | "brief" | "writing" | "written";
  brief: BriefBullet[] | null;
  content: string;
  ai_draft: string | null;
  written_by: "writer" | "ai_then_writer" | null;
  contract_check: { checked_at: string; rev?: number | null; results: CheckResult[] } | null;
  fact_check: { checked_at: string; rev?: number; flags: FactFlag[] } | null;
  grammar_check: { checked_at: string; rev: number; found: number } | null;
  prose_check: { checked_at: string; rev: number; flags: ProseFlag[] } | null;
  /** Goes up by one each time the text changes; a check is current only while its rev matches. */
  content_rev: number;
  /** What the section is made of, planned in the outline. */
  structure: Block[] | null;
  /** The talking points the Writing step's prepare run worked out for the section. */
  points?: SectionPoints | null;
  updated_at: string;
}

/** What the AI prepares for one section: heading ideas, the points to make with their evidence, and where the writer's own view is needed. */
export interface SectionPoints {
  titles: string[];
  points: { point: string; direction: string; evidence: string; refs: string[]; sub_section: string }[];
  extra_sub_sections: { heading: string; why: string }[];
  thin: string[];
  prepared_at: string;
}

export interface Analysis {
  /** Whether the scope and research still match the topic the piece started with. Missing on results from before this check. */
  alignment?: { verdict: "aligned" | "partly" | "drifted"; summary: string };
  /** `ignored`: the writer dismissed this point as not relevant. `resolved`: a fix the writer applied settled it. */
  /** `verify_note`: why a finding is still open after the check was run again on it. */
  drift?: { text: string; items: number[]; points?: number[]; ignored?: boolean; resolved?: boolean; verify_note?: string }[];
  /** `researched`: how many research items a search for this gap added, still to be reviewed and re-checked. */
  gaps: { text: string; expert_question: string; points?: number[]; ignored?: boolean; resolved?: boolean; researched?: number; sectioned?: boolean; verify_note?: string }[];
  contract_suggestions?: { change: string; why: string; ignored?: boolean; resolved?: boolean; verify_note?: string }[];
  /** Set once fixes were applied: the scope or research moved on, so this check can't propose more. Run it again for that. */
  fixes_applied?: boolean;
  /** The writer finalized the outline step's benchmark: the check is hidden and the outline editor shown. */
  benchmark_done?: boolean;
  /** The ids behind the item and point numbers above, as they were when the check ran. Missing on older results. */
  item_ids?: string[];
  point_ids?: string[];
}

/** One change the AI proposed after the alignment check, with the ids the screen needs to apply it. */
export interface FixProposal {
  id: string;
  type: "reject_item" | "edit_point" | "remove_point" | "add_point" | "add_section" | "research_gap";
  why: string;
  item_id?: string;
  item_text?: string;
  point_id?: string;
  point_text?: string;
  /** New wording for edit_point, or the text of the point add_point creates. */
  text?: string;
  /** add_point: the id the new point will have. */
  new_point_id?: string;
  /** A new outline section, for add_section or add_point. */
  heading?: string;
  purpose?: string;
  point_ids?: string[];
  /** The findings this change settles: "drift-0", "suggestion-1", "gap-2" (positions in the saved check). */
  resolves?: string[];
  /** research_gap: the gap the search is for. `text` is the search question. */
  gap_text?: string;
}

export interface PieceLink {
  from_piece: string;
  to_piece: string;
  kind: "revision" | "split" | "adapt" | "combine";
  created_at: string;
}

export type Shape = "split" | "adapt" | "combine";

export interface PlanEntry {
  heading: string;
  angle: string;
  notes: string;
  item_ids: string[];
  sections: { heading: string; purpose: string }[];
}

export interface RepurposePlan {
  id: string;
  shape: Shape;
  target_format_id: string;
  source_piece_ids: string[];
  instructions: string;
  proposal: { entries: PlanEntry[]; not_translated: string[]; gaps: string[] } | null;
  status: "draft" | "created";
  created_pieces: string[];
}

export interface LeaderVoice {
  id: string;
  name: string;
  role: string;
  profile: string;
  updated_at: string;
}

export type BlockType = "answer" | "paragraph" | "bullets" | "steps" | "table" | "example" | "data" | "subheading" | "faq" | "quote" | "takeaway";

export interface Block {
  type: BlockType;
  note: string;
}

export const BLOCK_LABELS: Record<BlockType, string> = {
  answer: "Short answer",
  paragraph: "Paragraph",
  bullets: "Bullet list",
  steps: "Numbered steps",
  table: "Table",
  example: "Example or case",
  data: "Figure or finding",
  subheading: "Subheading",
  faq: "Question and answer",
  quote: "Expert quote",
  takeaway: "Takeaway",
};
