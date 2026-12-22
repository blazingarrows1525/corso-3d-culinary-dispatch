"""Writes model files that the TypeScript engine can verify byte for byte."""

from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
from typing import Any


def num(v: float) -> float | int:
    """A number that survives every JSON parser unchanged.

    The site's bundler parses and reprints these files, and like many fast parsers it can be out by
    one in the last of 17 digits. That once broke the signature in production only. Fifteen
    significant digits always come back exactly.
    """
    v = float(f"{float(v):.15g}")
    return int(v) if math.isfinite(v) and v.is_integer() and abs(v) < 1e15 else v


def _js(v: float | int) -> str:
    if isinstance(v, int):
        return str(v)
    if v.is_integer() and abs(v) < 1e15:
        return str(int(v))
    s = repr(v)
    if "e" not in s:
        return s
    mantissa, exp = s.split("e")
    e = int(exp)
    if -7 < e < 0:  # JavaScript only switches to exponents below 1e-6
        sign, digits = ("-", mantissa[1:]) if mantissa.startswith("-") else ("", mantissa)
        return f"{sign}0.{'0' * (-e - 1)}{digits.replace('.', '')}"
    return f"{mantissa}e{'+' if e > 0 else '-'}{abs(e)}"


def canonical(obj: Any) -> str:
    if isinstance(obj, bool) or obj is None or isinstance(obj, str):
        return json.dumps(obj)
    if isinstance(obj, (int, float)):
        return _js(obj)
    if isinstance(obj, list):
        return "[" + ",".join(canonical(x) for x in obj) + "]"
    return "{" + ",".join(f"{json.dumps(k)}:{canonical(obj[k])}" for k in sorted(obj)) + "}"


def write(path: Path, payload: dict[str, Any]) -> str:
    """`payload["model"]` is what the engine runs; its hash is checked again before every start."""
    payload["sha256"] = hashlib.sha256(canonical(payload["model"]).encode()).hexdigest()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    return payload["sha256"]
