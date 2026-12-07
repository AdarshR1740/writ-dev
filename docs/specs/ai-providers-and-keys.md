# Spec: AI provider keys and model routing
Status: built
Size: small

Written after the code (checklist 9.6). Test paths are relative to the repo root.

## Goal
A company stores its own AI provider keys safely, activates one provider, and routes each task to a model.

## Acceptance criteria
1. Only an editor can save, activate or remove a key, or fetch a provider's model list. These four actions are all the function offers. A member can see which providers have a key (from the database), never the key. A call with no provider or an unknown action is refused.
   Test: `supabase/functions/provider-keys/index.test.ts`
2. A key that is too short is refused before any provider is asked. A key the provider rejects is not stored. A provider that cannot be reached gives a 502 and nothing is stored.
   Test: same file.
3. A saved key is encrypted. Only its last four characters are ever shown. The key is never returned to the browser.
   Tests: same file; `supabase/functions/_shared/crypto.test.ts` (encryption, key versions, tamper check).
4. Only one provider is active. Activating one clears the old one first. If clearing fails, the new one is not switched on.
   Test: `supabase/functions/provider-keys/index.test.ts`
5. A local model needs an address and no key.
   Test: same file.
6. The model list is read with the saved key and shown newest first. A provider fault gives a 502 and a plain message.
   Test: same file.
7. A run with no AI key stops before any model call.
   Test: `supabase/functions/ai/index.test.ts`
8. Every successful run records its tokens and cost. A provider error or unreadable answer records no usage.
   Test: same file.
9. Different tasks use different models (for example a format profile is "reasoned", other documents are "written").
   Test: same file (consolidate).
10. Anthropic, OpenAI, Google and local providers all work.
    Test: Anthropic and OpenAI paths run against fakes in `supabase/functions/research/index.test.ts`. Gemini: key save, activation and the research estimate are tested (`provider-keys/index.test.ts`, `research/index.test.ts`), the adapter call is not. Local adapter: no test. No automated test calls a real provider API.

## Out of scope
- Meaning-based search, provider billing.
