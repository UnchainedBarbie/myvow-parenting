import { headers } from "next/headers";
import { loginHref } from "@/lib/auth/safe-next";

/** Login URL that returns the parent to the page they originally opened. */
export function loginRedirectPath(): string {
  return loginHref(headers().get("x-myvow-path"));
}
