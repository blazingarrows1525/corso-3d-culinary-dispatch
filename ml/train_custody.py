"""Rough-handling detector: does this ride look like a careful one?

There is no public recording of tipped or dropped food boxes, so this one is
trained on simulated sensor readings and says so wherever it is shown. Careful
and careless rides overlap on purpose: potholes look like small knocks, and a
gentle tip looks like a hard corner.

    python ml/train_custody.py           train and write the model
    python ml/train_custody.py --check   retrain and compare with the shipped one
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any

import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.metrics import roc_auc_score
from sklearn.preprocessing import RobustScaler

import artifact

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "lib" / "ml" / "custody-model.json"
FIXTURE = ROOT / "tests" / "fixtures" / "custody-parity.json"
FEATURES = ["maxTiltDeg", "gForcePeak", "tiltJerkDegS", "sustainedTiltSec"]
SEED = 20261222


def simulate(n: int, seed: int) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(seed)
    careless = rng.random(n) < 0.03
    bumpy = np.where(~careless & (rng.random(n) < 0.08), 1.6, 1.0)
    tilt = np.where(careless, rng.lognormal(math.log(8.0), 0.5, n), rng.lognormal(math.log(1.9), 0.42, n) * bumpy)
    knock = np.where(careless, rng.lognormal(math.log(0.75), 0.5, n), rng.lognormal(math.log(0.12), 0.5, n) * bumpy)
    jerk = np.where(careless, rng.lognormal(math.log(5.5), 0.6, n), rng.lognormal(math.log(0.9), 0.5, n) * bumpy)
    held = np.where(careless, rng.gamma(2.0, 7.0, n), rng.gamma(1.2, 1.1, n) * bumpy)
    return np.c_[tilt, 1 + knock, jerk, held], careless


def average_depth(n: float) -> float:
    if n <= 1:
        return 0.0
    return 1.0 if n == 2 else 2 * (math.log(n - 1) + 0.5772156649) - 2 * (n - 1) / n


def export_tree(tree: Any) -> dict[str, list[float]]:
    depth = np.zeros(tree.node_count)
    for i in range(tree.node_count):  # children always come after their parent
        for child in (tree.children_left[i], tree.children_right[i]):
            if child != -1:
                depth[child] = depth[i] + 1
    leaf = tree.children_left == -1
    return {
        "feature": [-1 if leaf[i] else int(tree.feature[i]) for i in range(tree.node_count)],
        "threshold": [0 if leaf[i] else artifact.num(tree.threshold[i]) for i in range(tree.node_count)],
        "left": [0 if leaf[i] else int(tree.children_left[i]) for i in range(tree.node_count)],
        "right": [0 if leaf[i] else int(tree.children_right[i]) for i in range(tree.node_count)],
        "value": [artifact.num(depth[i] + average_depth(tree.n_node_samples[i])) if leaf[i] else 0 for i in range(tree.node_count)],
    }


def train() -> tuple[dict[str, Any], dict[str, Any]]:
    X, _ = simulate(60_000, SEED)
    scaler = RobustScaler().fit(X)
    forest = IsolationForest(n_estimators=64, max_samples=256, contamination=0.035, random_state=SEED).fit(scaler.transform(X))

    X_test, y = simulate(200_000, SEED + 1)
    score = -forest.decision_function(scaler.transform(X_test))
    flagged = score > 0
    metrics = {
        "simulatedRides": len(X_test),
        "auc": round(float(roc_auc_score(y, score)), 4),
        "caughtPct": round(float(flagged[y].mean() * 100), 2),
        "falseAlarmPct": round(float(flagged[~y].mean() * 100), 2),
    }
    payload = {
        "name": "custody",
        "version": "1.0.0",
        "source": "Simulated sensor readings",
        "metrics": metrics,
        "model": {
            "features": FEATURES,
            "center": [artifact.num(v) for v in scaler.center_],
            "scale": [artifact.num(v) for v in scaler.scale_],
            "normalDepth": artifact.num(average_depth(256)),
            "offset": artifact.num(forest.offset_),
            "trees": [export_tree(e.tree_) for e in forest.estimators_],
        },
    }
    sample = X_test[:1000].round(3)
    return payload, {"inputs": sample.tolist(), "score": (-forest.decision_function(scaler.transform(sample))).tolist()}


def main() -> None:
    payload, fixture = train()
    m = payload["metrics"]
    print(m)
    if m["auc"] < 0.95 or m["falseAlarmPct"] > 2 or m["caughtPct"] < 85:
        raise SystemExit("Not promoted: catches too few or raises too many false alarms.")
    if "--check" in sys.argv:
        shipped = json.loads(OUT.read_text(encoding="utf-8"))["metrics"]
        drift = {k: abs(m[k] - shipped[k]) for k in m}
        if drift["auc"] > 0.005 or drift["caughtPct"] > 1.5 or drift["falseAlarmPct"] > 0.5:
            raise SystemExit(f"Retrained model no longer matches the shipped one: {drift}")
        print("matches the shipped model")
        return
    print("sha", artifact.write(OUT, payload)[:12], f"{OUT.stat().st_size / 1024:.0f} KB")
    FIXTURE.parent.mkdir(parents=True, exist_ok=True)
    FIXTURE.write_text(json.dumps(fixture) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
