"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, Menu, ShoppingBag, X } from "lucide-react";
import { useState } from "react";
import { useCorso } from "@/components/providers/CorsoProvider";

const NAV_LINKS = [
  { href: "/explore", label: "Menu" },
  { href: "/orders", label: "Orders" },
  { href: "/support", label: "Help" },
  { href: "/ops", label: "Operations" },
  { href: "/ml-gates", label: "Predictions" },
  { href: "/security", label: "Security" },
];

export function Navbar() {
  const pathname = usePathname();
  const { user, cartCount, setCartOpen, logout } = useCorso();
  const [openOn, setOpenOn] = useState<string | null>(null);
  // The menu belongs to the page it was opened on, so following a link closes it.
  const mobileOpen = openOn === pathname;
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-paper">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:bg-ink focus:px-4 focus:py-3 focus:text-paper">
        Skip to content
      </a>
      <div className="wrap flex h-16 items-center gap-6">
        <Link href="/" prefetch={false} aria-label="CORSO, home" className="shrink-0 text-[1.375rem] font-[800] leading-none tracking-[-0.055em] [font-stretch:122%]">
          CORSO
        </Link>

        <nav aria-label="Main" className="hidden flex-1 items-center gap-1 lg:flex">
          {NAV_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              prefetch={false}
              aria-current={isActive(item.href) ? "page" : undefined}
              className="relative px-2.5 py-3 text-[0.9375rem] text-ink-2 transition-colors hover:text-ink aria-[current=page]:font-semibold aria-[current=page]:text-ink aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-2.5 aria-[current=page]:after:bottom-[-10px] aria-[current=page]:after:h-0.5 aria-[current=page]:after:bg-ink"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {user ? (
            <>
              <Link href="/auth" className="hidden min-h-11 items-center gap-2 px-2 text-[0.9375rem] sm:inline-flex">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: user.avatarColor }} aria-hidden="true" />
                <span className="max-w-[10rem] truncate font-medium">{user.name}</span>
              </Link>
              <button type="button" onClick={logout} aria-label="Sign out" className="hidden min-h-11 min-w-11 cursor-pointer items-center justify-center text-ink-2 hover:text-ink sm:inline-flex">
                <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            </>
          ) : (
            <Link href="/auth" prefetch={false} className="inline-flex min-h-11 items-center px-3 text-[0.9375rem] font-medium hover:underline">
              Sign in
            </Link>
          )}
          <button type="button" onClick={() => setCartOpen(true)} aria-label={`Open bag, ${cartCount} ${cartCount === 1 ? "item" : "items"}`} className="btn btn-ink min-h-11 px-3.5">
            <ShoppingBag className="h-[18px] w-[18px]" aria-hidden="true" />
            <span className="tabular-nums">{cartCount}</span>
          </button>
          <button
            type="button"
            onClick={() => setOpenOn(mobileOpen ? null : pathname)}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center lg:hidden"
          >
            {mobileOpen ? <X className="h-6 w-6" aria-hidden="true" /> : <Menu className="h-6 w-6" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav aria-label="Main" className="absolute inset-x-0 top-full border-b border-line bg-paper px-[var(--gutter)] pb-6 pt-2 shadow-xl lg:hidden">
          {NAV_LINKS.map((item) => (
            <Link key={item.href} href={item.href} prefetch={false} className="flex min-h-13 items-center border-b border-line text-xl font-semibold tracking-tight">
              {item.label}
            </Link>
          ))}
          {user && (
            <button type="button" onClick={logout} className="mt-4 min-h-11 cursor-pointer text-ink-2 underline underline-offset-4">
              Sign out {user.name}
            </button>
          )}
        </nav>
      )}
    </header>
  );
}
