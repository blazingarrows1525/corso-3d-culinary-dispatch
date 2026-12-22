"""Ride time and lateness, learned from real food deliveries.

Data: Meituan / INFORMS TSL Data-Driven Research Challenge, 654,343 orders over
eight days in October 2022, one city, 23 business areas. Licence CC BY-NC 4.0:
non-commercial use only, and the data may not be redistributed, so it is not in
this repository. Download it yourself, then:

    python ml/train_ride_time.py path/to/all_waybill_info_meituan_0322.csv.zip

https://github.com/meituan/Meituan-INFORMS-TSL-Research-Challenge
This research was supported by data provided by Meituan.

One model answers three questions. It predicts log(ride minutes) from what is
known when the rider leaves the kitchen. The spread of its errors on riders it
never saw gives the range. Three more numbers, fitted on those same riders, turn
the prediction and the minutes left into the chance of running late.

Every number written to the artifact is measured on rides the model did not see:
  later days   the last two days, in areas it knows
  new areas    four whole areas removed from training and calibration
"""

from __future__ import annotations

import json
import sys
import time
import zipfile
from pathlib import Path
from typing import Any

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, roc_auc_score

import artifact

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "lib" / "ml" / "ride-model.json"
FIXTURE = ROOT / "tests" / "fixtures" / "ride-parity.json"
FEATURES = ["distanceKm", "carried", "pace", "hour", "weekend"]
# Longer rides and fuller bags never predict a faster ride; a quicker rider never a slower one.
MONOTONE = [1, 1, -1, 0, 0]
TEST_DAYS = (20221023, 20221024)
HELD_OUT_AREAS = 4
CAL_SHARE = 0.15
QUANTILES = (0.05, 0.5, 0.95)  # nine rides in ten fall between the outer two
SEED = 20261222


def load(path: str) -> tuple[pd.DataFrame, dict[str, int]]:
    cols = [
        "dt", "courier_id", "da_id", "is_courier_grabbed", "is_weekend", "is_prebook",
        "estimate_arrived_time", "platform_order_time", "fetch_time", "arrive_time",
        "sender_lng", "sender_lat", "recipient_lng", "recipient_lat",
    ]
    with zipfile.ZipFile(path) as z:
        name = next(n for n in z.namelist() if n.endswith(".csv") and not n.startswith("__"))
        raw = pd.read_csv(z.open(name), usecols=cols, dtype="int64")
    counts = {"orders": len(raw)}

    done = (raw.is_courier_grabbed == 1) & (raw.fetch_time > 0) & (raw.arrive_time > raw.fetch_time)
    d = raw[done].copy()
    rad = np.pi / 180e6
    a = (
        np.sin((d.recipient_lat - d.sender_lat) * rad / 2) ** 2
        + np.cos(d.sender_lat * rad) * np.cos(d.recipient_lat * rad)
        * np.sin((d.recipient_lng - d.sender_lng) * rad / 2) ** 2
    )
    d["distanceKm"] = 12742 * np.arcsin(np.sqrt(a))
    d["ride"] = (d.arrive_time - d.fetch_time) / 60
    d["left"] = (d.estimate_arrived_time - d.fetch_time) / 60
    d["late"] = (d.arrive_time > d.estimate_arrived_time).astype("int8")
    d["hour"] = ((d.fetch_time // 3600 + 8) % 24).astype("int16")
    d["weekend"] = d.is_weekend.astype("int8")
    add_rider_state(d)

    keep = d.distanceKm.between(0.05, 10) & d.ride.between(1, 90) & (d.is_prebook == 0)
    d = d[keep].reset_index(drop=True)
    counts["usable"] = len(d)
    return d, counts


def add_rider_state(d: pd.DataFrame) -> None:
    """Orders in the bag and the rider's pace, using only deliveries finished before this pickup."""
    span = int(d.arrive_time.max() - d.fetch_time.min()) + 10
    t0 = int(d.fetch_time.min())
    base = d.courier_id.to_numpy() * span
    pick = base + (d.fetch_time.to_numpy() - t0)
    drop = base + (d.arrive_time.to_numpy() - t0)
    picks, order = np.sort(pick), np.argsort(drop, kind="stable")
    drops = drop[order]
    first_pick, first_drop = np.searchsorted(picks, base), np.searchsorted(drops, base)
    finished = np.searchsorted(drops, pick, side="right")
    d["carried"] = np.clip(
        (np.searchsorted(picks, pick, side="right") - first_pick) - (finished - first_drop), 1, 8
    ).astype("int16")

    km, ride = d.distanceKm.to_numpy(), np.clip(d.ride.to_numpy(), 1, 90)
    ckm = np.concatenate([[0], np.cumsum(np.clip(km, 0, 10)[order])])
    cmin = np.concatenate([[0], np.cumsum(ride[order])])
    typical = np.clip(km, 0, 10).sum() / ride.sum()
    prior_min = 10 * ride.mean()  # ten average rides of evidence before a rider's own history dominates
    past_km = ckm[finished] - ckm[first_drop] + prior_min * typical
    past_min = cmin[finished] - cmin[first_drop] + prior_min
    d["pace"] = np.clip(past_km / past_min / typical, 0.4, 2.0)


def split(d: pd.DataFrame) -> dict[str, np.ndarray]:
    rng = np.random.default_rng(SEED)
    sizes = d.groupby("da_id").size()
    areas = rng.permutation(sizes[sizes > 5000].index.to_numpy())[:HELD_OUT_AREAS]
    new_area = d.da_id.isin(areas).to_numpy()
    later = d.dt.isin(TEST_DAYS).to_numpy()
    riders = d.courier_id.unique()
    cal_riders = rng.permutation(riders)[: int(len(riders) * CAL_SHARE)]
    is_cal = d.courier_id.isin(cal_riders).to_numpy()
    known = ~new_area & ~later
    return {
        "train": known & ~is_cal,
        "calibration": known & is_cal,
        "laterDays": later & ~new_area,
        "newAreas": new_area,
    }


def strata(carried: np.ndarray) -> np.ndarray:
    """The error spread differs mainly by how full the bag is: 1, 2, 3 or 4+ orders."""
    return np.clip(carried, 1, 4).astype(int) - 1


def late_inputs(mu: np.ndarray, left: np.ndarray) -> np.ndarray:
    return np.c_[mu, np.log(np.maximum(left, 0.5))]


def calibration_error(y: np.ndarray, p: np.ndarray, bins: int = 10) -> tuple[float, list[dict[str, float]]]:
    edges = np.quantile(p, np.linspace(0, 1, bins + 1))
    which = np.clip(np.searchsorted(edges, p, side="right") - 1, 0, bins - 1)
    curve, total = [], 0.0
    for b in range(bins):
        m = which == b
        if m.any():
            said, was = float(p[m].mean()), float(y[m].mean())
            total += m.mean() * abs(said - was)
            curve.append({"predicted": round(said, 4), "actual": round(was, 4), "rides": int(m.sum())})
    return float(total), curve


def export_trees(booster: lgb.Booster) -> list[dict[str, list[float]]]:
    trees = []
    for info in booster.dump_model()["tree_info"]:
        t: dict[str, list[float]] = {"feature": [], "threshold": [], "left": [], "right": [], "value": []}

        def visit(node: dict[str, Any]) -> int:
            i = len(t["feature"])
            for k in t:
                t[k].append(0)
            if "leaf_value" in node:
                t["feature"][i], t["value"][i] = -1, artifact.num(node["leaf_value"])
            else:
                assert node["decision_type"] == "<="
                t["feature"][i], t["threshold"][i] = node["split_feature"], artifact.num(node["threshold"])
                t["left"][i] = visit(node["left_child"])
                t["right"][i] = visit(node["right_child"])
            return i

        visit(info["tree_structure"])
        trees.append(t)
    return trees


def main(path: str) -> None:
    t0 = time.time()
    d, counts = load(path)
    parts = split(d)
    X, y = d[FEATURES].to_numpy("float64"), np.log(d.ride.to_numpy())
    tr, cal = parts["train"], parts["calibration"]
    print({k: int(v.sum()) for k, v in parts.items()}, f"{time.time() - t0:.0f}s", flush=True)

    model = lgb.train(
        {
            "objective": "regression", "monotone_constraints": MONOTONE, "monotone_constraints_method": "advanced",
            "num_leaves": 31, "learning_rate": 0.08, "min_data_in_leaf": 400, "lambda_l2": 5.0,
            "seed": SEED, "deterministic": True, "force_row_wise": True, "num_threads": 8, "verbose": -1,
        },
        lgb.Dataset(X[tr], y[tr], feature_name=FEATURES),
        num_boost_round=140,
    )
    mu = model.predict(X)
    s = strata(d.carried.to_numpy())
    table = np.stack([np.quantile((y - mu)[cal & (s == k)], QUANTILES) for k in range(4)])
    print(f"trained {time.time() - t0:.0f}s", flush=True)

    ride, left, late = d.ride.to_numpy(), d.left.to_numpy(), d.late.to_numpy()
    odds = LogisticRegression(C=100, max_iter=500).fit(late_inputs(mu[cal], left[cal]), late[cal])
    p_late = odds.predict_proba(late_inputs(mu, left))[:, 1]
    slope, intercept = np.polyfit(X[tr, 0], ride[tr], 1)
    simple = {
        "alwaysTheMedian": np.full(len(d), np.median(ride[tr])),
        "straightLine": intercept + slope * X[:, 0],
        "oldFormula": X[:, 0] / 24.5 * 60,
    }
    logit = LogisticRegression().fit(np.c_[X[cal, 0], left[cal]], late[cal])
    p_logit = logit.predict_proba(np.c_[X[:, 0], left])[:, 1]

    results: dict[str, Any] = {}
    for name in ("laterDays", "newAreas"):
        m = parts[name]
        p50 = np.exp(mu[m] + table[s[m], 1])
        lo, hi = np.exp(mu[m] + table[s[m], 0]), np.exp(mu[m] + table[s[m], 2])
        ece, curve = calibration_error(late[m], p_late[m])
        base = late[cal].mean()
        results[name] = {
            "rides": int(m.sum()),
            "medianMinutes": round(float(np.median(ride[m])), 2),
            "maeMinutes": round(float(np.abs(ride[m] - p50).mean()), 3),
            "baselineMaeMinutes": {k: round(float(np.abs(ride[m] - v[m]).mean()), 3) for k, v in simple.items()},
            "rangeCoveragePct": round(float(((ride[m] >= lo) & (ride[m] <= hi)).mean() * 100), 2),
            "rangeWidthMinutes": round(float((hi - lo).mean()), 2),
            "lateRatePct": round(float(late[m].mean() * 100), 2),
            "lateAuc": round(float(roc_auc_score(late[m], p_late[m])), 4),
            "lateAucTimeLeftOnly": round(float(roc_auc_score(late[m], -left[m])), 4),
            "lateAucLogistic": round(float(roc_auc_score(late[m], p_logit[m])), 4),
            "lateBrier": round(float(brier_score_loss(late[m], p_late[m])), 5),
            "lateBrierBaseline": round(float(((late[m] - base) ** 2).mean()), 5),
            "calibrationError": round(ece, 5),
            "calibrationCurve": curve,
        }
        print(name, json.dumps({k: v for k, v in results[name].items() if k != "calibrationCurve"}, indent=1), flush=True)

    err = pd.Series(np.abs(ride - np.exp(mu + table[s, 1])))[parts["laterDays"]]
    by_area = err.groupby(d.da_id[parts["laterDays"]].to_numpy()).mean()

    rng = np.random.default_rng(SEED)
    probe = np.c_[
        rng.uniform(0.05, 10, 100_000), rng.integers(1, 9, 100_000), rng.uniform(0.4, 2, 100_000),
        rng.integers(0, 24, 100_000), rng.integers(0, 2, 100_000),
    ]
    further, quicker = probe.copy(), probe.copy()
    further[:, 0] = np.minimum(10, further[:, 0] + rng.uniform(0, 3, 100_000))
    quicker[:, 2] = np.minimum(2, quicker[:, 2] + rng.uniform(0, 1, 100_000))
    at = model.predict(probe)
    sensible = float(((model.predict(further) >= at - 1e-12) & (model.predict(quicker) <= at + 1e-12)).mean())

    a, b = results["laterDays"], results["newAreas"]
    riders_apart = not set(d.courier_id[tr]) & set(d.courier_id[cal])
    unseen_apart = not (tr & (parts["laterDays"] | parts["newAreas"])).any()
    checks = [
        ("KEPT_APART", "Tested only on rides it never saw", riders_apart and unseen_apart,
         "No shared riders, days or areas",
         f"{a['rides']:,} rides on later days and {b['rides']:,} in {HELD_OUT_AREAS} unseen areas"),
        ("BEATS_SIMPLE", "Beats the simple rules",
         all(x["maeMinutes"] <= 0.9 * x["baselineMaeMinutes"]["straightLine"] for x in (a, b)),
         "At least 10% closer than minutes per kilometre",
         f"{a['maeMinutes']:.1f} min off, against {a['baselineMaeMinutes']['straightLine']:.1f}"),
        ("HONEST_RANGE", "Its range means what it says",
         87 <= a["rangeCoveragePct"] <= 93 and b["rangeCoveragePct"] >= 85, "87 to 93% of rides land inside the 90% range",
         f"{a['rangeCoveragePct']:.1f}%, and {b['rangeCoveragePct']:.1f}% in unseen areas"),
        ("HONEST_ODDS", "Its odds mean what they say",
         a["calibrationError"] <= 0.02 and b["calibrationError"] <= 0.04, "Within 2 points on average, 4 in unseen areas",
         f"{a['calibrationError'] * 100:.1f} points off, and {b['calibrationError'] * 100:.1f} in unseen areas"),
        ("SPOTS_LATE", "Spots the rides that will run late",
         a["lateAuc"] >= 0.78 and a["lateAuc"] >= a["lateAucTimeLeftOnly"] + 0.1,
         "Ranking score of 0.78, and 0.10 better than the clock alone",
         f"{a['lateAuc']:.2f}, against {a['lateAucTimeLeftOnly']:.2f} for the clock"),
        ("SENSIBLE", "Never says further is faster", sensible == 1.0, "Every one of 200,000 comparisons",
         f"{sensible * 100:.1f}%"),
        ("EVERY_AREA", "No area left behind", by_area.max() <= 7.0, "Worst known area under 7 minutes off",
         f"{by_area.min():.1f} to {by_area.max():.1f} min across {len(by_area)} areas"),
    ]
    for c in checks:
        print("PASS" if c[2] else "FAIL", c[0], "|", c[4], flush=True)
    if not all(c[2] for c in checks):
        raise SystemExit("Not promoted: a check failed, so the shipped model is unchanged.")

    gain = model.feature_importance("gain")
    sha = artifact.write(OUT, {
        "name": "ride-time",
        "version": "1.0.0",
        "source": "Meituan / INFORMS TSL challenge, October 2022",
        "licence": "CC BY-NC 4.0. Trained model for non-commercial use only.",
        "acknowledgement": "This research was supported by data provided by Meituan.",
        "counts": {**counts, **{k: int(v.sum()) for k, v in parts.items()},
                   "areas": int(d.da_id.nunique()), "riders": int(d.courier_id.nunique())},
        "checks": [dict(zip(("id", "name", "passed", "threshold", "observed"), (c[0], c[1], bool(c[2]), c[3], c[4]))) for c in checks],
        "metrics": {**results, "gain": {f: round(float(g), 4) for f, g in zip(FEATURES, gain / gain.sum())}},
        "model": {
            "features": FEATURES,
            "limits": {"distanceKm": [0.05, 10], "carried": [1, 8], "pace": [0.4, 2]},
            "errorQuantiles": [[artifact.num(round(float(v), 6)) for v in row] for row in table],
            "lateOdds": {"logRide": artifact.num(odds.coef_[0][0]), "logLeft": artifact.num(odds.coef_[0][1]), "base": artifact.num(odds.intercept_[0])},
            "trees": export_trees(model),
        },
    })
    # Made-up inputs, real model output: lets the TypeScript engine be checked without the data.
    sample = probe[:1000].round(3)
    left_s = rng.uniform(1, 45, 1000).round(2)
    FIXTURE.parent.mkdir(parents=True, exist_ok=True)
    FIXTURE.write_text(json.dumps({
        "inputs": sample.tolist(), "minutesLeft": left_s.tolist(), "logRide": model.predict(sample).tolist(),
        "late": odds.predict_proba(late_inputs(model.predict(sample), left_s))[:, 1].tolist(),
    }) + "\n", encoding="utf-8", newline="\n")
    print(f"wrote {OUT.name} {OUT.stat().st_size / 1024:.0f} KB, sha {sha[:12]}, {time.time() - t0:.0f}s")

    if len(sys.argv) > 2:  # every unseen ride, to replay through the shipped engine (never committed)
        m = parts["laterDays"] | parts["newAreas"]
        np.savetxt(sys.argv[2], np.c_[X[m], left[m], ride[m], late[m], parts["newAreas"][m]], delimiter=",", fmt="%.6g")


if __name__ == "__main__":
    main(sys.argv[1])
