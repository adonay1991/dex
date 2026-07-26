"use client";

import { QUICK_ADD_EVENT } from "@/components/quick-add";

/** Opens the quick-add panel mounted in the workspace layout (empty states, CTAs). */
export function QuickAddTrigger({
  children = "+ Log decision",
  className,
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(QUICK_ADD_EVENT))}
      className={
        className ??
        "rounded-md bg-neutral-100 px-3 py-1.5 text-sm font-medium text-neutral-950 hover:bg-white"
      }
    >
      {children}
    </button>
  );
}
