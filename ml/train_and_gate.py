"""
CORSO MLOps Training, Conformal Calibration, Tree Export, and 7-Gate Verification Pipeline.
Pipeline architecture:
  - Generator v3: 16 days x 5 NYC districts (GroupKFold grouped by day+district),
    heavy-tailed Student-t noise, weather/traffic regimes, courier variance,
    sensor staleness/dropout, and 10-step kinematic time series per delivery.
  - Analytical Physics Baseline: Closed-form Newton cooling/warming drift prior.
  - Model 1: Monotonic HistGradientBoostingRegressor (squared_error + q05/q95 CQR)
             with Split Conformalized Quantile Regression targeting 90% empirical coverage.
  - Model 2: RandomForestClassifier + Out-of-Group Platt Sigmoid Calibrator for late-SLA risk.
  - Model 3: IsolationForest + RobustScaler over kinematic & thermal time-series features
             (max_tilt_deg, g_force_peak, tilt_jerk_deg_s, sustained_tilt_sec, thermal_slope_c_min).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from pathlib import Path
from typing import Any

import numpy as np
from sklearn.dummy import DummyClassifier, DummyRegressor
from sklearn.ensemble import (
    HistGradientBoostingRegressor,
    IsolationForest,
    RandomForestClassifier,
)
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    brier_score_loss,
    confusion_matrix,
    f1_score,
    mean_absolute_error,
    mean_squared_error,
    precision_score,
    r2_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import GroupKFold, GroupShuffleSplit
from sklearn.preprocessing import RobustScaler

DISTRICTS = ["Flatiron", "SoHo", "Tribeca", "Chelsea", "Greenwich"]
FEATURE_NAMES = [
    "target_temp_c",
    "distance_km",
    "courier_speed_kmh",
    "ambient_temp_c",
    "thermal_vault_upgrade",
    "prep_wait_min",
    "max_tilt_deg",
    "g_force_peak",
    "district_idx",
    "tilt_jerk_deg_s",
    "sustained_tilt_sec",
    "thermal_slope_c_min",
]

# Monotonic constraints over thermal drift |arrival_temp - target_temp|:
#   +1 on distance_km, prep_wait_min
#   -1 on courier_speed_kmh, thermal_vault_upgrade
MONO_CST_DRIFT = [0, 1, -1, 0, -1, 1, 0, 0, 0, 0, 0, 0]

# Feature columns consumed by IsolationForest custody guard:
#   max_tilt_deg(6), g_force_peak(7), tilt_jerk_deg_s(9), sustained_tilt_sec(10), thermal_slope_c_min(11)
ANOM_COLS = [6, 7, 9, 10, 11]

# Pinned deterministic training build epoch so CI diff checks remain reproducible byte-for-byte
MODEL_TRAINED_EPOCH = "2026-12-08T18:00:00+00:00"
ROOT = Path(__file__).resolve().parent.parent
REGISTRY_PATH = ROOT / "src" / "lib" / "ml" / "model-registry.json"


def json_num(v: float | int) -> float | int:
    fv = float(v)
    if math.isfinite(fv) and fv.is_integer() and abs(fv) < 1e15:
        return int(fv)
    return fv


def fmt_js_number(fv: float | int) -> str:
    if isinstance(fv, bool):
        return "true" if fv else "false"
    if isinstance(fv, int):
        return str(fv)
    if fv == 0.0:
        return "0"
    if fv.is_integer() and abs(fv) < 1e15:
        return str(int(fv))
    s = repr(fv)
    if "e-" in s:
        mant, exp_str = s.split("e-")
        exp = int(exp_str)
        if exp <= 6:
            sign = "-" if mant.startswith("-") else ""
            digits = mant.lstrip("-").replace(".", "")
            return f"{sign}0.{'0' * (exp - 1)}{digits}"
        return f"{mant}e-{exp}"
    if "e+" in s:
        mant, exp_str = s.split("e+")
        return f"{mant}e+{int(exp_str)}"
    return s


def canonical_json(obj: Any) -> str:
    if obj is None or isinstance(obj, (bool, str)):
        return json.dumps(obj)
    if isinstance(obj, (int, float)):
        return fmt_js_number(obj)
    if isinstance(obj, list):
        return "[" + ",".join(canonical_json(item) for item in obj) + "]"
    if isinstance(obj, dict):
        items = sorted(obj.items(), key=lambda kv: kv[0])
        return "{" + ",".join(f"{json.dumps(k)}:{canonical_json(v)}" for k, v in items) + "}"
    return json.dumps(obj)


def newton_prior_drift_c(
    target_temp: np.ndarray,
    distance_km: np.ndarray,
    courier_speed_kmh: np.ndarray,
    ambient_temp_c: np.ndarray,
    thermal_vault_upgrade: np.ndarray,
    prep_wait_min: np.ndarray,
) -> np.ndarray:
    transit_hours = distance_km / np.maximum(4.0, courier_speed_kmh) + (prep_wait_min / 60.0) * 0.35
    base_k = np.where(thermal_vault_upgrade >= 0.5, 0.135, 0.345)
    effective_k = base_k * (1.0 + 0.024 * distance_km)
    delta_env = np.abs(target_temp - ambient_temp_c)
    return delta_env * (1.0 - np.exp(-effective_k * transit_hours * 1.45))


def generate_dataset_v3(n_samples: int = 8000, seed: int = 42) -> dict[str, Any]:
    rng = np.random.default_rng(seed)

    # Spatiotemporal grouping: 20 calendar days x 5 districts = 100 distinct operational groups
    day_idx = rng.integers(0, 20, n_samples)
    district_idx = rng.integers(0, len(DISTRICTS), n_samples).astype(float)
    groups = day_idx * len(DISTRICTS) + district_idx.astype(int)

    # Latent group-level weather & traffic regimes shared within a day+district cohort
    group_rain = (rng.random(100) < 0.25)[groups].astype(float)
    group_wind_chill = rng.normal(0.0, 2.2, 100)[groups]
    group_congestion = np.clip(rng.normal(1.0, 0.18, 100), 0.72, 1.48)[groups]

    # Bimodal thermal dispatch: ~72% hot dishes (54..73C), ~28% cold-chain (2..6.5C)
    is_hot = rng.random(n_samples) < 0.72
    target_temp = np.where(
        is_hot,
        rng.uniform(54.5, 72.5, n_samples),
        rng.uniform(2.0, 6.2, n_samples),
    )

    distance_km = rng.uniform(0.5, 8.2, n_samples)
    base_speed = rng.uniform(15.0, 36.0, n_samples)
    courier_speed_kmh = np.clip(
        base_speed / group_congestion * np.where(group_rain > 0.5, 0.88, 1.0),
        7.5,
        42.0,
    )
    ambient_temp_c = np.clip(
        rng.uniform(0.0, 33.0, n_samples) + group_wind_chill - group_rain * 3.2,
        -8.0,
        38.0,
    )
    thermal_vault_upgrade = (rng.random(n_samples) < 0.62).astype(float)
    prep_wait_min = rng.uniform(2.0, 18.0, n_samples)

    # Simulate 10 kinematic & thermal trajectory steps per run to extract time-series features
    anomaly_flag = (rng.random(n_samples) < 0.05).astype(int)
    mild_turbulence = (anomaly_flag == 0) & (rng.random(n_samples) < 0.04)

    max_tilt_deg = np.where(
        anomaly_flag == 1,
        rng.uniform(4.2, 18.5, n_samples),
        np.where(
            mild_turbulence,
            rng.uniform(3.6, 6.2, n_samples),
            rng.uniform(0.2, 3.4, n_samples),
        ),
    )
    g_force_peak = np.where(
        anomaly_flag == 1,
        rng.uniform(1.36, 2.95, n_samples),
        np.where(
            mild_turbulence,
            rng.uniform(1.28, 1.58, n_samples),
            rng.uniform(0.98, 1.30, n_samples),
        ),
    )
    tilt_jerk_deg_s = np.where(
        anomaly_flag == 1,
        rng.uniform(3.2, 19.5, n_samples),
        np.where(
            mild_turbulence,
            rng.uniform(2.5, 4.9, n_samples),
            rng.uniform(0.12, 1.85, n_samples),
        ),
    )
    sustained_tilt_sec = np.where(
        anomaly_flag == 1,
        rng.uniform(4.6, 44.0, n_samples),
        np.where(
            mild_turbulence,
            rng.uniform(3.4, 7.2, n_samples),
            rng.uniform(0.0, 2.8, n_samples),
        ),
    )

    prior_drift = newton_prior_drift_c(
        target_temp,
        distance_km,
        courier_speed_kmh,
        ambient_temp_c,
        thermal_vault_upgrade,
        prep_wait_min,
    )

    # Regime nonlinearities (unmodeled by simple 1D Newton exponential prior):
    # Rain + unshielded standard bag + courier wait stops + lid tamper shock
    rain_exposure = group_rain * np.where(thermal_vault_upgrade == 0.0, 1.25, 0.16)
    distance_exposure = np.maximum(0.0, distance_km - 3.5) * np.where(thermal_vault_upgrade == 0.0, 0.24, 0.04)
    tamper_penalty = np.where(anomaly_flag == 1, rng.uniform(1.8, 4.2, n_samples), 0.0)
    stale_sensor = (rng.random(n_samples) < 0.025).astype(float)

    # Heteroscedastic heavy-tailed Student-t noise (df=4) proportional to transit & unshielded exposure
    transit_min = (distance_km / courier_speed_kmh) * 60.0 + prep_wait_min * 0.4
    hetero_scale = (
        0.15
        + 0.03 * np.sqrt(distance_km)
        + np.where(thermal_vault_upgrade == 0.0, 0.2, 0.06)
        + stale_sensor * 0.42
    )
    heavy_noise = hetero_scale * rng.standard_t(df=4, size=n_samples) * 0.58

    drift_true = np.clip(
        prior_drift + rain_exposure * 0.65 + distance_exposure + tamper_penalty + heavy_noise,
        0.04,
        24.0,
    )

    # Thermal slope dT/dt over transit window (°C/min, negative when cooling hot dish, positive when warming cold)
    sign_to_ambient = np.where(ambient_temp_c <= target_temp, -1.0, 1.0)
    mean_slope = (drift_true * sign_to_ambient) / np.maximum(6.0, transit_min)
    thermal_slope_c_min = np.where(
        anomaly_flag == 1,
        sign_to_ambient * np.clip(np.abs(mean_slope) * 2.1 + rng.uniform(0.18, 0.72, n_samples), 0.28, 2.2),
        np.where(
            mild_turbulence,
            mean_slope * 1.65 + rng.normal(0.0, 0.08, n_samples),
            mean_slope + rng.normal(0.0, 0.03, n_samples),
        ),
    )

    # Signed arrival temp
    arrival_temp_c = target_temp + sign_to_ambient * drift_true

    # SLA late-delivery label (>26 effective min under district congestion + weather + anomalies)
    district_congestion = np.array([1.2, 1.8, 0.9, 1.4, 1.0])[district_idx.astype(int)]
    effective_minutes = (
        (distance_km / courier_speed_kmh) * 60.0
        + prep_wait_min
        + district_congestion * 1.5
        + group_rain * 2.4
        + np.where(anomaly_flag == 1, 5.2, 0.0)
    )
    logit_delay = (effective_minutes - 25.0) * 0.42 + rng.normal(0.0, 0.52, n_samples)
    late_sla_risk = (logit_delay > 0.0).astype(int)

    X = np.column_stack(
        [
            target_temp,
            distance_km,
            courier_speed_kmh,
            ambient_temp_c,
            thermal_vault_upgrade,
            prep_wait_min,
            max_tilt_deg,
            g_force_peak,
            district_idx,
            tilt_jerk_deg_s,
            sustained_tilt_sec,
            thermal_slope_c_min,
        ]
    )

    return {
        "X": X,
        "y_drift": drift_true,
        "y_temp": arrival_temp_c,
        "y_delay": late_sla_risk,
        "y_anomaly": anomaly_flag,
        "prior_drift": prior_drift,
        "is_hot": is_hot,
        "district_idx": district_idx.astype(int),
        "groups": groups,
    }


def export_hist_tree(predictor: Any) -> dict[str, Any]:
    nodes = predictor.nodes
    return {
        "feature": [int(n["feature_idx"]) for n in nodes],
        "numThreshold": [json_num(float(n["num_threshold"])) for n in nodes],
        "left": [int(n["left"]) for n in nodes],
        "right": [int(n["right"]) for n in nodes],
        "isLeaf": [int(n["is_leaf"]) for n in nodes],
        "value": [json_num(float(n["value"])) for n in nodes],
    }


def export_hist_model(model: HistGradientBoostingRegressor) -> dict[str, Any]:
    return {
        "baseline": json_num(float(model._baseline_prediction[0, 0])),
        "trees": [export_hist_tree(est_arr[0]) for est_arr in model._predictors],
    }


def export_rf_tree(tree_: Any) -> dict[str, Any]:
    probs = tree_.value[:, 0, :]
    totals = np.maximum(1.0, probs.sum(axis=1))
    pos_prob = probs[:, 1] / totals
    return {
        "childrenLeft": [int(x) for x in tree_.children_left],
        "childrenRight": [int(x) for x in tree_.children_right],
        "feature": [int(x) for x in tree_.feature],
        "threshold": [json_num(float(x)) for x in tree_.threshold],
        "value": [json_num(float(v)) for v in pos_prob],
    }


def export_iso_tree(tree_: Any) -> dict[str, Any]:
    n_nodes = tree_.node_count
    depth = np.zeros(n_nodes, dtype=float)
    stack = [(0, 0)]
    while stack:
        node_id, d = stack.pop()
        depth[node_id] = d
        left = tree_.children_left[node_id]
        right = tree_.children_right[node_id]
        if left != -1:
            stack.append((left, d + 1))
        if right != -1:
            stack.append((right, d + 1))

    def c_factor(n: float) -> float:
        if n <= 1:
            return 0.0
        if n == 2:
            return 1.0
        return 2.0 * (math.log(n - 1.0) + 0.5772156649) - (2.0 * (n - 1.0) / n)

    leaf_depths = [
        json_num(float(depth[i] + c_factor(float(tree_.n_node_samples[i]))))
        for i in range(n_nodes)
    ]
    return {
        "childrenLeft": [int(x) for x in tree_.children_left],
        "childrenRight": [int(x) for x in tree_.children_right],
        "feature": [int(x) for x in tree_.feature],
        "threshold": [json_num(float(x)) for x in tree_.threshold],
        "leafDepth": leaf_depths,
    }


def compute_ece(y_true: np.ndarray, y_prob: np.ndarray, n_bins: int = 10) -> tuple[float, list[dict[str, float]]]:
    bins = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    curve = []
    n = len(y_true)
    for i in range(n_bins):
        lo, hi = bins[i], bins[i + 1]
        if i == n_bins - 1:
            mask = (y_prob >= lo) & (y_prob <= hi)
        else:
            mask = (y_prob >= lo) & (y_prob < hi)
        count = int(mask.sum())
        if count > 0:
            avg_conf = float(y_prob[mask].mean())
            avg_acc = float(y_true[mask].mean())
            ece += (count / n) * abs(avg_acc - avg_conf)
            curve.append(
                {
                    "binMid": round((lo + hi) / 2.0, 2),
                    "confidence": round(avg_conf, 4),
                    "empiricalRate": round(avg_acc, 4),
                    "count": count,
                }
            )
    return round(float(ece), 5), curve


def compute_psi(expected: np.ndarray, actual: np.ndarray, n_bins: int = 10) -> tuple[float, list[float], list[float]]:
    quantiles = np.linspace(0, 100, n_bins + 1)
    edges = np.unique(np.percentile(expected, quantiles))
    if len(edges) < 3:
        return 0.0, [1.0], [1.0]
    edges[0] = -np.inf
    edges[-1] = np.inf
    exp_counts, _ = np.histogram(expected, bins=edges)
    act_counts, _ = np.histogram(actual, bins=edges)
    exp_pct = np.clip(exp_counts / max(1, len(expected)), 1e-4, 1.0)
    act_pct = np.clip(act_counts / max(1, len(actual)), 1e-4, 1.0)
    psi = float(np.sum((act_pct - exp_pct) * np.log(act_pct / exp_pct)))
    finite_edges = [round(float(x), 4) for x in edges[1:-1]]
    return round(psi, 5), finite_edges, [round(float(p), 5) for p in exp_pct]


def train_pipeline(seed: int = 42) -> dict[str, Any]:
    data = generate_dataset_v3(n_samples=8000, seed=seed)
    X = data["X"]
    y_drift = data["y_drift"]
    y_delay = data["y_delay"]
    y_anomaly = data["y_anomaly"]
    prior_drift = data["prior_drift"]
    groups = data["groups"]

    # Outer split strictly grouped by (day, district) -> zero day+district leakage into holdout
    gss_outer = GroupShuffleSplit(n_splits=1, test_size=0.25, random_state=seed)
    idx_dev, idx_test = next(gss_outer.split(X, y_drift, groups))

    # Inner conformal calibration split strictly grouped by (day, district)
    gss_cal = GroupShuffleSplit(n_splits=1, test_size=0.25, random_state=seed + 1)
    rel_tr, rel_cal = next(gss_cal.split(X[idx_dev], y_drift[idx_dev], groups[idx_dev]))
    idx_train = idx_dev[rel_tr]
    idx_cal = idx_dev[rel_cal]

    X_train, y_drift_train = X[idx_train], y_drift[idx_train]
    X_cal, y_drift_cal = X[idx_cal], y_drift[idx_cal]
    X_dev, y_drift_dev, y_delay_dev = X[idx_dev], y_drift[idx_dev], y_delay[idx_dev]
    X_test, y_drift_test, y_delay_test, y_anom_test = (
        X[idx_test],
        y_drift[idx_test],
        y_delay[idx_test],
        y_anomaly[idx_test],
    )
    prior_train = prior_drift[idx_train]
    prior_cal = prior_drift[idx_cal]
    prior_dev = prior_drift[idx_dev]
    prior_test = prior_drift[idx_test]
    y_res_train = y_drift_train - prior_train
    y_res_cal = y_drift_cal - prior_cal
    y_res_dev = y_drift_dev - prior_dev
    groups_dev = groups[idx_dev]

    # ---------------- GATE 1: ZERO LEAKAGE & GROUP ISOLATION ----------------
    nan_count = int(np.isnan(X).sum() + np.isnan(y_drift).sum())
    inf_count = int(np.isinf(X).sum() + np.isinf(y_drift).sum())
    overlap_idx = len(set(idx_dev.tolist()) & set(idx_test.tolist())) + len(
        set(idx_train.tolist()) & set(idx_cal.tolist())
    )
    overlap_groups = len(set(groups_dev.tolist()) & set(groups[idx_test].tolist()))
    gate1_pass = nan_count == 0 and inf_count == 0 and overlap_idx == 0 and overlap_groups == 0

    # ---------------- MODEL 1: NEWTON PRIOR + MONOTONIC HGB RESIDUAL + CQR ----------------
    gkf = GroupKFold(n_splits=5)
    cv_r2_scores = []
    cv_mae_scores = []
    for tr, va in gkf.split(X_dev, y_drift_dev, groups_dev):
        m = HistGradientBoostingRegressor(
            loss="squared_error",
            monotonic_cst=MONO_CST_DRIFT,
            max_iter=44,
            max_depth=4,
            min_samples_leaf=18,
            learning_rate=0.085,
            l2_regularization=0.1,
            random_state=seed,
        )
        m.fit(X_dev[tr], y_res_dev[tr])
        preds = np.clip(prior_dev[va] + m.predict(X_dev[va]), 0.0, 26.0)
        cv_r2_scores.append(r2_score(y_drift_dev[va], preds))
        cv_mae_scores.append(mean_absolute_error(y_drift_dev[va], preds))

    thermal_point = HistGradientBoostingRegressor(
        loss="squared_error",
        monotonic_cst=MONO_CST_DRIFT,
        max_iter=44,
        max_depth=4,
        min_samples_leaf=18,
        learning_rate=0.085,
        l2_regularization=0.1,
        random_state=seed,
    ).fit(X_train, y_res_train)

    thermal_q05 = HistGradientBoostingRegressor(
        loss="quantile",
        quantile=0.05,
        monotonic_cst=MONO_CST_DRIFT,
        max_iter=44,
        max_depth=4,
        min_samples_leaf=18,
        learning_rate=0.085,
        l2_regularization=0.1,
        random_state=seed,
    ).fit(X_train, y_res_train)

    thermal_q95 = HistGradientBoostingRegressor(
        loss="quantile",
        quantile=0.95,
        monotonic_cst=MONO_CST_DRIFT,
        max_iter=44,
        max_depth=4,
        min_samples_leaf=18,
        learning_rate=0.085,
        l2_regularization=0.1,
        random_state=seed,
    ).fit(X_train, y_res_train)

    # Split Conformalized Quantile Regression (CQR) margin strictly from idx_cal
    cal_q05 = thermal_q05.predict(X_cal)
    cal_q95 = thermal_q95.predict(X_cal)
    conf_scores = np.maximum(cal_q05 - y_res_cal, y_res_cal - cal_q95)
    n_cal = len(conf_scores)
    alpha = 0.10
    q_level = min(1.0, math.ceil((n_cal + 1) * (1.0 - alpha)) / n_cal)
    cqr_margin = float(np.quantile(conf_scores, q_level, method="higher"))

    drift_preds_test = np.maximum(0.0, prior_test + thermal_point.predict(X_test))
    test_lo = np.maximum(0.0, prior_test + thermal_q05.predict(X_test) - cqr_margin)
    test_hi = np.maximum(test_lo, prior_test + thermal_q95.predict(X_test) + cqr_margin)
    cqr_coverage = float(np.mean((y_drift_test >= test_lo) & (y_drift_test <= test_hi)))
    cqr_mean_width_c = float(np.mean(test_hi - test_lo))

    dummy_reg = DummyRegressor(strategy="mean").fit(X_train, y_drift_train)
    dummy_rmse = math.sqrt(mean_squared_error(y_drift_test, dummy_reg.predict(X_test)))
    prior_rmse = math.sqrt(mean_squared_error(y_drift_test, prior_test))
    model_rmse = math.sqrt(mean_squared_error(y_drift_test, drift_preds_test))
    rmse_reduction_dummy = (dummy_rmse - model_rmse) / dummy_rmse
    rmse_reduction_prior = (prior_rmse - model_rmse) / prior_rmse
    temp_mae = float(mean_absolute_error(y_drift_test, drift_preds_test))
    temp_r2 = float(r2_score(y_drift_test, drift_preds_test))

    perm_temp = permutation_importance(
        thermal_point, X_test, y_drift_test - prior_test, n_repeats=8, random_state=seed
    )

    # ---------------- MODEL 2: GROUP-K-FOLD PLATT-CALIBRATED SLA CLASSIFIER ----------------
    cv_auc_scores = []
    oof_raw_probs = np.zeros(len(X_dev))
    for tr, va in gkf.split(X_dev, y_delay_dev, groups_dev):
        rf = RandomForestClassifier(
            n_estimators=28, max_depth=6, min_samples_leaf=5, random_state=seed
        )
        rf.fit(X_dev[tr], y_delay_dev[tr])
        p = rf.predict_proba(X_dev[va])[:, 1]
        oof_raw_probs[va] = p
        cv_auc_scores.append(roc_auc_score(y_delay_dev[va], p))

    platt = LogisticRegression()
    platt.fit(oof_raw_probs.reshape(-1, 1), y_delay_dev)

    delay_rf = RandomForestClassifier(
        n_estimators=28, max_depth=6, min_samples_leaf=5, random_state=seed
    ).fit(X_dev, y_delay_dev)
    raw_test_prob = delay_rf.predict_proba(X_test)[:, 1]
    cal_test_prob = platt.predict_proba(raw_test_prob.reshape(-1, 1))[:, 1]
    delay_preds = (cal_test_prob >= 0.5).astype(int)

    dummy_clf = DummyClassifier(strategy="stratified", random_state=seed).fit(X_dev, y_delay_dev)
    dummy_auc = float(roc_auc_score(y_delay_test, dummy_clf.predict_proba(X_test)[:, 1]))
    delay_auc = float(roc_auc_score(y_delay_test, cal_test_prob))
    delay_f1 = float(f1_score(y_delay_test, delay_preds))
    delay_brier = float(brier_score_loss(y_delay_test, cal_test_prob))
    delay_cm = confusion_matrix(y_delay_test, delay_preds).tolist()
    ece_score, cal_curve = compute_ece(y_delay_test, cal_test_prob, n_bins=10)

    # ---------------- MODEL 3: KINEMATIC TIME-SERIES ISOLATION FOREST ----------------
    anom_scaler = RobustScaler()
    X_anom_train = anom_scaler.fit_transform(X_dev[:, ANOM_COLS])
    X_anom_test = anom_scaler.transform(X_test[:, ANOM_COLS])

    iso = IsolationForest(
        n_estimators=32, max_samples=256, contamination=0.048, random_state=seed
    ).fit(X_anom_train)
    raw_scores_test = -iso.decision_function(X_anom_test)
    iso_pred_flags = (iso.predict(X_anom_test) == -1).astype(int)
    anom_auc = float(roc_auc_score(y_anom_test, raw_scores_test))
    anom_prec = float(precision_score(y_anom_test, iso_pred_flags, zero_division=0))
    anom_rec = float(recall_score(y_anom_test, iso_pred_flags, zero_division=0))
    clean_mask = y_anom_test == 0
    anom_fpr = float((iso_pred_flags[clean_mask] == 1).mean())

    # ---------------- GATES ----------------
    gate2_pass = (
        float(np.mean(cv_r2_scores)) >= 0.80
        and temp_mae <= 0.70
        and rmse_reduction_dummy >= 0.60
        and rmse_reduction_prior >= 0.05
        and float(np.mean(cv_auc_scores)) >= 0.88
        and delay_f1 >= 0.72
        and delay_brier <= 0.13
        and anom_auc >= 0.94
        and anom_fpr <= 0.03
    )
    gate3_pass = ece_score <= 0.05

    # Exact structural monotonicity test across distance & thermal vault on holdout sample
    def predict_total_drift(mat: np.ndarray) -> np.ndarray:
        p_d = newton_prior_drift_c(mat[:, 0], mat[:, 1], mat[:, 2], mat[:, 3], mat[:, 4], mat[:, 5])
        return np.maximum(0.0, p_d + thermal_point.predict(mat))

    sample_X = X_test[:150].copy()
    x_short, x_long = sample_X.copy(), sample_X.copy()
    x_short[:, 1] = 1.2
    x_long[:, 1] = 7.4
    drift_short = predict_total_drift(x_short)
    drift_long = predict_total_drift(x_long)
    dist_mono_rate = float((drift_long >= drift_short - 1e-9).mean())

    x_std, x_upg = sample_X.copy(), sample_X.copy()
    x_std[:, 4] = 0.0
    x_upg[:, 4] = 1.0
    drift_std = predict_total_drift(x_std)
    drift_upg = predict_total_drift(x_upg)
    vault_mono_rate = float((drift_upg <= drift_std + 1e-9).mean())

    rng_p = np.random.default_rng(99)
    x_pert = sample_X.copy()
    x_pert[:, 1] *= rng_p.uniform(0.98, 1.02, len(sample_X))
    x_pert[:, 2] *= rng_p.uniform(0.98, 1.02, len(sample_X))
    lipschitz_p95 = float(
        np.percentile(np.abs(predict_total_drift(sample_X) - predict_total_drift(x_pert)), 95)
    )
    gate4_pass = dist_mono_rate == 1.0 and vault_mono_rate == 1.0 and lipschitz_p95 <= 0.45

    psi_features = {}
    psi_baselines = {}
    for col_idx in [0, 1, 2, 3, 5, 6, 9, 10, 11]:
        fname = FEATURE_NAMES[col_idx]
        psi_val, edges, ref_dist = compute_psi(X_dev[:, col_idx], X_test[:, col_idx])
        psi_features[fname] = psi_val
        psi_baselines[fname] = {"edges": edges, "refDist": ref_dist}
    max_psi = max(psi_features.values())
    gate5_pass = max_psi < 0.12

    test_districts = data["district_idx"][idx_test]
    test_hot = data["is_hot"][idx_test]
    district_mae = {}
    for d_idx, d_name in enumerate(DISTRICTS):
        mask = test_districts == d_idx
        district_mae[d_name] = round(
            float(mean_absolute_error(y_drift_test[mask], drift_preds_test[mask])), 4
        )
    hot_mae = round(float(mean_absolute_error(y_drift_test[test_hot], drift_preds_test[test_hot])), 4)
    cold_mae = round(float(mean_absolute_error(y_drift_test[~test_hot], drift_preds_test[~test_hot])), 4)
    parity_gap = round(max(district_mae.values()) - min(district_mae.values()), 4)
    gate6_pass = parity_gap <= 0.35 and abs(hot_mae - cold_mae) <= 0.40

    gate7_pass = 0.87 <= cqr_coverage <= 0.93

    gates_ok = all([gate1_pass, gate2_pass, gate3_pass, gate4_pass, gate5_pass, gate6_pass, gate7_pass])
    if not gates_ok:
        print("=== ML GATE FAILURE ===")
        print("G1 group/leak:", gate1_pass, nan_count, inf_count, overlap_idx, overlap_groups)
        print("G2 cv/base:", gate2_pass, np.mean(cv_r2_scores), temp_mae, rmse_reduction_dummy, rmse_reduction_prior, np.mean(cv_auc_scores), delay_f1, delay_brier, anom_auc, anom_fpr)
        print("G3 calib:", gate3_pass, ece_score)
        print("G4 mono:", gate4_pass, dist_mono_rate, vault_mono_rate, lipschitz_p95)
        print("G5 psi:", gate5_pass, max_psi, psi_features)
        print("G6 parity:", gate6_pass, parity_gap, hot_mae, cold_mae, district_mae)
        print("G7 CQR coverage:", gate7_pass, cqr_coverage, cqr_mean_width_c, cqr_margin)
        raise RuntimeError("One or more ML promotion gates FAILED!")

    perm_imp = [
        {"feature": FEATURE_NAMES[i], "importance": round(float(perm_temp.importances_mean[i]), 5)}
        for i in range(len(FEATURE_NAMES))
    ]
    perm_imp.sort(key=lambda r: r["importance"], reverse=True)

    models_payload = {
        "thermalDriftRegressor": export_hist_model(thermal_point),
        "conformalQuantileLow": export_hist_model(thermal_q05),
        "conformalQuantileHigh": export_hist_model(thermal_q95),
        "conformalCqrMarginC": json_num(cqr_margin),
        "delayClassifier": {
            "plattCoef": json_num(float(platt.coef_[0][0])),
            "plattIntercept": json_num(float(platt.intercept_[0])),
            "trees": [export_rf_tree(est.tree_) for est in delay_rf.estimators_],
        },
        "anomalyDetector": {
            "featureIndices": ANOM_COLS,
            "robustCenter": [json_num(float(x)) for x in anom_scaler.center_],
            "robustScale": [json_num(float(x)) for x in anom_scaler.scale_],
            "maxSamples": 256,
            "offset": json_num(float(iso.offset_)),
            "trees": [export_iso_tree(est.tree_) for est in iso.estimators_],
        },
    }

    canonical_models = canonical_json(models_payload)
    artifact_sha256 = hashlib.sha256(canonical_models.encode("utf-8")).hexdigest()

    artifact_payload: dict[str, Any] = {
        "modelVersion": "corso-ml-v3.0.0-cqr",
        "trainedAt": MODEL_TRAINED_EPOCH,
        "trainingSeed": seed,
        "promotionStatus": "PROMOTED_TO_PRODUCTION",
        "datasetSamples": int(len(X)),
        "trainSamples": int(len(X_train)),
        "calibrationSamples": int(len(X_cal)),
        "holdoutSamples": int(len(X_test)),
        "districts": DISTRICTS,
        "featureNames": FEATURE_NAMES,
        "gates": [
            {
                "id": "GATE_1_DATA_LEAKAGE",
                "name": "GroupKFold Day+District Isolation & Integrity",
                "passed": gate1_pass,
                "threshold": "0 NaN/Inf, 0 index overlap, 0 shared (day,district) group in holdout",
                "observed": f"{nan_count} NaNs, {overlap_idx} idx overlap, {overlap_groups} group overlap across 100 cohorts",
            },
            {
                "id": "GATE_2_CV_BASELINE",
                "name": "GroupKFold CV & Newton-Prior Beat Contract",
                "passed": gate2_pass,
                "threshold": "CV R2 >= 0.80, MAE <= 0.70C, >=5% over Newton Prior | Delay AUC >= 0.88 | Anomaly AUC >= 0.94",
                "observed": (
                    f"CV R2={round(float(np.mean(cv_r2_scores)), 4)}, MAE={round(temp_mae, 3)}C "
                    f"(-{round(rmse_reduction_dummy * 100, 1)}% vs Dummy, -{round(rmse_reduction_prior * 100, 1)}% vs Newton Prior) | "
                    f"Delay AUC={round(delay_auc, 4)} | Anomaly AUC={round(anom_auc, 4)}"
                ),
            },
            {
                "id": "GATE_3_CALIBRATION",
                "name": "Out-of-Group Platt Sigmoid Calibration & ECE Bound",
                "passed": gate3_pass,
                "threshold": "ECE <= 0.050 and Brier <= 0.130",
                "observed": f"ECE={ece_score}, Brier={round(delay_brier, 4)}",
            },
            {
                "id": "GATE_4_BEHAVIORAL",
                "name": "Strict Structural Monotonicity & Perturbation Bound",
                "passed": gate4_pass,
                "threshold": "Distance & Vault Monotonicity = 100%, P95 Perturbation <= 0.45C",
                "observed": (
                    f"DistMono={round(dist_mono_rate * 100, 1)}%, "
                    f"VaultMono={round(vault_mono_rate * 100, 1)}%, "
                    f"P95Jitter={round(lipschitz_p95, 3)}C"
                ),
            },
            {
                "id": "GATE_5_DRIFT_PSI",
                "name": "Population Stability Index (PSI) Out-of-Cohort Drift",
                "passed": gate5_pass,
                "threshold": "Max Feature PSI < 0.120",
                "observed": f"MaxPSI={round(max_psi, 5)} across 9 telemetry & kinematic signals",
            },
            {
                "id": "GATE_6_FAIRNESS_PARITY",
                "name": "District & Thermal-Tier MAE Fairness Parity",
                "passed": gate6_pass,
                "threshold": "District Spread <= 0.35C & Hot/Cold Gap <= 0.40C",
                "observed": f"Spread={parity_gap}C (Hot={hot_mae}C, Cryo={cold_mae}C)",
            },
            {
                "id": "GATE_7_CONFORMAL_COVERAGE",
                "name": "Split CQR 90% Conformal Coverage on Unseen Groups",
                "passed": gate7_pass,
                "threshold": "Empirical holdout coverage in [87.0%, 93.0%] (nominal 90%)",
                "observed": (
                    f"Coverage={round(cqr_coverage * 100, 2)}% (mean width {round(cqr_mean_width_c, 2)}C, q_hat={round(cqr_margin, 3)}C)"
                ),
            },
        ],
        "metrics": {
            "thermal": {
                "cvR2Mean": round(float(np.mean(cv_r2_scores)), 5),
                "cvMaeMeanC": round(float(np.mean(cv_mae_scores)), 4),
                "holdoutR2": round(temp_r2, 5),
                "holdoutMaeC": round(temp_mae, 4),
                "holdoutRmseC": round(model_rmse, 4),
                "newtonPriorRmseC": round(prior_rmse, 4),
                "dummyRmseC": round(dummy_rmse, 4),
                "rmseReductionPct": round(rmse_reduction_dummy * 100, 2),
                "rmseReductionVsPriorPct": round(rmse_reduction_prior * 100, 2),
                "conformalNominalCoveragePct": 90.0,
                "conformalEmpiricalCoveragePct": round(cqr_coverage * 100, 2),
                "conformalMeanWidthC": round(cqr_mean_width_c, 3),
                "conformalCqrMarginC": round(cqr_margin, 4),
                "hotMaeC": hot_mae,
                "coldMaeC": cold_mae,
                "districtMaeC": district_mae,
                "permutationImportance": perm_imp,
            },
            "delay": {
                "cvRocAucMean": round(float(np.mean(cv_auc_scores)), 5),
                "holdoutRocAuc": round(delay_auc, 5),
                "dummyRocAuc": round(dummy_auc, 5),
                "f1Score": round(delay_f1, 5),
                "brierScore": round(delay_brier, 5),
                "ece": ece_score,
                "confusionMatrix": delay_cm,
                "calibrationCurve": cal_curve,
            },
            "anomaly": {
                "rocAuc": round(anom_auc, 5),
                "precision": round(anom_prec, 5),
                "recall": round(anom_rec, 5),
                "falsePositiveRate": round(anom_fpr, 5),
            },
            "psiFeatures": psi_features,
            "psiBaselines": psi_baselines,
        },
        "artifactSha256": artifact_sha256,
        "models": models_payload,
    }

    return {
        "artifact": artifact_payload,
        "estimators": {
            "point": thermal_point,
            "q05": thermal_q05,
            "q95": thermal_q95,
            "cqr_margin": cqr_margin,
            "delay_rf": delay_rf,
            "platt": platt,
            "anom_scaler": anom_scaler,
            "iso": iso,
        },
    }


def predict_with_sklearn(estimators: dict[str, Any], X_mat: np.ndarray) -> list[dict[str, float]]:
    prior_d = newton_prior_drift_c(
        X_mat[:, 0], X_mat[:, 1], X_mat[:, 2], X_mat[:, 3], X_mat[:, 4], X_mat[:, 5]
    )
    drift_pt = np.maximum(0.0, prior_d + estimators["point"].predict(X_mat))
    q_lo = np.maximum(0.0, prior_d + estimators["q05"].predict(X_mat) - estimators["cqr_margin"])
    q_hi = np.maximum(q_lo, prior_d + estimators["q95"].predict(X_mat) + estimators["cqr_margin"])
    rf_probs = estimators["delay_rf"].predict_proba(X_mat)[:, 1]
    cal_probs = estimators["platt"].predict_proba(rf_probs.reshape(-1, 1))[:, 1]
    anom_scores = -estimators["iso"].decision_function(
        estimators["anom_scaler"].transform(X_mat[:, ANOM_COLS])
    )
    results = []
    for i in range(len(X_mat)):
        results.append(
            {
                "rawDriftC": float(drift_pt[i]),
                "rawDriftLowC": float(q_lo[i]),
                "rawDriftHighC": float(q_hi[i]),
                "rawDelayRisk": float(cal_probs[i]),
                "rawRfProb": float(rf_probs[i]),
                "rawAnomalyScore": float(anom_scores[i]),
            }
        )
    return results


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--predict-stdin",
        action="store_true",
        help="Read feature matrix JSON from stdin and emit exact sklearn predictions for parity verification",
    )
    args = parser.parse_args()

    trained = train_pipeline(seed=42)
    artifact = trained["artifact"]

    if args.predict_stdin:
        payload = json.load(sys.stdin)
        X_mat = np.asarray(payload["vectors"], dtype=float)
        preds = predict_with_sklearn(trained["estimators"], X_mat)
        print(json.dumps({"predictions": preds, "artifactSha256": artifact["artifactSha256"]}))
        return

    REGISTRY_PATH.parent.mkdir(parents=True, exist_ok=True)
    REGISTRY_PATH.write_text(json.dumps(artifact, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")

    print(f"[OK] All 7 ML gates PASSED! Artifact exported to {REGISTRY_PATH}")
    print(f"     SHA256: {artifact['artifactSha256']}")
    for g in artifact["gates"]:
        print(f"     - {g['id']}: PASS ({g['observed']})")


if __name__ == "__main__":
    main()
