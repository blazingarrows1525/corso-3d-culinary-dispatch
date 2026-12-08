"use client";

import React from "react";
import { CorsoProvider } from "@/components/providers/CorsoProvider";
import { ObservabilityProvider } from "@/components/providers/ObservabilityProvider";
import { Navbar } from "./Navbar";
import { CartDrawer } from "./CartDrawer";
import { DishInspectorModal } from "./DishInspectorModal";
import { FloatingConcierge } from "@/components/chat/FloatingConcierge";

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <CorsoProvider>
      <ObservabilityProvider />
      <div className="flex min-h-screen flex-col">
        <Navbar />
        <main className="flex-1">{children}</main>
        <CartDrawer />
        <DishInspectorModal />
        <FloatingConcierge />
      </div>
    </CorsoProvider>
  );
}
