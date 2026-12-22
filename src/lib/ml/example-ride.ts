import type { MlTelemetryInput } from "./engine";

export type Ride = Omit<MlTelemetryInput, "weekend"> & { carried: number; hourOfDay: number; promisedMin: number };

export const FIRST_RIDE: Ride = {
  targetTempC: 70.5,
  distanceKm: 1.8,
  courierSpeedKmh: 24.5,
  ambientTempC: 8,
  thermalVaultUpgrade: true,
  prepWaitMin: 7,
  maxTiltDeg: 1.4,
  gForcePeak: 1.05,
  district: "SoHo",
  carried: 1,
  hourOfDay: 19,
  promisedMin: 30,
};
