# marginproof.ai

**Lane C.** The AI translates and explains. **It never computes a shown number and never decides safety** ([ADR 0003](../../../../docs/adr/0003-ai-translates-never-decides.md)).

## Owns

- `provider.py`: one interface (`translate`, `repair`, `explain`). The default is Claude. Responses are cached by a hash of the input.
- `translate.py`: human-language text → model elements with `Source` spans. Each element then goes through checks for schema, unit sanity, span and coverage.
- `repair.py`: takes a discrepancy and proposes a corrected element. The correction is accepted only if the oracle then agrees on that cart and on every earlier cart. After 3 failures the rule becomes Implementation drift.
- `explain.py`: fills ID and EN templates with solver numbers only.
- `fallback.py`: a keyword parser for the five demo rule types, used when there is no API.

## Contract

- JSON and CSV inputs never reach the LLM. They are parsed by code in `api`.
- Seller data in prompts is never logged.

## Must not import

`solver` internals, `oracle`.

Spec: [docs/ARCHITECTURE.md §6](../../../../docs/ARCHITECTURE.md#6-ai-layer).
