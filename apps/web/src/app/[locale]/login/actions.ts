"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getRequestDictionary } from "@/i18n/server";
import { appUrl } from "@/lib/app-url";
import { createClient } from "@/lib/supabase/server";

/** Built per request: the validation messages are read by a person, so they are translated. */
function credentialsSchema(copy: { invalidEmail: string; shortPassword: string }) {
  return z.object({
    email: z.email({ error: copy.invalidEmail }),
    password: z.string().min(8, { error: copy.shortPassword }),
  });
}

export interface AuthState {
  error?: string;
  message?: string;
}

/**
 * Where to land after signing in. Only in-app paths are honoured: an absolute or
 * protocol-relative URL here would turn the login form into an open redirect.
 */
function safeNext(value: FormDataEntryValue | null): string {
  if (typeof value !== "string" || !value.startsWith("/")) return "/";
  // "//host" and "/\host" are read as protocol-relative URLs by browsers.
  return value.startsWith("//") || value.startsWith("/\\") ? "/" : value;
}

export async function signIn(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const { login } = (await getRequestDictionary()).settings;
  const parsed = credentialsSchema(login).safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? login.invalidInput };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: error.message };
  redirect(safeNext(formData.get("next")));
}

export async function signUp(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const { login } = (await getRequestDictionary()).settings;
  const parsed = credentialsSchema(login).safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? login.invalidInput };

  const next = safeNext(formData.get("next"));
  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    ...parsed.data,
    // An invitee usually creates the account from the invitation link, so the destination
    // has to survive the confirmation email too.
    options: { emailRedirectTo: `${appUrl()}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error) return { error: error.message };
  // Local dev auto-confirms; cloud sends a confirmation email.
  const { error: signInError } = await supabase.auth.signInWithPassword(parsed.data);
  if (signInError) return { message: login.accountCreated };
  redirect(next);
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
