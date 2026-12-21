export function cronRequestAuthorized(authorizationHeader: string | null, secret: string | null | undefined): boolean {
  const expected = (secret ?? "").trim();
  if (!expected) return false;
  return (authorizationHeader ?? "") === `Bearer ${expected}`;
}
