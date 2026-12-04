"use client";

import { WORK_UNIT_KINDS } from "@dex/core";
import { useActionState } from "react";
import { fieldClass, fieldLabelClass, primaryButtonClass } from "@/components/ui";
import { useDict } from "@/i18n/provider";
import { type CreateProjectState, createProject } from "./actions";

const initial: CreateProjectState = {};

export function ProjectForm({ workspaceSlug }: { workspaceSlug: string }) {
  const dict = useDict();
  const { projects } = dict.settings;
  const [state, action, pending] = useActionState(createProject, initial);

  return (
    <form action={action} className="max-w-xl space-y-3">
      <input type="hidden" name="workspaceSlug" value={workspaceSlug} />

      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-48 flex-1">
          <span className={fieldLabelClass}>{projects.name}</span>
          <input
            name="name"
            required
            maxLength={100}
            className={fieldClass}
            placeholder={projects.namePlaceholder}
          />
        </label>
        <label className="min-w-40">
          <span className={fieldLabelClass}>{projects.slug}</span>
          <input
            name="slug"
            required
            minLength={2}
            maxLength={50}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            className={fieldClass}
            placeholder={projects.slugPlaceholder}
          />
        </label>
      </div>

      <label className="block">
        <span className={fieldLabelClass}>{projects.description}</span>
        <input name="description" maxLength={500} className={fieldClass} />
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

      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? projects.submitting : projects.submit}
        </button>
        {state.error ? <p className="text-sm text-ink-challenged">{state.error}</p> : null}
      </div>
    </form>
  );
}
