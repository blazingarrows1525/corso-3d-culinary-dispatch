"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { dishPhoto, money } from "@/lib/photos";
import { useCorso } from "@/components/providers/CorsoProvider";
import type { DropZoneType } from "@/lib/types";

const PLACES = [
  { area: "SoHo", address: "420 Mercer Terrace, Apt 8B", lat: 40.7252, lng: -73.9978 },
  { area: "Flatiron", address: "240 Park Ave South, Fl 6", lat: 40.7381, lng: -73.9882 },
  { area: "Tribeca", address: "88 Franklin St, Loft 3A", lat: 40.7186, lng: -74.0061 },
  { area: "Chelsea", address: "315 W 18th St, Apt 11C", lat: 40.7429, lng: -74.0014 },
];
const DROPS: Array<[DropZoneType, string]> = [
  ["hand_off", "Hand it to me"],
  ["porch", "On the porch"],
  ["lobby", "In the lobby"],
  ["smart_locker", "In a locker"],
];
const PAYMENTS = [
  ["card_tok", "Card"],
  ["wallet_pay", "Wallet"],
  ["cod", "Cash"],
] as const;
const FIELD = "min-h-12 w-full rounded-lg border border-line-strong bg-card px-3.5 placeholder:text-ink-3";
const CHOICE =
  "min-h-12 cursor-pointer rounded-lg border border-line-strong px-4 font-semibold hover:border-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white";

export default function CheckoutPage() {
  const router = useRouter();
  const {
    user,
    refreshUser,
    cart,
    cartSubtotalCents,
    clearCart,
  } = useCorso();

  const [customAddress, setCustomAddress] = useState<string | null>(null);
  const [customLat, setCustomLat] = useState<number | null>(null);
  const [customLng, setCustomLng] = useState<number | null>(null);
  const address = customAddress ?? user?.defaultAddress ?? "420 Mercer Terrace, Apt 8B, SoHo";
  const lat = customLat ?? user?.defaultLat ?? 40.7252;
  const lng = customLng ?? user?.defaultLng ?? -73.9978;
  const [instructions, setInstructions] = useState(
    "Please keep it upright."
  );
  const [dropZone, setDropZone] = useState<DropZoneType>("porch");
  const [thermalUpgrade, setThermalUpgrade] = useState(true);
  const [tipCents, setTipCents] = useState(500);
  const [promoInput, setPromoInput] = useState("");
  const [appliedPromo, setAppliedPromo] = useState<{
    code: string;
    discountCents: number;
    description: string;
  } | null>(null);
  const [promoMsg, setPromoMsg] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"card_tok" | "wallet_pay" | "cod">(
    "card_tok"
  );
  const [cardNumber, setCardNumber] = useState("4242 4242 4242 4242");
  const [cardExpiry, setCardExpiry] = useState("09/29");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idempotencyKey] = useState(() =>
    typeof crypto !== "undefined" && crypto.randomUUID
      ? `idem-${crypto.randomUUID()}`
      : `idem-${Date.now()}`
  );

  const deliveryFeeCents = 299;
  const thermalFeeCents = thermalUpgrade ? 199 : 150;
  const discountCents = appliedPromo?.discountCents ?? 0;
  const taxCents = Math.round(Math.max(0, cartSubtotalCents - discountCents) * 0.08875);
  const totalCents = useMemo(
    () =>
      Math.max(
        0,
        cartSubtotalCents +
          deliveryFeeCents +
          thermalFeeCents +
          taxCents +
          tipCents -
          discountCents
      ),
    [cartSubtotalCents, deliveryFeeCents, thermalFeeCents, taxCents, tipCents, discountCents]
  );

  const handleApplyPromo = async () => {
    setPromoMsg(null);
    if (!promoInput.trim()) return;
    const res = await fetch("/api/promos/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: promoInput.trim(),
        subtotalCents: cartSubtotalCents,
        deliveryFeeCents,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.valid) {
      setAppliedPromo(null);
      setPromoMsg(data.error || "That code is not valid");
    } else {
      setAppliedPromo({
        code: data.code,
        discountCents: data.discountCents,
        description: data.description,
      });
      setPromoMsg(`${data.code} takes ${money(data.discountCents)} off`);
    }
  };

  const handleDemoCustomerLogin = async () => {
    const res = await fetch("/api/auth/demo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "customer" }),
    });
    if (res.ok) await refreshUser();
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || cart.length === 0 || submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const restaurantId = cart[0].menuItem.restaurantId;
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          restaurantId,
          items: cart.map((c) => ({
            menuItemId: c.menuItem.id,
            quantity: c.quantity,
            modifierIds: c.modifiers.map((m) => m.id),
            specialNotes: c.specialNotes || undefined,
          })),
          deliveryAddress: address,
          deliveryInstructions: instructions,
          dropZoneType: dropZone,
          deliveryLat: lat,
          deliveryLng: lng,
          tipCents,
          thermalVaultUpgrade: thermalUpgrade,
          promoCode: appliedPromo?.code || undefined,
          paymentMethod,
          cardNumber: paymentMethod === "card_tok" ? cardNumber : undefined,
          idempotencyKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "The order did not go through");
      } else {
        clearCart();
        router.push(`/orders/${data.order.id}`);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (cart.length === 0) {
    return (
      <div className="wrap space-y-6 py-20 lg:py-28">
        <h1 className="title-lg">Your bag is empty</h1>
        <p className="lead">Pick something from the menu and it will wait for you here.</p>
        <Link href="/explore" prefetch={false} className="btn btn-ink">
          See the menu
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handlePlaceOrder} className="wrap grid gap-14 pb-24 pt-10 lg:grid-cols-[1.35fr_1fr] lg:gap-20 lg:pt-16">
      <div className="min-w-0 space-y-14">
        <h1 className="title-xl">Checkout</h1>

        {!user && (
          <section className="space-y-4 rounded-2xl bg-card p-6" aria-labelledby="who-title">
            <h2 id="who-title" className="title-md">
              First, who is it for?
            </h2>
            <p className="text-ink-2">An account keeps your delivery code private. The demo one takes a second.</p>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={handleDemoCustomerLogin} className="btn btn-ink">
                Use a demo account
              </button>
              <Link href="/auth" className="btn btn-line">
                Sign in
              </Link>
            </div>
          </section>
        )}

        <section className="space-y-6" aria-labelledby="where-title">
          <h2 id="where-title" className="title-md">
            Where to
          </h2>
          <label className="block">
            <span className="mb-1.5 block font-semibold">Address</span>
            <input id="checkout-address" type="text" required value={address} onChange={(e) => setCustomAddress(e.target.value)} className={FIELD} />
          </label>
          <div>
            <p className="mb-2 text-ink-2">Or use a sample address in</p>
            <div className="flex flex-wrap gap-2">
              {PLACES.map((z) => (
                <button
                  key={z.area}
                  type="button"
                  aria-pressed={address === z.address}
                  onClick={() => {
                    setCustomAddress(z.address);
                    setCustomLat(z.lat);
                    setCustomLng(z.lng);
                  }}
                  className={CHOICE}
                >
                  {z.area}
                </button>
              ))}
            </div>
          </div>
          <div role="group" aria-labelledby="drop-label">
            <p id="drop-label" className="mb-2 font-semibold">
              At the door
            </p>
            <div className="flex flex-wrap gap-2">
              {DROPS.map(([id, label]) => (
                <button key={id} type="button" aria-pressed={dropZone === id} onClick={() => setDropZone(id)} className={CHOICE}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <label className="block">
            <span className="mb-1.5 block font-semibold">Note for the rider</span>
            <input id="checkout-instructions" type="text" maxLength={250} value={instructions} onChange={(e) => setInstructions(e.target.value)} className={FIELD} />
          </label>
        </section>

        <section className="space-y-6" aria-labelledby="carry-title">
          <h2 id="carry-title" className="title-md">
            How it travels
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              { on: true, name: "Insulated box", price: 199, note: "Loses heat about two and a half times slower. Best for soup and pizza." },
              { on: false, name: "Standard bag", price: 150, note: "Still sealed and still measured, without the insulation." },
            ].map((o) => (
              <button
                key={o.name}
                type="button"
                aria-pressed={thermalUpgrade === o.on}
                onClick={() => setThermalUpgrade(o.on)}
                className="cursor-pointer rounded-lg border border-line-strong p-5 text-left hover:border-ink aria-pressed:border-ink aria-pressed:bg-card aria-pressed:shadow-[inset_0_0_0_2px_var(--ink)]"
              >
                <span className="flex justify-between font-semibold">
                  <span>{o.name}</span>
                  <span className="tabular-nums">{money(o.price)}</span>
                </span>
                <span className="mt-2 block text-ink-2">{o.note}</span>
              </button>
            ))}
          </div>
          <div role="group" aria-labelledby="tip-label">
            <p id="tip-label" className="mb-2 font-semibold">
              Tip for the rider
            </p>
            <div className="flex flex-wrap gap-2">
              {[0, 300, 500, 800].map((amt) => (
                <button key={amt} type="button" aria-pressed={tipCents === amt} onClick={() => setTipCents(amt)} className={CHOICE}>
                  {amt === 0 ? "None" : `$${amt / 100}`}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="space-y-6" aria-labelledby="pay-title">
          <h2 id="pay-title" className="title-md">
            Payment
          </h2>
          <p className="text-ink-2">This is a demo. The card below is a test number and nothing is charged.</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Pay with">
            {PAYMENTS.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={paymentMethod === id} onClick={() => setPaymentMethod(id)} className={CHOICE}>
                {label}
              </button>
            ))}
          </div>
          {paymentMethod === "card_tok" && (
            <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
              <label className="block">
                <span className="mb-1.5 block font-semibold">Test card number</span>
                <input id="card-num" type="text" inputMode="numeric" autoComplete="off" value={cardNumber} onChange={(e) => setCardNumber(e.target.value)} className={`${FIELD} tabular-nums`} />
              </label>
              <label className="block">
                <span className="mb-1.5 block font-semibold">Expiry</span>
                <input id="card-exp" type="text" autoComplete="off" value={cardExpiry} onChange={(e) => setCardExpiry(e.target.value)} className={`${FIELD} tabular-nums`} />
              </label>
            </div>
          )}
        </section>
      </div>

      <aside className="min-w-0">
        <div className="space-y-6 rounded-2xl bg-card p-6 lg:sticky lg:top-24">
          <h2 className="title-md">From {cart[0].menuItem.restaurantName}</h2>
          <ul className="max-h-80 overflow-y-auto border-t border-line">
            {cart.map((c) => (
              <li key={c.cartKey} className="grid grid-cols-[56px_1fr_auto] items-center gap-3 border-b border-line py-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={dishPhoto(c.menuItem.id).src} alt="" width={56} height={56} className="h-14 w-14 rounded-lg object-cover" />
                <span className="min-w-0">
                  <span className="block font-semibold leading-snug">
                    {c.quantity > 1 && `${c.quantity} × `}
                    {c.menuItem.name}
                  </span>
                  {c.modifiers.length > 0 && <span className="block text-sm text-ink-2">With {c.modifiers.map((m) => m.name).join(", ")}</span>}
                </span>
                <span className="tabular-nums">{money((c.menuItem.priceCents + c.modifiers.reduce((n, m) => n + m.priceCents, 0)) * c.quantity)}</span>
              </li>
            ))}
          </ul>

          <div>
            <div className="flex gap-2">
              <input type="text" value={promoInput} onChange={(e) => setPromoInput(e.target.value)} aria-label="Promo code" placeholder="Promo code, try CORSO3D" className={FIELD} />
              <button type="button" onClick={handleApplyPromo} className="btn btn-line">
                Apply
              </button>
            </div>
            <p role="status" className={`mt-2 min-h-6 text-sm ${appliedPromo ? "text-ok" : "text-bad"}`}>
              {promoMsg}
            </p>
          </div>

          <dl className="space-y-2 tabular-nums text-ink-2">
            {(
              [
                ["Food", money(cartSubtotalCents)],
                ["Delivery", money(deliveryFeeCents)],
                [thermalUpgrade ? "Insulated box" : "Standard bag", money(thermalFeeCents)],
                ["Tax", money(taxCents)],
                ["Tip", money(tipCents)],
                ...(discountCents > 0 ? [["Discount", `-${money(discountCents)}`]] : []),
              ] as Array<[string, string]>
            ).map(([k, v]) => (
              <div key={k} className="flex justify-between">
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
            <div className="flex justify-between border-t border-line pt-3 text-xl font-bold text-ink">
              <dt>Total</dt>
              <dd>{money(totalCents)}</dd>
            </div>
          </dl>

          {error && (
            <p role="alert" className="rounded-lg bg-bad/10 px-4 py-3 text-bad">
              {error}
            </p>
          )}
          <button type="submit" disabled={!user || submitting} className="btn btn-ink w-full">
            {submitting ? "Sending to the kitchen" : "Place order"}
          </button>
          {!user && <p className="text-sm text-ink-2">Sign in or use a demo account to place the order.</p>}
        </div>
      </aside>
    </form>
  );
}
