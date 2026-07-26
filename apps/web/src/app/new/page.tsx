"use client";

import { useActionState } from "react";
import { fieldClass, fieldLabelClass, primaryButtonClass, Rule } from "@/components/ui";
import { type CreateWorkspaceState, createWorkspace } from "./actions";

const initial: CreateWorkspaceState = {};

export default function NewWorkspacePage() {
  const [state, action, pending] = useActionState(createWorkspace, initial);

  return (
    <main className="flex min-h-full items-center justify-center px-5 py-12">
      <form action={action} className="w-full max-w-sm">
        <h1 className="font-display text-3xl leading-tight tracking-tight">
          Create your workspace
        </h1>
        <p className="mt-2 text-sm text-ink-soft">
          A workspace holds projects; each project holds its decisions. Decisions are numbered
          <span className="font-mono"> DEC-1</span>, <span className="font-mono">DEC-2</span> across
          the whole workspace.
        </p>

        <Rule className="my-7" />

        <div className="space-y-4">
          <label className="block">
            <span className={fieldLabelClass}>Workspace name</span>
            <input name="workspaceName" required className={fieldClass} placeholder="Atlax" />
          </label>
          <label className="block">
            <span className={fieldLabelClass}>Workspace slug</span>
            <input name="workspaceSlug" required className={fieldClass} placeholder="atlax" />
          </label>
          <label className="block">
            <span className={fieldLabelClass}>First project</span>
            <input name="projectName" required className={fieldClass} placeholder="Casara" />
          </label>
          <label className="block">
            <span className={fieldLabelClass}>Project slug</span>
            <input name="projectSlug" required className={fieldClass} placeholder="casara" />
          </label>

          {state.error ? <p className="text-sm text-ink-challenged">{state.error}</p> : null}

          <button
            type="submit"
            disabled={pending}
            className={`${primaryButtonClass} w-full justify-center px-4 py-2 text-sm`}
          >
            {pending ? "Creating…" : "Create workspace"}
          </button>
        </div>
      </form>
    </main>
  );
}
