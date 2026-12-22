import { createClient, getServiceRoleClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { MessagesSplitView } from "@/components/messages/messages-split-view";
import { loadActiveCoparentIdentity } from "@/lib/cases/coparent-identity";

export default async function MessagesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: userProfile } = await supabase
    .from("users")
    .select("full_name, profile_image")
    .eq("id", user.id)
    .single();

  const displayName =
    (userProfile as { full_name?: string | null } | null)?.full_name ??
    user.email ??
    "";
  const currentUserInitial = displayName
    ? displayName.trim().charAt(0).toUpperCase()
    : "M";
  const currentUserAvatarUrl =
    (userProfile as { profile_image?: string | null } | null)?.profile_image ??
    null;

  // Use service role to read membership so we don't rely on RLS/session in server context
  const admin = getServiceRoleClient();
  const membershipResult = await admin
    .from("case_members")
    .select("case_id, membership_status")
    .eq("user_id", user.id)
    .limit(1)
    .maybeSingle();
  const membership = membershipResult.error
    ? (
        await admin
          .from("case_members")
          .select("case_id")
          .eq("user_id", user.id)
          .limit(1)
          .maybeSingle()
      ).data
    : membershipResult.data;
  const membershipRow = membership as { case_id?: string | null; membership_status?: string | null } | null;
  const caseId =
    membershipRow?.case_id && (membershipRow.membership_status ?? "active") !== "replaced"
      ? membershipRow.case_id
      : null;

  const { data: children } = caseId
    ? await admin
        .from("children")
        .select("id, first_name")
        .eq("case_id", caseId)
        .is("deleted_at", null)
        .order("first_name")
    : { data: [] };

  let coparentName: string | null = null;
  if (caseId) {
    const { identity } = await loadActiveCoparentIdentity(admin, caseId, user.id);
    coparentName = identity?.displayName || null;
  }

  if (!caseId) {
    return (
      <div className="px-3 pt-3 pb-1 md:px-4 md:pt-4 md:pb-2">
        <div className="rounded-card border border-border bg-background-secondary p-8 text-center">
          <p className="text-foreground-secondary mb-2">
            Create or join a case to start messaging.
          </p>
          <p className="text-sm text-foreground-secondary">
            Go to Settings to create a case or invite your co-parent.
          </p>
        </div>
      </div>
    );
  }

  return (
    <MessagesSplitView
      caseId={caseId}
      children={(children ?? []) as { id: string; first_name: string }[]}
      coparentName={coparentName}
      currentUserInitial={currentUserInitial}
      currentUserAvatarUrl={currentUserAvatarUrl}
    />
  );
}
