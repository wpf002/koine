# Roadmap

## The goal

A translation team somewhere finishes a draft of Mark in a language with no Bible. Today that draft waits months, sometimes years, for one of very few qualified checkers. Koine exists to shorten that wait and to help the team start from the right place.

Success is not a feature list. Success is one real project using this, and one checker saying the queue saved them time. Everything below is either on the path to that sentence or it is not worth building.

Two halves of one flow. **Ford** runs before translation starts and picks which existing Bible to adapt from. **Winnow** runs after a draft exists and ranks what a checker should read first. The join is that Ford's answer becomes Winnow's source text.

---

## Phase 0: make it run

Steps 1 to 4 are done: the client generates, the initial migration is committed, the seed loads, every route returns the shape the dashboard reads, and the demo queue works end to end. Steps 5 and 6 remain.

1. `pnpm db:generate` on a machine with network access. Prisma downloads an engine binary; the sandbox this was built in could not reach it.
2. `pnpm db:migrate` then `pnpm db:seed`.
3. Fix the type errors that appear in `apps/winnow-api/src/routes/` and `apps/ford-api/src/routes/`. That code was written against a database client that did not exist yet, so some `select` shapes and enum values will be wrong. This is the only unexercised code in the repo.
4. `pnpm dev`, open `localhost:3000`, work the demo queue with `j` / `k` / `a` / `d`.
5. Push to `github.com/wpf002/koine`, public.
6. Deploy per `RAILWAY.md`: four services plus Postgres.

**Done when** the Railway URL shows the demo review queue and both `/health` endpoints return `db: "up"`.

**Size** a day, mostly step 3.

---

## Phase 1: real data in

Right now the only way to get a translation into Winnow is the seed script. That makes it a demo, not a tool.

- ~~An import endpoint that takes a USFM file.~~ Done: `POST /v1/projects` and `/winnow/new` take a source and a draft export, pair them by reference, and run the checks. Not yet tried on a real Paratext export.
- ~~An import path for eBible.~~ Done: `POST /v1/projects/ebible` and the import form's eBible mode.
- ~~Wire Ford to Winnow.~~ Done: `Project` has `donorLangId`, `sourceTranslationId` and `draftTranslationId`. `sourceLabel` stays, because a USFM import has no corpus id to stand in for it. Start Project on a Ford donor creates the project with the donor's fullest open eBible text as source, and Upload Draft adds the draft later.

**Done when** you can paste two eBible ids in the browser and get a real ranked queue, and when picking a Ford donor creates the project automatically. Both work.

Finding while building it: most donors Ford ranks have no openly licensed text in the corpus (for Kerinci, 3 of the top 10 do). The seed fixtures' `scriptureSource` values name real Bibles, but they are not eBible corpus ids, so the link resolves donors through the corpus translation list instead.

**Size** one to two weeks.

---

## Phase 2: fix the term-list problem

This is the known defect, and it is the single biggest thing standing between the current engine and a queue a checker would trust.

A term list roughly halves queue quality. Precision at depth 200 falls from 81% to 45%. The cause is not bad terms. `israel` was rendered consistently in 98.1% of its 2,297 occurrences and still produced 44 findings, because 2% legitimate variation at that frequency is dozens of verses, and each one scores near 0.9.

The fix is structural, not a threshold. A term with 44 unmatched verses should be **one** finding saying "review how you render _brothers_", pointing at a list, rather than 44 entries competing with real defects.

- Schema: a finding needs to reference many verses. Add a `FindingVerse` join table, or a nullable `verseId` plus a `verseRefs String[]`.
- `termConsistencyCheck` emits one grouped finding per term instead of one per verse.
- The reviewer UI needs a grouped-finding view: the term, its approved renderings, and the list of verses that miss them.
- Re-run `pnpm --filter @koine/winnow-core measure`. Target: precision at depth 200 with a term list back near the 81% the deterministic checks achieve.

**Done when** the measured precision with a term list matches the measurement without one.

**Status:** built. Grouped findings live in the finding's evidence (`missCount`, `verses`) rather than a join table, because nothing queries findings by a non-anchor verse yet; add `FindingVerse` when something does. With the derived list, precision at depth 200 is 79.0% against 81.0% without one (was 45.5%), recall at 200 is 67.7% against 73.6%. Precision at depth 100 fell from 87.0% to 73.0%, because 27 term groups now sit in the first 100. The reviewer sees the term, its approved renderings, and the verses that miss them.

**Size** one week.

---

## Phase 3: adapt-from-a-relative mode

This is the actual product thesis and it has never been tested.

Every measurement so far compares a draft against **English**. But a real project adapts from a close relative, so the draft should track the source tightly. That means the thresholds can be far tighter and catch much more. Winnow currently needs a 3-sigma band to avoid noise against English; against Malay it should need much less.

- Add a project mode: `SOURCE_IS_RELATED` versus `SOURCE_IS_GATEWAY`.
- In related mode, lower `Z_THRESHOLD` and `MIN_TOKEN_DELTA` in `packages/winnow-core/src/checks.ts`, and raise the weight on the parallel-passage check, which should be near-deterministic between related languages.
- Measure it honestly: Indonesian against Malay is a real related pair in the corpus. Diagnose on one pair, hold others out, same discipline as before.

**Done when** you have numbers showing related mode detects more at the same false positive rate. If it does not, say so and drop the mode.

**Status:** measured, mode dropped. `scripts/measure-related.ts` checks the same draft against English and against a related Bible with identical injected defects. Malay against Indonesian is the diagnostic pair; there is no Standard Malay full Bible in the corpus, so the draft is `zlm-zlmKSZI` (NT). Lowering `zThreshold` or `minTokenDelta` on Malay never found more without pushing false positives past 2.5%, so there is no separate threshold set. The source itself is what helps, and only when it tracks the draft: Cebuano against Tagalog found 42% of lost clauses against 8% with English (both are Unlocked Literal Bibles from one English base, which flatters it), but Portuguese against a simplified Spanish found 18% against 32%. The follow-up is a project-level choice of source text, which Ford could inform by measuring how closely candidate texts align with a sample of the draft. The parallel-passage weight was not raised: nothing here measured ranking.

**Size** one to two weeks.

---

## Phase 4: Ford on real evidence

Ford currently ships a real dataset (`data/donor-rankings.csv`, 5,386 languages ranked) but every score is capped at 0.6 because there are no wordlists. The ranking is meaningful; the numbers are deliberately not.

- The elicitation planner runs on a frequency approximation, which `apps/ford-api` honestly labels `basis: 'frequency-approximation'`. Replace it with a real concept-to-verse index built by `packages/corpus/src/frequency.ts` over the source translation.
- Add a wordlist import so a field team can upload 40 collected concepts and watch confidence rise from 0.5 to something defensible.
- Publish `data/gap-languages.csv` and `data/donor-rankings.csv` as a standalone dataset with a short write-up. This is the calling card: it is the artifact an organization in this field would want and does not have.

**Done when** uploading a wordlist visibly changes a ranking, and the elicitation plan reports real verse coverage instead of an approximation.

**Size** one week, plus however long the write-up takes.

**Status:** built. `pnpm db:concept-index` indexes the 44 demo concepts over `eng-engwebp` (30,959 verses, 367,913 content tokens, 43,655 occurrences) and the elicitation route reports `basis: 'corpus-index'` with real per-concept verse counts. The result: all 44 concepts cover 13.6% of content tokens and make 7 verses readable at the 80% threshold, so "readable verses" only becomes a useful number with a few hundred concepts. Concepts match by English form, not sense, so "way" and "great" over-count. `POST /v1/languages/:iso/wordlist` (Upload Wordlist on the Ford page) validates rows in `ford-core/src/wordlist.ts`, stores them and rebuilds that language's donor cache. The write-up is [docs/dataset.md](docs/dataset.md); it is not published anywhere outside this repo.

---

## Phase 5: a human judges a queue

Everything above is pre-validation engineering. This is the gate.

Precision as measured here counts a finding on a verse I deliberately broke as correct. That measures the engine against defects it was built to find. It does not measure whether a checker, given the queue, would say their time was well spent.

- Get one translation consultant to work a real queue and mark each finding as worth-my-time or not.
- That produces the only number that matters, and it may be much worse than 81%.
- It also reveals check types nobody asked for and missing ones that matter more than anything here.

This needs a partner organization. SIL, unfoldingWord and ETEN all ship open source, and the gap dataset from Phase 4 is the thing to lead with.

**Done when** one consultant has given per-finding feedback on at least 200 findings from a real project.

**Size** unknown. Gated on relationships, not code.

**Status:** tooling built, study not started. The queue's two decisions are now Worth Reading (`a`) and Not Worth It (`d`), and `winnow-core/src/verdicts.ts` turns them into human precision: overall, at depths 50, 100 and 200 in queue order, and per check type, with a goal of 200 judged findings. `/v1/projects/:id/stats` returns it and the queue toolbar shows it. The consultant and the real project are still missing.

**Stand-in without a consultant:** `pnpm --filter @koine/winnow-core measure:revisions` runs Winnow on an earlier published edition and scores each finding by whether the later edition's team revised that verse. A scan of every minority language in the eBible corpus with two editions found one true revision pair, Aruamu (`msy-msy` 2004 NT against `msy-msy2020`). Result: no lift. 7 of 73 findings land on a verse-specific revision against 12.1% expected for verses of that length (0.79x); under any-revision, 45.2% against 43.0% (1.05x). Most of what the revisers changed was project-wide (a gender-inclusive word for people in ~550 verses, `ikara` to `ghaze` in 153 of 169), which no verse-level check predicts. An earlier version of this note said a loanword `plan` was dropped from 307 verses; it was not, the 2020 edition writes it joined to the number (`14plan`), and the diff now treats joins as spelling.

**Revision swaps (built):** `REVISION_SWAP` learns word swaps from verses that have a revision (Upload Revision, `PUT /v1/projects/:id/revision`) and flags unrevised verses still using the old word, one finding per swap. Learned from Matthew to Acts and scored on Romans to Revelation: 44 swaps fire on 1,534 verse flags; the revisers dropped the flagged word in 34.7% of them against 6.4% for a random word, and flagged verses were revised 1.17x as often as length-matched ones (the top 5 swaps alone give 1.13x, on 26 verses). The strongest swaps are overconfident (93% learned, 57% held out). Thresholds were fixed before the first run; there is no second revision pair to hold out.

---

## Phase 6: distribution

A tool nobody's workflow includes is dead regardless of how good it is.

- Paratext plugin, or Scripture Forge integration. Needs UBS registration and has real constraints around unpublished drafts.
- Until then, the USFM import from Phase 1 is the whole on-ramp.

**Status:** export built, plugin not started. Export CSV in the queue toolbar (`GET /v1/projects/:id/findings.csv`) writes the latest run in queue order with status, verdict, note and review time, so a team can work it in a spreadsheet. Import Verdicts (`POST /v1/projects/:id/verdicts`) reads the filled-in file back by its `finding_id` column and writes each verdict to its finding, so a consultant who judges offline still counts toward Phase 5's 200. Cells a spreadsheet would run as formulas are prefixed with an apostrophe. A Paratext plugin needs UBS registration and was not attempted. No Paratext notes format is written, because nothing here was tested against Paratext.

---

## Known weaknesses, carried forward

- **Parallel-passage detection is the weakest check**: 8 of 20 reordered passages found. It is now sequence-aware via bigram overlap, which took it from 2 of 20, but it needs better than that. The passage map is also only ~35 hand-entered pairs against thousands that exist.
- **`STRUCTURAL_ADDITION` recall is 86%**, against 100% for omission. Doubling a draft is missed in 7 of 50 cases and it is not yet clear why.
- **Semantic drift has never been measured.** It needs back-translations, and no corpus pair has them. It is also the only check that needs the ML service.
- **Ford has never been checked against an expert.** Nothing establishes that its rankings match what a linguist would say.

---

## How to tell if this is working

In order of how much each one means:

1. A consultant says the queue saved them time. (Phase 5)
2. A real project imports its own draft and gets a queue. (Phase 1)
3. Precision at depth 200 stays above 80% with a real term list. (Phase 2)
4. False positives stay near 1% on held-out languages after every change. (`measure.ts`, forever)
