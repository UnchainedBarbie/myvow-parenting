import { createClient, getServiceRoleClient } from "@/lib/supabase/server";

export async function requireCaseParent(): Promise<
  | { ok: false; status: 401 | 403; error: string }
  | {
      ok: true;
      userId: string;
      caseId: string;
      admin: ReturnType<typeof getServiceRoleClient>;
    }
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, status: 401, error: "Unauthorized" };
  const admin = getServiceRoleClient();
  const detailed = await admin
    .from("case_members")
    .select("case_id, role, membership_status")
    .eq("user_id", user.id)
    .eq("role", "parent")
    .limit(1)
    .maybeSingle();
  const membership = detailed.error
    ? (
        await admin
          .from("case_members")
          .select("case_id, role")
          .eq("user_id", user.id)
          .eq("role", "parent")
          .limit(1)
          .maybeSingle()
      ).data
    : detailed.data;
  const row = membership as { case_id?: string; membership_status?: string | null } | null;
  if ((row?.membership_status ?? "active") === "replaced") {
    return { ok: false, status: 403, error: "Forbidden" };
  }
  const caseId = row?.case_id;
  if (!caseId) return { ok: false, status: 403, error: "Forbidden" };
  return { ok: true, userId: user.id, caseId, admin };
}

/** A replaced co-parent keeps a login, but no current family membership. */
export async function replacedAccountDenied(
  admin: ReturnType<typeof getServiceRoleClient>,
  userId: string
): Promise<boolean> {
  const current = await admin.from("case_members").select("id").eq("user_id", userId).limit(1).maybeSingle();
  if (current.data) return false;
  const historical = await admin
    .from("case_members")
    .select("id")
    .eq("historical_user_id", userId)
    .eq("membership_status", "replaced")
    .limit(1)
    .maybeSingle();
  if (historical.error) return false;
  return Boolean(historical.data);
}
