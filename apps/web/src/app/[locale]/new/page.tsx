"use client";

import { WORK_UNIT_KINDS } from "@dex/core";
import { useActionState } from "react";
import { fieldClass, fieldLabelClass, primaryButtonClass, Rule } from "@/components/ui";
import { useDict } from "@/i18n/provider";
import { type CreateWorkspaceState, createWorkspace } from "./actions";

const initial: CreateWorkspaceState = {};

export default function NewWorkspacePage() {
  const dict = useDict();
  const { newWorkspace } = dict.shell;
  const [state, action, pending] = useActionState(createWorkspace, initial);

  return (
    <main className="flex min-h-full items-center justify-center px-5 py-12">
      <form action={action} className="w-full max-w-sm">
        <h1 className="font-display text-3xl leading-tight tracking-tight">{newWorkspace.title}</h1>
        {/* The two dockets are examples, not data: they stay in mono in the middle of the
            sentence, which is the reason this line is written as two keys. */}
        <p className="mt-2 text-sm text-ink-soft">
          {newWorkspace.intro} {newWorkspace.numberingBefore}
          <span className="font-mono"> DEC-1</span>, <span className="font-mono">DEC-2</span>{" "}
          {newWorkspace.numberingAfter}
        </p>

        <Rule className="my-7" />

        <div className="space-y-4">
          <label className="block">
            <span className={fieldLabelClass}>{newWorkspace.workspaceName}</span>
            <input name="workspaceName" required className={fieldClass} placeholder="Atlax" />
          </label>
          <label className="block">
            <span className={fieldLabelClass}>{newWorkspace.workspaceSlug}</span>
            <input name="workspaceSlug" required className={fieldClass} placeholder="atlax" />
          </label>
          <label className="block">
            <span className={fieldLabelClass}>{newWorkspace.firstProject}</span>
            <input name="projectName" required className={fieldClass} placeholder="Casara" />
          </label>
          <label className="block">
            <span className={fieldLabelClass}>{newWorkspace.projectSlug}</span>
            <input name="projectSlug" required className={fieldClass} placeholder="casara" />
          </label>
          <label className="block">
            <span className={fieldLabelClass}>{dict.common.workUnitKind}</span>
            <select name="workUnitKind" defaultValue="slug" className={fieldClass}>
              {WORK_UNIT_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {dict.common.workUnitKinds[kind]}
                </option>
              ))}
            </select>
          </label>

          {state.error ? <p className="text-sm text-ink-challenged">{state.error}</p> : null}

          <button
            type="submit"
            disabled={pending}
            className={`${primaryButtonClass} w-full justify-center px-4 py-2 text-sm`}
          >
            {pending ? newWorkspace.creating : newWorkspace.submit}
          </button>
        </div>
      </form>
    </main>
  );
}
