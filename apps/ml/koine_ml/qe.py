"""Reference-free quality estimation for back-translations.

Koine's semantic-drift check works like this: a translator drafts a verse in
the target language, someone (or a model) back-translates that draft into the
source language, and we ask "does the back-translation still say what the
source said?". Because both strings are in the same language, this reduces to
monolingual semantic similarity — no reference translation and no bilingual
model required.

Similarity alone is not enough, which is the whole reason this module is more
than one line of numpy. Lexical similarity rewards *overlap*, not *completeness*:
a back-translation that keeps the first half of a verse and drops the second
half shares every word it contains with the source and can score deceptively
high. Dropped content is the single most common and most damaging translation
error, so the score has to see it.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Sequence

import numpy as np

from .embeddings import Embedder, cosine_similarity, get_embedder

#: Length ratios above this are treated as free. Faithful translation and
#: back-translation legitimately shift token counts by up to ~20% (articles,
#: auxiliaries, compound splitting), and penalizing that would punish good
#: work and drown the signal we actually want.
LENGTH_TOLERANCE = 0.8

#: How hard the penalty bites once the ratio drops past the tolerance band.
#: 1.5 is superlinear on purpose: a 10% shortfall past tolerance is noise, a
#: 50% shortfall is a missing clause, and the score should separate those far
#: more than linearly.
LENGTH_EXPONENT = 1.5


@dataclass(frozen=True, slots=True)
class QePair:
    """One item to score: a source string and a back-translation of the draft."""

    id: str
    source: str
    back_translation: str


@dataclass(frozen=True, slots=True)
class QeScore:
    """Result for one pair.

    ``similarity`` and ``length_ratio`` are carried alongside the final score
    because a reviewer looking at a flagged verse needs to know *why* it was
    flagged: a low score from drift reads very differently from a low score
    from truncation, and the fix is different too.
    """

    id: str
    score: float
    similarity: float
    length_ratio: float


def _token_count(text: str) -> int:
    """Whitespace token count.

    Deliberately cruder than :func:`koine_ml.align.tokenize`: the length
    penalty only needs a proportional measure of how much text is present, and
    whitespace splitting behaves the same way for both strings, so any bias it
    has cancels in the ratio.
    """
    return len(text.split())


def length_penalty(source_tokens: int, back_translation_tokens: int) -> float:
    """Multiplicative penalty in ``[0, 1]`` for a length mismatch.

    ``r = min(len_s, len_b) / max(len_s, len_b)``, then::

        penalty = min(1, r / LENGTH_TOLERANCE) ** LENGTH_EXPONENT

    Using the symmetric min/max ratio rather than ``len_b / len_s`` means
    padding is penalized as well as truncation. That is intentional: a
    back-translation that invents a sentence is also a signal the draft is
    wrong, and an asymmetric ratio would let an over-long back-translation
    hide behind a ratio greater than one.

    The flat region below the tolerance is what stops this from being a
    length-similarity metric wearing a QE costume: within normal translation
    variance it contributes nothing, and only clear content loss moves it.
    """
    if source_tokens <= 0 or back_translation_tokens <= 0:
        return 0.0
    ratio = min(source_tokens, back_translation_tokens) / max(
        source_tokens, back_translation_tokens
    )
    return float(min(1.0, ratio / LENGTH_TOLERANCE) ** LENGTH_EXPONENT)


def calibrate_similarity(cosine: float, floor: float) -> float:
    """Rescale a raw cosine so that chance-level similarity maps to 0.

    ``(cos - floor) / (1 - floor)``, clamped to ``[0, 1]``.

    Embedding spaces do not put unrelated text at cosine 0 — character n-grams
    over two English sentences sit around 0.2 purely on shared function words.
    Consumers of this API compare against absolute thresholds (Winnow flags
    below 0.6), so handing them an uncalibrated cosine would mean every
    threshold has to be retuned per backend. This is a monotone transform: it
    changes no ranking, only the scale.
    """
    if floor >= 1.0:
        return 0.0
    return float(np.clip((cosine - floor) / (1.0 - floor), 0.0, 1.0))


def score_pairs(pairs: Sequence[QePair], embedder: Embedder | None = None) -> list[QeScore]:
    """Score back-translations against their sources.

    The formula, in full::

        cos       = cosine(embed(source), embed(back_translation))
        similarity = clamp01((cos - backend_floor) / (1 - backend_floor))
        r         = min(tokens_s, tokens_b) / max(tokens_s, tokens_b)
        penalty   = min(1, r / 0.8) ** 1.5
        score     = similarity * penalty

    A multiplicative penalty rather than an additive one because the two
    factors answer different questions and both must hold: "is the surviving
    text about the same thing?" and "did all the text survive?". Averaging
    them would let a perfect score on one mask a failure on the other, which
    is exactly the truncation case this is built to catch.

    Both strings are embedded in one batched call so a sentence-transformer
    backend gets a full batch rather than 2N single-item forward passes.
    """
    if not pairs:
        return []

    embedder = embedder or get_embedder()
    sources = [p.source for p in pairs]
    backs = [p.back_translation for p in pairs]

    source_vecs = embedder.encode(sources)
    back_vecs = embedder.encode(backs)
    cosines = cosine_similarity(source_vecs, back_vecs)

    floor = float(getattr(embedder, "similarity_floor", 0.0))

    scores: list[QeScore] = []
    for pair, cosine in zip(pairs, cosines, strict=True):
        src_tokens = _token_count(pair.source)
        back_tokens = _token_count(pair.back_translation)

        similarity = calibrate_similarity(float(cosine), floor)
        penalty = length_penalty(src_tokens, back_tokens)
        ratio = (
            min(src_tokens, back_tokens) / max(src_tokens, back_tokens)
            if src_tokens > 0 and back_tokens > 0
            else 0.0
        )

        scores.append(
            QeScore(
                id=pair.id,
                # Round at the boundary rather than deep in the pipeline:
                # these values are persisted and compared across runs, and
                # float32 dot-product noise in the 8th decimal is not
                # information anyone should be storing.
                score=round(similarity * penalty, 6),
                similarity=round(similarity, 6),
                length_ratio=round(ratio, 6),
            )
        )

    return scores
