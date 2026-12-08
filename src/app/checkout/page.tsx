"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Loader2,
  Lock,
  MapPin,
  ShieldCheck,
  Tag,
  Wallet,
} from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";
import type { DropZoneType } from "@/lib/types";

const DISTRICT_ZONES = [
  { label: "SoHo — 420 Mercer Terrace, Apt 8B", lat: 40.7252, lng: -73.9978 },
  { label: "Flatiron — 240 Park Ave South, Fl 6", lat: 40.7381, lng: -73.9882 },
  { label: "Tribeca — 88 Franklin St, Loft 3A", lat: 40.7186, lng: -74.0061 },
  { label: "Chelsea — 315 W 18th St, Apt 11C", lat: 40.7429, lng: -74.0014 },
];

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
    "Leave inside covered entryway; keep thermal seal upright."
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
      setPromoMsg(data.error || "Invalid promo code");
    } else {
      setAppliedPromo({
        code: data.code,
        discountCents: data.discountCents,
        description: data.description,
      });
      setPromoMsg(`Applied ${data.code}: -$${(data.discountCents / 100).toFixed(2)}`);
    }
  };

  const handleDemoCustomerLogin = async () => {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "customer@corso.delivery",
        password: "CorsoUser!2026",
      }),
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
        setError(data.error || "Unable to place order");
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
      <div className="mx-auto max-w-2xl px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-3xl font-semibold text-[#f5f1e8]">
          Your Thermal Pod is Empty
        </h1>
        <p className="text-sm text-[#b7b3a8]">
          Inspect 3D dishes in our kitchens and add items before checkout.
        </p>
        <Link
          href="/explore"
          className="inline-flex items-center gap-2 rounded-xl bg-[#ff6b2c] px-5 py-3 text-sm font-semibold text-[#08090c]"
        >
          Explore 3D Menus
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="mb-8">
        <span className="font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[#22d3a6]">
          Idempotent Encrypted Checkout • Zero Raw Card Storage
        </span>
        <h1 className="mt-1 font-display text-3xl font-semibold text-[#f5f1e8]">
          Dispatch & Payment Verification
        </h1>
      </div>

      {!user && (
        <div className="mb-6 rounded-2xl border border-[#ff6b2c]/40 bg-[#ff6b2c]/10 p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-semibold text-sm text-[#f5f1e8]">
              Sign in required to lock your SHA-256 Delivery OTP
            </h2>
            <p className="text-xs text-[#b7b3a8]">
              Use your registered account or 1-click sign in as Demo Customer Maya Lin.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleDemoCustomerLogin}
              className="rounded-xl bg-[#ff6b2c] px-4 py-2.5 text-xs font-semibold text-[#08090c] cursor-pointer"
            >
              1-Click Demo Customer
            </button>
            <Link
              href="/auth"
              className="rounded-xl border border-white/20 px-4 py-2.5 text-xs font-medium text-[#f5f1e8]"
            >
              Sign In
            </Link>
          </div>
        </div>
      )}

      <form onSubmit={handlePlaceOrder} className="grid gap-8 lg:grid-cols-12">
        <div className="lg:col-span-7 space-y-6">
          {/* 1. Delivery Location & Drop Zone */}
          <div className="rounded-2xl border border-white/10 bg-[#11131a] p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-[#ff6b2c]" />
              <h2 className="font-display text-xl font-semibold text-[#f5f1e8]">
                1. Drop-Zone & Coordinates
              </h2>
            </div>

            <div className="flex flex-wrap gap-2">
              {DISTRICT_ZONES.map((z) => (
                <button
                  key={z.label}
                  type="button"
                  onClick={() => {
                    setCustomAddress(z.label.split(" — ")[1]);
                    setCustomLat(z.lat);
                    setCustomLng(z.lng);
                  }}
                  className="rounded-lg border border-white/12 bg-white/4 px-2.5 py-1.5 text-[11px] text-[#b7b3a8] hover:border-[#ff6b2c] hover:text-white cursor-pointer"
                >
                  {z.label.split(" — ")[0]}
                </button>
              ))}
            </div>

            <div>
              <label
                htmlFor="checkout-address"
                className="block text-xs text-[#b7b3a8] mb-1"
              >
                Street Address & Unit
              </label>
              <input
                id="checkout-address"
                type="text"
                required
                value={address}
                onChange={(e) => setCustomAddress(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3 text-sm text-[#f5f1e8] focus:border-[#ff6b2c] focus:outline-none"
              />
            </div>

            <div>
              <span className="block text-xs text-[#b7b3a8] mb-2">
                3D LiDAR Drop-Zone Mode
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: "porch", label: "Porch Mat" },
                  { id: "lobby", label: "Lobby Shelf" },
                  { id: "hand_off", label: "Hand-Off (OTP)" },
                  { id: "smart_locker", label: "Smart Locker" },
                ].map((dz) => (
                  <button
                    key={dz.id}
                    type="button"
                    onClick={() => setDropZone(dz.id as DropZoneType)}
                    className={`rounded-xl border px-3 py-2.5 text-xs font-medium transition min-h-[42px] cursor-pointer ${
                      dropZone === dz.id
                        ? "border-[#22d3a6] bg-[#22d3a6]/15 text-[#22d3a6]"
                        : "border-white/10 bg-black/30 text-[#b7b3a8]"
                    }`}
                  >
                    {dz.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="checkout-instructions"
                className="block text-xs text-[#b7b3a8] mb-1"
              >
                Courier Instructions
              </label>
              <input
                id="checkout-instructions"
                type="text"
                maxLength={250}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-sm text-[#f5f1e8] focus:border-[#ff6b2c] focus:outline-none"
              />
            </div>
          </div>

          {/* 2. Thermal Vault & Tip */}
          <div className="rounded-2xl border border-white/10 bg-[#11131a] p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-xl font-semibold text-[#f5f1e8]">
              2. Thermal Telemetry & Courier Tip
            </h2>

            <button
              type="button"
              onClick={() => setThermalUpgrade((v) => !v)}
              className={`w-full rounded-xl border p-4 text-left flex items-center justify-between gap-3 cursor-pointer ${
                thermalUpgrade
                  ? "border-[#22d3a6] bg-[#22d3a6]/10"
                  : "border-white/12 bg-black/30"
              }`}
            >
              <div>
                <div className="text-sm font-semibold text-[#f5f1e8]">
                  Active Phase-Change Thermal Vault + NFC Seal
                </div>
                <div className="text-xs text-[#b7b3a8]">
                  Continuous gyro + temperature logging & SHA-256 chain verification
                </div>
              </div>
              <span className="font-mono-tech text-xs font-semibold text-[#22d3a6]">
                {thermalUpgrade ? "$1.99 Active" : "$1.50 Standard"}
              </span>
            </button>

            <div>
              <span className="block text-xs text-[#b7b3a8] mb-2">Courier Tip</span>
              <div className="grid grid-cols-4 gap-2">
                {[0, 300, 500, 800].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setTipCents(amt)}
                    className={`rounded-xl border py-2.5 font-mono-tech text-xs font-semibold cursor-pointer ${
                      tipCents === amt
                        ? "border-[#ff6b2c] bg-[#ff6b2c]/18 text-[#ff6b2c]"
                        : "border-white/10 bg-black/30 text-[#b7b3a8]"
                    }`}
                  >
                    {amt === 0 ? "No Tip" : `$${(amt / 100).toFixed(0)}`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 3. Payment Method */}
          <div className="rounded-2xl border border-white/10 bg-[#11131a] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="h-5 w-5 text-[#22d3a6]" />
                <h2 className="font-display text-xl font-semibold text-[#f5f1e8]">
                  3. Tokenized Payment
                </h2>
              </div>
              <span className="font-mono-tech text-[10px] text-[#22d3a6]">
                PCI-Safe Token Only
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                { id: "card_tok", label: "Card", icon: CreditCard },
                { id: "wallet_pay", label: "CORSO Wallet", icon: Wallet },
                { id: "cod", label: "Cash / Terminal", icon: ShieldCheck },
              ].map((pm) => {
                const Icon = pm.icon;
                return (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() =>
                      setPaymentMethod(pm.id as "card_tok" | "wallet_pay" | "cod")
                    }
                    className={`flex items-center justify-center gap-1.5 rounded-xl border py-3 text-xs font-semibold cursor-pointer ${
                      paymentMethod === pm.id
                        ? "border-[#ff6b2c] bg-[#ff6b2c]/18 text-[#f5f1e8]"
                        : "border-white/10 bg-black/30 text-[#b7b3a8]"
                    }`}
                  >
                    <Icon className="h-4 w-4 text-[#ff6b2c]" />
                    <span>{pm.label}</span>
                  </button>
                );
              })}
            </div>

            {paymentMethod === "card_tok" && (
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="card-num"
                    className="block text-xs text-[#b7b3a8] mb-1"
                  >
                    Card Number (Luhn Validated, only last 4 tokenized)
                  </label>
                  <input
                    id="card-num"
                    type="text"
                    value={cardNumber}
                    onChange={(e) => setCardNumber(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 font-mono-tech text-sm text-[#f5f1e8] focus:border-[#ff6b2c] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="card-exp"
                    className="block text-xs text-[#b7b3a8] mb-1"
                  >
                    Expiry
                  </label>
                  <input
                    id="card-exp"
                    type="text"
                    value={cardExpiry}
                    onChange={(e) => setCardExpiry(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 font-mono-tech text-sm text-[#f5f1e8] focus:border-[#ff6b2c] focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Summary */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-2xl border border-white/12 bg-[#11131a] p-6 space-y-5 sticky top-24">
            <h2 className="font-display text-xl font-semibold text-[#f5f1e8]">
              Order Summary ({cart[0].menuItem.restaurantName})
            </h2>

            <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
              {cart.map((c) => {
                const modSum = c.modifiers.reduce((s, m) => s + m.priceCents, 0);
                return (
                  <div
                    key={c.cartKey}
                    className="flex items-start justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-mono-tech text-[#ff6b2c] mr-1.5">
                        {c.quantity}×
                      </span>
                      <span className="text-[#f5f1e8] font-medium">
                        {c.menuItem.name}
                      </span>
                      {c.modifiers.length > 0 && (
                        <div className="text-[11px] text-[#7b7973]">
                          + {c.modifiers.map((m) => m.name).join(", ")}
                        </div>
                      )}
                    </div>
                    <span className="font-mono-tech text-[#f5f1e8]">
                      ${(((c.menuItem.priceCents + modSum) * c.quantity) / 100).toFixed(2)}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Promo Code */}
            <div className="pt-3 border-t border-white/10 space-y-2">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#7b7973]" />
                  <input
                    type="text"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value)}
                    placeholder="Promo (CORSO3D, FRESH15, ZEROFEE)"
                    className="w-full rounded-xl border border-white/15 bg-black/40 pl-9 pr-3 py-2 text-xs text-[#f5f1e8] placeholder:text-[#7b7973] focus:border-[#22d3a6] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleApplyPromo}
                  className="rounded-xl border border-[#22d3a6]/40 bg-[#22d3a6]/12 px-3.5 py-2 text-xs font-semibold text-[#22d3a6] cursor-pointer"
                >
                  Apply
                </button>
              </div>
              {promoMsg && (
                <div
                  className={`text-xs flex items-center gap-1.5 ${
                    appliedPromo ? "text-[#22d3a6]" : "text-[#ef4444]"
                  }`}
                >
                  {appliedPromo && <CheckCircle2 className="h-3.5 w-3.5" />}
                  <span>{promoMsg}</span>
                </div>
              )}
            </div>

            <div className="space-y-2 pt-3 border-t border-white/10 text-xs">
              <div className="flex justify-between text-[#b7b3a8]">
                <span>Subtotal</span>
                <span className="font-mono-tech">
                  ${(cartSubtotalCents / 100).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between text-[#b7b3a8]">
                <span>Courier Dispatch</span>
                <span className="font-mono-tech">
                  ${(deliveryFeeCents / 100).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between text-[#b7b3a8]">
                <span>Thermal Vault & Seal</span>
                <span className="font-mono-tech">
                  ${(thermalFeeCents / 100).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between text-[#b7b3a8]">
                <span>Tax (8.875%)</span>
                <span className="font-mono-tech">${(taxCents / 100).toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-[#b7b3a8]">
                <span>Courier Tip</span>
                <span className="font-mono-tech">${(tipCents / 100).toFixed(2)}</span>
              </div>
              {discountCents > 0 && (
                <div className="flex justify-between text-[#22d3a6]">
                  <span>Promo ({appliedPromo?.code})</span>
                  <span className="font-mono-tech">
                    -${(discountCents / 100).toFixed(2)}
                  </span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-white/10 text-base font-bold text-[#f5f1e8]">
                <span>Total</span>
                <span className="font-mono-tech text-[#ff6b2c]">
                  ${(totalCents / 100).toFixed(2)}
                </span>
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-[#ef4444]/40 bg-[#ef4444]/10 p-3 text-xs text-[#ef4444]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={!user || submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#ff6b2c] px-5 py-4 text-sm font-semibold text-[#08090c] hover:bg-[#ff7f47] disabled:opacity-50 ember-glow min-h-[50px] cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              <span>Place Encrypted Order & Launch 3D Tracker</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
