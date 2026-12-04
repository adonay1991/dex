"use client";

import { DECISION_TYPES } from "@dex/core";
import { usePathname } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { type ActionState, createDecision } from "@/actions/decisions";
import { CopyLink } from "@/components/copy-link";
import { Link } from "@/components/link";
import { buttonClass, fieldClass, fieldLabelClass, primaryButtonClass } from "@/components/ui";
import { useDict } from "@/i18n/provider";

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
  const pathname = usePathname();
  const dict = useDict();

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
  // Health carries its own trigger in the header: on a phone the column reaches the right
  // edge and the fixed button sat squarely on the text of a consequence.
  const onHealth = here === `/${wsSlug}/health`;
  const hideFloatingButton = onDecisionPage || onTimeline || onCanvas || onHealth;

  // File where the reader is standing. With a single project the fallback to the first one
  // was invisible; from a second project's timeline it would file the capture on the wrong
  // shelf without saying so.
  const hereProject = projects.find((p) => here.startsWith(`/${wsSlug}/${p.slug}`))?.slug;
  const preselected = hereProject ?? defaultProject;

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

  if (!open) {
    if (hideFloatingButton) return null;
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed right-5 bottom-5 z-40 rounded-[3px] bg-stamp px-4 py-2.5 text-sm font-medium text-paper shadow-lg transition-colors hover:bg-stamp-soft"
      >
        {dict.common.recordADecision}
      </button>
    );
  }

  // A fresh QuickAddPanel instance per open: useActionState's result otherwise outlives
  // the close, because QuickAdd itself lives in the workspace layout and never unmounts
  // across navigation. Mounting the form (and its action state) only while `open` is
  // true means closing always throws the previous result away, so ⌘J → title → Enter is
  // repeatable without a reload.
  return (
    <QuickAddPanel
      wsSlug={wsSlug}
      projects={projects}
      defaultProject={preselected}
      onClose={() => setOpen(false)}
    />
  );
}

function QuickAddPanel({
  wsSlug,
  projects,
  defaultProject,
  onClose,
}: {
  wsSlug: string;
  projects: { slug: string; name: string }[];
  defaultProject?: string;
  onClose: () => void;
}) {
  const [state, action, pending] = useActionState(createDecision, initial);
  const titleRef = useRef<HTMLInputElement>(null);
  const dict = useDict();
  const { quickAdd } = dict.shell;

  // The panel exists to be typed into; focusing on mount beats an autoFocus attribute
  // that would also steal focus on page load. Runs once — this component only exists
  // while the panel is open.
  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  const done = state.ok && state.ref;

  return (
    <div className="fixed right-5 bottom-5 z-40 flex max-h-[calc(100vh-2.5rem)] w-[26rem] max-w-[calc(100vw-2.5rem)] flex-col overflow-hidden rounded-[3px] border border-paper-line bg-paper shadow-2xl">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-paper-line px-4 py-2.5">
        <h2 className="font-display text-lg leading-none">{dict.common.recordADecision}</h2>
        <button
          type="button"
          onClick={onClose}
          className="text-sm text-ink-soft transition-colors hover:text-ink"
          aria-label={dict.common.close}
        >
          ✕
        </button>
      </div>

      <div className="min-h-0 overflow-y-auto">
        {done ? (
          <div className="space-y-3 p-4">
            <p className="font-display text-base">
              <span className="font-mono text-sm">{state.ref}</span> {quickAdd.filed}
            </p>
            {state.warning ? <p className="text-xs text-ink-challenged">{state.warning}</p> : null}
            <div className="flex flex-wrap items-center gap-2">
              {state.url ? <CopyLink url={state.url} className={buttonClass} /> : null}
              {state.path ? (
                <Link href={state.path} prefetch={false} className={buttonClass}>
                  {dict.common.open}
                </Link>
              ) : null}
              <button
                type="button"
                onClick={onClose}
                className="px-1.5 py-1.5 text-xs text-ink-soft transition-colors hover:text-ink"
              >
                {dict.common.close}
              </button>
            </div>
          </div>
        ) : (
          <form action={action} className="space-y-3 p-4">
            <input type="hidden" name="ws" value={wsSlug} />

            <label className="block">
              <span className={fieldLabelClass}>{quickAdd.titleLabel}</span>
              <input
                ref={titleRef}
                name="title"
                required
                minLength={3}
                maxLength={200}
                className={fieldClass}
                placeholder={quickAdd.titlePlaceholder}
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className={fieldLabelClass}>{quickAdd.project}</span>
                <select
                  name="projectSlug"
                  required
                  defaultValue={defaultProject ?? projects[0]?.slug ?? ""}
                  className={fieldClass}
                >
                  {projects.length === 0 ? <option value="">{quickAdd.noProjects}</option> : null}
                  {projects.map((project) => (
                    <option key={project.slug} value={project.slug}>
                      {project.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={fieldLabelClass}>{quickAdd.type}</span>
                <select name="decisionType" defaultValue="other" className={fieldClass}>
                  {DECISION_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {dict.decisionTypes[type]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block">
              <span className={fieldLabelClass}>{quickAdd.statement}</span>
              <textarea name="statement" rows={3} maxLength={2000} className={fieldClass} />
            </label>

            <label className="block">
              <span className={fieldLabelClass}>{quickAdd.workUnit}</span>
              <input
                name="workUnit"
                maxLength={300}
                autoComplete="off"
                spellCheck={false}
                className={`${fieldClass} font-mono`}
                placeholder={quickAdd.workUnitPlaceholder}
              />
            </label>

            <label className="block">
              <span className={fieldLabelClass}>{quickAdd.reviewBy}</span>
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
                {pending ? quickAdd.filing : quickAdd.fileAsDecided}
              </button>
              <button
                type="submit"
                name="initialStatus"
                value="draft"
                disabled={pending}
                className={buttonClass}
              >
                {quickAdd.saveAsDraft}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
