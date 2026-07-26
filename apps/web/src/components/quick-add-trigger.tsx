"use client";

import { QUICK_ADD_EVENT } from "@/components/quick-add";
import { primaryButtonClass } from "@/components/ui";
import { useDict } from "@/i18n/provider";

/** Opens the quick-add panel mounted in the workspace layout (empty states, CTAs). */
export function QuickAddTrigger({
  children,
  className,
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  const dict = useDict();

  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(QUICK_ADD_EVENT))}
      className={className ?? primaryButtonClass}
    >
      {children ?? dict.common.recordADecision}
    </button>
  );
}
