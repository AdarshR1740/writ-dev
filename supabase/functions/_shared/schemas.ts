// The request body of every edge function. Fields a function does not list are dropped, so a handler can only read what is checked here.
// Text caps match what the function accepts later (for example MAX_INPUT_CHARS in `ai`); they stop huge bodies before any work starts.

import { flag, id, str, z } from "./validate.ts";

const TEXT = 400_000;
const SHORT = 500;

export const providerKeysBody = z.object({
  action: z.enum(["save", "activate", "remove", "models"]).nullish(),
  company_id: id,
  provider: z.enum(["anthropic", "openai", "gemini", "local"]).nullish(),
  api_key: str(500),
  base_url: str(2000),
});

export const fetchUrlBody = z.object({
  company_id: id,
  url: str(2000),
});

export const checkQuotesBody = z.object({
  piece_id: id,
  items: z.array(id).max(20).nullish(),
  /** How much time the caller has left for this call. */
  seconds: z.number().min(0).max(40).nullish(),
});

export const publishBody = z.object({
  action: z.enum(["save_target", "remove_target", "wordpress_draft"]).nullish(),
  company_id: id,
  site_url: str(2000),
  username: str(200),
  app_password: str(500),
  piece_id: id,
  html: str(TEXT),
  title: str(1000),
  excerpt: str(2000),
});

export const researchBody = z.object({
  action: z.enum(["library", "search", "extract_source"]).nullish(),
  mode: z.enum(["estimate"]).nullish(),
  client: str(120),
  piece_id: id,
  section_id: id,
  source_id: id,
  in_library: flag,
  auto: flag,
  focus: str(2000),
  title: str(5000),
  text: str(3_000_000), // as large as fetch-url can return; extract_source then refuses over 300,000 with its own message
  url: str(2000),
  origin: z.enum(["url", "paste"]).nullish(),
  published: str(100),
});

/** Every field any `ai` task reads. A task takes the ones it needs; each is optional here and checked by the task. */
export const aiBody = z.object({
  task: z.string().min(1).max(64),
  mode: z.enum(["estimate"]).nullish(),
  client: str(120),
  company_id: id,
  piece_id: id,
  section_id: id,
  document_id: id,
  plan_id: id,
  voice_id: id,
  question: str(10_000),
  message: str(TEXT),
  text: str(TEXT),
  feedback: str(TEXT),
  excerpt: str(TEXT),
  source_who: str(SHORT),
  source_where: str(SHORT),
  source_date: str(SHORT),
  scope: z.enum(["selection", "part", "section", "outline", "final"]).nullish(),
  retry: flag,
  web: flag,
  edits: z.number().finite().nullish(),
  where: str(SHORT),
  original: str(TEXT),
  replacement: str(TEXT),
  check: str(SHORT),
  format: z.enum(["1:1", "4:5"]).nullish(),
  only: z.enum(["literal", "metaphor", "graphic"]).nullish(),
});

export type AiBody = z.infer<typeof aiBody>;
export type ResearchBody = z.infer<typeof researchBody>;
