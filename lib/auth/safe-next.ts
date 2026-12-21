const ALLOWED_PREFIXES = [
  "/dashboard",
  "/sage",
  "/messages",
  "/settings",
  "/invite",
  "/calendar",
  "/documents",
  "/profile",
  "/contacts",
  "/expenses",
  "/reports",
  "/support",
  "/my-vow",
  "/cases",
];

/** Relative in-app path that is safe to resume after login. */
export function safeAuthNext(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const next = decoded.trim();
  if (!next.startsWith("/") || next.startsWith("//")) return null;
  if (next.includes("\\") || next.includes("@") || next.includes("://")) return null;
  if (next.startsWith("/kids")) return null;
  const withoutHash = next.split("#")[0] ?? "";
  const pathname = withoutHash.split("?")[0] ?? "";
  if (!pathname || pathname.includes("//")) return null;
  const allowed = ALLOWED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  return allowed ? withoutHash : null;
}

export function loginHref(next: string | null | undefined): string {
  const safe = safeAuthNext(next);
  return safe ? `/login?next=${encodeURIComponent(safe)}` : "/login";
}
