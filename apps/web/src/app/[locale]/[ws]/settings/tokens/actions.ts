"use server";

import { AGENT_TOKEN_SCOPES } from "@dex/core";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getRequestDictionary } from "@/i18n/server";
import { generateApiToken } from "@/lib/api/token-crypto";
import { createClient } from "@/lib/supabase/server";

// Token management runs on the SESSION client: RLS ("own tokens creatable") is what
// binds a token to its creator, not this code.

/** Human PATs get the full CLI scope set (DESIGN §3); agent tokens get `capture` only. */
const PERSONAL_TOKEN_SCOPES = ["decisions:read", "decisions:write", "extract:run"] as const;

/** Built per request: the validation messages are read by a person, so they are translated. */
function createTokenSchema(copy: { nameRequired: string }) {
  return z.object({
    name: z.string().min(1, { error: copy.nameRequired }).max(100),
    kind: z.enum(["personal", "agent"]),
    workspaceSlug: z.string().min(1),
  });
}

export interface TokenState {
  error?: string;
  /** Shown once, never stored in plaintext. */
  createdToken?: string;
  createdName?: string;
}

export async function createToken(_prev: TokenState, formData: FormData): Promise<TokenState> {
  const { errors } = (await getRequestDictionary()).settings.tokens;
  const parsed = createTokenSchema(errors).safeParse({
    name: formData.get("name"),
    kind: formData.get("kind"),
    workspaceSlug: formData.get("workspaceSlug"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? errors.invalidInput };
  const { name, kind, workspaceSlug } = parsed.data;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: errors.notSignedIn };

  const { data: workspace } = await supabase
    .from("workspace")
    .select("id")
    .eq("slug", workspaceSlug)
    .maybeSingle();
  if (!workspace) return { error: errors.workspaceNotFound };

  const token = generateApiToken(kind);
  const { error } = await supabase.from("api_token").insert({
    user_id: user.id,
    // An agent token is bound to the workspace it was created in — that binding is
    // enforced again in RLS through the workspace_scope JWT claim.
    workspace_id: kind === "agent" ? workspace.id : null,
    name,
    kind,
    token_prefix: token.prefix,
    token_hash: token.hash,
    scopes: kind === "agent" ? [...AGENT_TOKEN_SCOPES] : [...PERSONAL_TOKEN_SCOPES],
    expires_at: token.expiresAt,
  });
  if (error) return { error: error.message };

  revalidatePath(`/${workspaceSlug}/settings/tokens`);
  return { createdToken: token.plaintext, createdName: name };
}

export async function revokeToken(formData: FormData): Promise<void> {
  // This one throws instead of returning state, so its message is read on the error page —
  // which makes it as much reader-facing copy as anything on the form.
  const { errors } = (await getRequestDictionary()).settings.tokens;
  const id = formData.get("tokenId");
  const workspaceSlug = formData.get("workspaceSlug");
  if (typeof id !== "string" || typeof workspaceSlug !== "string") {
    throw new Error(errors.revokeMalformed);
  }

  const supabase = await createClient();
  // RLS filters rows instead of raising, so a denied revoke comes back as `error: null`
  // with nothing changed. A leaked token reported as revoked while it still works is the
  // worst thing this screen can say, so the returned rows are what decides.
  const { data, error } = await supabase
    .from("api_token")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
    .is("revoked_at", null)
    .select("id");
  if (error) throw new Error(errors.revokeFailed(error.message));
  if (!data?.length) {
    // Zero rows has two very different causes and they must not share an answer: the token
    // was already revoked (a stale tab, a double submit — the goal is already met), or the
    // policy refused and the token is still live. Only the second one is a failure.
    const { data: existing } = await supabase
      .from("api_token")
      .select("revoked_at")
      .eq("id", id)
      .maybeSingle();
    if (!(existing as { revoked_at: string | null } | null)?.revoked_at) {
      throw new Error(errors.revokeNotYours);
    }
  }

  revalidatePath(`/${workspaceSlug}/settings/tokens`);
}
