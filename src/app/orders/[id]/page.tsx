"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Star } from "lucide-react";
import { CityMap } from "@/components/city/CityMap";
import type { CityCamera } from "@/components/city/CityScene";
import { SignInPrompt } from "@/components/layout/SignInPrompt";
import { TemperatureLog } from "@/components/orders/TemperatureLog";
import { PhotoLens } from "@/components/photo/PhotoLens";
import { useCorso } from "@/components/providers/CorsoProvider";
import { PIPELINE, STATUS_LABEL, isActive, progressAtRide, rideShare } from "@/lib/order-status";
import { dishPhoto, money } from "@/lib/photos";
import { thermalCss } from "@/lib/thermal";
import type { OrderRecord, OrderStatus } from "@/lib/types";

type Stage = "map" | "food";
const IN_KITCHEN: OrderStatus[] = ["PLACED", "CONFIRMED", "PREPARING", "QUALITY_SEALED"];
const defaultStage = (status: OrderStatus): Stage => (IN_KITCHEN.includes(status) ? "food" : "map");
const DROP_LABEL = { porch: "on the porch", lobby: "in the lobby", hand_off: "into your hands", smart_locker: "in the locker" } as const;
const CAMERAS: Array<[CityCamera, string]> = [
  ["overview", "Whole route"],
  ["follow", "Ride along"],
  ["door", "Your door"],
];

export default function OrderTrackerPage() {
  const params = useParams<{ id: string }>();
  const orderId = params?.id || "";
  const { user, authLoading, openConcierge } = useCorso();

  const [order, setOrder] = useState<OrderRecord | null>(null);
  const [loadedOrderKey, setLoadedOrderKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pickedStage, setPickedStage] = useState<Stage | null>(null);
  const [camera, setCamera] = useState<CityCamera>("overview");
  const [simulating, setSimulating] = useState(false);
  const [autoPlay, setAutoPlay] = useState(false);
  const [otpInput, setOtpInput] = useState("");
  const [chainReport, setChainReport] = useState<{
    chainValid: boolean;
    nodeCount: number;
    verifiedAt: string;
  } | null>(null);
  const [rating, setRating] = useState(5);
  const [reviewText, setReviewText] = useState("");
  const [actionBanner, setActionBanner] = useState<string | null>(null);
  const [scrubIdx, setScrubIdx] = useState<number | null>(null);
  const [mlSummary, setMlSummary] = useState<{
    predictedArrivalTempC: number;
    predictedThermalDriftC: number;
    delayRiskProbability: number;
    anomalyScore: number;
    overallGateDecision: "PASS" | "WARN" | "BLOCK";
  } | null>(null);

  const currentKey = user && orderId ? `${user.id}:${orderId}` : null;
  const loading = Boolean(currentKey) && loadedOrderKey !== currentKey;

  useEffect(() => {
    if (!orderId || !user) return;
    let active = true;
    const key = `${user.id}:${orderId}`;
    fetch(`/api/orders/${orderId}`, { cache: "no-store" })
      .then(async (res) => ({ ok: res.ok, data: await res.json() }))
      .then(({ ok, data }) => {
        if (!active) return;
        if (!ok) {
          setError(data.error || "Unable to load order");
          setOrder(null);
        } else {
          setOrder(data.order);
          setError(null);
        }
      })
      .finally(() => {
        if (active) setLoadedOrderKey(key);
      });
    return () => {
      active = false;
    };
  }, [orderId, user]);

  // Live ML Gate Inference Badge synced to latest order telemetry
  useEffect(() => {
    if (!order) return;
    let active = true;
    const latest = order.telemetryPoints[order.telemetryPoints.length - 1];
    const distName =
      (["Flatiron", "SoHo", "Tribeca", "Chelsea", "Greenwich"].find((d) =>
        order.restaurantDistrict.includes(d)
      ) as "Flatiron" | "SoHo" | "Tribeca" | "Chelsea" | "Greenwich") || "SoHo";
    fetch("/api/ml/gates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetTempC: order.targetTempC,
        distanceKm: 2.6,
        courierSpeedKmh: latest?.speedKmh || 24,
        ambientTempC: 18,
        thermalVaultUpgrade: order.thermalVaultFeeCents >= 199,
        prepWaitMin: 6,
        maxTiltDeg: latest?.tiltDeg || 1.1,
        gForcePeak: latest?.gForce || 1.04,
        district: distName,
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && json?.inference) {
          setMlSummary(json.inference);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [order]);

  // Real-time SSE telemetry subscription
  useEffect(() => {
    if (!user || !orderId) return;
    const es = new EventSource(`/api/orders/${orderId}/stream`);
    es.addEventListener("order", (ev) => {
      try {
        const updated = JSON.parse((ev as MessageEvent).data) as OrderRecord;
        setOrder(updated);
      } catch {
        // ignore parse errors
      }
    });
    return () => es.close();
  }, [user, orderId]);

  const handleAdvanceStep = useCallback(async () => {
    if (!order || simulating) return;
    setSimulating(true);
    setActionBanner(null);
    try {
      const bodyPayload: Record<string, string> = {};
      if (order.status === "ARRIVING") {
        bodyPayload.otpInput = otpInput || order.deliveryOtp || "";
      }
      const res = await fetch(`/api/orders/${order.id}/simulate-step`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload),
      });
      const data = await res.json();
      if (!res.ok) {
        setActionBanner(data.error || "That step did not go through");
        setAutoPlay(false);
      } else {
        setOrder(data.order);
        if (data.order.status === "DELIVERED") {
          setAutoPlay(false);
        }
      }
    } finally {
      setSimulating(false);
    }
  }, [order, simulating, otpInput]);

  useEffect(() => {
    if (!autoPlay || !order || order.status === "DELIVERED" || order.status === "CANCELLED") {
      return;
    }
    const timer = setTimeout(() => {
      handleAdvanceStep();
    }, 2600);
    return () => clearTimeout(timer);
  }, [autoPlay, order, handleAdvanceStep]);

  const handleVerifyChain = async () => {
    if (!order) return;
    const res = await fetch(`/api/orders/${order.id}/verify-chain`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      setChainReport({
        chainValid: data.chainValid,
        nodeCount: data.nodeCount,
        verifiedAt: data.verifiedAt,
      });
    }
  };

  const handleCancelOrder = async () => {
    if (!order) return;
    const res = await fetch(`/api/orders/${order.id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      setActionBanner(data.error || "This order can no longer be cancelled");
    } else {
      setOrder(data.order);
      setActionBanner("Order cancelled. The refund is on its way.");
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    const res = await fetch(`/api/orders/${order.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rating, reviewComment: reviewText }),
    });
    const data = await res.json();
    if (res.ok) {
      setOrder(data.order);
      setActionBanner("Thank you. Your review is saved.");
    }
  };

  const handleDownloadCertificate = () => {
    if (!order) return;
    const cert = {
      certificateType: "CORSO_3D_CUSTODY_AND_POD_CERTIFICATE",
      orderId: order.id,
      restaurant: order.restaurantName,
      status: order.status,
      sealCode: order.sealCode,
      sealIntact: order.sealIntact,
      targetTempC: order.targetTempC,
      finalTempC: order.currentTempC,
      chainVerified: order.chainVerified,
      podSummary: order.podSummary,
      evidenceEvents: order.evidenceEvents,
      telemetryPoints: order.telemetryPoints,
    };
    const blob = new Blob([JSON.stringify(cert, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${order.id}-custody-certificate.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // The rider's temperature at any point of the ride, read from what the box actually sent.
  const points = useMemo(() => order?.telemetryPoints ?? [], [order]);
  const fallbackC = order?.currentTempC ?? 60;
  const tempAt = useCallback(
    (t: number) => {
      const at = progressAtRide(t);
      let prev = points[0];
      for (const p of points) {
        if (p.progressPct >= at) {
          const span = p.progressPct - (prev?.progressPct ?? 0);
          if (!prev || span <= 0) return p.tempC;
          return prev.tempC + ((p.tempC - prev.tempC) * (at - prev.progressPct)) / span;
        }
        prev = p;
      }
      return prev?.tempC ?? fallbackC;
    },
    [points, fallbackC]
  );

  if (!user) {
    return (
      <div className="wrap py-20 lg:py-28">
        {authLoading ? (
          <h1 className="title-lg">Order {orderId}</h1>
        ) : (
          <SignInPrompt title="Sign in to follow this order">
            <p>
              Only the person who placed {orderId} can see its route, its temperature and the code for the rider. The
              demo account comes with its own orders.
            </p>
          </SignInPrompt>
        )}
      </div>
    );
  }
  if (loading) {
    return (
      <div className="wrap min-h-[70vh] py-20" role="status">
        <p className="title-md">Opening {orderId}</p>
      </div>
    );
  }
  if (error || !order) {
    return (
      <div className="wrap space-y-6 py-20">
        <h1 className="title-lg">{error || "We could not find that order"}</h1>
        <Link href="/orders" className="btn btn-ink">
          See your orders
        </Link>
      </div>
    );
  }

  const active = isActive(order.status);
  const stage = pickedStage ?? defaultStage(order.status);
  const scrubbed = scrubIdx !== null ? points[scrubIdx] : undefined;
  const shownC = scrubbed?.tempC ?? order.currentTempC;
  const shownProgress = scrubbed?.progressPct ?? order.progressPct;
  const stageIdx = PIPELINE.indexOf(order.status);
  const lead = order.items[0];
  const photo = dishPhoto(lead?.menuItemId ?? "");
  const canDrive = (order.isSandbox || user.role === "admin") && active;

  return (
    <>
      <section className="on-dark relative h-[74svh] min-h-[480px] bg-night text-white" aria-label="Live order view">
        {stage === "map" ? (
          <CityMap
            className="h-full"
            courierTag={false}
            camera={camera}
            onCameraReleased={() => setCamera("orbit")}
            progress={rideShare(shownProgress)}
            tempAt={tempAt}
            from={[order.kitchenLat, order.kitchenLng]}
            to={[order.deliveryLat, order.deliveryLng]}
            label="Your delivery on a 3D map"
            description={`${order.restaurantName} to ${order.deliveryAddress}. ${STATUS_LABEL[order.status]}, ${order.currentTempC} degrees.`}
            pins={[
              { id: "kitchen", lat: order.kitchenLat, lng: order.kitchenLng, label: order.restaurantName, photo: photo.src },
              { id: "door", lat: order.deliveryLat, lng: order.deliveryLng, label: "Your door", tone: "door" },
            ]}
          />
        ) : (
          <PhotoLens
            className="h-full"
            photoUrl={photo.src}
            photoUrlLarge={photo.large}
            mapUrl={photo.map}
            label={`Heat view of ${lead?.name ?? "your order"}`}
            serveC={shownC}
            drift
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.src} srcSet={photo.srcSet} sizes="100vw" alt={lead?.name ?? ""} width={1400} height={900} />
          </PhotoLens>
        )}

        <div className="tracker-hud">
          <span className="journey-swatch" style={{ background: thermalCss(shownC) }} aria-hidden="true" />
          <div>
            <p className="reading journey-temp">{shownC.toFixed(1)}°</p>
            <p className="mt-2 text-lg font-semibold tabular-nums">
              {STATUS_LABEL[order.status]}
              {active && `, about ${order.estimatedMinutesLeft} min to go`}
            </p>
          </div>
        </div>

        <div className="absolute right-4 top-4 z-10 flex flex-col items-end gap-2">
          <div className="flex overflow-hidden rounded-lg bg-paper text-ink" role="group" aria-label="View">
            {(
              [
                ["map", "Map"],
                ["food", "Food"],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={stage === id} onClick={() => setPickedStage(id)} className="min-h-11 cursor-pointer px-4 font-semibold aria-pressed:bg-ink aria-pressed:text-white">
                {label}
              </button>
            ))}
          </div>
          {stage === "map" && (
            <div className="flex overflow-hidden rounded-lg bg-paper text-ink" role="group" aria-label="Camera">
              {CAMERAS.map(([id, label]) => (
                <button key={id} type="button" aria-pressed={camera === id} onClick={() => setCamera(id)} className="min-h-11 cursor-pointer px-3 text-sm font-semibold aria-pressed:bg-ink aria-pressed:text-white">
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {order.status !== "CANCELLED" && (
        <ol className="wrap grid grid-cols-4 gap-x-2 gap-y-4 border-b border-line py-5 sm:grid-cols-8" aria-label="Progress">
          {PIPELINE.map((st, i) => (
            <li key={st} aria-current={i === stageIdx ? "step" : undefined} className={i <= stageIdx ? "text-ink" : "text-ink-3"}>
              <span className={`mb-2 block h-1.5 ${i <= stageIdx ? "bg-ink" : "bg-ink/15"}`} />
              <span className={`text-sm ${i === stageIdx ? "font-bold" : ""}`}>{STATUS_LABEL[st]}</span>
            </li>
          ))}
        </ol>
      )}

      <div className="wrap grid gap-14 py-12 lg:grid-cols-[1.55fr_1fr] lg:gap-20 lg:py-16">
        <div className="min-w-0 space-y-14">
          <div className="space-y-4">
            <h1 className="title-lg">{lead ? lead.name : `Order ${order.id}`}</h1>
            <p className="lead">
              {order.items.length > 1 ? `And ${order.items.length - 1} more, from ` : "From "}
              {order.restaurantName}
              {order.courierName ? `, carried by ${order.courierName}` : ""}, to be left {DROP_LABEL[order.dropZoneType]} at{" "}
              {order.deliveryAddress}.
            </p>
            {actionBanner && (
              <p role="status" className="rounded-lg bg-ink/8 px-4 py-3 font-medium">
                {actionBanner}
              </p>
            )}
          </div>

          {canDrive && (
            <section aria-labelledby="drive-title" className="space-y-4 rounded-2xl bg-card p-6">
              <h2 id="drive-title" className="title-md">
                This is a demo order, so you drive
              </h2>
              <p className="text-ink-2">Move it along one step at a time, or let it run to your door.</p>
              <div className="flex flex-wrap items-end gap-3">
                {order.status === "ARRIVING" && (
                  <label className="block">
                    <span className="mb-1.5 block text-sm font-semibold">Code for the rider</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value)}
                      placeholder={order.deliveryOtp || "6 digits"}
                      className="min-h-12 w-36 rounded-lg border border-line-strong bg-card px-3 tabular-nums"
                    />
                  </label>
                )}
                <button type="button" onClick={handleAdvanceStep} disabled={simulating} className="btn btn-ink">
                  Next step
                </button>
                <button type="button" onClick={() => setAutoPlay((v) => !v)} aria-pressed={autoPlay} className="btn btn-line">
                  {autoPlay ? "Pause" : "Run to the door"}
                </button>
              </div>
            </section>
          )}

          <section aria-labelledby="log-title">
            <h2 id="log-title" className="title-md mb-5">
              Temperature in the box
            </h2>
            <TemperatureLog points={points} targetC={order.targetTempC} index={scrubIdx} onIndex={setScrubIdx} />
            {mlSummary && (
              <p data-testid="order-ml-summary" className="mt-6 border-t border-line pt-5 text-ink-2">
                Our forecast: <strong className="text-ink">{mlSummary.predictedArrivalTempC} °C</strong> at the door, with a{" "}
                <strong className="text-ink">{(mlSummary.delayRiskProbability * 100).toFixed(0)}%</strong> chance of running
                late.{" "}
                <Link href="/ml-gates" className="link font-semibold text-ink">
                  How the forecast works
                </Link>
              </p>
            )}
          </section>

          <section aria-labelledby="record-title">
            <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
              <h2 id="record-title" className="title-md">
                What happened, in order
              </h2>
              <button type="button" onClick={handleVerifyChain} className="btn btn-line min-h-11">
                Check the record
              </button>
            </div>
            <p className="mb-4 max-w-[60ch] text-ink-2">
              Each entry is signed together with the one before it. Change any line afterwards and the check fails.
            </p>
            {chainReport && (
              <p role="status" className={`mb-4 rounded-lg px-4 py-3 font-medium ${chainReport.chainValid ? "bg-ok/10 text-ok" : "bg-bad/10 text-bad"}`}>
                {chainReport.chainValid
                  ? `All ${chainReport.nodeCount} entries are intact, checked at ${new Date(chainReport.verifiedAt).toLocaleTimeString()}.`
                  : "This record has been altered. Please contact support."}
              </p>
            )}
            <ol className="border-t border-line">
              {[...order.evidenceEvents].reverse().map((ev) => (
                <li key={ev.id} className="grid gap-x-6 gap-y-1 border-b border-line py-4 sm:grid-cols-[6.5rem_1fr_auto]">
                  <span className="font-semibold">{STATUS_LABEL[ev.stage]}</span>
                  <span className="min-w-0">
                    <span className="block">{ev.detail}</span>
                    <code className="block truncate text-xs text-ink-3" title={ev.eventHash}>
                      {ev.eventHash}
                    </code>
                  </span>
                  <span className="temp self-start" style={{ ["--t" as string]: thermalCss(ev.tempC) }}>
                    {ev.tempC} °C
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="min-w-0 space-y-10">
          {active && order.deliveryOtp && (
            <section className="rounded-2xl bg-ink p-6 text-white" aria-label="Delivery code">
              <p>Your code for the rider</p>
              <p className="reading mt-3 text-5xl tracking-normal">{order.deliveryOtp}</p>
              <p className="mt-4 text-sm text-white/80">Give it only at the door, once you have the food.</p>
            </section>
          )}

          <section aria-labelledby="receipt-title">
            <h2 id="receipt-title" className="title-md mb-4">
              Receipt
            </h2>
            <ul className="border-t border-line">
              {order.items.map((it) => (
                <li key={it.id} className="flex justify-between gap-4 border-b border-line py-3">
                  <span>
                    {it.quantity > 1 && `${it.quantity} × `}
                    {it.name}
                  </span>
                  <span className="tabular-nums">{money(it.unitPriceCents * it.quantity)}</span>
                </li>
              ))}
            </ul>
            <p className="flex justify-between py-3 text-lg font-bold">
              <span>Total</span>
              <span className="tabular-nums">{money(order.totalCents)}</span>
            </p>
            <p className="text-sm text-ink-2">
              Order {order.id}. Seal {order.sealCode}, {order.sealIntact ? "unbroken" : "reported broken"}.
              {order.paymentLast4 && ` Card ending ${order.paymentLast4}.`}
            </p>
          </section>

          {order.podSummary && (
            <section aria-labelledby="pod-title" className="space-y-2">
              <h2 id="pod-title" className="title-md">
                Handed over
              </h2>
              <p className="text-ink-2">{order.podSummary.courierNote}</p>
            </section>
          )}

          {order.status === "DELIVERED" && (
            <section aria-labelledby="rate-title" className="space-y-4">
              <h2 id="rate-title" className="title-md">
                {order.rating ? "Your review" : "How was it?"}
              </h2>
              {order.rating ? (
                <div>
                  <p className="flex gap-1" aria-label={`${order.rating} out of 5`}>
                    {Array.from({ length: order.rating }, (_, i) => (
                      <Star key={i} className="h-5 w-5 fill-ink" aria-hidden="true" />
                    ))}
                  </p>
                  <p className="mt-2 text-ink-2">{order.reviewComment}</p>
                </div>
              ) : (
                <form onSubmit={handleSubmitReview} className="space-y-4">
                  <div className="flex gap-1" role="radiogroup" aria-label="Rating">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} out of 5`} onClick={() => setRating(n)} className="grid h-11 w-11 cursor-pointer place-items-center">
                        <Star className={`h-7 w-7 ${rating >= n ? "fill-ink" : ""}`} aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={reviewText}
                    onChange={(e) => setReviewText(e.target.value)}
                    aria-label="Comment"
                    placeholder="Was it still hot?"
                    className="min-h-12 w-full rounded-lg border border-line-strong bg-card px-3.5 placeholder:text-ink-3"
                  />
                  <button type="submit" className="btn btn-ink">
                    Send review
                  </button>
                </form>
              )}
            </section>
          )}

          <div className="flex flex-col items-start gap-1 border-t border-line pt-5">
            <button type="button" onClick={() => openConcierge("human")} className="link min-h-11 cursor-pointer font-semibold">
              Message support about this order
            </button>
            <button type="button" onClick={handleDownloadCertificate} className="link min-h-11 cursor-pointer font-semibold">
              Download the full record
            </button>
            {IN_KITCHEN.includes(order.status) && (
              <button type="button" onClick={handleCancelOrder} className="link min-h-11 cursor-pointer font-semibold text-bad">
                Cancel order
              </button>
            )}
          </div>
        </aside>
      </div>
    </>
  );
}
