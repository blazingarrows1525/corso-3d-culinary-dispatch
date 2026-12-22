"use client";

import dynamic from "next/dynamic";
import React from "react";
import { CorsoProvider, useCorso } from "@/components/providers/CorsoProvider";
import { Footer } from "./Footer";
import { Navbar } from "./Navbar";

const LazyObservabilityProvider = dynamic(
  () => import("@/components/providers/ObservabilityProvider").then((m) => m.ObservabilityProvider),
  { ssr: false }
);

const LazyFloatingConcierge = dynamic(
  () => import("@/components/chat/FloatingConcierge").then((m) => m.FloatingConcierge),
  { ssr: false }
);

const LazyCartDrawer = dynamic(
  () => import("./CartDrawer").then((m) => m.CartDrawer),
  { ssr: false }
);

const LazyDishInspectorModal = dynamic(
  () => import("./DishInspectorModal").then((m) => m.DishInspectorModal),
  { ssr: false }
);

function ConditionalOverlays() {
  const { cartOpen, inspectedDish } = useCorso();
  return (
    <>
      {cartOpen ? <LazyCartDrawer /> : null}
      {inspectedDish ? <LazyDishInspectorModal /> : null}
      <LazyFloatingConcierge />
    </>
  );
}

export function AppShell({ maybeSignedIn, children }: { maybeSignedIn: boolean; children: React.ReactNode }) {
  return (
    <CorsoProvider maybeSignedIn={maybeSignedIn}>
      <LazyObservabilityProvider />
      <div className="flex min-h-screen flex-col">
        <Navbar />
        <main id="main" className="flex-1">{children}</main>
        <Footer />
        <ConditionalOverlays />
      </div>
    </CorsoProvider>
  );
}
