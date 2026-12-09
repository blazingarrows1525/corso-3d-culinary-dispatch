"""Compare a committed ML registry with a freshly regenerated one.

Byte-for-byte equality is not portable: scikit-learn/numpy produce
last-ulp float differences between Linux (CI) and Windows/macOS builds even
with pinned versions and seeds. This check keeps the guarantee that matters:

* identical structure, keys, ints, booleans and non-numeric text;
* floats equal within rel 1e-6 / abs 1e-9;
* numbers embedded in strings (gate "observed" text) equal within the same
  tolerance after formatting;
* artifactSha256 is skipped (it hashes the floats themselves; runtime
  integrity is verified separately against the committed file).

Usage: python ml/verify_registry.py [--metrics] <committed.json> <regenerated.json>

--metrics (used by CI): the delay classifier is not bit-reproducible across CPU
types (two equally valid models were observed on different GitHub runners), so
CI checks that the regenerated model passes every gate and that its metrics are
statistically equivalent (0.01 abs / 2% rel) to the committed artifact.
Exit 0 when equivalent, 1 with a list of differing paths otherwise.
"""

from __future__ import annotations

import json
import math
import re
import sys
from typing import Any

REL_TOL = 1e-6
ABS_TOL = 1e-9
SKIP_KEYS = {"artifactSha256"}
NUM_RE = re.compile(r"-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?")


def close(a: float, b: float) -> bool:
    return math.isclose(a, b, rel_tol=REL_TOL, abs_tol=ABS_TOL)


def compare_strings(a: str, b: str) -> bool:
    if a == b:
        return True
    if NUM_RE.sub("#", a) != NUM_RE.sub("#", b):
        return False
    na = [float(x) for x in NUM_RE.findall(a)]
    nb = [float(x) for x in NUM_RE.findall(b)]
    # Formatted numbers are rounded, so allow one unit in the last printed place.
    return len(na) == len(nb) and all(
        close(x, y) or abs(x - y) <= 10 ** -(len(s.split(".")[1]) if "." in s else 0)
        for x, y, s in zip(na, nb, NUM_RE.findall(a))
    )


def walk(a: Any, b: Any, path: str, diffs: list[str]) -> None:
    if len(diffs) >= 25:
        return
    if isinstance(a, bool) or isinstance(b, bool):
        if a is not b:
            diffs.append(f"{path}: {a!r} != {b!r}")
        return
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        if isinstance(a, int) and isinstance(b, int):
            if a != b:
                diffs.append(f"{path}: {a} != {b}")
        elif not close(float(a), float(b)):
            diffs.append(f"{path}: {a!r} != {b!r}")
        return
    if type(a) is not type(b):
        diffs.append(f"{path}: type {type(a).__name__} != {type(b).__name__}")
        return
    if isinstance(a, dict):
        if set(a) != set(b):
            diffs.append(f"{path}: keys differ {sorted(set(a) ^ set(b))}")
            return
        for k in a:
            if k in SKIP_KEYS:
                continue
            walk(a[k], b[k], f"{path}.{k}", diffs)
        return
    if isinstance(a, list):
        if len(a) != len(b):
            diffs.append(f"{path}: length {len(a)} != {len(b)}")
            return
        for i, (x, y) in enumerate(zip(a, b)):
            walk(x, y, f"{path}[{i}]", diffs)
        return
    if isinstance(a, str):
        if not compare_strings(a, b):
            diffs.append(f"{path}: {a!r} != {b!r}")
        return
    if a != b:
        diffs.append(f"{path}: {a!r} != {b!r}")


METRIC_ABS_TOL = 0.01
METRIC_REL_TOL = 0.02


def walk_metrics(a: Any, b: Any, path: str, diffs: list[str]) -> None:
    """Statistical-equivalence walk: numbers within 0.01 abs or 2% rel; lists by length."""
    if isinstance(a, bool) or isinstance(b, bool):
        if a is not b:
            diffs.append(f"{path}: {a!r} != {b!r}")
        return
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        if not math.isclose(float(a), float(b), rel_tol=METRIC_REL_TOL, abs_tol=METRIC_ABS_TOL):
            diffs.append(f"{path}: {a!r} vs {b!r}")
        return
    if isinstance(a, dict) and isinstance(b, dict):
        if set(a) != set(b):
            diffs.append(f"{path}: keys differ {sorted(set(a) ^ set(b))}")
            return
        for k in a:
            walk_metrics(a[k], b[k], f"{path}.{k}", diffs)
        return
    if isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            diffs.append(f"{path}: length {len(a)} != {len(b)}")
        return  # per-bin curves legitimately shift between equivalent models
    if type(a) is not type(b):
        diffs.append(f"{path}: type {type(a).__name__} != {type(b).__name__}")


def compare_metrics(committed: dict, regenerated: dict) -> list[str]:
    diffs: list[str] = []
    if set(committed) != set(regenerated):
        diffs.append(f"$: top-level keys differ {sorted(set(committed) ^ set(regenerated))}")
    c_gates = {g["id"]: g for g in committed.get("gates", [])}
    r_gates = {g["id"]: g for g in regenerated.get("gates", [])}
    if set(c_gates) != set(r_gates):
        diffs.append(f"$.gates: ids differ {sorted(set(c_gates) ^ set(r_gates))}")
    for gid, g in r_gates.items():
        if not g.get("passed"):
            diffs.append(f"$.gates.{gid}: regenerated model FAILS this gate ({g.get('observed')})")
    for key in ("modelVersion", "featureNames", "districts", "datasetSamples"):
        if committed.get(key) != regenerated.get(key):
            diffs.append(f"$.{key}: {committed.get(key)!r} != {regenerated.get(key)!r}")
    walk_metrics(committed.get("metrics", {}), regenerated.get("metrics", {}), "$.metrics", diffs)
    return diffs


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    metrics_mode = "--metrics" in sys.argv
    if len(args) != 2:
        print(__doc__)
        return 2
    with open(args[0], encoding="utf-8") as f:
        committed = json.load(f)
    with open(args[1], encoding="utf-8") as f:
        regenerated = json.load(f)
    if metrics_mode:
        diffs = compare_metrics(committed, regenerated)
        if diffs:
            print(f"ML registry not equivalent: {len(diffs)} issue(s)")
            for d in diffs[:40]:
                print("  -", d)
            return 1
        print(
            "Regenerated model passes every gate and its metrics are statistically equivalent "
            f"to the committed artifact (abs {METRIC_ABS_TOL} / rel {METRIC_REL_TOL:.0%})"
        )
        return 0
    diffs: list[str] = []
    walk(committed, regenerated, "$", diffs)
    if diffs:
        print(f"ML registry drift: {len(diffs)} difference(s) beyond tolerance")
        for d in diffs:
            print("  -", d)
        return 1
    print(
        "ML registry equivalent to committed artifact "
        f"(structure exact, floats within rel {REL_TOL:g} / abs {ABS_TOL:g})"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
