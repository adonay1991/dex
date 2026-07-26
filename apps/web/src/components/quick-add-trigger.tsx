"use client";

import { QUICK_ADD_EVENT } from "@/components/quick-add";
import { primaryButtonClass } from "@/components/ui";

/** Opens the quick-add panel mounted in the workspace layout (empty states, CTAs). */
export function QuickAddTrigger({
  children = "Record a decision",
  className,
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(QUICK_ADD_EVENT))}
      className={className ?? primaryButtonClass}
    >
      {children}
    </button>
  );
}
