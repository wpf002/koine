# CLAUDE.md

Instructions for Claude Code working in this repo. Read `ROADMAP.md` for what to build next and why.

## What this is

One product, Koine, for Bible translation into languages that have none. The UI never names its two halves; the code does, as `winnow-*` and `ford-*` packages.

- **Winnow** (`/projects` in the UI) reads a translation draft and ranks what a scarce human checker should read first. The product is the _ordering_, not the check list.
- **Ford** (`/languages` in the UI) runs before translation starts and ranks which existing Bible to adapt from, plus which words to collect from speakers first.

They share the `Language` table and nothing else. Keep it that way.

## Start here on a fresh clone

Run `pnpm db:generate`, then `pnpm db:migrate` and `pnpm db:seed`. Both APIs have been run against the generated client and a live Postgres.

`tsc` caches in `tsconfig.tsbuildinfo`, which is gitignored. A stale one can hide type errors after a contract changes; delete it if typecheck passes when it should not.

## The rule that matters most

**Scores are the product.** Changing a threshold, a weight, or a formula changes what a human sees first. So:

1. Never change a check or a threshold without running the measurement harness before and after:
   ```
   pnpm --filter @koine/winnow-core measure
   ```
2. Report both halves. False positive rate on published translations AND recall against injected defects. A change that improves one by wrecking the other is not an improvement.
3. **Hold-out discipline.** Indonesian is the diagnostic pair. Swahili, Tagalog and Spanish are held out. Tune while looking at Indonesian only, then run the full set. A fix that only helps the pair you tuned on is not a fix.
4. Put the number in the code. Every threshold in `packages/winnow-core/src/checks.ts` has a comment saying what it was measured against and why it is that value. Keep that up, and update it when you change it.

Current measured baseline, so you can tell a regression from a fix:

|                                         |                                      |
| --------------------------------------- | ------------------------------------ |
| False positives, published translations | 0.90% to 1.39% across four languages |
| Recall, 220 injected defects            | 91.4%                                |
| Precision at queue depth 100            | 100%                                 |
| Precision at queue depth 200            | 81.0%, with 73.6% recall             |

With a machine-derived term list, precision at depth 200 is 79.0% (was 45.5% before term findings were grouped per term). The first 100 entries now include 27 term groups, so precision at depth 100 with a term list is 73.0%.

## Architecture rules

- **Business logic lives in `packages/*-core` as pure functions.** No database, no HTTP, no I/O. That is why they can be measured against a corpus and tested against fixtures.
- **Route handlers are thin**: validate, query, call a core function, serialize. If a route grows an `if` with domain meaning, move it into a core package.
- **Shared contracts live in `packages/types`.** Define a response type locally in an app only when the wire shape is genuinely wider than the shared type.
- A check is a pure function from `CheckContext` to `CheckFinding[]`. It returns `[]` rather than guessing when its input is missing. `semanticDriftCheck` is the model: no ML service, no findings, no crash.
- A check that throws is recorded and skipped, never allowed to fail a run. A partial queue is useful; a crashed run is not.

## Data rules

- **The eBible corpus marks a bridged verse with the literal string `<range>`.** It is not verse text. `packages/corpus` handles this; do not re-introduce the bug by reading corpus lines directly.
- Absence from the public eBible corpus is not absence of a Bible. `data/gap-languages.csv` over-estimates the real gap, which Wycliffe put at 535 languages in mid-2026. Say so wherever the number appears.
- Ford's shipped scores are capped at 0.6 because there are no wordlists for these languages. The ranking is meaningful; the absolute numbers are not. Do not present them as confident.
- Regenerate datasets with `pnpm --filter @koine/ford-core build:gap-list`. Never hand-edit a file in `data/`.

## Honesty rules

This repo is public and the subject matter is one where a confidently wrong number does real harm.

- Never describe scaffolding as shipped. Anything short of running gets reported as short of running.
- `README.md` has a "What is and isn't verified" section. Keep it accurate. If you build something and cannot test it, it goes in the "not verified" list.
- Where a number is an approximation, label it in the API response, not just in a comment. `apps/ford-api` returns `basis: 'frequency-approximation'` for exactly this reason.
- Do not fabricate linguistic data. In the seed fixtures, a wordlist form that could not be verified was left out rather than guessed, because a fabricated cognate inflates the very number a field team uses to check the tool.

## Code style

- TypeScript strict. `pnpm typecheck`, `pnpm lint` and `pnpm build` must pass.
- The root `typescript` devDependency is 6.0.3 on purpose: typescript-eslint needs the TypeScript JS API, which TypeScript 7 does not ship. Every package type-checks with its own TypeScript 7.
- Comments explain _why_. A comment restating the line below it is noise; a comment explaining why a threshold is 3.0 and what it was measured against is the most valuable thing in the file.
- No `localStorage` or `sessionStorage` in `apps/web`.
- Stack is fixed: TypeScript, pnpm, Turborepo, Next.js, Fastify, Prisma, Postgres, Railway, with Python FastAPI for ML only. Deviate only when asked, and say why in one line first.

## Commands

```
pnpm dev                                        web :3000, winnow-api :3001, ford-api :3002
pnpm typecheck                                  all packages
pnpm test                                       212 TypeScript tests (both APIs' need DATABASE_URL)
pnpm db:generate | db:migrate | db:seed         Prisma
pnpm db:concept-index                           Ford's concept index over eng-engwebp (network)
pnpm --filter @koine/winnow-core measure        the measurement harness
pnpm --filter @koine/winnow-core measure:related  English versus related source, same draft
pnpm --filter @koine/winnow-core measure:revisions  queue and revision swaps against a real revision (Aruamu 2004 NT vs 2020 Bible)
pnpm --filter @koine/ford-core build:gap-list   regenerate the language datasets
cd apps/ml && python -m pytest tests            34 Python tests
```
