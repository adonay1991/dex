"use client";

import { useActionState } from "react";
import { fieldClass, fieldLabelClass, primaryButtonClass } from "@/components/ui";
import { type CreateProjectState, createProject } from "./actions";

const initial: CreateProjectState = {};

export function ProjectForm({ workspaceSlug }: { workspaceSlug: string }) {
  const [state, action, pending] = useActionState(createProject, initial);

  return (
    <form action={action} className="max-w-xl space-y-3">
      <input type="hidden" name="workspaceSlug" value={workspaceSlug} />

      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-48 flex-1">
          <span className={fieldLabelClass}>Name</span>
          <input name="name" required maxLength={100} className={fieldClass} placeholder="Casara" />
        </label>
        <label className="min-w-40">
          <span className={fieldLabelClass}>Slug — it lives in the URL</span>
          <input
            name="slug"
            required
            minLength={2}
            maxLength={50}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            className={fieldClass}
            placeholder="casara"
          />
        </label>
      </div>

      <label className="block">
        <span className={fieldLabelClass}>What it covers — optional</span>
        <input name="description" maxLength={500} className={fieldClass} />
      </label>

      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Opening…" : "Open project"}
        </button>
        {state.error ? <p className="text-sm text-ink-challenged">{state.error}</p> : null}
      </div>
    </form>
  );
}
