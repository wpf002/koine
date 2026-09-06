"""FastAPI surface for the Koine ML service.

Three capabilities, one process: embeddings, quality estimation over
back-translations, and word alignment. They live together because they share
one expensive thing — the embedder — and because the Node side wants a single
optional dependency it can point `ML_SERVICE_URL` at, not three.

Everything here is deliberately stateless. Winnow treats this service as
optional and skips the semantic-drift check when it is unreachable, so the
correct failure mode is a clean error the caller can ignore, never a partial
write or a retry storm.
"""

from __future__ import annotations

import logging
import os
from contextlib import asynccontextmanager
from typing import Annotated, AsyncIterator

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic.alias_generators import to_camel

from . import __version__
from .align import DEFAULT_ITERATIONS, DEFAULT_THRESHOLD, align_batch
from .embeddings import get_embedder
from .qe import QePair, score_pairs

logger = logging.getLogger(__name__)

#: Hard ceiling on items per request. A batch this size is a couple of
#: megabytes of JSON and a second or two of CPU; beyond it, a single client
#: can stall every other tenant on the box. Pydantic enforces it, so an
#: oversized batch is rejected as 422 during validation — before any work
#: happens — with a message naming the field and the limit.
MAX_BATCH = 1000

#: Guard against a single pathological input (a whole chapter pasted into one
#: "verse") blowing up n-gram extraction or the alignment lexicon.
MAX_TEXT_CHARS = 20_000


class _CamelModel(BaseModel):
    """Base model that speaks camelCase on the wire, snake_case in Python.

    The clients are TypeScript (`packages/types` defines QeRequest/QeResponse
    with `backTranslation`), so the JSON contract is camelCase. Keeping Python
    attributes snake_case avoids leaking that choice into every module that
    touches these objects.
    """

    model_config = ConfigDict(
        populate_by_name=True,
        alias_generator=to_camel,
        str_strip_whitespace=True,
    )


# ---------------------------------------------------------------------------
# /v1/embed
# ---------------------------------------------------------------------------


class EmbedRequest(_CamelModel):
    texts: Annotated[
        list[str],
        Field(
            min_length=1,
            max_length=MAX_BATCH,
            description=f"Strings to embed. At least 1, at most {MAX_BATCH}.",
        ),
    ]

    @field_validator("texts")
    @classmethod
    def _check_lengths(cls, texts: list[str]) -> list[str]:
        for i, text in enumerate(texts):
            if len(text) > MAX_TEXT_CHARS:
                raise ValueError(
                    f"texts[{i}] is {len(text)} characters; "
                    f"the limit is {MAX_TEXT_CHARS}. Split long passages into verses."
                )
        return texts


class EmbedResponse(_CamelModel):
    vectors: list[list[float]]
    dim: int
    model: str


# ---------------------------------------------------------------------------
# /v1/qe  (mirrors QeRequest / QeResponse in packages/types)
# ---------------------------------------------------------------------------


class QePairIn(_CamelModel):
    id: Annotated[str, Field(min_length=1, description="Caller's verse id, echoed back.")]
    source: Annotated[str, Field(max_length=MAX_TEXT_CHARS)]
    back_translation: Annotated[
        str,
        Field(max_length=MAX_TEXT_CHARS, description="Back-translation of the draft into the source language."),
    ]


class QeRequest(_CamelModel):
    pairs: Annotated[
        list[QePairIn],
        Field(
            min_length=1,
            max_length=MAX_BATCH,
            description=f"Verse pairs to score. At least 1, at most {MAX_BATCH}.",
        ),
    ]


class QeScoreOut(_CamelModel):
    id: str
    score: Annotated[float, Field(ge=0.0, le=1.0)]


class QeResponse(_CamelModel):
    """Matches the TypeScript `QeResponse` exactly: `{ model, scores[] }`.

    Kept minimal on purpose — the diagnostic fields (similarity, length ratio)
    stay out of the contract so the TS type does not have to change every time
    the scoring internals do.
    """

    model: str
    scores: list[QeScoreOut]


# ---------------------------------------------------------------------------
# /v1/align
# ---------------------------------------------------------------------------


class AlignPairIn(_CamelModel):
    id: Annotated[str, Field(min_length=1)]
    source: Annotated[str, Field(max_length=MAX_TEXT_CHARS)]
    target: Annotated[str, Field(max_length=MAX_TEXT_CHARS, description="Draft or back-translation.")]


class AlignRequest(_CamelModel):
    pairs: Annotated[
        list[AlignPairIn],
        Field(
            min_length=1,
            max_length=MAX_BATCH,
            description=(
                f"Sentence pairs, at most {MAX_BATCH}. The alignment model is trained on "
                "this batch, so sending more related verses at once yields better results."
            ),
        ),
    ]
    iterations: Annotated[int, Field(ge=1, le=25, description="EM iterations.")] = (
        DEFAULT_ITERATIONS
    )
    threshold: Annotated[
        float,
        Field(
            ge=0.0,
            le=1.0,
            description="Minimum posterior for an alignment to count toward coverage.",
        ),
    ] = DEFAULT_THRESHOLD


class AlignedPairOut(_CamelModel):
    source_index: int
    source_token: str
    target_index: int
    target_token: str
    probability: float


class AlignmentOut(_CamelModel):
    id: str
    source_tokens: list[str]
    target_tokens: list[str]
    pairs: list[AlignedPairOut]
    coverage: Annotated[
        float,
        Field(ge=0.0, le=1.0, description="Share of source tokens with a confident alignment."),
    ]


class AlignResponse(_CamelModel):
    alignments: list[AlignmentOut]
    #: Token-weighted coverage over the whole batch — the number to watch when
    #: screening a chapter, since per-verse coverage is noisy on short verses.
    mean_coverage: float
    iterations: int
    threshold: float


class HealthResponse(_CamelModel):
    status: str
    embedder: str
    model: str


# ---------------------------------------------------------------------------
# App
# ---------------------------------------------------------------------------

@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Warm the embedder at boot rather than on the first request.

    With a sentence-transformer configured, a cold model load can take tens of
    seconds; paying that during startup means the platform health check holds
    traffic until it is done, instead of one unlucky user eating it. It also
    surfaces a failed model load in the logs immediately, at the moment
    someone is watching the deploy.
    """
    embedder = get_embedder()
    logger.info(
        "koine-ml %s ready: embedder=%s model=%s dim=%d",
        __version__,
        embedder.name,
        embedder.model_id,
        embedder.dim,
    )
    yield


app = FastAPI(
    title="Koine ML",
    lifespan=lifespan,
    version=__version__,
    summary="Embeddings, back-translation quality estimation, and word alignment.",
)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
    """Return a compact 422 in the repo's `ApiError` shape.

    FastAPI's default handler echoes the offending `input` back. For a batch
    endpoint that is pathological: rejecting a 1001-item request would mail
    the client its own megabyte of JSON, and the actual reason would be buried
    somewhere in it. Here the payload is dropped and only the location, the
    message, and the error type survive — which is all a caller can act on.
    """
    details = [
        {
            "field": ".".join(str(part) for part in error["loc"]),
            "message": error["msg"],
            "type": error["type"],
        }
        for error in exc.errors()
    ]
    return JSONResponse(
        status_code=422,
        content={
            "error": "validation_error",
            "message": details[0]["message"] if details else "Invalid request body.",
            "details": details,
        },
    )


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    """Liveness plus which backend is actually loaded.

    The backend matters to the caller: a deployment that meant to load a
    sentence-transformer but silently fell back to hashing looks healthy in
    every other respect, and this is the only place that discrepancy surfaces.
    """
    embedder = get_embedder()
    return HealthResponse(status="ok", embedder=embedder.name, model=embedder.model_id)


@app.post("/v1/embed", response_model=EmbedResponse)
def embed(request: EmbedRequest) -> EmbedResponse:
    """Embed a batch of strings into unit-norm vectors."""
    embedder = get_embedder()
    vectors = embedder.encode(request.texts)
    return EmbedResponse(
        vectors=vectors.tolist(),
        dim=embedder.dim,
        model=embedder.model_id,
    )


@app.post("/v1/qe", response_model=QeResponse)
def quality_estimation(request: QeRequest) -> QeResponse:
    """Score how well each back-translation preserves its source's meaning."""
    embedder = get_embedder()
    pairs = [
        QePair(id=p.id, source=p.source, back_translation=p.back_translation)
        for p in request.pairs
    ]
    results = score_pairs(pairs, embedder=embedder)
    return QeResponse(
        model=embedder.model_id,
        scores=[QeScoreOut(id=r.id, score=r.score) for r in results],
    )


@app.post("/v1/align", response_model=AlignResponse)
def align(request: AlignRequest) -> AlignResponse:
    """Align each pair's tokens and report per-source-token coverage."""
    alignments = align_batch(
        [(p.id, p.source, p.target) for p in request.pairs],
        iterations=request.iterations,
        threshold=request.threshold,
    )

    out = [
        AlignmentOut(
            id=a.id,
            source_tokens=a.source_tokens,
            target_tokens=a.target_tokens,
            pairs=[
                AlignedPairOut(
                    source_index=p.source_index,
                    source_token=p.source_token,
                    target_index=p.target_index,
                    target_token=p.target_token,
                    probability=round(p.probability, 6),
                )
                for p in a.pairs
            ],
            coverage=round(a.coverage, 6),
        )
        for a in alignments
    ]

    # Weight by source length so one two-word verse cannot swing the batch
    # figure as much as a forty-word one.
    total_source_tokens = sum(len(a.source_tokens) for a in alignments)
    if total_source_tokens:
        weighted = sum(a.coverage * len(a.source_tokens) for a in alignments)
        mean_coverage = weighted / total_source_tokens
    else:
        mean_coverage = 0.0

    return AlignResponse(
        alignments=out,
        mean_coverage=round(mean_coverage, 6),
        iterations=request.iterations,
        threshold=request.threshold,
    )


if __name__ == "__main__":  # pragma: no cover - convenience for local runs
    import uvicorn

    uvicorn.run(
        "koine_ml.main:app",
        host="0.0.0.0",
        port=int(os.getenv("ML_PORT", "8000")),
        reload=bool(os.getenv("ML_RELOAD")),
    )
