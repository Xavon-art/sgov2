/**
 * The builder offers two access choices: "Anyone with the link" and
 * "Specific emails only". The second one is stored as `email_otp` so a listed
 * respondent must prove the address with a one-time code before answering --
 * `email_list` alone would trust any typed address.
 */
export function normalizeAccessMode(mode: string | undefined | null): string {
  const value = (mode ?? "").trim();
  if (value === "email_list") return "email_otp";
  if (value === "email_otp" || value === "authenticated" || value === "public") return value;
  return "public";
}
