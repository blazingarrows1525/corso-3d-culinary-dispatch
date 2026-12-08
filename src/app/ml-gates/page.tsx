import type { Metadata } from "next";
import { MlGatesClient } from "@/components/ml/MlGatesClient";
import { runMlInference } from "@/lib/ml/engine";
import { getMlGatesSnapshot } from "@/lib/ml/snapshot";
import { buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = buildMetadata({
  title: "ML Quality Gates & Conformal Telemetry Observatory",
  description:
    "Live GroupKFold, 90% Split Conformalized Quantile Regression, monotonic HistGradientBoosting, Platt calibration, and kinematic IsolationForest dispatch gates.",
  path: "/ml-gates",
});

export default async function MlGatesPage() {
  const snapshot = await getMlGatesSnapshot();
  const initialStress = runMlInference({
    targetTempC: 64,
    distanceKm: 2.8,
    courierSpeedKmh: 26,
    ambientTempC: 16,
    thermalVaultUpgrade: true,
    prepWaitMin: 6,
    maxTiltDeg: 1.4,
    gForcePeak: 1.05,
    tiltJerkDegS: 0.45,
    sustainedTiltSec: 0.5,
    district: "SoHo",
  });

  return <MlGatesClient initialData={snapshot} initialStress={initialStress} />;
}
