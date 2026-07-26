"use client";

import { useState } from "react";
import { buttonClass } from "@/components/ui";
import { useDict } from "@/i18n/provider";

/**
 * The permalink is the point of the product (DESIGN §1): copying it is a first-class
 * action everywhere it appears.
 *
 * `label` is read from the dictionary instead of being defaulted in the signature, so the
 * common case is already in the reader's language; a caller only passes one when it is
 * copying something other than the permalink.
 */
export function CopyLink({
  url,
  label,
  className,
}: {
  url: string;
  label?: string;
  className?: string;
}) {
  const dict = useDict();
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
      {copied ? `${dict.common.copied} ✓` : (label ?? dict.common.copyLink)}
    </button>
  );
}
