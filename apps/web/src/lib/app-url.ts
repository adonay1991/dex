/**
 * The app's public origin. Missing this variable used to interpolate the literal
 * "undefined" into confirmation emails and share links — a silently broken invite is
 * worse than a loud failure at startup.
 */
export function appUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_APP_URL;
  if (explicit) return explicit.replace(/\/$/, "");
  // Vercel preview deployments get a generated host; production must set the variable.
  const vercel = process.env.VERCEL_URL;
  if (vercel) return `https://${vercel}`;
  throw new Error(
    "NEXT_PUBLIC_APP_URL is not set — permalinks, invitations and share links need it",
  );
}
