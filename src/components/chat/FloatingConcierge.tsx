"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Maximize2, MessageSquare, X } from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";
import { DualConciergeCore } from "./DualConciergeCore";

export function FloatingConcierge() {
  const pathname = usePathname();
  const {
    conciergeOpen,
    setConciergeOpen,
    conciergeInitialChannel,
    openConcierge,
  } = useCorso();

  const onDedicatedChatPage =
    pathname === "/support" || pathname === "/agent-console";

  if (onDedicatedChatPage && !conciergeOpen) {
    return null;
  }

  return (
    <>
      {!conciergeOpen && (
        <button
          type="button"
          onClick={() => openConcierge("ai")}
          aria-label="Open AI and Human Support Concierge"
          className="fixed bottom-4 right-4 z-40 inline-flex items-center gap-2 rounded-full sm:rounded-2xl border border-[#ff6b2c]/45 bg-[#12151e]/95 p-3.5 sm:px-4 sm:py-3 text-xs font-semibold text-[#f5f1e8] shadow-2xl ember-glow backdrop-blur-xl hover:bg-[#1a1f2c] transition min-h-[48px] min-w-[48px] cursor-pointer"
        >
          <span className="relative flex h-2.5 w-2.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#22d3a6] opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#22d3a6]" />
          </span>
          <MessageSquare className="h-4 w-4 text-[#ff6b2c]" />
          <span className="hidden sm:inline">AI & Human Chat</span>
        </button>
      )}

      {conciergeOpen && (
        <div
          className="fixed bottom-4 right-4 z-50 flex h-[600px] max-h-[85vh] w-[calc(100vw-2rem)] sm:w-[410px] flex-col overflow-hidden rounded-3xl border border-white/15 bg-[#0c0e14] shadow-2xl"
          role="dialog"
          aria-label="CORSO AI and Human Concierge"
        >
          <div className="flex items-center justify-between border-b border-white/10 bg-[#12151f] px-4 py-3">
            <div>
              <div className="font-display text-sm font-semibold text-[#f5f1e8]">
                CORSO Dual Concierge
              </div>
              <div className="font-mono-tech text-[10px] text-[#22d3a6] uppercase tracking-wider">
                AI Assistant + Human Support Desk
              </div>
            </div>
            <div className="flex items-center gap-1">
              <Link
                href="/support"
                onClick={() => setConciergeOpen(false)}
                title="Open full support workspace"
                className="rounded-lg p-2 text-[#b7b3a8] hover:text-white hover:bg-white/10"
              >
                <Maximize2 className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={() => setConciergeOpen(false)}
                aria-label="Close concierge"
                className="rounded-lg p-2 text-[#b7b3a8] hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0">
            <DualConciergeCore
              key={conciergeInitialChannel}
              initialChannel={conciergeInitialChannel}
              compact
              onNavigate={() => setConciergeOpen(false)}
            />
          </div>
        </div>
      )}
    </>
  );
}
