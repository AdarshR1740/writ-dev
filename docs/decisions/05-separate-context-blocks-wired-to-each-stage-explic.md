# §5. Decision: separate context blocks, wired to each stage explicitly

- **User decision:** no inheritance tree (workspace → profile → project). "Each context should be separate, and we manually connect what is needed in each stage as required."
  - The user's example: projects, pieces and learned memory are not useful during pure research.
  - The goal is to never send unwanted context.
- **Blocks:**
  - Strategy (ICP, positioning)
  - Core voice
  - Format style profile (one per format)
  - Learned voice memory
  - Feedback log
  - Edit patterns
  - Choice history
  - Insights
  - Proprietary data
  - Brief, angle and outline
  - Research
- **Example wiring:**

  | Stage | Gets | Never gets |
  |---|---|---|
  | Research | Brief, angle, strategy | Voice, memory, samples |
  | Outline | Brief, angle, research, relevant insights, choice history | Samples |
  | Drafting | Outline, research, core voice + *matching* format profile, voice memory, edit patterns, relevant insights/data | Choice history, other formats' profiles |
  | Audit | Draft, core voice, format profile, research, insight/data cards (to check claims) | Samples |

- **Update from #2:** research now runs at two levels, the piece and each section (see §12.4). Outline and drafting receive only research items the writer has *approved*.

- **Who sets the wiring:** the wiring is built into the product so it works for most users without any setup. Users don't have to configure defaults or overrides.
