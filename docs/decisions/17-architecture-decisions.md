# §17. Architecture decisions

### 17.1 Written from scratch (user decision)
- Writ's workflow is designed and built fresh, not adapted from an earlier tool's stages.

### 17.2 Why Writ needs a backend
| Need | Source | Can the browser alone handle it? |
|---|---|---|
| Fetching URLs from other sites (blocked by CORS) | §8.3, §12.7 | No |
| Isolated companies, with teams | §6, §14.3 | No (needs accounts) |
| Thousands of insight cards, bulk import, retrieval | §8.4 | Only partly (IndexedDB is slow and tied to one device) |
| Uploaded files and source snapshots | §8, §12.8 | Only partly (size limits, one device) |
| Safe storage of customer keys for several providers | §14.4 | Only partly (a browser-only app keeps them in plain text in `localStorage`) |
| Long jobs, such as extracting cards from 1,000 transcripts | §8.4 | No (the job dies when the tab closes) |
| Editorial record and audit export | §16.6 | Only partly (a record kept only in the writer's browser can't be trusted) |
| Billing by number of companies | §14.3 | No |
| Cost estimates and actual costs | §14.5 | Only partly |

### 17.3 Decision: Supabase (user decision, for free testing)
- **Comparison of free tiers:**
  - **Firebase Spark** can't run the core of Writ. Cloud Functions need the paid Blaze plan, and Spark functions can't call external APIs. Blaze has a free allowance but requires a billing card.
  - **Supabase Free** covers everything:
    - Postgres, with 500 MB per project and no backups
    - 1 GB of file storage, with a 50 MB maximum per upload
    - about 500K Edge Function calls per month
    - authentication
    - row-level security
    - 5 GB of data transfer per month
- **Why it fits beyond price:**
  - The data is relational: companies, pieces, research items, approvals, cards and threads.
  - Row-level security keeps each company isolated (§6).
  - pgvector is available if relevance search is needed later (§8.4).
- **Free-tier caveats during testing:**
  - The project pauses after 1 week of inactivity and has to be resumed manually.
  - There are 2 active projects.
  - Keep test data small, because snapshots and uploads fill the 1 GB quickly.
  - Moving to a paid plan is a settings change, with no code changes.
- These figures come from third-party pricing guides, dated May–October 2026. Check supabase.com/pricing before relying on them.

### 17.4 Decision: LLM calls run on the server (user decision)
- All model and search calls go through Supabase Edge Functions, using the company's active key (§14.4).
- Keys are stored encrypted on the server and are never sent back to the browser.
- **Benefits:**
  - background jobs (bulk card extraction, batch research)
  - accurate cost tracking per step and per company (§14.5)
  - one place for model routing (§14.5)
- **Responsibility:** we hold customers' keys. That requires encryption at rest, a narrow set of people with access, and a published key-handling policy.
- **Limit:** Edge Functions have execution time limits, so bulk jobs run as small batches with progress saved between them, not as one long call.

### 17.5 Decision: teams from day one (user decision)
- The first slice includes:
  - logins
  - invitations for each company
  - roles: at least **member** and **editor**, so a named editor can sign off on a piece (§16.6)
- Row-level security means a person sees only the companies they belong to.
- One person can belong to several companies. This covers the agency case in §6.

### 17.6 Open questions for architecture
- How background jobs are designed: batch size, retries, and how progress is shown.
- The key-encryption approach (Supabase Vault vs. app-level encryption) and the access policy.
- Whether roles beyond member and editor are needed (for example admin or billing owner).
- What we do when a test project reaches the free-tier limits.
