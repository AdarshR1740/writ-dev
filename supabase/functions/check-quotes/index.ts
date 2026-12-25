// Looks for the quotes of research items on the pages that they come from, and stores what it found. No AI is used.
// The caller sends only ids: the link and the quote come from the database, so nobody can have another text marked as found.

import { handle, json, UserError } from "../_shared/cors.ts";
import { admin, requireRole, requireUser } from "../_shared/supabase.ts";
import { checkQuotesBody } from "../_shared/schemas.ts";
import { readBody } from "../_shared/validate.ts";
import { fetchWords, quoteFinder } from "../_shared/web.ts";

const MAX_PAGES = 5;
const MAX_SECONDS = 40;
/** How many pages are in memory at the same time. */
const AT_ONCE = 2;

type Result = "found" | "not_found" | "page_unread" | "not_checked" | "no_quote" | "other_way" | "unknown";
interface Item {
  id: string;
  quote: string;
  source_type: string;
  quote_status: string;
  quote_check: string | null;
  sources: { url: string | null } | { url: string | null }[] | null;
}

/** Reads one page. Null when the time is over: a name lookup or a slow site must not hold the others. */
async function read(url: string, deadline: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), Math.max(0, deadline - Date.now())); });
  try {
    const page = await Promise.race([
      // An address that is refused (a private one, say) counts as a page that cannot be read.
      fetchWords(url, deadline).catch((e) => ({ ok: false as const, reason: e instanceof UserError ? e.message : "The page could not be read." })),
      late,
    ]);
    // A page that was cut off by the end of the time says nothing about the page.
    return page && !page.ok && Date.now() >= deadline - 20 ? null : page;
  } finally {
    clearTimeout(timer);
  }
}

Deno.serve(handle(async (req) => {
  const user = await requireUser(req);
  const body = await readBody(req, checkQuotesBody);
  const deadline = Date.now() + (body.seconds ?? MAX_SECONDS) * 1000;
  const { data: piece } = await admin.from("pieces").select("id, company_id, stage").eq("id", body.piece_id ?? "").maybeSingle();
  if (!piece) throw new UserError("Piece not found.", 404);
  await requireRole(user.id, piece.company_id, "member");
  // The record of a signed-off piece stays as it was signed: its pages are read again, and nothing is stored.
  const signed = piece.stage === "done";
  const ids = [...new Set((body.items ?? []).filter((x): x is string => Boolean(x)).map((x) => x.toLowerCase()))];
  if (!ids.length) throw new UserError("Name the research items to check.");

  const { data, error } = await admin.from("research_items").select("id, quote, source_type, quote_status, quote_check, sources(url)")
    .eq("piece_id", piece.id).in("id", ids);
  if (error) throw error;
  const items = new Map(((data ?? []) as Item[]).map((i) => [i.id, i]));

  const results = new Map<string, { result: Result; reason?: string }>();
  const pages = new Map<string, Item[]>();
  for (const id of ids) {
    const item = items.get(id);
    const source = Array.isArray(item?.sources) ? item.sources[0] : item?.sources;
    if (!item) results.set(id, { result: "unknown" });
    else if (item.source_type === "card" || !source?.url || (item.quote_status !== "unverified" && !item.quote_check)) results.set(id, { result: "other_way" });
    else if (!item.quote.trim()) results.set(id, { result: "no_quote" });
    else if (!pages.has(source.url) && pages.size === MAX_PAGES) results.set(id, { result: "not_checked" });
    else pages.set(source.url, [...(pages.get(source.url) ?? []), item]);
  }

  const checked: { item: string; url: string; quote: string; result: Result }[] = [];
  const queue = [...pages];
  const work = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await look(...next);
  };
  const look = async (url: string, wanted: Item[]) => {
    const page = await read(url, deadline);
    const has = page?.ok ? quoteFinder(page.words) : null;
    for (const item of wanted) {
      const result: Result = !page ? "not_checked" : !has ? "page_unread" : has(item.quote) ? "found" : "not_found";
      results.set(item.id, { result, ...(page && !page.ok ? { reason: page.reason.replace(/\s*Paste the (text instead|part you need)\.$/, "") } : {}) });
      if (page) checked.push({ item: item.id, url, quote: item.quote, result });
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  if (checked.length && !signed) {
    const saved = await admin.rpc("save_quote_checks", { target_piece: piece.id, results: checked });
    if (saved.error) throw saved.error;
  }
  return json({ saved: !signed, results: ids.map((item) => ({ item, ...results.get(item) })) });
}));
