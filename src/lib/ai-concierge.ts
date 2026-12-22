import { getMlRegistryReport } from "./ml/engine";
import { scoreOrder } from "./ml/snapshot";
import { listMenuItems, listOrdersForViewer } from "./queries";
import { STATUS_LABEL } from "./order-status";
import { money } from "./photos";
import type { ChatAttachment, PublicUser } from "./types";

export interface AiConciergeReply {
  content: string;
  attachments: ChatAttachment[];
  suggestHumanHandoff: boolean;
}

/**
 * Answers from the signed-in person's own orders and the menu, and nothing else.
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
        "I can only talk about your own orders and our menu. Ask me where your food is, how hot it is or what is in a dish, or I can fetch a person.",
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
    const { ride, counts } = getMlRegistryReport();
    const forecast = activeOrder && scoreOrder(activeOrder);
    return {
      content: `${
        forecast
          ? `For ${activeOrder.id} I expect about ${forecast.predictedArrivalTempC.toFixed(0)} °C at the door (${forecast.conformalLowerTempC.toFixed(0)} to ${forecast.conformalUpperTempC.toFixed(0)}), with a ${Math.round(forecast.delayRiskProbability * 100)}% chance of running late.\n\n`
          : ""
      }Ride times are learned from ${counts.train.toLocaleString("en-US")} real food deliveries. On rides it had never seen, the prediction was ${ride.laterDays.maeMinutes.toFixed(1)} minutes off on average. The temperature then follows from how long the ride takes. You can try your own numbers on the Predictions page.`,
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
        title: `Latest reading, ${activeOrder.id}`,
        subtitle: `${STATUS_LABEL[activeOrder.status]}, ${activeOrder.currentTempC} °C, seal ${activeOrder.sealCode}`,
        data: {
          orderId: activeOrder.id,
          sealCode: activeOrder.sealCode,
          tempC: activeOrder.currentTempC,
        },
      });
    }
    attachments.push({
      type: "handoff_action",
      title: "Talk to a person",
      subtitle: "They will see this chat and your order",
      data: { orderId: activeOrder?.id || null },
    });

    return {
      content: activeOrder
        ? `I am sorry about that. ${activeOrder.items[0]?.name ?? "Your order"} from ${activeOrder.restaurantName} is ${STATUS_LABEL[activeOrder.status].toLowerCase()} at ${activeOrder.currentTempC} °C, and its seal is ${activeOrder.sealIntact ? "unbroken" : "reported broken"}.\n\nI can pass you to a person now. They will see the order and this chat, so you won't need to repeat yourself.`
        : "I can pass you to a person now. Use the button below and they will join you here.",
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
          "You have no orders yet. Pick something from the menu and I will keep an eye on it for you.",
        attachments: [],
        suggestHumanHandoff: false,
      };
    }

    attachments.push({
      type: "order_card",
      title: activeOrder.items[0]?.name ?? activeOrder.id,
      subtitle: `${activeOrder.restaurantName}, ${STATUS_LABEL[activeOrder.status].toLowerCase()}`,
      data: {
        orderId: activeOrder.id,
        status: activeOrder.status,
        tempC: activeOrder.currentTempC,
        progressPct: activeOrder.progressPct,
      },
    });

    return {
      content: [
        activeOrder.status === "DELIVERED"
          ? `Your order from ${activeOrder.restaurantName} was delivered at ${activeOrder.currentTempC} °C.`
          : `Your order from ${activeOrder.restaurantName} is ${STATUS_LABEL[activeOrder.status].toLowerCase()}, about ${activeOrder.estimatedMinutesLeft} minutes away. It is at ${activeOrder.currentTempC} °C; it is best at ${activeOrder.targetTempC}.`,
        `The seal is ${activeOrder.sealIntact ? "unbroken" : "reported broken"}.`,
        activeOrder.deliveryOtp && activeOrder.status !== "DELIVERED"
          ? `Your code for the rider is ${activeOrder.deliveryOtp}. Give it only at the door.`
          : "",
      ]
        .filter(Boolean)
        .join(" "),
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
        title: "CORSO3D",
        subtitle: "20% off orders over $20",
        data: { code: "CORSO3D" },
      },
      {
        type: "promo_card",
        title: "ZEROFEE",
        subtitle: "Free delivery on orders over $15",
        data: { code: "ZEROFEE" },
      }
    );
    return {
      content:
        "These work right now. Type one at checkout.\nCORSO3D: 20% off orders over $20\nFRESH15: $15 off orders over $35\nZEROFEE: free delivery on orders over $15",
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
      subtitle: `${dish.restaurantName}, ${money(dish.priceCents)}, ${dish.proteinG} g protein`,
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
      content: `${picks.length === 1 ? "This one fits" : "These fit"} what you asked for. Open a dish to see everything in it, allergens included.`,
      attachments,
      suggestHumanHandoff: false,
    };
  }

  // General friendly capability summary
  return {
    content:
      "I can tell you where your order is and how hot it is, suggest a dish, list what is in it, or fetch a person. What would you like?",
    attachments: picks.slice(0, 2).map((d) => ({
      type: "dish_card",
      title: d.name,
      subtitle: `${d.restaurantName}, ${money(d.priceCents)}`,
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
