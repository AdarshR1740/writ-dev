import { type ResearchItem } from "./types";

/** The site an item's source came from (e.g. "jasper.ai"), or "Your insights" for items from the insight cards. */
export function publisherOf(item: ResearchItem): string {
  const url = item.sources?.url;
  if (!url) return "Your insights";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url; // not a web address: show the source as it was written
  }
}

export const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3));
