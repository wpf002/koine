"""Text embedding backends for Koine.

Koine runs in the field: laptops without GPUs, conferences without wifi, and
container images that have to stay small enough to deploy from a phone
tether. So the *default* embedder here is a deterministic character n-gram
hasher that needs nothing but numpy. A real sentence-transformer is available
but strictly opt-in, and a failure to load one degrades to the hashing
embedder instead of taking the service down.

The workload these vectors serve is quality estimation over back-translation:
we compare a source verse against a back-translation of the draft, and both of
those strings are in the *same* language (usually English). That is a much
easier problem than true cross-lingual similarity, and it is why a character
n-gram baseline is defensible here — shared content words share long character
n-grams, and back-translations of the same verse reuse most of the source's
vocabulary. It would be a bad baseline for comparing, say, Greek to Tagalog;
that is what KOINE_EMBEDDING_MODEL is for.
"""

from __future__ import annotations

import hashlib
import logging
import math
import os
import re
import unicodedata
from collections import Counter
from functools import lru_cache
from typing import Protocol, Sequence, runtime_checkable

import numpy as np

logger = logging.getLogger(__name__)

#: Sentinel model id meaning "do not load anything, use the pure-numpy hasher".
HASHING_MODEL_ID = "hashing-fallback"

#: Environment variable selecting the backend. Unset or ``hashing-fallback``
#: keeps the service dependency-light; anything else is treated as a
#: sentence-transformers model id.
MODEL_ENV_VAR = "KOINE_EMBEDDING_MODEL"

#: Output dimensionality of :class:`HashingEmbedder`. 512 is a compromise:
#: large enough that random n-gram collisions stay in the noise for
#: verse-length strings (a verse yields a few hundred n-grams), small enough
#: that a 1000-item batch is ~2 MB of float32 on the wire.
HASHING_DIM = 512

#: Character n-gram orders. 3 catches morphemes and short function words,
#: 5 catches most English word stems whole, and having all three makes the
#: representation degrade gracefully when a back-translation paraphrases a
#: word rather than dropping it ("created" vs "creating" still share "creat").
NGRAM_SIZES = (3, 4, 5)

_NON_WORD = re.compile(r"[^\w]+", re.UNICODE)


@runtime_checkable
class Embedder(Protocol):
    """The one interface the rest of the service programs against.

    Everything downstream (QE, /v1/embed) only needs unit-norm row vectors, so
    cosine similarity is a plain dot product and no caller has to remember to
    normalize.
    """

    @property
    def name(self) -> str:
        """Short backend name, e.g. ``hashing`` — reported by /health."""

    @property
    def model_id(self) -> str:
        """Identifier of the concrete model, echoed in every response."""

    @property
    def dim(self) -> int:
        """Vector dimensionality."""

    @property
    def similarity_floor(self) -> float:
        """Cosine value this backend produces for *unrelated* text.

        Every embedding space has a chance-level similarity above zero; for
        character n-grams over two English sentences it is substantial,
        because " the " and "ing" are in everything. QE subtracts this floor
        so that a returned 0 means "no better than chance" rather than "no
        shared characters", which is what a caller comparing against a fixed
        threshold actually needs.
        """

    def encode(self, texts: Sequence[str]) -> np.ndarray:
        """Return an ``(len(texts), dim)`` float32 array of unit-norm rows."""


def _normalize_text(text: str) -> str:
    """Fold a string down to the signal character n-grams should see.

    NFKC first so that typographic look-alikes (curly apostrophes, full-width
    Latin, composed vs decomposed accents) do not silently produce disjoint
    n-gram sets — real translation exports are full of them. Punctuation
    becomes whitespace rather than being deleted so that "God." and "God,"
    both reduce to the same token boundary, and the whole string is wrapped in
    single spaces so word-initial and word-final n-grams exist.
    """
    folded = unicodedata.normalize("NFKC", text).casefold()
    collapsed = _NON_WORD.sub(" ", folded)
    return " " + " ".join(collapsed.split()) + " "


def _hash_gram(gram: str) -> tuple[int, int]:
    """Map an n-gram to a (bucket, sign) pair.

    blake2b rather than :func:`hash` because Python's string hashing is salted
    per process — embeddings must be byte-identical across restarts and across
    machines, or cached QE scores in the database silently stop matching newly
    computed ones.

    The sign is the signed-hashing trick from Weinberger et al. (2009):
    collisions between unrelated n-grams then cancel in expectation instead of
    piling up as a positive similarity floor between every pair of strings.
    """
    digest = hashlib.blake2b(gram.encode("utf-8"), digest_size=8).digest()
    value = int.from_bytes(digest, "big")
    bucket = value % HASHING_DIM
    # Take the sign bit from a part of the digest the modulo did not consume,
    # so bucket and sign are effectively independent.
    sign = 1 if (value // HASHING_DIM) & 1 else -1
    return bucket, sign


class HashingEmbedder:
    """Deterministic character n-gram hashing embedder (numpy only).

    Pipeline: normalize -> extract (3,4,5)-grams over the whole normalized
    string -> sublinear term frequency -> signed hashing into `HASHING_DIM`
    buckets -> L2 normalize.

    Sublinear tf (``1 + log(count)``) matters because verses repeat function
    words heavily; without it, " the " alone can dominate a short verse's
    vector and make every pair of English strings look similar.

    N-grams are taken across word boundaries, not per word, so a little word
    order survives: "God created man" and "man created God" share unigrams but
    differ in their boundary-crossing 5-grams.
    """

    name = "hashing"
    model_id = HASHING_MODEL_ID
    dim = HASHING_DIM

    #: Measured on unrelated English verse-length sentence pairs, which land
    #: around 0.15-0.31 cosine purely on shared function words and common
    #: English character sequences. 0.20 sits in that band; subtracting it
    #: pulls unrelated pairs toward 0 without reordering anything (the
    #: transform is monotone, so it only rescales).
    similarity_floor = 0.20

    def _vector(self, text: str) -> np.ndarray:
        normalized = _normalize_text(text)
        counts: Counter[str] = Counter()
        for n in NGRAM_SIZES:
            if len(normalized) < n:
                continue
            for i in range(len(normalized) - n + 1):
                counts[normalized[i : i + n]] += 1

        vec = np.zeros(self.dim, dtype=np.float32)
        for gram, count in counts.items():
            bucket, sign = _hash_gram(gram)
            vec[bucket] += sign * (1.0 + math.log(count))

        norm = float(np.linalg.norm(vec))
        if norm == 0.0:
            # Empty or punctuation-only input. Return zeros rather than NaNs;
            # callers treat a zero vector as "no similarity information",
            # which is the honest answer for an empty string.
            return vec
        return vec / norm

    def encode(self, texts: Sequence[str]) -> np.ndarray:
        if not texts:
            return np.zeros((0, self.dim), dtype=np.float32)
        return np.vstack([self._vector(t) for t in texts])


class SentenceTransformerEmbedder:
    """Wraps a sentence-transformers model, imported lazily.

    The import lives inside ``__init__`` because ``sentence_transformers``
    pulls in torch, which costs seconds of startup and hundreds of megabytes
    of image. Deployments that do not set KOINE_EMBEDDING_MODEL never pay
    that, and the package is not in requirements.txt at all.
    """

    name = "sentence-transformers"

    #: A trained sentence encoder is already calibrated for semantic
    #: similarity, so QE should not shave anything off its cosines. If a
    #: specific model turns out to need calibration, that belongs in a
    #: per-model table here rather than in the scoring formula.
    similarity_floor = 0.0

    def __init__(self, model_id: str) -> None:
        from sentence_transformers import SentenceTransformer  # noqa: PLC0415

        self._model_id = model_id
        self._model = SentenceTransformer(model_id)
        self._dim = int(self._model.get_sentence_embedding_dimension())

    @property
    def model_id(self) -> str:
        return self._model_id

    @property
    def dim(self) -> int:
        return self._dim

    def encode(self, texts: Sequence[str]) -> np.ndarray:
        if not texts:
            return np.zeros((0, self.dim), dtype=np.float32)
        vectors = self._model.encode(
            list(texts),
            # Normalizing here keeps the Embedder contract identical to the
            # hashing backend, so QE never has to branch on which one is live.
            normalize_embeddings=True,
            convert_to_numpy=True,
            show_progress_bar=False,
        )
        return np.asarray(vectors, dtype=np.float32)


@lru_cache(maxsize=4)
def _build_embedder(model_id: str) -> Embedder:
    """Construct (and memoize) a backend for one model id.

    Cached on the id rather than on "no arguments" so that a test can flip the
    environment variable and get a different backend, while production — where
    the variable never changes — loads the model exactly once.
    """
    if not model_id or model_id == HASHING_MODEL_ID:
        return HashingEmbedder()

    try:
        embedder = SentenceTransformerEmbedder(model_id)
    except Exception as exc:  # noqa: BLE001 - any failure must degrade, not crash
        # Deliberately broad: a missing package, a failed model download, an
        # out-of-memory load, and a corrupt cache all have the same correct
        # response — keep serving with the fallback. Losing QE accuracy is
        # recoverable; a service that will not boot in the field is not.
        logger.warning(
            "Could not load embedding model %r (%s: %s); "
            "falling back to the deterministic hashing embedder.",
            model_id,
            type(exc).__name__,
            exc,
        )
        return HashingEmbedder()

    logger.info("Loaded sentence-transformers model %r (dim=%d)", model_id, embedder.dim)
    return embedder


def get_embedder() -> Embedder:
    """Return the process-wide embedder selected by ``KOINE_EMBEDDING_MODEL``."""
    return _build_embedder(os.getenv(MODEL_ENV_VAR, HASHING_MODEL_ID).strip())


def reset_embedder_cache() -> None:
    """Drop the memoized backends. Used by tests that change the environment."""
    _build_embedder.cache_clear()


def cosine_similarity(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Row-wise cosine similarity for two equally shaped unit-norm matrices.

    Kept here rather than in qe.py because it is the one place that knows the
    Embedder contract guarantees unit rows — so this is a dot product, and the
    only defensive work needed is clipping float error outside [-1, 1].
    """
    if a.shape != b.shape:
        raise ValueError(f"shape mismatch: {a.shape} vs {b.shape}")
    if a.size == 0:
        return np.zeros(a.shape[0], dtype=np.float32)
    sims = np.einsum("ij,ij->i", a, b)
    return np.clip(sims, -1.0, 1.0)
