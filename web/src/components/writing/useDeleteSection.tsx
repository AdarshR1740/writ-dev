import { useState } from "react";
import { supabase } from "../../lib/supabase";
import { type Piece, type Section } from "../../lib/types";
import { coversAll, removedWith } from "../../lib/sectionTree";
import { type MenuItem } from "../MoreMenu";
import { ClearButton } from "../ui";

/** "Delete section…" for a section's menu, and the window that asks first. No item for a piece's only section, or a finished piece. */
export function useDeleteSection({ piece, section, allSections, onDeleted }: { piece: Piece; section: Section; allSections: Section[]; onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  const reason = coversAll(allSections, section) ? "A piece needs at least one section" : null;
  const items: MenuItem[] = piece.stage === "done" || allSections.length === 1 ? []
    : [{ label: "Delete section…", danger: true, disabled: reason !== null, title: reason ?? undefined, onSelect: () => setOpen(true) }];
  const dialog = (
    <ClearButton what="this section" verb="Delete" busyText="Deleting…" hideButton open={open} onOpenChange={setOpen} consequence={removedWith(allSections, section)}
      onConfirm={async () => {
        const { error } = await supabase.rpc("delete_section", { target_section: section.id });
        if (error) throw new Error(/edit_locked/.test(error.message) ? error.message.replace(/^.*edit_locked:\s*/, "") : error.message);
        onDeleted();
      }} />
  );
  return { items, dialog };
}
