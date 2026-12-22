"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Maximize2, MessageSquare, X } from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";

const LazyDualConciergeCore = dynamic(
  () => import("./DualConciergeCore").then((m) => m.DualConciergeCore),
  { ssr: false }
);

export function FloatingConcierge() {
  const pathname = usePathname();
  const {
    conciergeOpen,
    setConciergeOpen,
    conciergeInitialChannel,
    openConcierge,
  } = useCorso();

  // Two of these pages are the chat itself. On the landing page the button would sit on the story, and Help is in the menu.
  const withoutButton = pathname === "/" || pathname === "/support" || pathname === "/agent-console";

  if (withoutButton && !conciergeOpen) {
    return null;
  }

  return (
    <>
      {!conciergeOpen && (
        <button
          type="button"
          onClick={() => openConcierge("ai")}
          className="btn btn-ink fixed bottom-4 right-4 z-30 shadow-lg max-sm:w-12 max-sm:px-0!"
        >
          <MessageSquare className="h-[18px] w-[18px]" aria-hidden="true" />
          <span className="max-sm:sr-only">Help</span>
        </button>
      )}

      {conciergeOpen && (
        <div
          className="fixed bottom-3 right-3 z-50 flex h-[640px] max-h-[88dvh] w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-2xl border border-line-strong bg-card shadow-2xl sm:w-[420px]"
          role="dialog"
          aria-label="Help chat"
        >
          <div className="flex items-center gap-1 bg-ink py-1.5 pl-4 pr-1.5 text-white">
            <strong className="flex-1 text-lg">Help</strong>
            <Link href="/support" onClick={() => setConciergeOpen(false)} aria-label="Open the help page" className="grid h-11 w-11 place-items-center rounded-lg hover:bg-white/15">
              <Maximize2 className="h-[18px] w-[18px]" aria-hidden="true" />
            </Link>
            <button type="button" onClick={() => setConciergeOpen(false)} aria-label="Close help" className="grid h-11 w-11 cursor-pointer place-items-center rounded-lg hover:bg-white/15">
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 min-h-0">
            <LazyDualConciergeCore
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
