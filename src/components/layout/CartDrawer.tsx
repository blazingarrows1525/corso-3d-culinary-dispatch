"use client";

import Link from "next/link";
import { ArrowRight, Minus, Plus, ShieldCheck, ShoppingBag, Trash2, X } from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";

export function CartDrawer() {
  const {
    cart,
    cartOpen,
    setCartOpen,
    cartSubtotalCents,
    updateCartQuantity,
    removeFromCart,
    clearCart,
  } = useCorso();

  if (!cartOpen) return null;

  const restaurantName = cart[0]?.menuItem.restaurantName || "Selected Kitchen";

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-white/15 bg-[#0e1017] shadow-2xl"
        role="dialog"
        aria-label="Shopping Cart"
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="h-5 w-5 text-[#ff6b2c]" />
            <div>
              <h2 className="font-display text-lg font-semibold text-[#f5f1e8]">
                Thermal Order Pod
              </h2>
              <p className="text-xs text-[#b7b3a8]">
                {cart.length > 0 ? restaurantName : "Your culinary pod is empty"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCartOpen(false)}
            aria-label="Close Cart"
            className="rounded-xl border border-white/10 p-2 text-[#b7b3a8] hover:text-white min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {cart.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/15 bg-white/3 p-8 text-center">
              <p className="text-sm text-[#b7b3a8]">
                Add dishes from any 3D kitchen to activate encrypted thermal dispatch.
              </p>
              <Link
                href="/explore"
                onClick={() => setCartOpen(false)}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#ff6b2c] px-4 py-2.5 text-xs font-semibold text-[#08090c]"
              >
                Explore 3D Menus
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : (
            cart.map((entry) => {
              const modTotal = entry.modifiers.reduce((s, m) => s + m.priceCents, 0);
              const lineCents = (entry.menuItem.priceCents + modTotal) * entry.quantity;
              return (
                <div
                  key={entry.cartKey}
                  className="rounded-2xl border border-white/10 bg-[#141720] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-tech text-[10px] uppercase tracking-wider rounded bg-[#ff6b2c]/15 text-[#ff6b2c] px-1.5 py-0.5">
                          {entry.menuItem.model3dType} 3D
                        </span>
                        <span className="font-mono-tech text-[10px] text-[#22d3a6]">
                          {entry.menuItem.targetTempC}°C
                        </span>
                      </div>
                      <h3 className="mt-1 font-medium text-sm text-[#f5f1e8]">
                        {entry.menuItem.name}
                      </h3>
                      {entry.modifiers.length > 0 && (
                        <p className="mt-0.5 text-xs text-[#b7b3a8]">
                          + {entry.modifiers.map((m) => m.name).join(", ")}
                        </p>
                      )}
                      {entry.specialNotes && (
                        <p className="mt-0.5 text-xs italic text-[#b0aca0]">
                          Note: {entry.specialNotes}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFromCart(entry.cartKey)}
                      aria-label={`Remove ${entry.menuItem.name}`}
                      className="text-[#b0aca0] hover:text-[#ef4444] min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="inline-flex items-center rounded-xl border border-white/10 bg-black/30">
                      <button
                        type="button"
                        onClick={() =>
                          updateCartQuantity(entry.cartKey, entry.quantity - 1)
                        }
                        aria-label="Decrease quantity"
                        className="p-2 text-[#b7b3a8] hover:text-white min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="px-3 font-mono-tech text-xs font-semibold">
                        {entry.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateCartQuantity(entry.cartKey, entry.quantity + 1)
                        }
                        aria-label="Increase quantity"
                        className="p-2 text-[#b7b3a8] hover:text-white min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <span className="font-mono-tech text-sm font-semibold text-[#f5f1e8]">
                      ${(lineCents / 100).toFixed(2)}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {cart.length > 0 && (
          <div className="border-t border-white/10 bg-[#11131a] p-5 space-y-4">
            <div className="flex items-center justify-between text-xs text-[#22d3a6]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4" />
                NFC Smart Seal + Thermal Telemetry Ready
              </span>
              <button
                type="button"
                onClick={clearCart}
                className="min-h-[32px] px-2 text-[#b0aca0] hover:text-white underline cursor-pointer"
              >
                Clear
              </button>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-[#b7b3a8]">Estimated Subtotal</span>
              <span className="font-mono-tech text-lg font-bold text-[#f5f1e8]">
                ${(cartSubtotalCents / 100).toFixed(2)}
              </span>
            </div>
            <Link
              href="/checkout"
              onClick={() => setCartOpen(false)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#ff6b2c] px-5 py-3.5 text-sm font-semibold text-[#08090c] hover:bg-[#ff7f47] transition ember-glow"
            >
              <span>Proceed to Secure Checkout</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
