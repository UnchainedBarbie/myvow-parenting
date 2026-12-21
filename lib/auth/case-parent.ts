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
  const { data: membership } = await admin
    .from("case_members")
    .select("case_id, role")
    .eq("user_id", user.id)
    .eq("role", "parent")
    .limit(1)
    .maybeSingle();
  const caseId = (membership as { case_id?: string } | null)?.case_id;
  if (!caseId) return { ok: false, status: 403, error: "Forbidden" };
  return { ok: true, userId: user.id, caseId, admin };
}
