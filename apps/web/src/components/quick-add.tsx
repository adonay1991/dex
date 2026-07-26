"use client";

import { DECISION_TYPES } from "@dex/core";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { type ActionState, createDecision } from "@/actions/decisions";
import { CopyLink } from "@/components/copy-link";
import {
  inputClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/form-styles";

// Capture-first (DESIGN §1/§6.4): one required field (title), everything else is later
// curation. The permalink shown on success IS part of the gesture — you paste it in chat.

const initial: ActionState = {};

/** Any component can open the panel: window.dispatchEvent(new Event("dex:quick-add")). */
export const QUICK_ADD_EVENT = "dex:quick-add";

export function QuickAdd({
  wsSlug,
  projects,
  defaultProject,
}: {
  wsSlug: string;
  projects: { slug: string; name: string }[];
  defaultProject?: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(createDecision, initial);
  const titleRef = useRef<HTMLInputElement>(null);
  const pathname = usePathname();

  // On a decision page the floating button sits on top of the rail's forms (evidence,
  // relations, share) and capture already has a home there — the thread composer. The
  // panel itself stays reachable with ⌘J and from any QuickAddTrigger.
  const hideFloatingButton = /\/d\/[^/]+$/.test(pathname ?? "");

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "j") {
        event.preventDefault();
        setOpen(true);
      }
      if (event.key === "Escape") setOpen(false);
    }
    function onOpen() {
      setOpen(true);
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener(QUICK_ADD_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener(QUICK_ADD_EVENT, onOpen);
    };
  }, []);

  // The panel exists to be typed into; focusing on open beats an autoFocus attribute
  // that would also steal focus on page load.
  useEffect(() => {
    if (open) titleRef.current?.focus();
  }, [open]);

  if (!open) {
    if (hideFloatingButton) return null;
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed right-6 bottom-6 z-40 rounded-full bg-neutral-100 px-4 py-2.5 text-sm font-medium text-neutral-950 shadow-lg hover:bg-white"
      >
        + Log decision
      </button>
    );
  }

  const done = state.ok && state.ref;

  return (
    <div className="fixed right-6 bottom-6 z-40 w-[26rem] max-w-[calc(100vw-3rem)] rounded-lg border border-neutral-700 bg-neutral-900 shadow-2xl">
      <div className="flex items-center justify-between border-b border-neutral-800 px-4 py-2.5">
        <h2 className="text-sm font-semibold">Log a decision</h2>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-sm text-neutral-500 hover:text-neutral-100"
          aria-label="Close"
        >
          ✕
        </button>
      </div>

      {done ? (
        <div className="space-y-3 p-4">
          <p className="text-sm">
            <span className="font-mono font-semibold">{state.ref}</span> logged.
          </p>
          {state.warning ? <p className="text-xs text-amber-400">{state.warning}</p> : null}
          <div className="flex flex-wrap items-center gap-2">
            {state.url ? <CopyLink url={state.url} /> : null}
            {state.path ? (
              <Link
                href={state.path}
                prefetch={false}
                className="rounded-md border border-neutral-700 px-2.5 py-1 text-xs font-medium text-neutral-300 hover:border-neutral-400 hover:text-neutral-100"
              >
                Open
              </Link>
            ) : null}
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-2.5 py-1 text-xs text-neutral-500 hover:text-neutral-200"
            >
              Close
            </button>
          </div>
        </div>
      ) : (
        <form action={action} className="space-y-3 p-4">
          <input type="hidden" name="ws" value={wsSlug} />

          <label className="block">
            <span className={labelClass}>Title (the only required field)</span>
            <input
              ref={titleRef}
              name="title"
              required
              minLength={3}
              maxLength={200}
              className={inputClass}
              placeholder="Restore same-campaign idempotency on lead ingest"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className={labelClass}>Project</span>
              <select
                name="projectSlug"
                required
                defaultValue={defaultProject ?? projects[0]?.slug ?? ""}
                className={inputClass}
              >
                {projects.length === 0 ? <option value="">No projects yet</option> : null}
                {projects.map((project) => (
                  <option key={project.slug} value={project.slug}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={labelClass}>Type</span>
              <select name="decisionType" defaultValue="other" className={inputClass}>
                {DECISION_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block">
            <span className={labelClass}>What was decided (optional)</span>
            <textarea name="statement" rows={3} maxLength={2000} className={inputClass} />
          </label>

          <label className="block">
            <span className={labelClass}>Review by (required for a workaround)</span>
            <input type="date" name="reviewBy" className={inputClass} />
          </label>

          {state.error ? <p className="text-sm text-red-400">{state.error}</p> : null}

          <div className="flex gap-2 pt-1">
            <button
              type="submit"
              name="initialStatus"
              value="draft"
              disabled={pending}
              className={secondaryButtonClass}
            >
              Save draft
            </button>
            <button
              type="submit"
              name="initialStatus"
              value="decided"
              disabled={pending}
              className={primaryButtonClass}
            >
              {pending ? "Saving…" : "Decided ✓"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
