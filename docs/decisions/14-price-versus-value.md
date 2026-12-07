# §14. Pain point #4: price versus value

### 14.1 How the market charges today
| Model | Who uses it | Typical price | What users dislike |
|---|---|---|---|
| **Per seat** | Jasper, Writer, Grammarly | Jasper Pro about $59–69 per seat per month | You pay for seats nobody uses. Five Jasper seats cost about $4,140 a year even in months with zero use. |
| **Per credit / usage** | Copy.ai (workflow credits), Anyword | Copy.ai $29/month, then a jump to $1,000/month for the next tier | The cost is opaque: Jasper publishes no per-credit rate. The jump between tiers is where buyers stall. |
| **Hybrid** | Copy.ai, Writer Starter | Seats plus credit caps | The bill is hard to predict. |
| **Generic chatbot** | ChatGPT, Claude | About $20/month | No workflow, but this is the price everyone compares against. |

Billing complaints from the research in §3:
- The annual rate is displayed, but users are billed the monthly rate.
- Users get locked into annual terms.
- Existing customers are not kept on their old price.
- The cost is hard to justify below about 10 pieces a month.

### 14.2 The real alternative is people, not software
- Freelance writer: about $250–400 for a mid-level 1,500-word B2B post.
- Specialist or subject-matter writer: $600–1,000+.
- Agency retainer: about $900–20,000 a month, averaging around $3,500.

These figures come from rate-guide blogs, so they are rough. The buyer's real question is "is this cheaper than a freelancer, and better?", not "is this cheaper than Jasper?"

### 14.3 Decision: pricing is tiered by number of companies (user decision)
- Pricing follows the company model in §6. A solo founder or in-house team needs one company. An agency needs one company per client.
- Tiers are set by how many companies are included (for example 1 / several / many). The exact boundaries and prices are still open.
- Proposed with this decision:
  - No per-seat charge inside a company.
  - No credits or usage caps from us.
  - Plain billing: the monthly price shown is the price charged, and existing customers keep their price. These come straight from the complaints in §14.1.

### 14.4 Decision: each company brings its own AI key (user decision)
- **Own key only to start.** We never pay for or mark up model costs. We charge for the system: workflow, memory, cards, review gates and the scope. An all-inclusive (managed AI) option may be added later if customers need it.
- **Several providers, one active at a time (user decision).**
  - A company can store keys for more than one provider, for example Claude and Gemini.
  - Only one provider is active at any moment, and all task types run on that provider's models.
  - This avoids mixing providers within a piece, but still lets a company switch.
- **Known trade-off.** One builder estimates that asking for a key loses 30–50% of signups on consumer tools. Our buyers are B2B content teams who already use AI tools (§8), so the cost should be lower for us. We should still measure it.
- **Search runs on the same key** by default (§12.6).

### 14.5 Decision: cost visibility and model routing by task (user decisions)
- **Estimate and actual.** ~~Before each step runs, the tool shows an estimated cost.~~ **Changed (user decision):** AI actions now run on one click, with no estimate step, because the extra click was friction. Every run still records its tokens and cost, and the monthly budget (including the hard limit) is still enforced on the server when a run starts. The usage section shows actual cost per piece, expandable to a per-task breakdown. Ask Writ still shows its per-question cost in the panel.
- **The main lever is choosing models by task type**, so that each task uses the cheapest model that does it well. Proposed starting mapping:

  | Task type | Needs | Model tier |
  |---|---|---|
  | Extracting and classifying: insight cards, research items, tagging, format checks | Accuracy on structure, little reasoning | Small and cheap |
  | Search plus source summaries | Search tool support, faithful quoting | Mid |
  | Contract suggestions, outline, checking against the contract | Reasoning | Mid to strong |
  | Drafting sections, voice consolidation | Best prose and voice-following | Strong |

- **Defaults plus advanced override (user decision).** We ship tested defaults for each task type and each provider. An advanced setting lets a company change the model for any task type.
- **Context blocks keep requests small.** The separate blocks and top-N retrieval from §5 and §8.4 reduce token use alongside the routing.
- **No per-piece cost figure is promised yet.** Measure real token use once the pipeline runs.
- The full design of routing comes later, along with the rest of the architecture.

### 14.6 Open questions for #4
- Tier boundaries (number of companies per tier) and prices, compared against freelancer cost per piece.
- The default model for each task type for each supported provider, and how we test those defaults.
- How accurate cost estimates can be before a step runs, given chat rounds and variable research volume.
- What happens to the stored keys of a company's inactive providers (security and storage), which links to the backend decision.
- Whether teams need spending alerts or limits on their own key.
