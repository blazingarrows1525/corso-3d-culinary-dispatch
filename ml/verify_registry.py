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

Usage: python ml/verify_registry.py <committed.json> <regenerated.json>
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


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__)
        return 2
    with open(sys.argv[1], encoding="utf-8") as f:
        committed = json.load(f)
    with open(sys.argv[2], encoding="utf-8") as f:
        regenerated = json.load(f)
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
