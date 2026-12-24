import { type RefObject } from "react";
import { supabase } from "../lib/supabase";
import { must, useLoad } from "../lib/useLoad";
import { type Contract, type Piece, type Section } from "../lib/types";
import { ErrorText, Loading } from "./ui";
import { WritingBoard } from "./writing/WritingBoard";

/** Sections: research -> review -> brief -> write, one section at a time or research up front. */
export function WritingStep({ piece, ...props }: {
  piece: Piece;
  onChanged: () => void;
  /** Told when a prepare or AI-writing run starts and stops. */
  onBusyChange?: (busy: boolean) => void;
  /** Opens the next step (image prompts or sign-off). */
  onContinue?: () => void;
  finishLabel?: string;
  /** Holds the way out of this step while it is open: it saves the text first, then goes on. */
  leaving?: RefObject<((go: () => void) => void) | null>;
}) {
  const { data, error, reload } = useLoad(async () => {
    const [sections, contract] = await Promise.all([
      supabase.from("piece_sections").select("*").eq("piece_id", piece.id).order("position").then(must<Section[]>),
      supabase.from("piece_contracts").select("*").eq("piece_id", piece.id).single().then(must<Contract>),
    ]);
    return { sections, contract };
  }, [piece.id]);

  const loaded = data?.contract.piece_id === piece.id ? data : null;
  if (!loaded) return error ? <ErrorText>{error}</ErrorText> : <Loading />;
  if (loaded.sections.length === 0) return <p className="notice">This piece has no sections. Reopen the outline and add some.</p>;
  return (
    <div className="writing-wrap">
      {/* A later load that fails leaves the page, and the text being typed, as it is. */}
      <ErrorText>{error}</ErrorText>
      <WritingBoard key={piece.id} piece={piece} loaded={loaded.sections} contract={loaded.contract} reload={async () => (await reload())?.sections ?? null} {...props} />
    </div>
  );
}

export { ContractResults } from "./writing/ContractResults";
