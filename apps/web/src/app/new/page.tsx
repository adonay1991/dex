"use client";

import { useActionState } from "react";
import { type CreateWorkspaceState, createWorkspace } from "./actions";

const initial: CreateWorkspaceState = {};

const inputClass =
  "w-full rounded-md border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm outline-none focus:border-neutral-400";

export default function NewWorkspacePage() {
  const [state, action, pending] = useActionState(createWorkspace, initial);

  return (
    <main className="flex min-h-full items-center justify-center p-8">
      <form action={action} className="w-full max-w-sm space-y-4">
        <div>
          <h1 className="text-lg font-semibold">Create your workspace</h1>
          <p className="mt-1 text-sm text-neutral-400">
            A workspace holds projects; each project holds its decisions.
          </p>
        </div>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-neutral-400">Workspace name</span>
          <input name="workspaceName" required className={inputClass} placeholder="Atlax" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-neutral-400">Workspace slug</span>
          <input name="workspaceSlug" required className={inputClass} placeholder="atlax" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-neutral-400">First project</span>
          <input name="projectName" required className={inputClass} placeholder="Casara" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-neutral-400">Project slug</span>
          <input name="projectSlug" required className={inputClass} placeholder="casara" />
        </label>

        {state.error ? <p className="text-sm text-red-400">{state.error}</p> : null}

        <button
          type="submit"
          disabled={pending}
          className="w-full rounded-md bg-neutral-100 px-3 py-2 text-sm font-medium text-neutral-950 hover:bg-white disabled:opacity-50"
        >
          {pending ? "Creating…" : "Create workspace"}
        </button>
      </form>
    </main>
  );
}
