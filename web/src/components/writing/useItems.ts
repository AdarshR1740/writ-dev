import { supabase } from "../../lib/supabase";
import { must, useLoad } from "../../lib/useLoad";
import { type ResearchItem } from "../../lib/types";
import { type Recipe } from "../../lib/recipes";
import { isOneSection } from "../../lib/stepViews";

/**
 * Approved research for a section, or for the whole piece when sections have no research of their own. Null while it loads.
 * `state` is the section's status: its research can change when that does.
 */
export function useItems(pieceId: string, sectionId: string | null, state = ""): ResearchItem[] | null {
  const { data } = useLoad(
    async () => {
      let q = supabase.from("research_items").select("*, sources(id, url, title, published, in_library)")
        .eq("piece_id", pieceId).eq("status", "approved");
      q = sectionId ? q.eq("scope", "section").eq("section_key", sectionId) : q.eq("scope", "piece");
      return { sectionId, items: must<ResearchItem[]>(await q.order("created_at")) };
    },
    [pieceId, sectionId, state],
  );
  // What was loaded for another section is not shown for this one.
  return data?.sectionId === sectionId ? data.items : null;
}

export const itemScope = (recipe: Recipe, sectionId: string) =>
  isOneSection(recipe.outline.mode) || !recipe.sections.research ? null : sectionId;
