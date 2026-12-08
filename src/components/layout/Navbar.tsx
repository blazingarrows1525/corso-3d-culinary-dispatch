"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Box,
  BrainCircuit,
  Compass,
  Headphones,
  LogOut,
  Menu,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { useCorso } from "@/components/providers/CorsoProvider";

const NAV_LINKS = [
  { href: "/explore", label: "3D Kitchens", icon: Compass },
  { href: "/orders", label: "3D Orders", icon: Box },
  { href: "/ml-gates", label: "ML Gates", icon: BrainCircuit },
  { href: "/support", label: "Support", icon: Headphones },
  { href: "/ops", label: "Ops", icon: Sparkles },
  { href: "/security", label: "Security", icon: ShieldCheck },
];

const noopSubscribe = () => () => {};

/** True only where SVG backdrop refraction renders correctly (Chromium). */
function useLiquidGlassRefraction(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () =>
      "userAgentData" in navigator &&
      typeof CSS !== "undefined" &&
      CSS.supports("backdrop-filter", "url(#corso-liquid-glass)") &&
      !window.matchMedia("(prefers-reduced-transparency: reduce)").matches,
    () => false
  );
}

export function Navbar() {
  const pathname = usePathname();
  const { user, cartCount, setCartOpen, openConcierge, logout } = useCorso();
  const [mobileOpen, setMobileOpen] = useState(false);
  const refract = useLiquidGlassRefraction();

  return (
    <header
      className={`liquid-glass-nav top-0 z-40 border-b border-white/10${refract ? " liquid-glass-refract" : ""}`}
    >
      {/* SVG displacement used by the liquid-glass backdrop (Chromium only). */}
      <svg aria-hidden="true" focusable="false" width="0" height="0" className="absolute">
        <filter id="corso-liquid-glass" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.008 0.03" numOctaves="2" seed="7" result="noise" />
          <feGaussianBlur in="noise" stdDeviation="2" result="soft" />
          <feDisplacementMap in="SourceGraphic" in2="soft" scale="14" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-2.5 min-w-0 shrink-0">
          <Link
            href="/"
            prefetch={false}
            className="flex items-center gap-2.5 group focus:outline-none"
          >
            <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#ff6b2c] to-[#f5b942] text-[#08090c] font-bold shadow-lg shadow-[#ff6b2c]/25">
              C
            </span>
            <div className="leading-tight">
              <span className="font-display text-lg font-semibold tracking-tight text-[#f5f1e8]">
                CORSO
              </span>
              <span className="hidden xl:block font-mono-tech text-[10px] uppercase tracking-[0.2em] text-[#22d3a6]">
                3D Dispatch
              </span>
            </div>
          </Link>
        </div>

        {/* Desktop Nav */}
        <nav
          aria-label="Primary Navigation"
          className="hidden lg:flex items-center gap-0.5 min-w-0"
        >
          {NAV_LINKS.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href ||
              (item.href !== "/" && pathname.startsWith(item.href.split("/").slice(0, 2).join("/")));
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
                className={`inline-flex items-center gap-1 rounded-xl px-2 py-2 text-xs font-medium whitespace-nowrap transition-colors min-h-[38px] ${
                  active
                    ? "bg-white/12 text-[#f5f1e8] border border-white/15"
                    : "text-[#b7b3a8] hover:bg-white/6 hover:text-[#f5f1e8]"
                }`}
              >
                <Icon className="h-3.5 w-3.5 text-[#ff6b2c]" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openConcierge("ai")}
            className="hidden xl:inline-flex items-center gap-1.5 rounded-xl border border-[#22d3a6]/35 bg-[#22d3a6]/10 px-2.5 py-2 text-xs font-medium text-[#22d3a6] hover:bg-[#22d3a6]/20 transition min-h-[40px] cursor-pointer"
          >
            <Headphones className="h-3.5 w-3.5" />
            <span>Concierge</span>
          </button>

          <button
            type="button"
            onClick={() => setCartOpen(true)}
            aria-label="Open Cart"
            className="relative inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/6 px-2.5 sm:px-3.5 py-2 text-xs font-semibold text-[#f5f1e8] hover:bg-white/12 transition min-h-[44px] cursor-pointer"
          >
            <ShoppingBag className="h-4 w-4 text-[#ff6b2c]" />
            <span className="hidden sm:inline">Cart</span>
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#ff6b2c] px-1.5 font-mono-tech text-[11px] font-bold text-[#08090c]">
              {cartCount}
            </span>
          </button>

          {user ? (
            <div className="flex items-center gap-1.5">
              <Link
                href="/auth"
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-2.5 sm:px-3 py-2 text-xs hover:bg-white/10 transition min-h-[44px]"
              >
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: user.avatarColor }}
                />
                <span className="hidden 2xl:inline font-medium text-[#f5f1e8] max-w-[92px] truncate">
                  {user.name}
                </span>
                <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#22d3a6] border border-[#22d3a6]/30 rounded px-1.5 py-0.5 max-w-[84px] xl:max-w-[110px] truncate">
                  {user.role.replace("_", " ")}
                </span>
              </Link>
              <button
                type="button"
                onClick={logout}
                title="Sign out"
                aria-label="Sign out"
                className="hidden sm:inline-flex items-center justify-center rounded-xl border border-white/10 bg-white/5 p-2.5 text-[#b7b3a8] hover:text-white hover:bg-white/10 min-h-[44px] min-w-[44px] cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <Link
              href="/auth"
              prefetch={false}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#ff6b2c] px-3 sm:px-4 py-2 text-xs font-semibold text-[#08090c] hover:bg-[#ff7f47] transition min-h-[44px]"
            >
              <User className="h-3.5 w-3.5" />
              <span>Sign In</span>
            </Link>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="Toggle Menu"
            className="inline-flex lg:hidden items-center justify-center rounded-xl border border-white/15 bg-white/5 p-2.5 text-[#f5f1e8] min-h-[44px] min-w-[44px] cursor-pointer"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Nav Drawer */}
      {mobileOpen && (
        <div className="lg:hidden border-t border-white/10 bg-[#0d0f15] px-4 py-3 space-y-1">
          {NAV_LINKS.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-[#f5f1e8] hover:bg-white/8 min-h-[44px]"
              >
                <Icon className="h-4 w-4 text-[#ff6b2c]" />
                <span>{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              openConcierge("human");
            }}
            className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-[#22d3a6] hover:bg-[#22d3a6]/10 min-h-[44px] cursor-pointer"
          >
            <Headphones className="h-4 w-4" />
            <span>Open AI & Human Support Drawer</span>
          </button>
          {user && (
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                logout();
              }}
              className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-[#ef4444] hover:bg-[#ef4444]/10 min-h-[44px] cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              <span>Sign Out ({user.name})</span>
            </button>
          )}
        </div>
      )}
    </header>
  );
}
