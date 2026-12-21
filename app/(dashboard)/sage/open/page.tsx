import { redirect } from "next/navigation";
import { createClient, getServiceRoleClient } from "@/lib/supabase/server";
import { loginRedirectPath } from "@/lib/auth/login-redirect";
import { ensureConversationSession } from "@/lib/sage/process-inbox-item";

export default async function SageOpenPage({
  searchParams,
}: {
  searchParams: { conversation_id?: string };
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(loginRedirectPath());

  const conversationId = (searchParams.conversation_id ?? "").trim();
  if (!conversationId) redirect("/sage");

  const admin = getServiceRoleClient();
  const { data: conversation } = await admin
    .from("conversations")
    .select("id, case_id, subject")
    .eq("id", conversationId)
    .maybeSingle();
  const conv = conversation as { id?: string; case_id?: string; subject?: string | null } | null;
  if (!conv?.id || !conv.case_id) redirect("/sage");

  const { data: member } = await admin
    .from("case_members")
    .select("user_id")
    .eq("case_id", conv.case_id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!member) redirect("/sage");

  const title = (conv.subject ?? "").trim() || "(no subject)";
  const ensured = await ensureConversationSession(admin, {
    userId: user.id,
    conversationId: conv.id,
    title,
  });
  if (!ensured.id) redirect("/sage");
  redirect(`/sage/${ensured.id}`);
}
