import type { SupabaseClient } from "@supabase/supabase-js";
import { UUID, WritError, must } from "./core.js";
import { getSetup, pickCompany } from "./setup.js";

// ---------------------------------------------------------------------------------------------------------------------
// Saving what the company knows: cards, voice rules and library sources (docs/specs/mcp-knowledge.md). Every check runs before
// the first write, so a refused call has saved nothing. The database notes which app a row came through.
// ---------------------------------------------------------------------------------------------------------------------

export const KNOWLEDGE_MIGRATION = "20261229000000_knowledge.sql";
const migrationHint = `This needs one database change in Writ that is not applied yet (migration ${KNOWLEDGE_MIGRATION}). Ask whoever runs Writ's database to apply it. Nothing was saved.`;

export const CARD_TYPES = ["story", "opinion", "data_point", "technical_detail", "customer_quote", "lesson"] as const;
export const CARD_LEVELS = ["public", "internal"] as const;
export const MAX_CARDS = 15;
const NUMBER_FIELDS = ["value", "unit", "period", "sample_size"] as const;
const TEXT_LIMITS = { detail: 6000, source_who: 300, source_where: 300, source_date: 100, value: 100, unit: 100, period: 100, sample_size: 100 } as const;

/** What makes two claims the same. Capitals, punctuation and spaces do not count. Signs do ($5 is not €5, C++ is not C#), and 4.5 is not 45, and -5 is not 5. */
export const sameKey = (s: string) =>
  s.normalize("NFKC").toLowerCase().replace(/\u2212/g, "-").replace(/(?<=\d)[.,](?=\d)/g, "\u0001").replace(/(?<![\p{L}\p{N}])-(?=\d)/gu, "\u0002")
    // oxlint-disable-next-line no-control-regex -- the two marks above stand for a decimal point and a minus sign
    .replace(/[^\p{L}\p{N}\p{M}\p{S}%#\u0001\u0002]+/gu, "");

/** Without characters that nobody sees, such as direction marks and tags: they can hide words from the writer. Joiners stay, because some scripts need them. */
const visible = (s: string) => s.replace(/(?![\n\t\u200c\u200d])[\p{Cc}\p{Cf}]/gu, "");

/** Every row of a query, in pages: one answer holds at most 1,000. */
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = must(await page(from, from + 999), what) as T[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

async function me(db: SupabaseClient) {
  const uid = (await db.auth.getUser()).data.user?.id;
  if (!uid) throw new WritError("Could not tell who is signed in.");
  return uid;
}

const tidyTags = (tags: string[]) => [...new Set(tags.map((t) => t.trim().toLowerCase().replace(/^#/, "").trim().slice(0, 50)).filter(Boolean))].slice(0, 10);

// --- Cards

export interface CardInput {
  id?: string; type?: string; claim?: string; detail?: string; citation?: string;
  source_who?: string; source_where?: string; source_date?: string; tags?: string[];
  value?: string; unit?: string; period?: string; sample_size?: string;
}
type CardRow = { id: string; type: string; claim: string; detail: string; value: string | null };

/** Adds cards, or corrects the ones that have an id (only the fields that are sent). */
export async function saveCards(db: SupabaseClient, a: { cards: CardInput[]; company?: string }) {
  if (!a.cards.length || a.cards.length > MAX_CARDS) throw new WritError(`Send 1 to ${MAX_CARDS} cards at a time, the strongest first. Nothing was saved.`);
  const co = pickCompany(await getSetup(db), a.company);
  const have = await all<CardRow>((from, to) => db.from("cards").select("id, type, claim, detail, value").eq("company_id", co.company_id).order("id").range(from, to), "Could not read the cards");
  const byId = new Map(have.map((c) => [c.id, c]));
  // The claims as they will be after the corrections in this call.
  const idOf = (c: CardInput) => c.id?.trim().toLowerCase() || undefined;
  const newClaim = new Map(a.cards.flatMap((c) => (idOf(c) && c.claim?.trim() ? [[idOf(c)!, c.claim]] : [])));
  const claims = have.map((c) => ({ id: c.id, key: sameKey(newClaim.get(c.id) ?? c.claim) }));

  const problems: string[] = [];
  const adds: { claim: string; row: Record<string, unknown> }[] = [];
  const corrections: { id: string; patch: Record<string, unknown> }[] = [];
  const skipped: { card: number; claim: string; why: string; card_id?: string }[] = [];
  const inCall = new Set<string>();
  const corrected = new Set<string>();

  for (const [i, c] of a.cards.entries()) {
    const n = i + 1;
    const bad = (why: string) => { problems.push(`Card ${n}: ${why}.`); };
    const id = idOf(c);
    const old = id ? byId.get(id) : undefined;
    if (id !== undefined && !old) { bad(`there is no card with this id in ${co.company}`); continue; }
    if (id && corrected.has(id)) { bad("this card is corrected twice in one call"); continue; }

    // Only what was sent. A field with only spaces is an empty one.
    const sent: Record<string, unknown> = {};
    for (const k of ["type", "claim", "detail", "citation", "source_who", "source_where", "source_date", ...NUMBER_FIELDS] as const) if (c[k] !== undefined) sent[k] = visible(c[k]).trim();
    if (c.tags) sent.tags = tidyTags(c.tags);
    const type = (sent.type ?? old?.type ?? "") as string;
    const claim = (sent.claim ?? old?.claim ?? "") as string;
    const before = problems.length;
    if (!(CARD_TYPES as readonly string[]).includes(type)) bad(`the type must be one of ${CARD_TYPES.join(", ")}`);
    if (!claim) bad("the claim is missing");
    else if ([...claim].length > 400) bad(`the claim has ${[...claim].length} characters, and 400 is the most`);
    if (sent.citation !== undefined && !(CARD_LEVELS as readonly unknown[]).includes(sent.citation)) bad("citation must be public or internal");
    if (type === "data_point" && !(sent.value ?? old?.value)) bad("a data point needs a value");
    for (const [k, most] of Object.entries(TEXT_LIMITS)) if (typeof sent[k] === "string" && [...sent[k]].length > most) bad(`${k} is longer than ${most} characters`);
    if (problems.length > before) continue;

    // A detail that only repeats the claim says nothing.
    const detail = (sent.detail ?? old?.detail ?? "") as string;
    if ((sent.detail !== undefined || sent.claim !== undefined) && detail && sameKey(detail) === sameKey(claim)) sent.detail = "";
    // Numbers belong to a data point only, as in the web app.
    for (const k of NUMBER_FIELDS) {
      if (type !== "data_point") { if (sent[k] !== undefined || old?.type === "data_point") sent[k] = null; }
      else if (sent[k] === "") sent[k] = null;
    }

    const key = sameKey(claim);
    const same = claims.find((x) => x.key === key && x.id !== old?.id)?.id;
    if (old) {
      if (same && sent.claim !== undefined) { bad(`another card has this claim already (id ${same})`); continue; }
      if (!Object.keys(sent).length) { bad("nothing to correct was sent"); continue; }
      corrected.add(old.id);
      corrections.push({ id: old.id, patch: sent });
      continue;
    }
    if (same || inCall.has(key)) { skipped.push({ card: n, claim, why: same ? "a saved card has this claim" : "another card in this call has this claim", ...(same ? { card_id: same } : {}) }); continue; }
    inCall.add(key);
    adds.push({ claim, row: { detail: "", source_who: "", source_where: "", source_date: "", tags: [], value: null, unit: null, period: null, sample_size: null, citation: "internal", ...sent } });
  }
  if (problems.length) throw new WritError(`Nothing was saved. ${problems.join(" ")}`);

  let added: { id: string; claim: string; citation: string }[] = [];
  if (adds.length) {
    const uid = await me(db);
    // One statement, so either all of them are saved or none.
    added = must(await db.from("cards").insert(adds.map(({ row }) => ({ ...row, company_id: co.company_id, origin: "manual", created_by: uid }))).select("id, claim, citation"), "Nothing was saved. Writ refused the cards") as typeof added;
  }
  const done: string[] = [];
  for (const { id, patch } of corrections) {
    const r = await db.from("cards").update(patch).eq("id", id).eq("company_id", co.company_id).select("id");
    if (r.error || !r.data?.length) {
      throw new WritError(`Could not correct card ${id}: ${r.error?.message ?? "it is gone, or you no longer have access"}. Already saved in this call: ${added.length} new and ${done.length} corrected. Read the cards again before you send the rest.`);
    }
    done.push(id);
  }
  return {
    company: co.company,
    added: added.map((c) => ({ card_id: c.id, claim: c.claim, citation: c.citation })), corrected: done, skipped,
    ...(skipped.length ? { note: "Tell the writer which cards were skipped, and why." } : {}),
  };
}

// --- Voice rules

const RULE_CHANGED = "This rule changed after you read it. Read the rules again and ask the writer.";
/** Rules can be about punctuation itself, so only capitals, spaces, the form of quotation marks and a last full stop do not count. */
const ruleKey = (r: string) => tidyRule(r).toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\.$/, "");
const tidyRule = (r: string) => visible(r.replace(/\s+/g, " ")).replace(/\s+/g, " ").trim();

/** Adds, corrects and removes voice rules. A correction or removal names the rule's present text, so nobody's change is lost. */
export async function saveVoiceRules(db: SupabaseClient, a: { add?: string[]; correct?: { id: string; present_text: string; new_text: string }[]; remove?: { id: string; present_text: string }[]; company?: string }) {
  const add = a.add ?? [], correct = a.correct ?? [], remove = a.remove ?? [];
  if (!add.length && !correct.length && !remove.length) throw new WritError("Send at least one rule to add, correct or remove.");
  const co = pickCompany(await getSetup(db), a.company);
  const have = await all<{ id: string; rule: string }>((from, to) => db.from("voice_memory").select("id, rule").eq("company_id", co.company_id).order("id").range(from, to), "Could not read the voice rules");

  const checked = (text: string, name: string) => {
    const rule = tidyRule(text);
    const size = [...rule].length;
    if (size < 3 || size > 500) throw new WritError(`Nothing was saved. ${name}: a rule has 3 to 500 characters, and this one has ${size}.`);
    return rule;
  };
  const present = (x: { id: string; present_text: string }) => {
    const row = have.find((r) => r.id === x.id.trim().toLowerCase());
    if (!row) throw new WritError(`Nothing was saved. There is no voice rule with the id ${x.id} in ${co.company}. Read the rules again with writ_list_knowledge.`);
    if (tidyRule(row.rule) !== tidyRule(x.present_text)) throw new WritError(`Nothing was saved. ${RULE_CHANGED}`);
    return row;
  };
  const removals = remove.map(present);
  const corrections = correct.map((c, i) => ({ row: present(c), rule: checked(c.new_text, `Correction ${i + 1}`) }));
  const touched = [...removals, ...corrections.map((c) => c.row)].map((r) => r.id);
  if (new Set(touched).size !== touched.length) throw new WritError("Nothing was saved. One rule is named twice in this call.");

  // What will be there after the removals and corrections: a new rule is compared with that.
  const keys = new Set(have.filter((r) => !touched.includes(r.id)).map((r) => ruleKey(r.rule)));
  for (const { rule } of corrections) {
    if (keys.has(ruleKey(rule))) throw new WritError(`Nothing was saved. The company has this rule already: "${rule}" Remove the other one instead of correcting it.`);
    keys.add(ruleKey(rule));
  }
  const fresh: string[] = [];
  const skipped: string[] = [];
  for (const [i, text] of add.entries()) {
    const rule = checked(text, `Rule ${i + 1}`);
    if (keys.has(ruleKey(rule))) { skipped.push(rule); continue; }
    keys.add(ruleKey(rule));
    fresh.push(rule);
  }

  const did = { removed: 0, corrected: 0 };
  const stopped = (why: string) => new WritError(`${why} Already done in this call: ${did.removed} removed and ${did.corrected} corrected. No rule was added.`);
  // The text is in the filter too, so a change made since the read above is never overwritten.
  for (const row of removals) {
    const r = await db.from("voice_memory").delete().eq("id", row.id).eq("rule", row.rule).select("id");
    if (r.error) throw stopped(`Could not remove a rule: ${r.error.message}.`);
    if (!r.data?.length) throw stopped(RULE_CHANGED);
    did.removed += 1;
  }
  for (const { row, rule } of corrections) {
    const r = await db.from("voice_memory").update({ rule }).eq("id", row.id).eq("rule", row.rule).select("id");
    if (r.error) throw stopped(`Could not correct a rule: ${r.error.message}.`);
    if (!r.data?.length) throw stopped(RULE_CHANGED);
    did.corrected += 1;
  }
  let added: { id: string; rule: string }[] = [];
  if (fresh.length) {
    const uid = await me(db);
    const r = await db.from("voice_memory").insert(fresh.map((rule) => ({ company_id: co.company_id, rule, origin: "manual", created_by: uid }))).select("id, rule");
    if (r.error) throw stopped(`Could not add the rules: ${r.error.message}.`);
    added = r.data as typeof added;
  }
  return { company: co.company, added, ...did, skipped_already_there: skipped, note: "Every later draft follows these rules (writ_get_voice)." };
}

// --- Library sources

export const SOURCE_CHARS = { min: 200, max: 300_000 } as const;
type Page = { ok: true; title: string; text: string; published: string } | { ok: false; reason: string; redirect?: string | null };
type Added = { source_id: string; existed: boolean; was_in_library: boolean; text_saved: boolean };
const ASK = "Ask the writer to paste the text.";

/** The page of a link, read by Writ itself. Throws with the reason when it cannot be read. */
async function readPage(db: SupabaseClient, company_id: string, url: string) {
  const r = await db.functions.invoke("fetch-url", { body: { company_id, url } });
  if (r.error) {
    const context = (r.error as { context?: unknown }).context;
    const body = context instanceof Response ? await context.json().catch(() => null) as { error?: string } | null : null;
    throw new WritError(`Nothing was saved. ${body?.error ?? "Writ could not read the page."} ${ASK}`);
  }
  const page = r.data as Page;
  if (!page.ok) {
    // The site chooses this address, so only a plain web address is passed on, never other text.
    const next = page.redirect && /^https?:\/\/[^\s"'<>]{1,1000}$/i.test(page.redirect) ? page.redirect : null;
    if (next) throw new WritError(`Nothing was saved. This address leads to another one, which the site gave: ${next} Show it to the writer, and try again with it on their yes.`);
    // Writ's reason can end with its own advice to paste. That is said once, at the end.
    throw new WritError(`Nothing was saved. ${page.reason.replace(/\s*Paste the (text instead|part you need)\.\s*$/i, "").trim()} ${ASK}`);
  }
  if ([...page.text].length > SOURCE_CHARS.max) throw new WritError(`Nothing was saved. The page has more than ${SOURCE_CHARS.max.toLocaleString("en-US")} characters. Ask the writer to paste the part that matters.`);
  return page;
}

export interface SourceInput { url?: string; text?: string; title?: string; published?: string; tags?: string[]; replace_text?: boolean; source_id?: string; in_library?: boolean; company?: string }

/** Puts a link or a text in the library, or changes a source that is there (its tags, or whether it is in the library). */
export async function saveSource(db: SupabaseClient, a: SourceInput) {
  const url = a.url?.trim() || undefined;
  const text = a.text?.trim() || undefined;
  if (a.source_id?.trim()) {
    if (url || text || a.title || a.published || a.replace_text) throw new WritError("With a source_id, only tags and in_library can be changed. To give a source its text, send its url and the text without source_id. Nothing was saved.");
    return changeSource(db, a.source_id.trim(), a);
  }
  if (a.in_library === false) throw new WritError("Name the source to take out of the library by its source_id (writ_list_knowledge shows it). Nothing was saved.");
  if (!url && !text) throw new WritError("Send a link (url) or a text with a title. Nothing was saved.");
  if (text) {
    const size = [...text].length;
    if (!a.title?.trim()) throw new WritError("A text needs a title. Nothing was saved.");
    if (size < SOURCE_CHARS.min) throw new WritError(`The text has ${size} characters, and a source needs at least ${SOURCE_CHARS.min}. Nothing was saved.`);
    if (size > SOURCE_CHARS.max) throw new WritError(`The text has ${size} characters, and ${SOURCE_CHARS.max} is the most. Ask the writer for the part that matters. Nothing was saved.`);
  }
  if (url && !/^https?:\/\/\S+$/i.test(url)) throw new WritError("The link must be a full address that starts with http:// or https://. Nothing was saved.");
  const co = pickCompany(await getSetup(db), a.company);

  const store = (page: { text?: string; title?: string; published?: string }) => db.rpc("add_library_source", {
    target_company: co.company_id, source_url: url ?? null, source_title: a.title?.trim() || page.title || "", source_published: a.published?.trim() || page.published || "",
    source_text: page.text ?? null, source_tags: a.tags ?? [], replace_text: a.replace_text === true,
  });
  let r = await (text || a.replace_text ? null : store({}));
  // A link that Writ has with its text needs no page: the page may be gone by now. Any other link is read first.
  if (!r || (r.error && /needs its text/i.test(r.error.message))) r = await store(text ? { text } : await readPage(db, co.company_id, url!));
  if (r.error) {
    if (r.error.code === "PGRST202" || /could not find the function/i.test(r.error.message)) throw new WritError(migrationHint);
    throw new WritError(`Nothing was saved: ${r.error.message}.`);
  }
  const s = r.data as Added;
  return {
    company: co.company, source_id: s.source_id, in_library: true, already_in_writ: s.existed, text_saved: s.text_saved,
    ...(s.existed && !s.text_saved ? { note: `This link was in Writ already${text ? ", and its saved text was kept: the text you sent was not used" : ""}. To replace its text, ask the writer, and call again with replace_text.` } : {}),
  };
}

async function changeSource(db: SupabaseClient, id: string, a: SourceInput) {
  if (!UUID.test(id)) throw new WritError("source_id must be the id shown by writ_list_knowledge or writ_search_material. Nothing was saved.");
  if (a.tags === undefined && a.in_library === undefined) throw new WritError("Send tags, or in_library, to change this source. Nothing was saved.");
  const patch = { ...(a.tags ? { tags: tidyTags(a.tags) } : {}), ...(a.in_library === undefined ? {} : { in_library: a.in_library }) };
  // The id is enough to find it. When a company is named too, it has to be that company's.
  const company = a.company?.trim() ? pickCompany(await getSetup(db), a.company).company_id : null;
  const change = db.from("sources").update(patch).eq("id", id);
  const rows = must(await (company ? change.eq("company_id", company) : change).select("id, title, tags, in_library"), "Nothing was saved. Writ refused the change") as { id: string; title: string; tags: string[]; in_library: boolean }[];
  if (!rows.length) throw new WritError("Source not found (or you don't have access). Nothing was saved.");
  const { id: source_id, ...s } = rows[0];
  return { source_id, ...s, ...(a.in_library === false ? { note: "It is out of the library. The source and the research that uses it are kept." } : {}) };
}
