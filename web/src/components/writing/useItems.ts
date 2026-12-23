import { supabase } from "../../lib/supabase";
import { must, useLoad } from "../../lib/useLoad";
import { type ResearchItem } from "../../lib/types";
import { type Recipe } from "../../lib/recipes";
import { isOneSection } from "../../lib/stepViews";

/** Approved research for a section, or for the whole piece when sections have no research of their own. */
export function useItems(pieceId: string, sectionId: string | null) {
  return useLoad(
    async () => {
      let q = supabase.from("research_items").select("*, sources(id, url, title, published, in_library)")
        .eq("piece_id", pieceId).eq("status", "approved");
      q = sectionId ? q.eq("scope", "section").eq("section_key", sectionId) : q.eq("scope", "piece");
      return must<ResearchItem[]>(await q.order("created_at"));
    },
    [pieceId, sectionId],
  );
}

export const itemScope = (recipe: Recipe, sectionId: string) =>
  isOneSection(recipe.outline.mode) || !recipe.sections.research ? null : sectionId;
