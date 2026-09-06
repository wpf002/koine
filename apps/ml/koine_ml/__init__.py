"""Koine ML: embeddings, back-translation quality estimation, and word alignment.

This package is the optional machine-learning half of Koine. Every consumer on
the Node side treats it as optional — Winnow's semantic-drift check simply
returns nothing when the service is unreachable — so nothing here is allowed to
be a hard dependency of the product.

Imports are kept shallow on purpose: pulling in :mod:`koine_ml` must not drag
in FastAPI or a model, so that a script can use :mod:`koine_ml.qe` directly
without paying for the web stack.
"""

from __future__ import annotations

__version__ = "0.1.0"

__all__ = ["__version__"]
