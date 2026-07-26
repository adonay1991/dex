"use client";

import { DECISION_TYPES } from "@dex/core";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { type ActionState, createDecision } from "@/actions/decisions";
import { CopyLink } from "@/components/copy-link";
import { buttonClass, fieldClass, fieldLabelClass, primaryButtonClass } from "@/components/ui";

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

  // The floating button is for pages with no capture of their own. Where one already
  // exists — the timeline's header CTA, the decision thread's composer — it only covers
  // rows and offers a second door to the same room. The canvas is excluded for a
  // different reason: it is a pannable surface, so a fixed button always sits on top of
  // some node. ⌘J and any QuickAddTrigger keep capture omnipresent regardless
  // (DESIGN §6.4).
  const here = pathname ?? "";
  const onDecisionPage = /\/d\/[^/]+$/.test(here);
  const onTimeline = projects.some((p) => here === `/${wsSlug}/${p.slug}`);
  const onCanvas = here === `/${wsSlug}/canvas`;
  const hideFloatingButton = onDecisionPage || onTimeline || onCanvas;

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
        className="fixed right-5 bottom-5 z-40 rounded-[3px] bg-stamp px-4 py-2.5 text-sm font-medium text-paper shadow-lg transition-colors hover:bg-stamp-soft"
      >
        Record a decision
      </button>
    );
  }

  const done = state.ok && state.ref;

  return (
    <div className="fixed right-5 bottom-5 z-40 w-[26rem] max-w-[calc(100vw-2.5rem)] rounded-[3px] border border-paper-line bg-paper shadow-2xl">
      <div className="flex items-center justify-between gap-3 border-b border-paper-line px-4 py-2.5">
        <h2 className="font-display text-lg leading-none">Record a decision</h2>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-sm text-ink-soft transition-colors hover:text-ink"
          aria-label="Close"
        >
          ✕
        </button>
      </div>

      {done ? (
        <div className="space-y-3 p-4">
          <p className="font-display text-base">
            <span className="font-mono text-sm">{state.ref}</span> is on the record.
          </p>
          {state.warning ? <p className="text-xs text-ink-challenged">{state.warning}</p> : null}
          <div className="flex flex-wrap items-center gap-2">
            {state.url ? <CopyLink url={state.url} className={buttonClass} /> : null}
            {state.path ? (
              <Link href={state.path} prefetch={false} className={buttonClass}>
                Open
              </Link>
            ) : null}
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-1.5 py-1.5 text-xs text-ink-soft transition-colors hover:text-ink"
            >
              Close
            </button>
          </div>
        </div>
      ) : (
        <form action={action} className="space-y-3 p-4">
          <input type="hidden" name="ws" value={wsSlug} />

          <label className="block">
            <span className={fieldLabelClass}>Title — the only required field</span>
            <input
              ref={titleRef}
              name="title"
              required
              minLength={3}
              maxLength={200}
              className={fieldClass}
              placeholder="Restore same-campaign idempotency on lead ingest"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className={fieldLabelClass}>Project</span>
              <select
                name="projectSlug"
                required
                defaultValue={defaultProject ?? projects[0]?.slug ?? ""}
                className={fieldClass}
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
              <span className={fieldLabelClass}>Type</span>
              <select name="decisionType" defaultValue="other" className={fieldClass}>
                {DECISION_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block">
            <span className={fieldLabelClass}>What was decided</span>
            <textarea name="statement" rows={3} maxLength={2000} className={fieldClass} />
          </label>

          <label className="block">
            <span className={fieldLabelClass}>Review by — required for a workaround</span>
            <input type="date" name="reviewBy" className={fieldClass} />
          </label>

          {state.error ? <p className="text-sm text-ink-challenged">{state.error}</p> : null}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              name="initialStatus"
              value="decided"
              disabled={pending}
              className={primaryButtonClass}
            >
              {pending ? "Filing…" : "File as decided"}
            </button>
            <button
              type="submit"
              name="initialStatus"
              value="draft"
              disabled={pending}
              className={buttonClass}
            >
              Save as draft
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
