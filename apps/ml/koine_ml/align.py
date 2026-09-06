"""Word alignment via IBM Model 1, trained on the batch it is asked to align.

Why train per request instead of shipping a model? Koine's users translate
into languages that have no pretrained aligner and often no corpus at all
outside the project itself. The only parallel data that reliably exists is
the batch of verses the client just sent. IBM Model 1 is the right tool for
that: it is a bag-of-words translation model with a concave likelihood, so EM
converges to the global optimum from a uniform start, it needs no
hyperparameters, and a few hundred verse pairs are enough to lock down the
high-frequency lexicon.

What Winnow actually consumes is :func:`alignment_coverage` — the share of
source tokens that found *any* confident counterpart in the draft. Content
that was dropped in translation shows up as uncovered source tokens, which is
a signal you cannot get from a sentence-level similarity score.

Model 1 deliberately ignores word order (its distortion model is uniform).
That is a feature here: target languages reorder heavily against Greek or
English, and we only want to know whether the content is *present*.
"""

from __future__ import annotations

import re
from collections import defaultdict
from dataclasses import dataclass
from typing import Iterable, Sequence

#: Pseudo-token prepended to every source sentence. Target words with no real
#: counterpart (agreement particles, obligatory articles the source lacks)
#: align here instead of stealing probability mass from a real word, which is
#: what keeps spurious alignments out of the coverage figure.
NULL_TOKEN = "<null>"

#: NULL's translation distribution is held *fixed* at uniform over the target
#: vocabulary instead of being re-estimated by EM. This is the one deliberate
#: departure from textbook Model 1, and it exists because the textbook version
#: has a failure mode that matters here: NULL co-occurs with every target word
#: in the batch, so EM spreads its mass thin and NULL loses the argmax to any
#: real source word that happens to share a sentence with an inserted token.
#: Freezing it turns NULL into a background/chance model, which gives the
#: decoder a principled reading: align a target word to a source word only if
#: the learned lexicon explains it better than chance would. Raising this
#: multiplier makes the aligner more conservative (more words fall to NULL).
NULL_PRIOR = 1.0

#: EM iterations. Model 1's likelihood is concave, so this is purely a
#: convergence/latency trade; on batch-sized data the lexicon stops moving
#: after about five passes.
DEFAULT_ITERATIONS = 5

#: Posterior below which an alignment is not evidence of anything. Model 1
#: always emits an argmax, so without a floor every source token would look
#: "covered" and the dropped-content signal would be worthless.
DEFAULT_THRESHOLD = 0.25

_TOKEN_RE = re.compile(r"\w+", re.UNICODE)


def tokenize(text: str) -> list[str]:
    """Split into casefolded word tokens.

    Unicode-aware ``\\w+`` rather than ``str.split`` so punctuation does not
    fuse onto words — "earth." and "earth" must be the same type or the
    lexicon fragments and every sentence-final word looks rare.
    """
    return [m.group(0).casefold() for m in _TOKEN_RE.finditer(text)]


@dataclass(frozen=True, slots=True)
class AlignedPair:
    """One source token linked to one target token, with its posterior."""

    source_index: int
    source_token: str
    target_index: int
    target_token: str
    probability: float


@dataclass(frozen=True, slots=True)
class SentenceAlignment:
    """Alignment of a single sentence pair, plus the tokenizations used.

    The token lists are returned to the caller because indices are meaningless
    without them, and because the client must not have to re-implement this
    module's tokenizer to highlight a span in the UI.
    """

    id: str
    source_tokens: list[str]
    target_tokens: list[str]
    pairs: list[AlignedPair]
    coverage: float


class IbmModel1:
    """Lexical translation table t(target | source), estimated by EM.

    Stored as a nested dict rather than a matrix because the vocabulary is
    sparse: a batch of a thousand verses has maybe 4k source types and 4k
    target types, but only a small fraction of the 16M cells are ever
    non-zero, and a dense array would waste both memory and iteration time.
    """

    def __init__(self, iterations: int = DEFAULT_ITERATIONS) -> None:
        self.iterations = iterations
        # t[source_word][target_word] -> probability
        self.t: dict[str, dict[str, float]] = {}
        # Chance-level probability under the frozen NULL background; also used
        # as the fallback for target words the batch never contained.
        self._null_probability = 0.0

    def train(self, pairs: Iterable[tuple[Sequence[str], Sequence[str]]]) -> None:
        """Run EM over tokenized (source, target) sentence pairs.

        Uniform initialization is not a heuristic here — Model 1's objective
        is concave in t, so the starting point cannot change the optimum, only
        how fast we reach it.
        """
        corpus = [([NULL_TOKEN, *src], list(tgt)) for src, tgt in pairs]
        corpus = [(s, t) for s, t in corpus if t]  # empty targets contribute nothing
        if not corpus:
            self.t = {}
            return

        # Only ever consider pairs that actually co-occur in some sentence.
        # Everything else has zero posterior forever, so materializing it
        # would be pure waste.
        cooccur: dict[str, set[str]] = defaultdict(set)
        for src, tgt in corpus:
            for s in src:
                cooccur[s].update(tgt)

        t: dict[str, dict[str, float]] = {
            s: {w: 1.0 / len(targets) for w in targets} for s, targets in cooccur.items()
        }

        # The frozen background distribution (see NULL_PRIOR). Every target
        # type is equally likely under NULL, so the value is one number, and a
        # real source word must beat it to win an alignment.
        target_vocab = {w for _, tgt in corpus for w in tgt}
        self._null_probability = NULL_PRIOR / len(target_vocab)
        t[NULL_TOKEN] = {w: self._null_probability for w in target_vocab}

        for _ in range(self.iterations):
            counts: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
            totals: dict[str, float] = defaultdict(float)

            for src, tgt in corpus:
                for target_word in tgt:
                    # E-step: normalize this target word's affinity over the
                    # source words available in *this* sentence. The
                    # denominator is what makes a word that co-occurs with
                    # everything lose out to one that co-occurs selectively.
                    denom = 0.0
                    for source_word in src:
                        denom += t[source_word].get(target_word, 0.0)
                    if denom <= 0.0:
                        continue
                    for source_word in src:
                        weight = t[source_word].get(target_word, 0.0) / denom
                        if weight == 0.0:
                            continue
                        counts[source_word][target_word] += weight
                        totals[source_word] += weight

            # M-step. NULL is skipped: it is a fixed background, and
            # re-estimating it is exactly what makes it uncompetitive.
            for source_word, target_counts in counts.items():
                if source_word == NULL_TOKEN:
                    continue
                total = totals[source_word]
                if total <= 0.0:
                    continue
                t[source_word] = {w: c / total for w, c in target_counts.items()}

        self.t = t

    def align(
        self,
        source_tokens: Sequence[str],
        target_tokens: Sequence[str],
        threshold: float = DEFAULT_THRESHOLD,
    ) -> list[AlignedPair]:
        """Decode the Viterbi alignment for one sentence pair.

        Each target token picks the source token that best explains it, which
        is Model 1's exact decoding rule (the uniform distortion term cancels).
        The reported probability is the normalized posterior over *this*
        sentence's source tokens, not the raw lexical probability — a raw
        t(f|e) of 0.3 means something very different when the only competitor
        is 0.01 than when the competitor is 0.29.

        Target tokens whose best explanation is NULL, or whose posterior falls
        below ``threshold``, produce no pair at all. Emitting a low-confidence
        guess would inflate coverage and hide exactly the dropped content this
        function exists to expose.
        """
        if not source_tokens or not target_tokens or not self.t:
            return []

        pairs: list[AlignedPair] = []

        for target_index, target_word in enumerate(target_tokens):
            # Index 0 is NULL; a target word unseen in training still gets the
            # background probability there, so it resolves to "unaligned"
            # rather than to whichever source word happens to be present.
            scores = [self.t.get(NULL_TOKEN, {}).get(target_word, self._null_probability)]
            scores += [self.t.get(s, {}).get(target_word, 0.0) for s in source_tokens]
            denom = sum(scores)
            if denom <= 0.0:
                continue
            best_pos = max(range(len(scores)), key=scores.__getitem__)
            if best_pos == 0:
                continue  # best explanation is NULL: an inserted target word
            posterior = scores[best_pos] / denom
            if posterior < threshold:
                continue
            source_index = best_pos - 1  # undo the NULL offset
            pairs.append(
                AlignedPair(
                    source_index=source_index,
                    source_token=source_tokens[source_index],
                    target_index=target_index,
                    target_token=target_word,
                    probability=posterior,
                )
            )

        return pairs


def alignment_coverage(
    pairs: Sequence[AlignedPair],
    source_token_count: int | None = None,
    threshold: float = DEFAULT_THRESHOLD,
) -> float:
    """Share of source tokens that received a confident alignment.

    This is the dropped-content detector. A back-translation or draft that
    omits half a verse leaves half its source tokens unaligned, and that
    survives paraphrase and reordering in a way lexical overlap does not.

    ``source_token_count`` should be the length of the source tokenization.
    It is optional only so the function can be called with pairs alone, in
    which case it falls back to ``max(source_index) + 1`` — which silently
    ignores dropped tokens at the *end* of the sentence and therefore
    over-reports coverage. Pass the real count whenever you have it;
    :class:`SentenceAlignment` always does.

    Returns 0.0 for an empty source, since "no source tokens were covered" is
    the only defensible reading of "there were no source tokens".
    """
    if source_token_count is None:
        source_token_count = max((p.source_index for p in pairs), default=-1) + 1
    if source_token_count <= 0:
        return 0.0
    covered = {p.source_index for p in pairs if p.probability >= threshold}
    return len(covered) / source_token_count


def align_batch(
    items: Sequence[tuple[str, str, str]],
    iterations: int = DEFAULT_ITERATIONS,
    threshold: float = DEFAULT_THRESHOLD,
) -> list[SentenceAlignment]:
    """Align a batch of ``(id, source, target)`` triples against each other.

    Training and decoding both happen over the same batch, so a caller gets
    better alignments by sending more verses at once — the lexicon is only as
    good as the co-occurrence evidence in the request. A single-sentence
    request still works, but every source token in it will look equally
    plausible for every target token, so expect low posteriors and low
    coverage. That is honest, not broken.
    """
    tokenized = [(item_id, tokenize(src), tokenize(tgt)) for item_id, src, tgt in items]

    model = IbmModel1(iterations=iterations)
    model.train((src, tgt) for _, src, tgt in tokenized)

    results: list[SentenceAlignment] = []
    for item_id, src, tgt in tokenized:
        pairs = model.align(src, tgt, threshold=threshold)
        results.append(
            SentenceAlignment(
                id=item_id,
                source_tokens=src,
                target_tokens=tgt,
                pairs=pairs,
                coverage=alignment_coverage(pairs, len(src), threshold),
            )
        )
    return results
