# MarginProof

> Every voucher, every fee change, every cart, checked before you publish.

Sellers on more than one channel lose money on orders they never meant to subsidise. A customer's price comes from the store's discount engine, while the seller's fees come from the marketplace's rules. On top of that sit product costs and B2B contract terms. Each is configured separately, and nobody checks what happens when they all apply to the same order.

The problem is global, and right now it is most visible in Southeast Asia. In Indonesia in 2026, Shopee and TikTok Shop changed seller fees several times, and any one of those changes can quietly turn a profitable voucher into a losing one. MarginProof starts there. Its platform rules library is built so that more platforms (Tokopedia, Lazada, then Amazon, eBay and Mercado Libre) can be added later.

MarginProof turns all of these rules into one exact model and searches **every possible cart** for orders that break the seller's margin rule.

**Status:** the web prototype in [`web/`](web/) runs the full check in the browser on the demo seller: one typed model, an exhaustive cart search within stated bounds, a separately written sandbox checkout, fixes, safe prices, what changed and a baseline comparison.

**Not built yet:** the backend is a placeholder. There is no CP-SAT solver, no live marketplace connection (Connect is simulated), no live checkout and no LLM call; the AI reading is a keyword stand-in. The Python backend with CP-SAT is the path to large catalogues (see [Tech stack](#tech-stack)).

## Try the prototype

```bash
cd web
npm install
npm run dev     # http://localhost:3000
npm test        # engine, sandbox checkout, fixes, baselines, formatting and promo reading
```

What to try, in order:

1. **Home** shows what the last 30 days of orders fell short of the margin rule (Rp584.067 on 23 of 1,708 orders), the leaks that cost the most, and what the latest TikTok Shop fee change costs each month.
2. **Promo check**: type *"Voucher toko 15% maks Rp30rb, min belanja Rp50rb di Shopee, kuota 2.000"*. The AI highlights what it understood. The engine checks every cart that can use the voucher, prices it across its quota on the past order mix (likely Rp267.448, worst case Rp8.864.000), and finds how far each setting can go: up to 6% off, a minimum spend from Rp125.000, a cap up to Rp3.000, or sachets left out.
3. **Fee changes**: paste a marketplace fee announcement, or pick a change. You see its monthly cost on your past orders, the orders it pushes under the rule, the new leaks, and the new safe prices. TikTok Shop raising its dynamic commission cap to Rp650.000 on 18 May opens a leak on the espresso machine; the cut to Rp60.000 on 16 Sep closes it.
4. **Leaks** ranks the 4 leaks under today's fees by what they cost in the last 30 days. Open one to see its smallest cart and its costliest order as a price-and-fee waterfall, replayed on the sandbox checkout. Hover a number in the explanation to light up its bar, and switch the explanation between English and Indonesian.
5. **Past orders** prices every order on the current rules and traces each order under the rule to its leak. Upload your own CSV export or use the 30 demo days.
6. **Fixes** proposes the smallest change per leak, with the steps to make it in Shopify, Shopee Seller Centre, TikTok Shop Seller Center or the café contract. It flags any fix that breaks a golden cart. *Apply and check again* searches every cart again and ends at *"No leak within the modelled rules"*.
7. **Evidence** is the report of the last check: the claim, its bounds, the leaks before and after, the fixes, the golden carts and the rules outside the claim. Download it as Markdown or print it to PDF.
8. **Safe prices**, **Connections**, **Rules** and **How it works** cover the lowest safe price per product, setup, every rule traced to its source words, and the check step by step next to a QA plan and random fuzzing.

All money is integer rupiah, floored at every step. The AI reading in the prototype is a keyword stand-in with the same output shape as the LLM call; it is marked in the code and in the UI.

## What it does

| | Feature | Result | In the prototype |
|---|---|---|---|
| F1 | **Rules map** | Promos, marketplace fees, product costs (HPP) and contract text become one typed model. Each rule links back to its source text. | Rules |
| F2 | **Leak search** | Finds every cart that breaks a margin rule (e.g. net margin ≥ 10%) and replays it on a sandbox checkout. | Leaks |
| F3 | **Worst case and minimal exploit** | The largest loss per order, and the smallest losing cart, which is the one a bargain hunter finds first. | Leaks |
| F4 | **Rupiah at risk** | Past orders priced on the current rules, each order under the rule traced to its leak, so every leak has a rupiah figure. | Past orders, Home |
| F5 | **Promo check before publishing** | A promo written in plain words, checked on every cart, priced across its quota, with the range each setting can take. | Promo check |
| F6 | **What changed** | A marketplace fee update or a promo edit, priced on a month of orders, with the new leaks and new safe prices. | Fee changes |
| F7 | **Safe minimum price** | The lowest safe list price per SKU per channel, under every allowed voucher combination. | Safe prices |
| F8 | **Fix studio** | The smallest rule change that closes every leak while keeping the promos you want, with the steps for each platform, then checked again. | Fixes |
| F9 | **Evidence report** | The claim, its bounds and its agreement count, ready to share. | Evidence |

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
   │ 5 Replay         │  every leaking cart replayed on a separate checkout (±Rp1)
   │ 6 Agree          │  edge-case carts must match before any "no leak" claim
   │ 7 Fix            │  smallest rule change that keeps the golden carts, re-checked
   │ 8 Report         │  findings in Rp · safe prices · what changed · evidence
   └──────────────────┘
```

In the prototype, steps 3–7 run in TypeScript in the browser: a bounded exhaustive search over every cart ([`web/lib/engine/`](web/lib/engine/)) and a separately written sandbox checkout that reads only the data ([`web/lib/oracle/`](web/lib/oracle/)). The backend swaps the search for CP-SAT so the same queries scale past a small catalogue.

Two loops keep it honest. A checkout mismatch at step 5 goes back to step 2 for repair, and every fix at step 7 is re-checked until no leak remains.

- **The solver and the checkout decide what is true.** The AI only translates rules and explains results. It never does arithmetic.
- **Leaks are replayed on a second implementation.** A leak is shown only after a separately written sandbox checkout reproduces it. In the prototype both read the same rules, so a misread platform rule would fool both; a live checkout is next.
- **Claims say exactly what was checked.** MarginProof never claims "100% safe". It says **"No leak within the modelled rules"**, and reports how many edge-case carts the model and the checkout agreed on.

## Tech stack

| Layer | Choice |
|---|---|
| Model | Python 3.11, Pydantic v2 |
| Solver | Google OR-Tools CP-SAT |
| Backend | FastAPI, SQLite |
| AI | Gemini (structured output, off until a key is set), with a keyword fallback |
| Front end | Next.js 16, Tailwind v4, Recharts (shadcn/ui chart pattern), Radix UI, Motion |
| Tests | pytest, Hypothesis |

## Repository

| Path | Contents |
|---|---|
| [`web/`](web/) | Web prototype: Next.js app, design tokens and UI kit |
| [`web/lib/engine/`](web/lib/engine/) | Demo model, pricing, exhaustive search, fixes, safe prices, what changed, promo check, baselines |
| [`web/lib/oracle/`](web/lib/oracle/) | Separately written sandbox checkout; imports only the data |
| `backend/src/marginproof/` | *Next:* commerce model and platform library, CP-SAT solver, verification, AI, API |
| `backend/src/oracle/` | *Next:* independent sandbox checkout and settlement |
| `backend/baselines/` | *Next:* random fuzzing, property-based testing and LLM-only baselines |
| `data/demo_kopi_senja/` | *Next:* demo seller dataset for the backend (the prototype's lives in `web/lib/engine/data.ts`) |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Model, solver queries, oracle, API, data |
| [`docs/PLATFORM-RULES.md`](docs/PLATFORM-RULES.md) | Versioned Shopify, Shopee and TikTok Shop rules |
| [`docs/DEMO-DATASET.md`](docs/DEMO-DATASET.md) | "Kopi Senja": the demo seller and its planted leaks |
| [`docs/TESTING.md`](docs/TESTING.md) | Tests, baselines and metrics |
| [`docs/adr/`](docs/adr/) | Key design decisions |

## Demo data

The demo seller, Kopi Senja, is made up. The fee *structures* follow the changes Indonesian marketplaces published in 2026. The fee *numbers* are simplified, and are labelled as demo values wherever they appear. The TikTok Shop commission caps (Rp40.000, Rp650.000 from 18 May 2026, Rp60.000 from 16 Sep 2026) and the Rp1.250 processing fees follow published announcements; sources are in [`docs/PLATFORM-RULES.md`](docs/PLATFORM-RULES.md).

## Results

Measured in the prototype on the demo seller ([`docs/DEMO-DATASET.md`](docs/DEMO-DATASET.md)). The How it works screen runs the same comparison live.

| Method | Carts tried | Leaks found | Furthest below the rule | Smallest cart | Shows none are left |
|---|---|---|---|---|---|
| QA test plan | 20 | 0 of 4 | — | no | no |
| Random fuzzing (seed 7) | 10,000 | 4 of 4 | Rp303.800 (not known to be the worst) | no | no |
| **MarginProof** | 52,292 | **4 of 4** | Rp303.800 (exact) | yes | yes, within the stated bounds |

- The search covers every cart up to 4 units on the shops and marketplaces and 1–40 units for B2B, with every code combination, both customer tiers and all three shipping zones. It takes under a second.
- Model and sandbox checkout agree on 18,236 of 18,236 edge-case carts (gross within ±12% of every threshold), within Rp1.
- The recommended fixes close all 4 leaks and keep all 3 golden carts. A full check afterwards finds no leak, and none of the 1,708 past orders falls under the rule.
- On 30 days of demo orders (1,708 orders, 6 Nov – 5 Dec 2026), 23 orders fell Rp584.067 short of the rule and Rp97.902 was lost outright. Free shipping to Papua and the B2B rep discount account for most of it. The SENJA20 leak has not appeared in past orders yet.
- The 18 May TikTok Shop commission cap rise costs Rp1.320.000 a month on these orders and opens the espresso machine leak; the 16 Sep cut saves Rp1.260.000 a month and closes it. The Shopee programme fee change creates no leak.
- On a catalogue this small, random fuzzing finds every leak too, and here it even hits the costliest order. What it cannot tell is that this order is the costliest there is, which cart is the smallest, or that nothing is left after a fix.
- The one-prompt LLM baseline is not run in the prototype.
