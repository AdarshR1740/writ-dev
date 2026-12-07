import { useRef } from "react";
import { errorMessage, supabase } from "../../lib/supabase";
import { must } from "../../lib/useLoad";
import { CardForm, emptyCard } from "../CardForm";
import { ErrorText, Modal } from "../ui";
import { cardDetail } from "../../lib/cards";
import { withShortLock } from "../../lib/locks";

/** The writer gives the expert's answer to a question the benchmark raised: it becomes an insight card and approved research. */
export function ExpertAnswerModal({ question, pieceId, companyId, error, setError, onClose, onAdded }: {
  question: string;
  pieceId: string;
  companyId: string;
  error: string | null;
  setError: (message: string | null) => void;
  onClose: () => void;
  /** The answer is in the research: the caller refreshes. */
  onAdded: () => Promise<void>;
}) {
  const savedCard = useRef<string | null>(null);
  const savedQuote = useRef("");
  const close = () => { savedCard.current = null; setError(null); onClose(); };
  return (
    <Modal title="Add the expert's answer to this piece's research" onClose={close}>
      <p className="small muted">Question: {question}</p>
      <ErrorText>{error}</ErrorText>
      <p className="small muted">The answer is saved as an insight card in your library and added to this piece's research as an approved item, so the next check counts it.</p>
      <CardForm
        initial={{ ...emptyCard("opinion"), detail: "" }}
        submitLabel="Save and add to research"
        onCancel={close}
        onSubmit={async (f) => {
          setError(null);
          try {
            // The card is saved once; if adding it to the research fails, a retry reuses it instead of making a copy.
            if (!savedCard.current) {
              const { data: auth } = await supabase.auth.getUser();
              const card = must(await supabase.from("cards").insert({ ...f, company_id: companyId, created_by: auth.user!.id, origin: "manual" }).select("id, claim, detail").single()) as { id: string; claim: string; detail: string };
              savedCard.current = card.id;
              savedQuote.current = cardDetail(card.claim, card.detail);
            }
            // The writer is the one giving this answer, so it is added as approved.
            await withShortLock(pieceId, "research", async () => {
              const { error: e } = await supabase.rpc("add_answer_to_research", { target_piece: pieceId, card: savedCard.current, item_quote: savedQuote.current });
              if (e) throw e;
            });
            savedCard.current = null;
            await onAdded();
          } catch (e) {
            // Keep the form open so nothing typed is lost.
            setError(`${savedCard.current ? "The answer is saved as an insight card, but it isn't in the research yet: " : ""}${errorMessage(e)}`);
          }
        }}
      />
    </Modal>
  );
}
