"use client";

import { useCorso } from "@/components/providers/CorsoProvider";

export function HelpActions() {
  const { openConcierge } = useCorso();
  return (
    <div className="flex flex-wrap gap-3">
      <button type="button" className="btn btn-paper" onClick={() => openConcierge("ai")}>
        Ask the assistant
      </button>
      <button type="button" className="btn border border-white/50 text-white hover:bg-white/10" onClick={() => openConcierge("human")}>
        Message a person
      </button>
    </div>
  );
}
