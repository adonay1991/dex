"use client";

import { useState } from "react";
import { buttonClass } from "@/components/ui";

/**
 * The permalink is the point of the product (DESIGN §1): copying it is a first-class
 * action everywhere it appears.
 */
export function CopyLink({
  url,
  label = "Copy link",
  className,
}: {
  url: string;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button type="button" onClick={copy} title={url} className={className ?? buttonClass}>
      {copied ? "Copied ✓" : label}
    </button>
  );
}
