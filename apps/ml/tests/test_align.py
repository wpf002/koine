"""Tests for batch-trained IBM Model 1 alignment.

The toy corpus is the standard Model 1 teaching example (Koehn, *Statistical
Machine Translation*): a handful of German/English pairs whose correct
alignment is unambiguous to a human. If EM cannot recover *these*, nothing it
produces on real verse data is trustworthy.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from koine_ml.align import IbmModel1, align_batch, alignment_coverage, tokenize
from koine_ml.main import MAX_BATCH, app

# Each English word has exactly one German counterpart, and the corpus
# disambiguates every one of them by varying the context it appears in.
TOY_CORPUS: list[tuple[str, str, str]] = [
    ("1", "the house", "das haus"),
    ("2", "the book", "das buch"),
    ("3", "a book", "ein buch"),
    ("4", "the green house", "das grune haus"),
    ("5", "a green book", "ein grunes buch"),
]

EXPECTED_LEXICON = {
    "the": "das",
    "house": "haus",
    "book": "buch",
    "a": "ein",
}


def _pairs_as_tokens(alignment) -> set[tuple[str, str]]:  # noqa: ANN001 - test helper
    return {(p.source_token, p.target_token) for p in alignment.pairs}


def test_toy_corpus_produces_the_obvious_alignments() -> None:
    """Every source token must link to its one true counterpart."""
    results = {a.id: a for a in align_batch(TOY_CORPUS)}

    assert _pairs_as_tokens(results["1"]) == {("the", "das"), ("house", "haus")}
    assert _pairs_as_tokens(results["2"]) == {("the", "das"), ("book", "buch")}
    assert _pairs_as_tokens(results["3"]) == {("a", "ein"), ("book", "buch")}
    assert _pairs_as_tokens(results["4"]) == {
        ("the", "das"),
        ("green", "grune"),
        ("house", "haus"),
    }


def test_toy_corpus_is_fully_covered() -> None:
    """A complete translation leaves no source token unexplained."""
    for alignment in align_batch(TOY_CORPUS):
        assert alignment.coverage == pytest.approx(1.0)


def test_lexicon_argmax_is_correct() -> None:
    """Check the learned table directly, not just the decoded output.

    Decoding can look right for the wrong reason (a sentence with two words
    only has two choices). Asserting on t(target | source) proves the model
    actually learned the lexicon rather than getting lucky per sentence.
    """
    model = IbmModel1()
    model.train((tokenize(src), tokenize(tgt)) for _, src, tgt in TOY_CORPUS)

    for source_word, expected_target in EXPECTED_LEXICON.items():
        table = model.t[source_word]
        best = max(table, key=table.__getitem__)
        assert best == expected_target, f"{source_word} -> {best}, expected {expected_target}"


def test_alignment_indices_point_at_the_right_tokens() -> None:
    """Indices are what the UI highlights, so they must agree with the tokens."""
    (alignment,) = [a for a in align_batch(TOY_CORPUS) if a.id == "4"]
    assert alignment.source_tokens == ["the", "green", "house"]
    assert alignment.target_tokens == ["das", "grune", "haus"]
    for pair in alignment.pairs:
        assert alignment.source_tokens[pair.source_index] == pair.source_token
        assert alignment.target_tokens[pair.target_index] == pair.target_token
        assert 0.0 <= pair.probability <= 1.0


def test_dropped_content_lowers_coverage() -> None:
    """This is the property Winnow depends on.

    The same trained lexicon, but the target for the last pair is missing its
    adjective. Coverage must drop below 1.0 and identify the *number* of
    source tokens left unexplained.
    """
    corpus = [*TOY_CORPUS, ("6", "the green house", "das haus")]
    results = {a.id: a for a in align_batch(corpus)}

    dropped = results["6"]
    assert dropped.coverage == pytest.approx(2 / 3)
    assert "green" not in {p.source_token for p in dropped.pairs}
    # The complete rendering of the same sentence is still fully covered, so
    # the drop is about this sentence and not about a degraded lexicon.
    assert results["4"].coverage == pytest.approx(1.0)


def test_inserted_target_words_do_not_inflate_coverage() -> None:
    """Extra target material aligns to NULL, not to an arbitrary source word."""
    corpus = [*TOY_CORPUS, ("7", "the book", "das buch heute morgen")]
    results = {a.id: a for a in align_batch(corpus)}
    aligned_targets = {p.target_token for p in results["7"].pairs}
    assert "heute" not in aligned_targets
    assert "morgen" not in aligned_targets
    assert results["7"].coverage == pytest.approx(1.0)


def test_coverage_helper_uses_the_supplied_source_length() -> None:
    """Trailing dropped tokens are only visible if the true count is passed in.

    The inferred fallback (max source index + 1) cannot see tokens dropped off
    the end of the sentence, which is why the real count is always supplied by
    :func:`align_batch`. This pins that difference so nobody "simplifies" the
    signature away.
    """
    (alignment,) = [a for a in align_batch([*TOY_CORPUS, ("8", "the green house", "das grune")])
                    if a.id == "8"]
    assert alignment_coverage(alignment.pairs, len(alignment.source_tokens)) == pytest.approx(2 / 3)
    assert alignment_coverage(alignment.pairs) == pytest.approx(1.0)


def test_threshold_filters_weak_alignments() -> None:
    """A high threshold must remove pairs, not silently keep them."""
    permissive = align_batch(TOY_CORPUS, threshold=0.0)
    strict = align_batch(TOY_CORPUS, threshold=0.99)
    assert sum(len(a.pairs) for a in permissive) > sum(len(a.pairs) for a in strict)
    assert all(a.coverage == 0.0 for a in strict)


def test_empty_and_degenerate_inputs_do_not_crash() -> None:
    """Field data contains blank verses; they must produce empty results, not errors."""
    assert align_batch([]) == []
    (alignment,) = align_batch([("x", "", "")])
    assert alignment.pairs == []
    assert alignment.coverage == 0.0


def test_tokenizer_strips_punctuation() -> None:
    """"earth." and "earth" must be the same type or the lexicon fragments."""
    assert tokenize("In the beginning, God created the earth.") == [
        "in",
        "the",
        "beginning",
        "god",
        "created",
        "the",
        "earth",
    ]


# ---------------------------------------------------------------------------
# HTTP contract
# ---------------------------------------------------------------------------


@pytest.fixture(name="client")
def _client() -> TestClient:
    return TestClient(app)


def test_align_endpoint_returns_alignments_and_coverage(client: TestClient) -> None:
    response = client.post(
        "/v1/align",
        json={"pairs": [{"id": i, "source": s, "target": t} for i, s, t in TOY_CORPUS]},
    )
    assert response.status_code == 200
    body = response.json()

    assert body["meanCoverage"] == pytest.approx(1.0)
    assert body["iterations"] == 5
    assert len(body["alignments"]) == len(TOY_CORPUS)

    first = body["alignments"][0]
    assert first["sourceTokens"] == ["the", "house"]
    assert first["coverage"] == pytest.approx(1.0)
    assert {(p["sourceToken"], p["targetToken"]) for p in first["pairs"]} == {
        ("the", "das"),
        ("house", "haus"),
    }


def test_align_rejects_oversized_batch(client: TestClient) -> None:
    pairs = [{"id": str(i), "source": "the book", "target": "das buch"} for i in range(MAX_BATCH + 1)]
    response = client.post("/v1/align", json={"pairs": pairs})
    assert response.status_code == 422
    assert "1000" in response.text


def test_align_rejects_out_of_range_threshold(client: TestClient) -> None:
    response = client.post(
        "/v1/align",
        json={"pairs": [{"id": "1", "source": "a", "target": "b"}], "threshold": 1.5},
    )
    assert response.status_code == 422
