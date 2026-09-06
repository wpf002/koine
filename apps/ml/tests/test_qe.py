"""Behavioural tests for quality estimation.

These assert *orderings and bands*, not exact numbers. The scoring constants
are tuning knobs and are expected to move; what must never move is that an
unchanged back-translation scores near the top, an unrelated one scores near
the bottom, and truncation costs you.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from koine_ml.embeddings import HashingEmbedder
from koine_ml.main import MAX_BATCH, app
from koine_ml.qe import QePair, length_penalty, score_pairs

GENESIS = "In the beginning God created the heavens and the earth."
UNRELATED = "The fishermen mended their nets by the shore."
TRUNCATED = "In the beginning God created."


def _score(source: str, back_translation: str) -> float:
    (result,) = score_pairs(
        [QePair(id="x", source=source, back_translation=back_translation)],
        embedder=HashingEmbedder(),
    )
    return result.score


def test_identical_back_translation_scores_near_one() -> None:
    """A back-translation identical to the source is the ceiling case.

    If this ever drifts below 1.0 it means the similarity calibration or the
    length penalty is charging a cost for a perfect match, which would make
    every real score unreadable relative to a fixed threshold.
    """
    assert _score(GENESIS, GENESIS) == pytest.approx(1.0, abs=1e-6)


def test_unrelated_back_translation_scores_low() -> None:
    """Two unrelated English sentences must not look like a translation.

    Both sentences share "the", "their/the", and a pile of common English
    character n-grams, so the raw cosine is well above zero. This is the test
    that the chance-similarity calibration is actually doing its job.
    """
    assert _score(GENESIS, UNRELATED) < 0.25


def test_unrelated_scores_far_below_identical() -> None:
    """The gap, not just the absolute value, is what a threshold relies on."""
    assert _score(GENESIS, GENESIS) - _score(GENESIS, UNRELATED) > 0.5


def test_truncated_back_translation_scores_below_complete() -> None:
    """Dropped content is the error this metric exists to catch.

    The truncated string is a verbatim prefix of the source, so every word it
    contains matches perfectly. Lexical similarity alone would rate it highly;
    only the length penalty separates it from the complete back-translation.
    """
    complete = _score(GENESIS, GENESIS)
    truncated = _score(GENESIS, TRUNCATED)
    assert truncated < complete
    # And meaningfully so - a half-length back-translation should be nowhere
    # near the "looks fine" band that Winnow leaves unflagged (>= 0.6).
    assert truncated < 0.6


def test_paraphrase_beats_unrelated() -> None:
    """Rewording must cost less than replacing the content.

    The hashing backend is a lexical proxy, so a heavy paraphrase does lose
    real score; what it must never do is rank below an unrelated sentence.
    """
    paraphrase = _score(GENESIS, "At the start, God made the sky and the land.")
    assert paraphrase > _score(GENESIS, UNRELATED)


def test_padding_is_penalised_like_truncation() -> None:
    """The length ratio is symmetric, so invented content is a defect too.

    A back-translation that doubles the source is evidence the draft added
    material, and an asymmetric len(b)/len(s) ratio would score it as 1.0.
    """
    padded = GENESIS + " " + "And the sea and the mountains and the rivers also came to be."
    assert _score(GENESIS, padded) < _score(GENESIS, GENESIS)


@pytest.mark.parametrize(
    ("source_tokens", "back_tokens", "expected"),
    [
        (10, 10, 1.0),  # exact match: free
        (10, 9, 1.0),  # 10% shorter: inside the tolerance band, still free
        (10, 8, 1.0),  # exactly at tolerance
        (10, 5, 0.4941),  # half the content: heavily penalised
        (10, 0, 0.0),  # empty back-translation: no credit at all
        (0, 10, 0.0),  # empty source: nothing to preserve
    ],
)
def test_length_penalty_shape(source_tokens: int, back_tokens: int, expected: float) -> None:
    """The penalty must be flat inside normal translation variance and steep outside."""
    assert length_penalty(source_tokens, back_tokens) == pytest.approx(expected, abs=1e-3)


def test_scores_are_stable_across_calls() -> None:
    """Determinism is a contract: scores get persisted and compared later.

    Python's built-in string hash is salted per process, so a hashing embedder
    built on it would return different vectors after every restart. This test
    would catch that regression.
    """
    first = _score(GENESIS, TRUNCATED)
    second = _score(GENESIS, TRUNCATED)
    assert first == second


def test_batch_preserves_ids_and_order() -> None:
    """Callers match scores back to verses positionally and by id; both must hold."""
    pairs = [
        QePair(id="a", source=GENESIS, back_translation=GENESIS),
        QePair(id="b", source=GENESIS, back_translation=UNRELATED),
        QePair(id="c", source=GENESIS, back_translation=TRUNCATED),
    ]
    results = score_pairs(pairs, embedder=HashingEmbedder())
    assert [r.id for r in results] == ["a", "b", "c"]
    assert results[0].score > results[2].score > results[1].score


def test_empty_batch_returns_empty() -> None:
    assert score_pairs([], embedder=HashingEmbedder()) == []


# ---------------------------------------------------------------------------
# HTTP contract
# ---------------------------------------------------------------------------


@pytest.fixture(name="client")
def _client() -> TestClient:
    return TestClient(app)


def test_health_reports_the_live_backend(client: TestClient) -> None:
    body = client.get("/health").json()
    assert body == {"status": "ok", "embedder": "hashing", "model": "hashing-fallback"}


def test_qe_endpoint_matches_the_typescript_contract(client: TestClient) -> None:
    """Response shape must be exactly `{ model, scores: [{ id, score }] }`."""
    response = client.post(
        "/v1/qe",
        json={
            "pairs": [
                {"id": "a", "source": GENESIS, "backTranslation": GENESIS},
                {"id": "b", "source": GENESIS, "backTranslation": UNRELATED},
            ]
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"model", "scores"}
    assert body["model"] == "hashing-fallback"
    assert [s["id"] for s in body["scores"]] == ["a", "b"]
    assert body["scores"][0]["score"] > 0.9
    assert body["scores"][1]["score"] < 0.25


def test_qe_rejects_oversized_batch(client: TestClient) -> None:
    """Over the limit must fail validation, before any embedding work happens."""
    pairs = [
        {"id": str(i), "source": GENESIS, "backTranslation": GENESIS}
        for i in range(MAX_BATCH + 1)
    ]
    response = client.post("/v1/qe", json={"pairs": pairs})
    assert response.status_code == 422
    assert "1000" in response.text


def test_qe_rejects_empty_batch(client: TestClient) -> None:
    assert client.post("/v1/qe", json={"pairs": []}).status_code == 422


def test_embed_endpoint_returns_unit_vectors(client: TestClient) -> None:
    """Downstream code assumes unit norm so cosine is a dot product."""
    response = client.post("/v1/embed", json={"texts": [GENESIS, UNRELATED]})
    assert response.status_code == 200
    body = response.json()
    assert body["dim"] == 512
    assert body["model"] == "hashing-fallback"
    assert len(body["vectors"]) == 2
    for vector in body["vectors"]:
        assert len(vector) == 512
        assert sum(v * v for v in vector) == pytest.approx(1.0, abs=1e-4)


def test_validation_errors_use_the_api_error_shape(client: TestClient) -> None:
    """422 bodies must be actionable and must not echo the rejected batch back."""
    response = client.post("/v1/qe", json={"pairs": [{"id": "a", "source": GENESIS}]})
    assert response.status_code == 422

    body = response.json()
    assert body["error"] == "validation_error"
    assert body["details"][0]["field"] == "body.pairs.0.backTranslation"
    assert GENESIS not in response.text
