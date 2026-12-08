"""
CORSO MLOps Training, Calibration, Tree Export, and 6-Gate Verification Pipeline.
Trains 3 scikit-learn models:
  1. ThermalDecayRegressor (GradientBoostingRegressor)
  2. DeliveryDelayCalibratedClassifier (RandomForestClassifier + Platt Sigmoid Calibration)
  3. CustodyAnomalyDetector (IsolationForest + RobustScaler)

Evaluates 6 rigorous statistical & behavioral gates and exports exact tree
artifacts + gate audit report to src/lib/ml/model-registry.json.
"""

from __future__ import annotations

import hashlib
import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
from sklearn.dummy import DummyClassifier, DummyRegressor
from sklearn.ensemble import (
    GradientBoostingRegressor,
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
from sklearn.model_selection import KFold, StratifiedKFold, train_test_split
from sklearn.preprocessing import RobustScaler, StandardScaler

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
]

ROOT = Path(__file__).resolve().parent.parent
REGISTRY_PATH = ROOT / "src" / "lib" / "ml" / "model-registry.json"


def generate_dataset(n_samples: int = 5400, seed: int = 42) -> dict[str, Any]:
    rng = np.random.default_rng(seed)

    # Bimodal target temp: ~72% hot dishes (54..72C), ~28% cold-chain (2.5..6.5C)
    is_hot = rng.random(n_samples) < 0.72
    target_temp = np.where(
        is_hot,
        rng.uniform(55.0, 71.5, n_samples),
        rng.uniform(2.5, 6.0, n_samples),
    )

    distance_km = rng.uniform(0.5, 7.5, n_samples)
    courier_speed_kmh = rng.uniform(14.0, 36.0, n_samples)
    ambient_temp_c = rng.uniform(0.0, 33.0, n_samples)
    thermal_vault_upgrade = (rng.random(n_samples) < 0.65).astype(float)
    prep_wait_min = rng.uniform(2.0, 16.0, n_samples)
    district_idx = rng.integers(0, len(DISTRICTS), n_samples).astype(float)

    # Inject ~5% custody/shock/tampering anomalies (with realistic edge variance)
    anomaly_flag = (rng.random(n_samples) < 0.05).astype(int)
    max_tilt_deg = np.where(
        anomaly_flag == 1,
        rng.uniform(4.2, 16.5, n_samples),
        rng.uniform(0.2, 3.6, n_samples),
    )
    g_force_peak = np.where(
        anomaly_flag == 1,
        rng.uniform(1.38, 2.75, n_samples),
        rng.uniform(0.98, 1.32, n_samples),
    )

    # Physics-informed thermal decay (Newton cooling/warming)
    transit_hours = distance_km / courier_speed_kmh + (prep_wait_min / 60.0) * 0.35
    insulation_k = np.where(thermal_vault_upgrade == 1.0, 0.14, 0.34)
    tamper_penalty = np.where(anomaly_flag == 1, 2.4, 0.0)
    effective_k = insulation_k * (1.0 + 0.025 * distance_km) + tamper_penalty * 0.12

    temp_diff = target_temp - ambient_temp_c
    decay_factor = 1.0 - np.exp(-effective_k * transit_hours * 1.45)
    noise = rng.normal(0.0, 0.24, n_samples)
    arrival_temp_c = target_temp - temp_diff * decay_factor + noise

    # SLA delay probability & binary outcome (>26 min effective transit+wait)
    district_congestion = np.array([1.2, 1.8, 0.9, 1.4, 1.0])[district_idx.astype(int)]
    effective_minutes = (
        (distance_km / courier_speed_kmh) * 60.0
        + prep_wait_min
        + district_congestion * 1.6
        + np.where(anomaly_flag == 1, 5.5, 0.0)
    )
    logit_delay = (effective_minutes - 24.5) * 0.42 + rng.normal(0.0, 0.45, n_samples)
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
        ]
    )

    return {
        "X": X,
        "y_temp": arrival_temp_c,
        "y_delay": late_sla_risk,
        "y_anomaly": anomaly_flag,
        "is_hot": is_hot,
        "district_idx": district_idx.astype(int),
    }


def export_tree(tree_: Any) -> dict[str, Any]:
    return {
        "childrenLeft": [int(x) for x in tree_.children_left],
        "childrenRight": [int(x) for x in tree_.children_right],
        "feature": [int(x) for x in tree_.feature],
        "threshold": [round(float(x), 6) for x in tree_.threshold],
        "value": [round(float(v), 6) for v in tree_.value[:, 0, 0]],
    }


def export_rf_tree(tree_: Any) -> dict[str, Any]:
    # Store positive class probability at each leaf for fast binary RF inference
    probs = tree_.value[:, 0, :]
    totals = np.maximum(1.0, probs.sum(axis=1))
    pos_prob = probs[:, 1] / totals
    return {
        "childrenLeft": [int(x) for x in tree_.children_left],
        "childrenRight": [int(x) for x in tree_.children_right],
        "feature": [int(x) for x in tree_.feature],
        "threshold": [round(float(x), 6) for x in tree_.threshold],
        "value": [round(float(v), 6) for v in pos_prob],
    }


def export_iso_tree(tree_: Any, max_samples: int) -> dict[str, Any]:
    # Precompute leaf path depth + c(n_samples_in_node) for exact IsolationForest scoring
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
        round(float(depth[i] + c_factor(float(tree_.n_node_samples[i]))), 6)
        for i in range(n_nodes)
    ]
    return {
        "childrenLeft": [int(x) for x in tree_.children_left],
        "childrenRight": [int(x) for x in tree_.children_right],
        "feature": [int(x) for x in tree_.feature],
        "threshold": [round(float(x), 6) for x in tree_.threshold],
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


def main() -> None:
    data = generate_dataset(n_samples=5400, seed=42)
    X = data["X"]
    y_temp = data["y_temp"]
    y_delay = data["y_delay"]
    y_anomaly = data["y_anomaly"]

    indices = np.arange(len(X))
    idx_train, idx_test = train_test_split(
        indices, test_size=0.2, random_state=42, stratify=y_delay
    )

    X_train, X_test = X[idx_train], X[idx_test]
    y_temp_train, y_temp_test = y_temp[idx_train], y_temp[idx_test]
    y_delay_train, y_delay_test = y_delay[idx_train], y_delay[idx_test]
    y_anom_train, y_anom_test = y_anomaly[idx_train], y_anomaly[idx_test]

    # ---------------- GATE 1: DATA INTEGRITY & LEAKAGE ----------------
    nan_count = int(np.isnan(X).sum() + np.isnan(y_temp).sum())
    inf_count = int(np.isinf(X).sum() + np.isinf(y_temp).sum())
    overlap_count = len(set(idx_train.tolist()) & set(idx_test.tolist()))
    gate1_pass = nan_count == 0 and inf_count == 0 and overlap_count == 0

    # ---------------- MODEL 1: THERMAL DECAY REGRESSOR ----------------
    scaler_temp = StandardScaler()
    X_train_ts = scaler_temp.fit_transform(X_train)
    X_test_ts = scaler_temp.transform(X_test)

    kf = KFold(n_splits=5, shuffle=True, random_state=42)
    cv_r2_scores = []
    cv_mae_scores = []
    for tr, va in kf.split(X_train):
        sc = StandardScaler()
        m = GradientBoostingRegressor(
            n_estimators=120, max_depth=4, learning_rate=0.08, random_state=42
        )
        m.fit(sc.fit_transform(X_train[tr]), y_temp_train[tr])
        preds = m.predict(sc.transform(X_train[va]))
        cv_r2_scores.append(r2_score(y_temp_train[va], preds))
        cv_mae_scores.append(mean_absolute_error(y_temp_train[va], preds))

    thermal_model = GradientBoostingRegressor(
        n_estimators=120, max_depth=4, learning_rate=0.08, random_state=42
    )
    thermal_model.fit(X_train_ts, y_temp_train)
    temp_preds_test = thermal_model.predict(X_test_ts)

    dummy_reg = DummyRegressor(strategy="mean").fit(X_train_ts, y_temp_train)
    dummy_rmse = math.sqrt(mean_squared_error(y_temp_test, dummy_reg.predict(X_test_ts)))
    model_rmse = math.sqrt(mean_squared_error(y_temp_test, temp_preds_test))
    rmse_reduction = (dummy_rmse - model_rmse) / dummy_rmse
    temp_mae = float(mean_absolute_error(y_temp_test, temp_preds_test))
    temp_r2 = float(r2_score(y_temp_test, temp_preds_test))

    perm_temp = permutation_importance(
        thermal_model, X_test_ts, y_temp_test, n_repeats=8, random_state=42
    )

    # ---------------- MODEL 2: CALIBRATED SLA DELAY CLASSIFIER ----------------
    skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    cv_auc_scores = []
    oof_raw_probs = np.zeros(len(X_train))
    for tr, va in skf.split(X_train, y_delay_train):
        rf = RandomForestClassifier(
            n_estimators=36, max_depth=6, min_samples_leaf=4, random_state=42
        )
        rf.fit(X_train[tr], y_delay_train[tr])
        p = rf.predict_proba(X_train[va])[:, 1]
        oof_raw_probs[va] = p
        cv_auc_scores.append(roc_auc_score(y_delay_train[va], p))

    # Fit Platt sigmoid calibrator strictly on OOF predictions
    platt = LogisticRegression()
    platt.fit(oof_raw_probs.reshape(-1, 1), y_delay_train)

    delay_rf = RandomForestClassifier(
        n_estimators=36, max_depth=6, min_samples_leaf=4, random_state=42
    )
    delay_rf.fit(X_train, y_delay_train)
    raw_test_prob = delay_rf.predict_proba(X_test)[:, 1]
    cal_test_prob = platt.predict_proba(raw_test_prob.reshape(-1, 1))[:, 1]
    delay_preds = (cal_test_prob >= 0.5).astype(int)

    dummy_clf = DummyClassifier(strategy="stratified", random_state=42).fit(X_train, y_delay_train)
    dummy_auc = float(roc_auc_score(y_delay_test, dummy_clf.predict_proba(X_test)[:, 1]))
    delay_auc = float(roc_auc_score(y_delay_test, cal_test_prob))
    delay_f1 = float(f1_score(y_delay_test, delay_preds))
    delay_brier = float(brier_score_loss(y_delay_test, cal_test_prob))
    delay_cm = confusion_matrix(y_delay_test, delay_preds).tolist()

    ece_score, cal_curve = compute_ece(y_delay_test, cal_test_prob, n_bins=10)

    # ---------------- MODEL 3: CUSTODY ANOMALY DETECTOR ----------------
    # Fit IsolationForest on telemetry + thermal deviation features (cols 1,2,6,7)
    anom_cols = [1, 2, 6, 7]
    anom_scaler = RobustScaler()
    X_anom_train = anom_scaler.fit_transform(X_train[:, anom_cols])
    X_anom_test = anom_scaler.transform(X_test[:, anom_cols])

    iso = IsolationForest(
        n_estimators=36, max_samples=256, contamination=0.05, random_state=42
    )
    iso.fit(X_anom_train)
    raw_scores_test = -iso.decision_function(X_anom_test)  # higher => more anomalous
    iso_pred_flags = (iso.predict(X_anom_test) == -1).astype(int)
    anom_auc = float(roc_auc_score(y_anom_test, raw_scores_test))
    anom_prec = float(precision_score(y_anom_test, iso_pred_flags, zero_division=0))
    anom_rec = float(recall_score(y_anom_test, iso_pred_flags, zero_division=0))
    clean_mask = y_anom_test == 0
    anom_fpr = float((iso_pred_flags[clean_mask] == 1).mean())

    # ---------------- GATE 2: BASELINE & CV THRESHOLDS ----------------
    gate2_pass = (
        float(np.mean(cv_r2_scores)) >= 0.94
        and temp_mae <= 0.55
        and rmse_reduction >= 0.75
        and float(np.mean(cv_auc_scores)) >= 0.90
        and delay_f1 >= 0.78
        and delay_brier <= 0.11
        and anom_auc >= 0.93
        and anom_fpr <= 0.03
    )

    # ---------------- GATE 3: CALIBRATION ECE ----------------
    gate3_pass = ece_score <= 0.05

    # ---------------- GATE 4: MONOTONICITY & PERTURBATION INVARIANCE ----------------
    sample_X = X_test[:120].copy()
    x_short = sample_X.copy()
    x_long = sample_X.copy()
    x_short[:, 1] = 1.2
    x_long[:, 1] = 6.8
    drift_short = np.abs(thermal_model.predict(scaler_temp.transform(x_short)) - x_short[:, 0])
    drift_long = np.abs(thermal_model.predict(scaler_temp.transform(x_long)) - x_long[:, 0])
    dist_mono_rate = float((drift_long >= drift_short).mean())

    x_std = sample_X.copy()
    x_upg = sample_X.copy()
    x_std[:, 4] = 0.0
    x_upg[:, 4] = 1.0
    drift_std = np.abs(thermal_model.predict(scaler_temp.transform(x_std)) - x_std[:, 0])
    drift_upg = np.abs(thermal_model.predict(scaler_temp.transform(x_upg)) - x_upg[:, 0])
    vault_mono_rate = float((drift_upg <= drift_std + 0.08).mean())

    rng_p = np.random.default_rng(99)
    x_pert = sample_X.copy()
    x_pert[:, 1] *= rng_p.uniform(0.98, 1.02, len(sample_X))
    x_pert[:, 2] *= rng_p.uniform(0.98, 1.02, len(sample_X))
    p_orig = thermal_model.predict(scaler_temp.transform(sample_X))
    p_pert = thermal_model.predict(scaler_temp.transform(x_pert))
    lipschitz_p95 = float(np.percentile(np.abs(p_orig - p_pert), 95))

    gate4_pass = dist_mono_rate >= 0.95 and vault_mono_rate >= 0.95 and lipschitz_p95 <= 0.45

    # ---------------- GATE 5: PSI FEATURE DRIFT ----------------
    psi_features = {}
    psi_baselines = {}
    for col_idx in [0, 1, 2, 3, 5, 6]:
        fname = FEATURE_NAMES[col_idx]
        psi_val, edges, ref_dist = compute_psi(X_train[:, col_idx], X_test[:, col_idx])
        psi_features[fname] = psi_val
        psi_baselines[fname] = {"edges": edges, "refDist": ref_dist}
    max_psi = max(psi_features.values())
    gate5_pass = max_psi < 0.10

    # ---------------- GATE 6: DISTRICT & THERMAL FAIRNESS PARITY ----------------
    test_districts = data["district_idx"][idx_test]
    test_hot = data["is_hot"][idx_test]
    district_mae = {}
    for d_idx, d_name in enumerate(DISTRICTS):
        mask = test_districts == d_idx
        district_mae[d_name] = round(
            float(mean_absolute_error(y_temp_test[mask], temp_preds_test[mask])), 4
        )
    hot_mae = round(float(mean_absolute_error(y_temp_test[test_hot], temp_preds_test[test_hot])), 4)
    cold_mae = round(float(mean_absolute_error(y_temp_test[~test_hot], temp_preds_test[~test_hot])), 4)
    parity_gap = round(max(district_mae.values()) - min(district_mae.values()), 4)
    gate6_pass = parity_gap <= 0.35 and abs(hot_mae - cold_mae) <= 0.35

    all_passed = all([gate1_pass, gate2_pass, gate3_pass, gate4_pass, gate5_pass, gate6_pass])
    if not all_passed:
        print("=== GATE AUDIT FAILURE REPORT ===")
        print("G1 leakage:", gate1_pass, nan_count, inf_count, overlap_count)
        print("G2 cv/base:", gate2_pass, "cv_r2=", np.mean(cv_r2_scores), "temp_mae=", temp_mae, "rmse_red=", rmse_reduction, "cv_auc=", np.mean(cv_auc_scores), "delay_f1=", delay_f1, "brier=", delay_brier, "anom_auc=", anom_auc, "anom_fpr=", anom_fpr)
        print("G3 calib:", gate3_pass, "ece=", ece_score)
        print("G4 behav:", gate4_pass, "dist_mono=", dist_mono_rate, "vault_mono=", vault_mono_rate, "lipschitz=", lipschitz_p95)
        print("G5 psi:", gate5_pass, "max_psi=", max_psi, psi_features)
        print("G6 parity:", gate6_pass, "parity_gap=", parity_gap, "hot_mae=", hot_mae, "cold_mae=", cold_mae, district_mae)
        raise RuntimeError("One or more rigorous ML gates FAILED — blocking model promotion!")

    # Export exact scikit-learn models into JSON for zero-overhead TypeScript runtime inference
    perm_imp = [
        {"feature": FEATURE_NAMES[i], "importance": round(float(perm_temp.importances_mean[i]), 5)}
        for i in range(len(FEATURE_NAMES))
    ]
    perm_imp.sort(key=lambda r: r["importance"], reverse=True)

    artifact_payload: dict[str, Any] = {
        "modelVersion": "corso-ml-v2.1.0",
        "trainedAt": datetime.now(timezone.utc).isoformat(),
        "promotionStatus": "PROMOTED_TO_PRODUCTION",
        "datasetSamples": int(len(X)),
        "trainSamples": int(len(X_train)),
        "holdoutSamples": int(len(X_test)),
        "districts": DISTRICTS,
        "featureNames": FEATURE_NAMES,
        "gates": [
            {
                "id": "GATE_1_DATA_LEAKAGE",
                "name": "Data Integrity & Zero-Leakage Contract",
                "passed": gate1_pass,
                "threshold": "0 NaN/Inf, 0 train/holdout overlap",
                "observed": f"{nan_count} NaNs, {inf_count} Infs, {overlap_count} overlap",
            },
            {
                "id": "GATE_2_CV_BASELINE",
                "name": "5-Fold CV Performance & Dummy Baseline Beat",
                "passed": gate2_pass,
                "threshold": "Thermal R2 >= 0.94, MAE <= 0.55C | Delay AUC >= 0.90 | Anomaly AUC >= 0.93",
                "observed": (
                    f"Thermal R2={round(float(np.mean(cv_r2_scores)), 4)}, MAE={round(temp_mae, 3)}C "
                    f"(-{round(rmse_reduction * 100, 1)}% RMSE vs Dummy) | "
                    f"Delay AUC={round(delay_auc, 4)}, F1={round(delay_f1, 4)} | "
                    f"Anomaly AUC={round(anom_auc, 4)}, FPR={round(anom_fpr, 4)}"
                ),
            },
            {
                "id": "GATE_3_CALIBRATION",
                "name": "Platt Probability Calibration & ECE Bound",
                "passed": gate3_pass,
                "threshold": "ECE <= 0.050 and Brier <= 0.110",
                "observed": f"ECE={ece_score}, Brier={round(delay_brier, 4)}",
            },
            {
                "id": "GATE_4_BEHAVIORAL",
                "name": "Directional Monotonicity & Lipschitz Stability",
                "passed": gate4_pass,
                "threshold": "Distance & Vault Monotonicity >= 95%, P95 Perturbation <= 0.45C",
                "observed": (
                    f"DistMono={round(dist_mono_rate * 100, 1)}%, "
                    f"VaultMono={round(vault_mono_rate * 100, 1)}%, "
                    f"P95Jitter={round(lipschitz_p95, 3)}C"
                ),
            },
            {
                "id": "GATE_5_DRIFT_PSI",
                "name": "Population Stability Index (PSI) Feature Drift",
                "passed": gate5_pass,
                "threshold": "Max Feature PSI < 0.100",
                "observed": f"MaxPSI={round(max_psi, 5)} across 6 continuous signals",
            },
            {
                "id": "GATE_6_FAIRNESS_PARITY",
                "name": "District & Thermal-Tier Fairness Parity",
                "passed": gate6_pass,
                "threshold": "District MAE Spread <= 0.35C & Hot/Cold Gap <= 0.35C",
                "observed": f"Spread={parity_gap}C (Hot={hot_mae}C, Cryo={cold_mae}C)",
            },
        ],
        "metrics": {
            "thermal": {
                "cvR2Mean": round(float(np.mean(cv_r2_scores)), 5),
                "holdoutR2": round(temp_r2, 5),
                "holdoutMaeC": round(temp_mae, 4),
                "holdoutRmseC": round(model_rmse, 4),
                "dummyRmseC": round(dummy_rmse, 4),
                "rmseReductionPct": round(rmse_reduction * 100, 2),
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
        "models": {
            "thermalRegressor": {
                "scalerMean": [round(float(x), 6) for x in scaler_temp.mean_],
                "scalerScale": [round(float(x), 6) for x in scaler_temp.scale_],
                "initPrediction": round(float(thermal_model.init_.constant_[0][0]), 6),
                "learningRate": float(thermal_model.learning_rate),
                "trees": [export_tree(est[0].tree_) for est in thermal_model.estimators_],
            },
            "delayClassifier": {
                "plattCoef": round(float(platt.coef_[0][0]), 6),
                "plattIntercept": round(float(platt.intercept_[0]), 6),
                "trees": [export_rf_tree(est.tree_) for est in delay_rf.estimators_],
            },
            "anomalyDetector": {
                "featureIndices": anom_cols,
                "robustCenter": [round(float(x), 6) for x in anom_scaler.center_],
                "robustScale": [round(float(x), 6) for x in anom_scaler.scale_],
                "maxSamples": 256,
                "offset": round(float(iso.offset_), 6),
                "trees": [export_iso_tree(est.tree_, 256) for est in iso.estimators_],
            },
        },
    }

    canonical_bytes = json.dumps(artifact_payload["models"], sort_keys=True).encode("utf-8")
    artifact_payload["artifactSha256"] = hashlib.sha256(canonical_bytes).hexdigest()

    REGISTRY_PATH.parent.mkdir(parents=True, exist_ok=True)
    REGISTRY_PATH.write_text(json.dumps(artifact_payload, indent=2), encoding="utf-8")

    print(f"[OK] All 6 ML gates PASSED! Artifact exported to {REGISTRY_PATH}")
    print(f"     SHA256: {artifact_payload['artifactSha256']}")
    for g in artifact_payload["gates"]:
        print(f"     - {g['id']}: PASS ({g['observed']})")


if __name__ == "__main__":
    main()
