import type { DecisionType } from "@dex/core";
import type { Depth } from "@/lib/graph";

// Every choice on this page lives in the URL, in a fixed order, so a view of the archive
// can be pasted into a chat and open the same picture for whoever reads it.

export interface CanvasQuery {
  project?: string | null;
  type?: DecisionType | null;
  /** Hide records that are closed. */
  live?: boolean;
  /** Keep records that carry no relation. */
  unlinked?: boolean;
  /** A decision ref, e.g. "DEC-3". */
  focus?: string | null;
  depth?: Depth;
}

export function canvasHref(base: string, query: CanvasQuery): string {
  const params = new URLSearchParams();
  if (query.project) params.set("project", query.project);
  if (query.type) params.set("type", query.type);
  if (query.live) params.set("live", "1");
  if (query.unlinked) params.set("unlinked", "1");
  if (query.focus) {
    params.set("focus", query.focus);
    if (query.depth && query.depth !== 1) params.set("depth", String(query.depth));
  }
  const search = params.toString();
  return search ? `${base}?${search}` : base;
}

export function parseDepth(value: string | undefined): Depth {
  if (value === "all") return "all";
  if (value === "2") return 2;
  return 1;
}

export const DEPTH_OPTIONS: { value: Depth; label: string }[] = [
  { value: 1, label: "1 hop" },
  { value: 2, label: "2 hops" },
  { value: "all", label: "whole chain" },
];
