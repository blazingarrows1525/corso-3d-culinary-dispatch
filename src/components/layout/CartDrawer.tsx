"use client";

import Link from "next/link";
import { Minus, Plus, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { useCorso } from "@/components/providers/CorsoProvider";
import { Temp } from "@/components/marketplace/DishCard";
import { dishPhoto, money } from "@/lib/photos";

export function CartDrawer() {
  const { cart, cartOpen, setCartOpen, cartSubtotalCents, updateCartQuantity, removeFromCart, clearCart } = useCorso();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (d && cartOpen && !d.open) d.showModal();
  }, [cartOpen]);

  if (!cartOpen) return null;
  const close = () => setCartOpen(false);

  return (
    <dialog ref={ref} onClose={close} onClick={(e) => e.target === e.currentTarget && close()} aria-label="Your bag" className="sheet sheet-side">
      <div className="flex h-full flex-col bg-paper">
        <div className="flex items-center justify-between border-b border-line px-5 py-4 sm:px-7">
          <div>
            <h2 className="title-md">Your bag</h2>
            {cart.length > 0 && <p className="text-ink-2">From {cart[0]?.menuItem.restaurantName ?? "one kitchen"}</p>}
          </div>
          <button type="button" onClick={close} aria-label="Close bag" className="grid h-11 w-11 cursor-pointer place-items-center rounded-lg hover:bg-paper-2">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 sm:px-7">
          {cart.length === 0 ? (
            <div className="space-y-5 py-10">
              <p className="lead">Nothing in here yet. Everything on the menu is ready in under half an hour.</p>
              <Link href="/explore" prefetch={false} onClick={close} className="btn btn-ink">
                See the menu
              </Link>
            </div>
          ) : (
            <ul>
              {cart.map((entry) => {
                const line = (entry.menuItem.priceCents + entry.modifiers.reduce((s, m) => s + m.priceCents, 0)) * entry.quantity;
                return (
                  <li key={entry.cartKey} className="grid grid-cols-[88px_1fr] gap-4 border-b border-line py-5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={dishPhoto(entry.menuItem.id).src} alt="" width={88} height={110} className="h-[110px] w-[88px] rounded-lg object-cover" />
                    <div className="flex min-w-0 flex-col">
                      <div className="flex justify-between gap-3">
                        <h3 className="font-semibold leading-snug">{entry.menuItem.name}</h3>
                        <span className="font-semibold tabular-nums">{money(line)}</span>
                      </div>
                      <p className="mt-1 text-sm text-ink-2">
                        <Temp c={entry.menuItem.targetTempC} />
                        {entry.modifiers.length > 0 && <span className="block">With {entry.modifiers.map((m) => m.name).join(", ")}</span>}
                        {entry.specialNotes && <span className="block">Note: {entry.specialNotes}</span>}
                      </p>
                      <div className="mt-auto flex items-center justify-between pt-2">
                        <div className="flex items-center rounded-lg border border-line-strong">
                          <button type="button" aria-label="One fewer" onClick={() => updateCartQuantity(entry.cartKey, entry.quantity - 1)} className="grid h-10 w-10 cursor-pointer place-items-center">
                            <Minus className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <span className="w-6 text-center font-semibold tabular-nums">{entry.quantity}</span>
                          <button type="button" aria-label="One more" onClick={() => updateCartQuantity(entry.cartKey, entry.quantity + 1)} className="grid h-10 w-10 cursor-pointer place-items-center">
                            <Plus className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                        <button type="button" onClick={() => removeFromCart(entry.cartKey)} aria-label={`Remove ${entry.menuItem.name}`} className="link min-h-10 cursor-pointer text-sm text-ink-2">
                          Remove
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {cart.length > 0 && (
          <div className="space-y-4 border-t border-line p-5 sm:px-7">
            <div className="flex items-baseline justify-between">
              <button type="button" onClick={clearCart} className="link min-h-10 cursor-pointer text-sm text-ink-2">
                Empty bag
              </button>
              <span className="text-xl font-bold tabular-nums">{money(cartSubtotalCents)}</span>
            </div>
            <Link href="/checkout" onClick={close} className="btn btn-ink w-full">
              Go to checkout
            </Link>
          </div>
        )}
      </div>
    </dialog>
  );
}
