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
          className="btn btn-ink fixed bottom-4 right-4 z-30 shadow-lg"
        >
          <MessageSquare className="h-[18px] w-[18px]" aria-hidden="true" />
          Help
        </button>
      )}

      {conciergeOpen && (
        <div
          className="fixed bottom-4 right-4 z-50 flex h-[600px] max-h-[85vh] w-[calc(100vw-2rem)] sm:w-[410px] flex-col overflow-hidden rounded-3xl border border-line bg-paper-2 shadow-2xl"
          role="dialog"
          aria-label="Help chat"
        >
          <div className="flex items-center justify-between border-b border-line bg-card px-4 py-3">
            <div>
              <div className="font-display text-sm font-semibold text-ink">
                Help
              </div>
              <div className="font-mono-tech text-xs text-ok  ">
                The assistant first, a person when you need one
              </div>
            </div>
            <div className="flex items-center gap-1">
              <Link
                href="/support"
                onClick={() => setConciergeOpen(false)}
                title="Open full support workspace"
                className="rounded-lg p-2 text-ink-2 hover:text-ink hover:bg-ink/10"
              >
                <Maximize2 className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={() => setConciergeOpen(false)}
                aria-label="Close concierge"
                className="rounded-lg p-2 text-ink-2 hover:text-ink hover:bg-ink/10 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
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
