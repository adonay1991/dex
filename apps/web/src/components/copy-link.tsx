"use client";

import { useState } from "react";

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
    <button
      type="button"
      onClick={copy}
      title={url}
      className={
        className ??
        "rounded-md border border-neutral-700 px-2.5 py-1 text-xs font-medium text-neutral-300 hover:border-neutral-400 hover:text-neutral-100"
      }
    >
      {copied ? "Copied ✓" : label}
    </button>
  );
}
