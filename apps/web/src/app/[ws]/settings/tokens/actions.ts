"use server";

import { AGENT_TOKEN_SCOPES } from "@dex/core";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { generateApiToken } from "@/lib/api/token-crypto";
import { createClient } from "@/lib/supabase/server";

// Token management runs on the SESSION client: RLS ("own tokens creatable") is what
// binds a token to its creator, not this code.

/** Human PATs get the full CLI scope set (DESIGN §3); agent tokens get `capture` only. */
const PERSONAL_TOKEN_SCOPES = ["decisions:read", "decisions:write", "extract:run"] as const;

const createTokenSchema = z.object({
  name: z.string().min(1, { error: "name is required" }).max(100),
  kind: z.enum(["personal", "agent"]),
  workspaceSlug: z.string().min(1),
});

export interface TokenState {
  error?: string;
  /** Shown once, never stored in plaintext. */
  createdToken?: string;
  createdName?: string;
}

export async function createToken(_prev: TokenState, formData: FormData): Promise<TokenState> {
  const parsed = createTokenSchema.safeParse({
    name: formData.get("name"),
    kind: formData.get("kind"),
    workspaceSlug: formData.get("workspaceSlug"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "invalid input" };
  const { name, kind, workspaceSlug } = parsed.data;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "not signed in" };

  const { data: workspace } = await supabase
    .from("workspace")
    .select("id")
    .eq("slug", workspaceSlug)
    .maybeSingle();
  if (!workspace) return { error: "workspace not found" };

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
  const id = formData.get("tokenId");
  const workspaceSlug = formData.get("workspaceSlug");
  if (typeof id !== "string" || typeof workspaceSlug !== "string") return;

  const supabase = await createClient();
  await supabase
    .from("api_token")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
    .is("revoked_at", null);

  revalidatePath(`/${workspaceSlug}/settings/tokens`);
}
