"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  CartItem,
  DishModifierOption,
  MenuItem,
  PublicUser,
} from "@/lib/types";

interface CorsoContextValue {
  user: PublicUser | null;
  authLoading: boolean;
  refreshUser: () => Promise<PublicUser | null>;
  logout: () => Promise<void>;
  cart: CartItem[];
  cartCount: number;
  cartSubtotalCents: number;
  cartRestaurantId: string | null;
  cartOpen: boolean;
  setCartOpen: (open: boolean) => void;
  addToCart: (
    item: MenuItem,
    quantity?: number,
    modifiers?: DishModifierOption[],
    specialNotes?: string,
    replaceDifferentKitchen?: boolean
  ) => { ok: boolean; conflictRestaurantName?: string };
  updateCartQuantity: (cartKey: string, quantity: number) => void;
  removeFromCart: (cartKey: string) => void;
  clearCart: () => void;
  inspectedDish: MenuItem | null;
  setInspectedDish: (item: MenuItem | null) => void;
  conciergeOpen: boolean;
  setConciergeOpen: (open: boolean) => void;
  conciergeInitialChannel: "ai" | "human";
  openConcierge: (channel?: "ai" | "human") => void;
}

const CorsoContext = createContext<CorsoContextValue | null>(null);
const CART_STORAGE_KEY = "corso_cart_v1";

export function CorsoProvider({ maybeSignedIn, children }: { maybeSignedIn: boolean; children: React.ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [authLoading, setAuthLoading] = useState(maybeSignedIn);
  const [cart, setCart] = useState<CartItem[]>([]);
  const cartHydratedRef = useRef(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [inspectedDish, setInspectedDish] = useState<MenuItem | null>(null);
  const [conciergeOpen, setConciergeOpen] = useState(false);
  const [conciergeInitialChannel, setConciergeInitialChannel] = useState<
    "ai" | "human"
  >("ai");

  const refreshUser = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      const data = (await res.json()) as { user: PublicUser | null };
      setUser(data.user ?? null);
      return data.user ?? null;
    } catch {
      setUser(null);
      return null;
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const loadAuthAndCart = () => {
      try {
        const raw = localStorage.getItem(CART_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as CartItem[];
          if (active && Array.isArray(parsed) && parsed.length > 0) {
            setCart(parsed);
          }
        }
      } catch {
        // ignore storage errors
      } finally {
        cartHydratedRef.current = true;
      }

      fetch("/api/auth/me", { cache: "no-store" })
        .then((res) => res.json())
        .then((data: { user: PublicUser | null }) => {
          if (active && data.user) setUser(data.user);
        })
        .catch(() => {})
        .finally(() => {
          if (active) setAuthLoading(false);
        });
    };

    const timer = window.setTimeout(loadAuthAndCart, 50);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!cartHydratedRef.current) return;
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // ignore
    }
  }, [cart]);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
  }, []);

  const addToCart = useCallback(
    (
      menuItem: MenuItem,
      quantity = 1,
      modifiers: DishModifierOption[] = [],
      specialNotes = "",
      replaceDifferentKitchen = false
    ) => {
      const modKey = modifiers
        .map((m) => m.id)
        .sort()
        .join(",");
      const cartKey = `${menuItem.id}::${modKey}::${specialNotes.trim()}`;

      let blockedRestaurant: string | undefined;

      setCart((prev) => {
        if (
          prev.length > 0 &&
          prev[0].menuItem.restaurantId !== menuItem.restaurantId &&
          !replaceDifferentKitchen
        ) {
          blockedRestaurant = prev[0].menuItem.restaurantName || "another kitchen";
          return prev;
        }
        const base =
          prev.length > 0 &&
          prev[0].menuItem.restaurantId !== menuItem.restaurantId &&
          replaceDifferentKitchen
            ? []
            : prev;

        const idx = base.findIndex((c) => c.cartKey === cartKey);
        if (idx >= 0) {
          const copy = [...base];
          copy[idx] = {
            ...copy[idx],
            quantity: Math.min(20, copy[idx].quantity + quantity),
          };
          return copy;
        }
        return [
          ...base,
          {
            cartKey,
            menuItem,
            quantity,
            modifiers,
            specialNotes,
          },
        ];
      });

      if (blockedRestaurant) {
        return { ok: false, conflictRestaurantName: blockedRestaurant };
      }
      return { ok: true };
    },
    []
  );

  const updateCartQuantity = useCallback((cartKey: string, quantity: number) => {
    setCart((prev) =>
      quantity <= 0
        ? prev.filter((c) => c.cartKey !== cartKey)
        : prev.map((c) =>
            c.cartKey === cartKey
              ? { ...c, quantity: Math.min(20, Math.max(1, quantity)) }
              : c
          )
    );
  }, []);

  const removeFromCart = useCallback((cartKey: string) => {
    setCart((prev) => prev.filter((c) => c.cartKey !== cartKey));
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
  }, []);

  const openConcierge = useCallback((channel: "ai" | "human" = "ai") => {
    setConciergeInitialChannel(channel);
    setConciergeOpen(true);
  }, []);

  const cartCount = useMemo(
    () => cart.reduce((acc, item) => acc + item.quantity, 0),
    [cart]
  );

  const cartSubtotalCents = useMemo(
    () =>
      cart.reduce((acc, item) => {
        const modTotal = item.modifiers.reduce((s, m) => s + m.priceCents, 0);
        return acc + (item.menuItem.priceCents + modTotal) * item.quantity;
      }, 0),
    [cart]
  );

  const cartRestaurantId = cart[0]?.menuItem.restaurantId ?? null;

  const contextValue = useMemo(
    () => ({
      user,
      authLoading,
      refreshUser,
      logout,
      cart,
      cartCount,
      cartSubtotalCents,
      cartRestaurantId,
      cartOpen,
      setCartOpen,
      addToCart,
      updateCartQuantity,
      removeFromCart,
      clearCart,
      inspectedDish,
      setInspectedDish,
      conciergeOpen,
      setConciergeOpen,
      conciergeInitialChannel,
      openConcierge,
    }),
    [
      user,
      authLoading,
      refreshUser,
      logout,
      cart,
      cartCount,
      cartSubtotalCents,
      cartRestaurantId,
      cartOpen,
      addToCart,
      updateCartQuantity,
      removeFromCart,
      clearCart,
      inspectedDish,
      conciergeOpen,
      conciergeInitialChannel,
      openConcierge,
    ]
  );

  return (
    <CorsoContext.Provider value={contextValue}>
      {children}
    </CorsoContext.Provider>
  );
}

export function useCorso() {
  const ctx = useContext(CorsoContext);
  if (!ctx) {
    throw new Error("useCorso must be used inside CorsoProvider");
  }
  return ctx;
}
