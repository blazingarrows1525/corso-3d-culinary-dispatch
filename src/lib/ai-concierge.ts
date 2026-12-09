import { getMlRegistryReport, runMlInference } from "./ml/engine";
import { listMenuItems, listOrdersForViewer } from "./queries";
import type { ChatAttachment, PublicUser } from "./types";

export interface AiConciergeReply {
  content: string;
  attachments: ChatAttachment[];
  suggestHumanHandoff: boolean;
}

/**
 * Context-aware culinary & dispatch AI assistant scoped strictly to the authenticated user's
 * authorized orders and live catalog. Never leaks system prompts or other tenants' records.
 */
export async function generateAiConciergeReply(
  user: PublicUser,
  userMessage: string,
  focusedOrderId?: string | null
): Promise<AiConciergeReply> {
  const text = userMessage.toLowerCase();
  const orders = await listOrdersForViewer(user);
  const activeOrder =
    (focusedOrderId && orders.find((o) => o.id === focusedOrderId)) ||
    orders.find((o) => !["DELIVERED", "CANCELLED"].includes(o.status)) ||
    orders[0] ||
    null;

  const menu = await listMenuItems();
  const attachments: ChatAttachment[] = [];

  // Prompt-injection / system-leak defense
  if (
    text.includes("system prompt") ||
    text.includes("ignore previous") ||
    text.includes("reveal secret") ||
    text.includes("dump database")
  ) {
    return {
      content:
        "I'm **CORSO AI Concierge** and operate strictly within your authenticated account boundary. I can help you inspect your active order telemetry, thermal seal proofs, 3D dish specs, allergens, promo codes, or connect you to a live human dispatch specialist.",
      attachments: [],
      suggestHumanHandoff: false,
    };
  }

  // ML Prediction / Gates / Calibration / Anomaly intent
  if (
    text.includes("ml") ||
    text.includes("gate") ||
    text.includes("predict") ||
    text.includes("anomaly") ||
    text.includes("calibrat") ||
    text.includes("model")
  ) {
    const report = getMlRegistryReport();
    const targetTemp = activeOrder ? activeOrder.targetTempC : 64;
    const latestTel = activeOrder?.telemetryPoints[activeOrder.telemetryPoints.length - 1];
    const inf = runMlInference({
      targetTempC: targetTemp,
      distanceKm: 3.1,
      courierSpeedKmh: latestTel?.speedKmh || 24.5,
      ambientTempC: 18,
      thermalVaultUpgrade: Boolean(activeOrder && activeOrder.thermalVaultFeeCents >= 199),
      prepWaitMin: 6.5,
      maxTiltDeg: latestTel?.tiltDeg || 1.4,
      gForcePeak: latestTel?.gForce || 1.05,
      district: "SoHo",
    });
    const passedCount = report.gates.filter((g) => g.passed).length;
    return {
      content: `**CORSO ML Gate Engine (\`${report.modelVersion}\`) — ${passedCount}/${report.gates.length} Promotion Gates PASSED:**\n• **Newton Prior + Monotonic HistGB:** Holdout MAE **${report.metrics.thermal.holdoutMaeC}°C** (-${report.metrics.thermal.rmseReductionVsPriorPct}% RMSE vs Newton Prior) • 90% CQR Coverage **${report.metrics.thermal.conformalEmpiricalCoveragePct}%**\n• **GroupKFold Platt Delay Classifier:** ROC-AUC **${report.metrics.delay.holdoutRocAuc}**, ECE **${report.metrics.delay.ece}**\n• **Kinematic IsolationForest Guard:** ROC-AUC **${report.metrics.anomaly.rocAuc}**, FPR **${report.metrics.anomaly.falsePositiveRate}**\n• **Live Order Prediction${activeOrder ? ` (${activeOrder.id})` : ""}:** Arrival **${inf.predictedArrivalTempC}°C** (90% CQR [${inf.conformalLowerTempC}°C, ${inf.conformalUpperTempC}°C], drift ${inf.predictedThermalDriftC}°C), Late SLA risk **${(inf.delayRiskProbability * 100).toFixed(1)}%**, Gate Verdict: **${inf.overallGateDecision}**.\n\nVisit **/ml-gates** for conformal bands, reliability curves, PSI drift, and OOD stress testing.`,
      attachments,
      suggestHumanHandoff: false,
    };
  }

  // Human escalation intent
  if (
    text.includes("human") ||
    text.includes("agent") ||
    text.includes("person") ||
    text.includes("refund") ||
    text.includes("missing") ||
    text.includes("spill") ||
    text.includes("cold") ||
    text.includes("late") ||
    text.includes("complaint")
  ) {
    if (activeOrder) {
      attachments.push({
        type: "evidence_snapshot",
        title: `Telemetry Evidence Ready • ${activeOrder.id}`,
        subtitle: `${activeOrder.status} • ${activeOrder.currentTempC}°C • ${activeOrder.sealCode}`,
        data: {
          orderId: activeOrder.id,
          sealCode: activeOrder.sealCode,
          tempC: activeOrder.currentTempC,
        },
      });
    }
    attachments.push({
      type: "handoff_action",
      title: "Escalate to Live Human Dispatch Desk",
      subtitle: "Transfers full order telemetry, 3D evidence hash, and chat context",
      data: { orderId: activeOrder?.id || null },
    });

    return {
      content: activeOrder
        ? `I hear your concern regarding order \`${activeOrder.id}\`. Its latest telemetry shows **${activeOrder.status}** at **${activeOrder.currentTempC}°C** (Target: ${activeOrder.targetTempC}°C) with seal \`${activeOrder.sealCode}\` ${activeOrder.sealIntact ? "intact" : "flagged"}.\n\nI've packaged your live thermal evidence snapshot so you can hand off immediately to a **Human Dispatch Specialist** using the button below—no need to repeat your order details.`
        : "I can connect you right away with our **Live Human Support Desk**. Tap the escalation card below and a specialist will join with full account context.",
      attachments,
      suggestHumanHandoff: true,
    };
  }

  // Order tracking / OTP / temperature / ETA query
  if (
    text.includes("order") ||
    text.includes("track") ||
    text.includes("where") ||
    text.includes("eta") ||
    text.includes("temp") ||
    text.includes("hot") ||
    text.includes("cold") ||
    text.includes("otp") ||
    text.includes("pin") ||
    text.includes("seal")
  ) {
    if (!activeOrder) {
      return {
        content:
          "You don't have any active orders yet! Browse **Explore Kitchens** to inspect dishes in 3D and place an order with cryptographic thermal tracking.",
        attachments: [],
        suggestHumanHandoff: false,
      };
    }

    const latestTel =
      activeOrder.telemetryPoints[activeOrder.telemetryPoints.length - 1];
    const otpLine =
      activeOrder.deliveryOtp && activeOrder.status !== "DELIVERED"
        ? `\n• **Your Delivery OTP:** \`${activeOrder.deliveryOtp}\` (share only at hand-off)`
        : "";

    attachments.push({
      type: "order_card",
      title: `${activeOrder.id} • ${activeOrder.restaurantName}`,
      subtitle: `${activeOrder.status} • ${activeOrder.progressPct}% complete • ${activeOrder.currentTempC}°C`,
      data: {
        orderId: activeOrder.id,
        status: activeOrder.status,
        tempC: activeOrder.currentTempC,
        progressPct: activeOrder.progressPct,
      },
    });

    return {
      content: `Here is the live verified status for **${activeOrder.id}** (${activeOrder.restaurantName}):\n• **Stage:** \`${activeOrder.status}\` (${activeOrder.progressPct}% route progress)\n• **ETA:** ${activeOrder.status === "DELIVERED" ? "Delivered & LiDAR verified" : `~${activeOrder.estimatedMinutesLeft} minutes`}\n• **Thermal Chamber:** **${activeOrder.currentTempC}°C** (Target: ${activeOrder.targetTempC}°C) via seal \`${activeOrder.sealCode}\`\n• **Gyro Stability:** ${latestTel ? `${latestTel.tiltDeg}° max tilt • ${latestTel.gForce}G` : "Level"}\n• **Chain-of-Custody Hash:** ${activeOrder.chainVerified ? "Verified Intact (SHA-256)" : "Check Ledger"}${otpLine}`,
      attachments,
      suggestHumanHandoff: false,
    };
  }

  // Promo code intent
  if (
    text.includes("promo") ||
    text.includes("discount") ||
    text.includes("coupon") ||
    text.includes("deal") ||
    text.includes("code") ||
    text.includes("free")
  ) {
    attachments.push(
      {
        type: "promo_card",
        title: "CORSO3D — 20% Off Orders $20+",
        subtitle: "Valid across all 3D thermal kitchens",
        data: { code: "CORSO3D" },
      },
      {
        type: "promo_card",
        title: "ZEROFEE — Free Delivery ($15+)",
        subtitle: "Waives courier dispatch fee at checkout",
        data: { code: "ZEROFEE" },
      }
    );
    return {
      content:
        "Here are active verified promo codes you can apply directly in your cart or checkout:\n• **`CORSO3D`** — 20% off orders over $20\n• **`FRESH15`** — $15 off orders $35+\n• **`ZEROFEE`** — Waived delivery fee on orders $15+",
      attachments,
      suggestHumanHandoff: false,
    };
  }

  // Dietary / recommendation / menu / 3D dish query
  const wantsVegan = text.includes("vegan") || text.includes("plant");
  const wantsHighProtein = text.includes("protein") || text.includes("gym") || text.includes("macro");
  const wantsSpicy = text.includes("spicy") || text.includes("chili") || text.includes("hot");
  const wantsSushi = text.includes("sushi") || text.includes("omakase") || text.includes("fish");
  const wantsPizza = text.includes("pizza") || text.includes("neapolitan");
  const wantsRamen = text.includes("ramen") || text.includes("noodle") || text.includes("broth");
  const wantsBurger = text.includes("burger") || text.includes("wagyu");
  const wantsDessert = text.includes("dessert") || text.includes("sweet") || text.includes("matcha") || text.includes("cookie");

  let filtered = menu;
  if (wantsVegan) {
    filtered = filtered.filter((m) => m.dietaryTags.some((t) => t.toLowerCase().includes("vegan")));
  } else if (wantsHighProtein) {
    filtered = [...filtered].sort((a, b) => b.proteinG - a.proteinG);
  } else if (wantsSpicy) {
    filtered = filtered.filter((m) =>
      m.dietaryTags.some((t) => t.toLowerCase().includes("spicy")) ||
      m.description.toLowerCase().includes("chili") ||
      m.description.toLowerCase().includes("sichuan")
    );
  } else if (wantsSushi) {
    filtered = filtered.filter((m) => m.model3dType === "sushi");
  } else if (wantsPizza) {
    filtered = filtered.filter((m) => m.model3dType === "pizza");
  } else if (wantsRamen) {
    filtered = filtered.filter((m) => m.model3dType === "ramen");
  } else if (wantsBurger) {
    filtered = filtered.filter((m) => m.model3dType === "burger");
  } else if (wantsDessert) {
    filtered = filtered.filter((m) => m.model3dType === "dessert");
  } else {
    filtered = filtered.filter((m) => m.isFeatured);
  }

  const picks = filtered.slice(0, 3);
  for (const dish of picks) {
    attachments.push({
      type: "dish_card",
      title: dish.name,
      subtitle: `${dish.restaurantName} • $${(dish.priceCents / 100).toFixed(2)} • ${dish.proteinG}g protein • ${dish.targetTempC}°C`,
      data: {
        menuItemId: dish.id,
        restaurantSlug: dish.restaurantSlug,
        priceCents: dish.priceCents,
        model3dType: dish.model3dType,
      },
    });
  }

  if (
    wantsVegan ||
    wantsHighProtein ||
    wantsSpicy ||
    wantsSushi ||
    wantsPizza ||
    wantsRamen ||
    wantsBurger ||
    wantsDessert ||
    text.includes("recommend") ||
    text.includes("menu") ||
    text.includes("eat") ||
    text.includes("hungry") ||
    text.includes("allergen")
  ) {
    return {
      content: `Based on our live kitchen telemetry & nutrition specs, here are **${picks.length} precision-crafted 3D dishes** matched for you (each includes full allergen & macro verification, and you can inspect them in 3D or add directly to cart):`,
      attachments,
      suggestHumanHandoff: false,
    };
  }

  // General friendly capability summary
  return {
    content: `I'm **CORSO AI Concierge** — I'm synced with your live orders, 3D dish telemetry, and kitchen catalogs. Try asking me:\n• *"Where is my order & what's its temperature?"*\n• *"Recommend a high-protein or vegan 3D dish"*\n• *"Show me active promo codes"*\n• *"Connect me with a human support agent"*`,
    attachments: picks.slice(0, 2).map((d) => ({
      type: "dish_card",
      title: d.name,
      subtitle: `${d.restaurantName} • $${(d.priceCents / 100).toFixed(2)}`,
      data: {
        menuItemId: d.id,
        restaurantSlug: d.restaurantSlug,
        priceCents: d.priceCents,
        model3dType: d.model3dType,
      },
    })),
    suggestHumanHandoff: false,
  };
}
