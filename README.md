# MarginProof

> Every voucher, every fee change, every cart, checked before you publish.

Sellers on more than one channel lose money on orders they never meant to subsidise. A customer's price comes from the store's discount engine, while the seller's fees come from the marketplace's rules. On top of that sit product costs and B2B contract terms. Each is configured separately, and nobody checks what happens when they all apply to the same order.

The problem is global, and right now it is most visible in Southeast Asia. In Indonesia in 2026, Shopee and TikTok Shop changed seller fees several times, and any one of those changes can quietly turn a profitable voucher into a losing one. MarginProof starts there. Its platform rules library is built so that more platforms (Tokopedia, Lazada, then Amazon, eBay and Mercado Libre) can be added later.

MarginProof turns all of these rules into one exact model and searches **every possible cart** for orders that break the seller's margin rule.

**Status:** the web prototype in [`web/`](web/) runs the full check in the browser on the demo seller: one typed model, an exhaustive cart search, an independent sandbox checkout, fixes, safe prices, what changed and a baseline comparison. The Python backend with CP-SAT is the path to large catalogues (see [Tech stack](#tech-stack)).

## Try the prototype

```bash
cd web
npm install
npm run dev     # http://localhost:3000
npm test        # engine, sandbox checkout, fixes, baselines, formatting and promo reading
```

What to try, in order:

1. **Home** shows the last check: rules read, carts searched, leaks found and how many the sandbox checkout confirmed.
2. **Losing orders** lists the 5 leaks. Open one to see its smallest cart and its costliest order as a price-and-fee waterfall, the same order replayed on the sandbox checkout, and the order payload. Hover a number in the explanation to light up its bar; switch the explanation between English and Indonesian.
3. **Fix studio** proposes the smallest change per leak and flags any fix that breaks a golden cart. *Apply and re-check* searches every cart again and ends at *"No leak within the modelled rules"*, with an evidence report to download.
4. **Check a promo**: type *"Voucher toko 15% maks Rp30rb, min belanja Rp50rb di Shopee"*. The AI highlights what it understood; the engine checks every cart that can use it and suggests fixes that are re-checked to pass.
5. **Fee changes**: paste a marketplace fee announcement, or pick a change. Only the leaks the change creates are shown.
6. **Benchmark** runs a 20-cart QA test plan, 10,000 random orders and the full search side by side.
7. **Safe prices**, **Connections** and **Rules** cover the lowest safe price per product, setup without file formats, and every rule traced to the words it came from.

All money is integer rupiah, floored at every step. The AI reading in the prototype is a keyword stand-in with the same output shape as the LLM call; it is marked in the code and in the UI.

## What it does

| | Feature | Result | In the prototype |
|---|---|---|---|
| F1 | **Rules map** | Promos, marketplace fees, product costs (HPP) and contract text become one typed model. Each rule links back to its source text. | Rules |
| F2 | **Leak search** | Finds every cart that breaks a margin rule (e.g. net margin ≥ 10%) and confirms it on an independent checkout. | Losing orders |
| F3 | **Worst case and minimal exploit** | The largest loss per order, and the smallest losing cart, which is the one a bargain hunter finds first. | Losing orders |
| F4 | **Safe minimum price** | The lowest safe list price per SKU per channel, under every allowed voucher combination. | Safe prices |
| F5 | **What changed** | Apply a marketplace fee update or a promo edit, and see only the new leaks it creates. | Fee changes |
| F6 | **Campaign worst case** | The maximum total loss of a campaign, given quotas and per-customer limits. | Backend |
| F7 | **Fix studio** | The smallest rule change that closes every leak while keeping the promos you want, then re-checked. | Fix studio |

## How it works

```
 promos · fees · HPP · contracts
              │
              ▼
   ┌──────────────────┐
   │ 1 Import         │  promos, fee versions, catalogue with costs, contracts
   │ 2 Translate      │  code parses files; AI translates text, with source quotes
   │ 3 Build          │  one integer-rupiah CP-SAT model per channel
   │ 4 Search         │  leak · worst case · minimal exploit · safe price · what changed
   │ 5 Confirm        │  every leaking cart replayed on an independent checkout (±Rp1)
   │ 6 Agree          │  edge-case carts must match before any "no leak" claim
   │ 7 Fix            │  smallest rule change that keeps the golden carts, re-checked
   │ 8 Report         │  findings in Rp · safe prices · what changed · evidence
   └──────────────────┘
```

In the prototype, steps 3–7 run in TypeScript in the browser: a bounded exhaustive search over every cart ([`web/lib/engine/`](web/lib/engine/)) and a separately written sandbox checkout that reads only the data ([`web/lib/oracle/`](web/lib/oracle/)). The backend swaps the search for CP-SAT so the same queries scale past a small catalogue.

Two loops keep it honest. A checkout mismatch at step 5 goes back to step 2 for repair, and every fix at step 7 is re-checked until no leak remains.

- **The solver and the checkout decide what is true.** The AI only translates rules and explains results. It never does arithmetic.
- **Leaks are confirmed independently.** A leak is shown as confirmed only after a separately written checkout reproduces it.
- **Claims say exactly what was checked.** MarginProof never claims "100% safe". It says **"No leak within the modelled rules"**, and reports how many edge-case carts the model and the checkout agreed on.

## Tech stack

| Layer | Choice |
|---|---|
| Model | Python 3.11, Pydantic v2 |
| Solver | Google OR-Tools CP-SAT |
| Backend | FastAPI, SQLite |
| AI | Claude (structured output), with a response cache |
| Front end | Next.js 16, Tailwind v4, Recharts (shadcn/ui chart pattern), Radix UI, Motion |
| Tests | pytest, Hypothesis |

## Repository

| Path | Contents |
|---|---|
| [`web/`](web/) | Web prototype: Next.js app, design tokens and UI kit |
| [`web/lib/engine/`](web/lib/engine/) | Demo model, pricing, exhaustive search, fixes, safe prices, what changed, promo check, baselines |
| [`web/lib/oracle/`](web/lib/oracle/) | Independent sandbox checkout; imports only the data |
| `backend/src/marginproof/` | *Next:* commerce model and platform library, CP-SAT solver, verification, AI, API |
| `backend/src/oracle/` | *Next:* independent sandbox checkout and settlement |
| `backend/baselines/` | *Next:* random fuzzing, property-based testing and LLM-only baselines |
| `data/demo_kopi_senja/` | *Next:* demo seller dataset for the backend (the prototype's lives in `web/lib/engine/data.ts`) |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Model, solver queries, oracle, API, data |
| [`docs/PLATFORM-RULES.md`](docs/PLATFORM-RULES.md) | Versioned Shopify, Shopee and TikTok Shop rules |
| [`docs/DEMO-DATASET.md`](docs/DEMO-DATASET.md) | "Kopi Senja": the demo seller and its 5 planted leaks |
| [`docs/TESTING.md`](docs/TESTING.md) | Tests, baselines and metrics |
| [`docs/adr/`](docs/adr/) | Key design decisions |

## Demo data

The demo seller, Kopi Senja, is made up. The fee *structures* follow the changes Indonesian marketplaces published in 2026. The fee *numbers* are simplified, and are labelled as demo values wherever they appear.

## Results

Measured in the prototype on the demo seller ([`docs/DEMO-DATASET.md`](docs/DEMO-DATASET.md)). The Benchmark screen runs the same comparison live.

| Method | Carts tried | Leaks found | Furthest below the rule | Smallest cart | Shows none are left |
|---|---|---|---|---|---|
| QA test plan | 20 | 0 of 5 | — | no | no |
| Random fuzzing (seed 7) | 10,000 | 5 of 5 | Rp303.800 (not known to be the worst) | no | no |
| **MarginProof** | 51,172 | **5 of 5** | Rp303.800 (exact) | yes | yes, within the stated bounds |

- The search covers every cart up to 4 units on the shops and marketplaces and 1–40 units for B2B, with every code combination, both customer tiers and all three shipping zones. It takes about 0.3 s in the browser.
- Model and sandbox checkout agree on 17,876 of 17,876 edge-case carts (gross within ±12% of every threshold), within Rp1.
- The recommended fixes close all 5 leaks and keep all 3 golden carts; a full re-check finds no leak.
- On a catalogue this small, random fuzzing finds every leak too, and here it even hits the costliest order. What it cannot tell is that this order is the costliest there is, which cart is the smallest, or that nothing is left after a fix.
- The one-prompt LLM baseline is not run in the prototype.
