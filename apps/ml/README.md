# @koine/ml

The optional machine-learning service behind Koine. Three things, one FastAPI
process:

| Endpoint     | What it does                                                              |
| ------------ | ------------------------------------------------------------------------- |
| `GET /health`  | Liveness, plus which embedding backend actually loaded                    |
| `POST /v1/embed` | Unit-norm sentence vectors                                              |
| `POST /v1/qe`  | Quality estimation: does a back-translation still say what the source said? |
| `POST /v1/align` | IBM Model 1 word alignment plus per-source-token coverage               |

`/v1/qe` is what Winnow's semantic-drift check calls, and `/v1/align`'s
`coverage` is how dropped content gets caught — a draft that omits half a
verse leaves half its source tokens unaligned. The Node side treats this
service as optional: when it is unreachable, the drift check returns nothing
rather than guessing, so Koine stays useful offline and in the field.

## Run it

```bash
cd apps/ml
pip install -r requirements.txt
uvicorn koine_ml.main:app --reload --port 8000
```

```bash
curl -s localhost:8000/health

curl -s -X POST localhost:8000/v1/qe \
  -H 'content-type: application/json' \
  -d '{"pairs":[{"id":"gen1.1","source":"In the beginning God created the heavens and the earth.","backTranslation":"In the beginning God created the heavens and the earth."}]}'
```

Tests:

```bash
pip install pytest httpx
python -m pytest tests -q
```

Docker: the provided `Dockerfile` installs only `requirements.txt`, so the
image ships with the hashing embedder. `ML_PORT` sets the listen port.

Batches are capped at 1000 items and 20,000 characters per string; going over
either returns `422` with a message naming the field and the limit.

## The two embedder modes

Selected by the `KOINE_EMBEDDING_MODEL` environment variable.

### `hashing-fallback` (default)

Deterministic character n-gram hashing — (3,4,5)-grams, signed-hashed into 512
dimensions, sublinear term frequency, L2-normalized. Needs nothing but numpy:
no model download, no network, no torch, no GPU.

This is a reasonable baseline specifically because QE compares a source verse
against a **back-translation**, and both strings are in the same language.
That is monolingual similarity, and back-translations of the same verse reuse
most of the source's vocabulary, so shared character n-grams carry real
signal. Sub-word n-grams also survive morphology ("created" / "creating" share
`creat`), which whole-word overlap would not.

Use it for: local development, CI, air-gapped and low-spec field deployments,
and any case where a reproducible score matters more than a marginally better
one. The vectors are byte-identical across processes and machines — blake2b,
not Python's per-process-salted `hash()` — so scores persisted today still
match scores computed after a restart.

Its limit is real and worth knowing: it measures lexical overlap, so a
faithful back-translation that paraphrases heavily scores lower than it
deserves. It will not flag a wrong translation that reuses the source's words.

### A sentence-transformers model

```bash
pip install -r requirements-ml.txt
export KOINE_EMBEDDING_MODEL=sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2
```

Any model id `sentence_transformers.SentenceTransformer` accepts. Real
semantic embeddings: paraphrase no longer costs score, and genuine meaning
changes are caught even when the wording is preserved.

Use it for: production QE where translators act on the scores, and any
comparison that is actually cross-lingual rather than source-vs-back-translation.

Costs: `torch` (hundreds of MB of image), seconds of startup while the model
loads, and a first-run model download that needs network. The import is lazy,
so a deployment that does not set the variable never pays any of it.

**Failure is soft.** A missing package, a failed download, or an OOM during
load logs a warning and falls back to the hashing embedder — losing QE
accuracy is recoverable, a service that will not boot in the field is not.
`GET /health` reports the backend that actually loaded, which is the only
place that discrepancy is visible, so check it after a deploy that was
supposed to load a model.

## Scoring, briefly

```
similarity = clamp01((cosine - chance_floor) / (1 - chance_floor))
r          = min(tokens_src, tokens_back) / max(tokens_src, tokens_back)
penalty    = min(1, r / 0.8) ** 1.5
score      = similarity * penalty
```

The length penalty is not decoration. Lexical similarity rewards overlap, not
completeness: a back-translation that keeps the first half of a verse shares
every word it contains with the source and would otherwise score high. The
penalty is flat within normal translation variance (±20% token count) and
superlinear past it, and it is symmetric — invented content is a defect too.

The chance floor exists because unrelated English sentences do not sit at
cosine 0; they sit around 0.2 on shared function words alone. Subtracting it
is a monotone rescale (it reorders nothing) that makes a fixed threshold like
Winnow's `0.6` mean the same thing across backends.

Full derivation and the reasoning behind each constant is in
`koine_ml/qe.py`.
