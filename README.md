# Koine

Open tooling for Bible translation into languages that don't have one yet. Koine does two jobs: it ranks which verses in a draft a consultant should read first, and before drafting it ranks which existing translation to adapt from and which words to collect first.

## Status

v0.1, pre-alpha. Both engines are implemented, tested, and **measured against four real published translations** from the eBible corpus. Both APIs and the dashboard run against a live Postgres. See [Measured performance](#measured-performance) and [What is and isn't verified](#what-is-and-isnt-verified).

## Why

As of mid-2026 there are [535 languages](https://www.wycliffe.org/progress) where Bible translation has not started, down from 541 at the end of 2025. That pace is not a drafting-speed problem. Two things actually gate it.

**Checking, not drafting.** Wycliffe's own [reassessment of consultancy](https://wycliffe.net/2025/04/20/rethinking-bible-translation-consultancy/) says drafts "sit for months or even years in a long queue waiting to be accuracy-checked," because projects depend on a single consultant and consultants take many years to certify. Their proposed fix is to distribute checking to experienced translators and community leaders. Those reviewers need software that carries what a consultant carries in their head. **Winnow** is that: it does not judge a translation, it ranks what to look at, so a reviewer can work top-down and stop when their hours run out having seen the worst of it.

**Parallel data, not grammar.** A [2024 study](https://arxiv.org/html/2409.19151v2) tested whether LLMs can learn a language from a grammar book. They can't. All the gain came from the parallel sentences and wordlists inside the book; full grammatical description scored _worse_ than the parallel examples alone, by up to 7 CHRF++. Performance tracked vocabulary coverage from parallel data and nothing else. So the remaining languages are hard because they have no parallel text, and the two moves that work are adapting from a related language and collecting the right words first. **Ford** does both: it ranks candidate donor languages with a visible breakdown, and it plans elicitation as a coverage problem.

Neither product needs the target language to have any digital text, which is the constraint that makes these languages hard in the first place.

## Stack

| Layer           | Choice                            |
| --------------- | --------------------------------- |
| Language        | TypeScript (strict)               |
| Package manager | pnpm                              |
| Monorepo        | Turborepo                         |
| Web             | Next.js 16 (App Router), React 19 |
| API             | Fastify 5                         |
| ORM             | Prisma 7 + `@prisma/adapter-pg`   |
| Database        | Postgres 16                       |
| ML service      | Python 3.11 + FastAPI             |
| Hosting         | Railway                           |

## Local setup

```bash
git clone git@github.com:wpf002/koine.git
cd koine
pnpm install
cp .env.example .env          # then point DATABASE_URL at your Postgres
pnpm db:generate              # generate the Prisma client (needs network)
pnpm db:migrate               # create the schema
pnpm db:seed                  # load the demo dataset
pnpm db:concept-index         # optional: index elicitation concepts over the English Bible (needs network)
pnpm dev                      # web :3000, winnow-api :3001, ford-api :3002
```

The ML service is optional and runs separately. Without it the checks are deterministic only.

```bash
cd apps/ml
pip install -r requirements.txt
uvicorn koine_ml.main:app --reload --port 8000
```

To rebuild the whole tree from scratch, `./bootstrap.sh` is idempotent and regenerates every config file.

### Try it

After seeding, the demo project is 61 verses of a constructed Malay-like register with nine deliberately planted defects.

```bash
curl -X POST localhost:3001/v1/projects/<id>/runs
curl "localhost:3001/v1/projects/<id>/queue?limit=10"
curl localhost:3002/v1/languages/kvr/donors
```

Or open http://localhost:3000/projects, press Run Checks, and work the queue with `j`/`k`/`a`/`d`.

To check your own draft, open http://localhost:3000/projects/new and drop in two USFM exports from Paratext: the source the team translated from, and the draft. The import pairs them by reference, keeps every source verse, and runs the checks. Over HTTP it is `POST /v1/projects` with `name`, `targetIso`, `sourceLabel`, `sourceUsfm` and `draftUsfm`.

Two more ways in:

- **eBible ids.** Switch the import form to eBible Corpus and give a source id and a draft id, e.g. `eng-engwebp` and `ind-ind` (`POST /v1/projects/ebible`). Only verses both texts carry are kept, and bridged verses are merged on both sides.
- **From a donor.** On a language page, Start Project creates a project whose source is the donor's fullest openly licensed eBible text. It starts with no draft; Upload Draft (`PUT /v1/projects/:id/draft`) adds one and runs the checks. Donors with no open text in the corpus show No Open Text.

## Environment variables

| Name                         | Required | Where to get it                                                                                                     |
| ---------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`               | yes      | Local Postgres, or the Railway Postgres plugin                                                                      |
| `WINNOW_PORT`                | no       | Defaults to 3001                                                                                                    |
| `WINNOW_HOST`                | no       | Defaults to 0.0.0.0                                                                                                 |
| `FORD_PORT`                  | no       | Defaults to 3002                                                                                                    |
| `FORD_HOST`                  | no       | Defaults to 0.0.0.0                                                                                                 |
| `ML_SERVICE_URL`             | no       | Defaults to http://localhost:8000. Unreachable is handled                                                           |
| `ML_PORT`                    | no       | Defaults to 8000                                                                                                    |
| `KOINE_EMBEDDING_MODEL`      | no       | `hashing-fallback` (default, no download) or a sentence-transformers model id such as `sentence-transformers/LaBSE` |
| `NEXT_PUBLIC_WINNOW_API_URL` | no       | Inlined at build time, so changing it needs a rebuild                                                               |
| `NEXT_PUBLIC_FORD_API_URL`   | no       | Same                                                                                                                |
| `WEB_ORIGIN`                 | no       | CORS origin, defaults to http://localhost:3000                                                                      |
| `LOG_LEVEL`                  | no       | `debug` turns on Prisma query logging                                                                               |
| `KOINE_DATA_DIR`             | no       | Where the eBible corpus caches. Gitignored                                                                          |

## Project structure

```
apps/web              Next.js dashboard for both products
apps/winnow-api       Fastify service: runs, review queue, findings
apps/ford-api         Fastify service: languages, donors, elicitation
apps/ml               Python FastAPI: embeddings, alignment, quality estimation
packages/types        Shared contracts and zod schemas. No Prisma, no I/O
packages/usfm         USFM parsing, verse refs, tokenization, script detection
packages/corpus       eBible corpus loader and concept frequency indexing
packages/winnow-core  The checks and the ranking. Pure functions
packages/ford-core    Donor scoring, sound-class comparison, elicitation planner
packages/db           Prisma schema, client singleton, seed and fixtures
packages/config       Shared tsconfig
```

Both product engines are pure functions over plain types. They import no database and no HTTP, which is why they can be tested against fixtures and why either product could be extracted from this repo without untangling the other. `Language` is the only table the two share.

## How the Review Queue Ranks

Seven checks run over a project. Six are deterministic and need no model:

| Check                               | What it catches                                                    |
| ----------------------------------- | ------------------------------------------------------------------ |
| `TERM_INCONSISTENCY`                | Source uses a key term, draft uses none of the approved renderings |
| `TERM_REJECTED`                     | Draft uses a rendering the team explicitly rejected                |
| `STRUCTURAL_OMISSION` / `_ADDITION` | Draft-to-source token ratio far from the project's own median      |
| `UNTRANSLATED`                      | Draft is still the source text                                     |
| `ENCODING`                          | Mojibake, control characters, unexpected script mixing             |
| `PARALLEL_PASSAGE_MISMATCH`         | Source repeats itself, draft doesn't                               |
| `SEMANTIC_DRIFT`                    | Back-translation diverges from the source (needs the ML service)   |

Two decisions matter more than the check list:

**Scores are calibrated, not categorical.** Each check returns a claim about how likely this is to be a real problem. A missing key term scores higher when the same term is rendered consistently everywhere else, and lower when the term is inconsistent throughout, because that usually means the term list is wrong rather than the draft.

**Corroboration lifts a verse.** `prioritize()` treats checks as independent evidence and combines them, so two mediocre signals on one verse outrank one mediocre signal alone. Queue position is `0.7 × check score + 0.3 × combined verse confidence`.

The structural check uses median and MAD rather than mean and standard deviation, because genealogies and repeated formulae are genuine outliers that would widen a mean-based threshold enough to hide real omissions.

`GET /v1/projects/:id/stats` reports `versesToReview80`: how many findings a reviewer must read to cover 80% of total finding weight. That number is the product's actual claim.

Export CSV in the queue toolbar downloads the latest run in queue order, with each finding's verdict and note (`GET /v1/projects/:id/findings.csv`). A reviewer can fill in the `verdict` column offline (`worth` or `not_worth`; `yes` and `no` also work) and send the file back with Import Verdicts (`POST /v1/projects/:id/verdicts`). Rows are matched by `finding_id`, rows with no verdict are skipped, and a row naming another project's finding is rejected with its row number.

It also reports `humanPrecision`, the number that tests the claim. In the queue, `a` marks a finding Worth Reading and `d` marks it Not Worth It. Of the findings a reviewer has judged, the share marked worth reading is human precision, reported overall, at queue depths 50, 100 and 200, and per check type. Unjudged findings count for neither side. The queue toolbar shows it once anything is judged, against a goal of 200 judged findings.

## Measured performance

Measured against the eBible corpus with English (`eng-engwebp`) as source. Indonesian was used to diagnose; Swahili, Tagalog and Spanish were held out, so no threshold was tuned on them.

**False positive load.** Every finding on a published, consultant-checked translation is a candidate false positive. The rate is what decides whether a queue is usable.

| Target                 | Verses | Findings | Rate  |
| ---------------------- | ------ | -------- | ----- |
| Indonesian (diagnosed) | 15,826 | 167      | 1.06% |
| Swahili (held out)     | 30,959 | 280      | 0.90% |
| Tagalog (held out)     | 30,958 | 428      | 1.38% |
| Spanish (held out)     | 30,958 | 429      | 1.39% |

The first version of this engine flagged **9.93%** of the Indonesian translation. Three defects accounted for it, each fixed and each documented at its call site: the corpus loader read the `<range>` bridged-verse sentinel as verse text; the structural check used one global ratio baseline when per-book medians span 0.80 to 1.48; and it tested a right-skewed ratio with a symmetric band.

**Recall against injected defects.** Spanish, held out, with 270 defects injected at known references.

| Injected type               | Recall              | Correctly classified |
| --------------------------- | ------------------- | -------------------- |
| `ENCODING`                  | 50/50               | 50/50                |
| `STRUCTURAL_OMISSION`       | 50/50               | 50/50                |
| `TERM_INCONSISTENCY`        | 50/50               | 50/50                |
| `UNTRANSLATED`              | 50/50               | 50/50                |
| `STRUCTURAL_ADDITION`       | 43/50               | 43/50                |
| `PARALLEL_PASSAGE_MISMATCH` | 8/20                | 8/20                 |
| **Overall**                 | **251/270 (93.0%)** |                      |

**Queue quality.** This is the number the product lives on, since a reviewer works top-down and stops. Deterministic checks only:

| Queue depth | Recall | Precision |
| ----------- | ------ | --------- |
| 50          | 22.7%  | 100%      |
| 100         | 45.5%  | 100%      |
| 200         | 73.6%  | 81.0%     |
| 300         | 81.4%  | 59.7%     |

A reviewer reading 200 findings out of 30,958 verses sees 74% of the defects, and 4 in 5 of what they read is real.

**The term check used to dominate queue quality.** With one finding per verse, adding a machine-derived term list (co-occurrence, Dice ≥ 0.5) cut precision at depth 200 from 81.0% to 45.5%, and recall at that depth from 73.6% to 29.1%.

The cause is not bad terms. Every derived term scored above 0.87 consistency; `israel` scored 0.981 over 2,297 occurrences and still produced 44 findings, because 2% legitimate variation at that frequency is dozens of verses. Scoring a miss by the term's overall consistency therefore puts expected tail variation near the top of the queue.

The term check now emits **one** finding per term, anchored on its first miss and listing every verse that misses, so a checker makes one decision about the rendering. No score or threshold changed. Measured on the same run:

| With the derived term list | Findings | Precision at 100 | Precision at 200 | Recall at 200 |
| -------------------------- | -------- | ---------------- | ---------------- | ------------- |
| One finding per verse      | 1,160    | 87.0%            | 45.5%            | 29.1%         |
| One finding per term       | 668      | 73.0%            | 79.0%            | 67.7%         |
| No term list               | 629      | 100%             | 81.0%            | 73.6%         |

Depth 200 is back within 2 points of running without a list. The cost moved up the queue: the 39 term groups score near 0.9, so 27 of the first 100 entries are term groups. The harness injects no term defects, so it counts every group as a false positive; whether a checker agrees is a Phase 5 question. The groups were not down-weighted to win the number back, because the only injected-defect set is Spanish, which is held out.

### Related source versus English

The product thesis is that a draft adapted from a close relative can be checked more tightly than one checked against English. `pnpm --filter @koine/winnow-core measure:related` tests that: one published draft, checked against English and against a related Bible, over the verses all three share, with 50 lost clauses (30% of a verse) and 50 repeated clauses injected identically into both.

| Draft (related source)             | False positives, English → related | Lost clauses found | Repeated clauses found |
| ---------------------------------- | ---------------------------------- | ------------------ | ---------------------- |
| Malay (Indonesian AYT), diagnostic | 1.04% → 1.25%                      | 4% → 14%           | 2% → 8%                |
| Cebuano (Tagalog ULB), held out    | 1.26% → 1.92%                      | 8% → 42%           | 10% → 16%              |
| Portuguese (Spanish BES), held out | 0.95% → 1.51%                      | 32% → 18%          | 24% → 12%              |

A related source usually helps, but not always. The Spanish text is a simplified translation (Español Sencillo), while the Portuguese draft is a revision of the literal Almeida, which tracks English more closely. The Cebuano gain is also flattered: both the Tagalog and Cebuano texts are Unlocked Literal Bibles made from the same English base. What matters is how closely the source text tracks the draft, not only how related the languages are. A related-source mode with lower thresholds was also tested on Malay and dropped: every setting that found more pushed false positives past 2.5%.

## How Donor Ranking Scores

Donor suitability is a weighted blend of tree proximity, lexical similarity, script match, scripture availability, and geographic proximity, with two rules that override the arithmetic:

- **No scripture, no donor.** A donor with nothing to adapt from scores zero however closely related it is.
- **Confidence scales with evidence.** Lexical comparison over fewer than 20 shared wordlist concepts is shrunk toward a 0.6 ceiling. Without this, a language in the same subgroup with one wordlist entry scores 0.997, indistinguishable from one verified across a full wordlist. Genealogy is a prior, not a measurement. The shrink is multiplicative rather than a hard cap so that ranking survives even when confidence is low.

Lexical comparison maps orthography to broad articulatory sound classes before computing edit distance, so `p`/`b` counts as a routine correspondence and `p`/`k` does not. The cognate rate it reports is the same quantity a lexicostatistic wordlist comparison gives, so a linguist can check it against their own numbers.

Every ranking carries a `rationale` sentence and an `evidenceCount`. The number is meant to be argued with.

A field team raises that evidence by uploading a wordlist CSV (`concept,form,ipa`) on a language's page, or `POST /v1/languages/:iso/wordlist`. Rows with an unknown concept or an empty form are rejected with their row number, and the language's donor ranking is rebuilt.

The elicitation plan is measured when `pnpm db:concept-index` has run: it reports `basis: 'corpus-index'`, the source translation, and how many verses each concept appears in. Without the index it falls back to `basis: 'frequency-approximation'` and says which of its numbers not to trust. The dataset behind Ford's shipped rankings is described in [docs/dataset.md](docs/dataset.md).

## Deploy

Four services plus one Postgres in a single Railway project. Service names, build commands, and the `DATABASE_URL` variable-reference wiring are in [RAILWAY.md](./RAILWAY.md). Run `pnpm db:deploy` before the API services start; never `migrate dev` against production.

## What is and isn't verified

Being straight about this, because a scaffold that claims to be shipped is worse than one that admits what it is.

Verified:

- `pnpm install` from a clean clone
- `packages/{types,usfm,corpus,winnow-core,ford-core}` build and typecheck
- 212 TypeScript tests and 34 Python tests pass, including integration tests of the USFM, eBible, draft, revision, map, wordlist and verdict-import routes against Postgres
- The revision-swap check, learning from Aruamu's revised Gospels and Acts, flags words in Romans to Revelation that the revisers then dropped 34.7% of the time, against 6.4% for a random word; flagged verses were revised 1.17x as often as length-matched ones (`measure:revisions`)
- `apps/web` builds with `next build` and renders every route with both APIs down
- The ML service starts, and quality estimation separates identical, truncated, and unrelated back-translations
- `schema.prisma` validates against Prisma 7.10, and DDL derived from its parsed model applies cleanly to real Postgres 16. The migrations now create 12 tables with 13 foreign keys
- Both engines run against the seed fixtures loaded into that Postgres and read back out: all 9 planted defects detected, zero false positives, and donor rankings that put Malay and Indonesian at the top for Minangkabau and Swahili and Amharic at the bottom
- The corpus loader fetches live from eBible and the check engine runs over four real published translations, 108,701 verses in total, in under a second per translation. See [Measured performance](#measured-performance)
- `prisma generate` and `prisma migrate` run against Postgres 16; the initial migration is in `packages/db/prisma/migrations`
- Both APIs run against the seeded database and every route returns the shape the dashboard reads
- `pnpm lint` parses TypeScript and passes across every package
- The concept index builds from the live eBible English text in about 3 s, and the elicitation route switches to `corpus-index` when it exists. A wordlist upload changes a donor's `evidenceCount` in the cached ranking (integration test in `apps/ford-api`)

Not verified:

- eBible import ran against the live corpus: English against Indonesian (15,826 shared verses, 1.8 s to import, 0.3 s to check, 167 flagged verses, 1.05%) and English against Tagalog (a full Bible). Start Project from a language page created a 30,966-verse Indonesian-source project.
- USFM import is tested with hand-written USFM and an 8,100-verse synthetic export (0.7 s to import, 49 ms to run checks). It has not been run on a real Paratext export, whose markup is richer.
- The dashboard has no automated UI tests. It was checked by hand in a browser at desktop and phone widths, light and dark.
- Donor ranking has only ever been run against 14 seeded languages. Nothing establishes that its donor rankings agree with an expert's.
- The concept index matches English forms, not senses. "Way" in "by the way" counts as a road. No one has checked the 44 English form lists against a concordance.
- There is no Paratext plugin and no Paratext notes export. The CSV export has been opened as text, not in Excel or LibreOffice.
- No real field wordlist has been uploaded. The upload is tested with placeholder forms on synthetic languages.
- No human reviewer has judged a review queue. The verdict tooling and `humanPrecision` exist and are tested; the number has never been filled in by a consultant. The closest stand-in is `measure:revisions`, which asks whether the revisers of a published translation changed the verses Winnow flags. On Aruamu (2004 NT against the 2020 Bible) they did not, beyond chance: 7 of 73 findings sit on a verse-specific revision against 12.1% expected for verses of that length (0.79x), and 33 of 73 under the looser any-revision definition (1.05x). It is one language, the earlier text was already published and checked, and revisers fix things no check here looks at, so it does not show Winnow fails on rough drafts. It does show the verse-level checks do not find what a revision team found. The revision-swap check covers part of that gap (most revision edits were whole-text word swaps), but only once a team has revised some books, and its learned rate overstates the held-out one for the strongest swaps (93% learned, 57% held out, on 28 verses). It has been measured on one language with one book split, and no team has used Upload Revision. Precision here counts a finding on an injected verse as correct, which measures the engine against defects it was built to find, not against what a consultant would actually want to see first.

## Conventions

- Business logic lives in `packages/*-core` as pure functions. Route handlers validate, query, call a core function, and serialize. If a route grows an `if`, it belongs in a core package.
- Shared contracts live in `packages/types`. Define response types locally in an app only when the wire shape is genuinely wider than the shared type.
- Comments explain why, not what. A comment restating the line below it is noise; a comment explaining why the threshold is 2.5 is not.
- The two products share `Language` and nothing else. Resist adding a second shared table without a reason you would write down.
- Scores are the product. Changing a weight or a threshold changes what a reviewer sees first, so change them with a test that says what the new behavior is.
- No `localStorage` or `sessionStorage` in the web app.

## License

MIT. See [LICENSE](./LICENSE).

Built on public work: the [eBible corpus](https://github.com/BibleNLP/ebible-corpus), [Wycliffe's translation statistics](https://www.wycliffe.org/progress), and [Greek Room](https://greekroom.org/), which already does spell checking and word alignment for this domain and is worth using alongside this.
