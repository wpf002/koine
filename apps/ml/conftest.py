"""Make ``koine_ml`` importable when pytest is run from anywhere.

The package is not installed (the Dockerfile just copies the directory in), so
without this the tests only pass when the working directory happens to be
``apps/ml``. pytest inserts this file's directory into ``sys.path``, which is
exactly the directory ``koine_ml`` lives in.
"""

from __future__ import annotations

import os

# Pin the embedder for the whole test session. Without this, a developer with
# KOINE_EMBEDDING_MODEL exported in their shell would silently be testing a
# different backend than CI, and the QE thresholds asserted below are
# calibrated for the hashing embedder.
os.environ["KOINE_EMBEDDING_MODEL"] = "hashing-fallback"
