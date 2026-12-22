import { ServerClient, Message } from "postmark";
import type { getServiceRoleClient } from "@/lib/supabase/server";
import { normalizeMemberEmail, registerCaseMemberEmail } from "@/lib/cases/register-member-email";
import {
  createInvitationToken,
  invitationBaseUrl,
  invitationDeliveryFields,
  invitationEmailText,
  invitationMessageStream,
  inviteSlotAction,
  providerFailure,
  type MailResult,
  type ProviderFailure,
} from "@/lib/cases/coparent-invitation";

type Admin = ReturnType<typeof getServiceRoleClient>;

export type InviteSaveResult =
  | {
      ok: true;
      memberId: string;
      emailSent: boolean;
      error: string | null;
      failure: ProviderFailure | null;
      messageStream: string;
      from: string | null;
    }
  | { ok: false; status: number; error: string };

type OutboundMessage = {
  From: string;
  To?: string;
  Subject: string;
  TextBody?: string;
  MessageStream?: string;
};

function missingInviteColumns(message: string | undefined): boolean {
  return /invitation_token_hash|invitation_expires_at|invitation_sent_at|invitation_last_error/i.test(
    message ?? ""
  );
}

export async function sendCoparentInvitationEmail(
  input: {
    from: string | null;
    to: string;
    subject: string;
    text: string;
  },
  deps: {
    token?: string | null;
    send?: (message: OutboundMessage) => Promise<unknown>;
  } = {}
): Promise<MailResult> {
  const token = (deps.token !== undefined ? deps.token : process.env.POSTMARK_SERVER_TOKEN)?.trim() ?? "";
  if (!token) {
    return {
      accepted: false,
      failure: null,
      message: "The invitation was not emailed because outbound email is not configured on the server.",
    };
  }
  if (!input.from) {
    return {
      accepted: false,
      failure: null,
      message: "The invitation was not emailed because no sender address is configured.",
    };
  }
  const messageStream = invitationMessageStream();
  const payload: OutboundMessage = {
    From: input.from,
    To: input.to,
    Subject: input.subject,
    TextBody: input.text,
    MessageStream: messageStream,
  };
  try {
    if (deps.send) {
      await deps.send(payload);
    } else {
      const client = new ServerClient(token);
      const message = new Message(input.from, input.subject, undefined, input.text, input.to);
      message.MessageStream = messageStream;
      await client.sendEmail(message);
    }
    return { accepted: true };
  } catch (error) {
    const failure = providerFailure(error);
    return { accepted: false, failure, message: failure.message };
  }
}

/** Verified transactional sender. The case inbound address is not a sender. */
async function senderAddress(): Promise<string | null> {
  const configured = process.env.POSTMARK_FROM_EMAIL?.trim();
  return configured || null;
}

async function markReplyAddress(admin: Admin, memberId: string, email: string): Promise<void> {
  await admin.from("case_member_emails").update({ is_reply: false }).eq("case_member_id", memberId).neq("email", email);
  await admin.from("case_member_emails").update({ is_reply: true }).eq("case_member_id", memberId).eq("email", email);
}

export async function deliverCoparentInvitation(
  admin: Admin,
  input: {
    caseId: string;
    memberId: string;
    email: string;
    inviterName: string;
    origin: string | null;
    previousSentAt: string | null;
    now?: Date;
  }
): Promise<{
  emailSent: boolean;
  error: string | null;
  failure: ProviderFailure | null;
  messageStream: string;
  from: string | null;
}> {
  const now = input.now ?? new Date();
  const created = createInvitationToken(now);
  const stored = await admin
    .from("case_members")
    .update({
      invitation_token_hash: created.tokenHash,
      invitation_expires_at: created.expiresAt,
    })
    .eq("id", input.memberId)
    .eq("case_id", input.caseId);
  if (stored.error) {
    if (missingInviteColumns(stored.error.message)) {
      return {
        emailSent: false,
        failure: null,
        messageStream: invitationMessageStream(),
        from: null,
        error:
          "The co-parent was saved, but invitation email cannot be sent until the invitation columns are added in the database.",
      };
    }
    return {
      emailSent: false,
      failure: null,
      messageStream: invitationMessageStream(),
      from: null,
      error: "The invitation could not be prepared.",
    };
  }

  const from = await senderAddress();
  const link = `${invitationBaseUrl(input.origin)}/invite?token=${encodeURIComponent(created.token)}`;
  const message = invitationEmailText({ inviterName: input.inviterName, link });
  const mail = await sendCoparentInvitationEmail({
    from,
    to: input.email,
    subject: message.subject,
    text: message.text,
  });
  const delivery = invitationDeliveryFields({
    previousSentAt: input.previousSentAt,
    now,
    mail,
    tokenHash: created.tokenHash,
    expiresAt: created.expiresAt,
  });
  const written = await admin
    .from("case_members")
    .update(delivery.fields)
    .eq("id", input.memberId)
    .eq("case_id", input.caseId);
  if (written.error && !missingInviteColumns(written.error.message)) {
    return {
      emailSent: false,
      failure: mail.accepted ? null : mail.failure,
      messageStream: invitationMessageStream(),
      from,
      error: delivery.emailSent
        ? "The email provider accepted the invitation, but the sent time could not be saved."
        : delivery.error,
    };
  }
  return {
    emailSent: delivery.emailSent,
    error: delivery.error,
    failure: mail.accepted ? null : mail.failure,
    messageStream: invitationMessageStream(),
    from,
  };
}

export async function saveAndInviteCoparent(
  admin: Admin,
  input: {
    caseId: string;
    userId: string;
    userEmail: string | null;
    email: string;
    name: string | null;
    inviterName: string;
    origin: string | null;
  }
): Promise<InviteSaveResult> {
  const email = normalizeMemberEmail(input.email);
  if (!email) return { ok: false, status: 400, error: "A valid email is required." };
  const own = normalizeMemberEmail(input.userEmail);
  if (own && own === email) {
    return { ok: false, status: 400, error: "Use a different email from the one on your account." };
  }

  const detailedMembers = await admin
    .from("case_members")
    .select("id, user_id, role, membership_status")
    .eq("case_id", input.caseId);
  const memberResult = detailedMembers.error
    ? await admin.from("case_members").select("id, user_id, role").eq("case_id", input.caseId)
    : detailedMembers;
  if (memberResult.error) return { ok: false, status: 500, error: "The case members could not be loaded." };
  const slots = (memberResult.data ?? []) as {
    id: string;
    user_id: string | null;
    role: string | null;
    membership_status?: string | null;
  }[];
  const slot = inviteSlotAction(
    slots.map((row) => ({
      id: row.id,
      userId: row.user_id,
      role: row.role,
      membershipStatus: row.membership_status,
    })),
    input.userId
  );
  if (slot.action === "reject") return { ok: false, status: 409, error: slot.error };

  const { data: addressOwner } = await admin
    .from("case_member_emails")
    .select("case_member_id")
    .eq("case_id", input.caseId)
    .eq("email", email)
    .maybeSingle();
  const addressMemberId = (addressOwner as { case_member_id?: string } | null)?.case_member_id ?? null;
  if (addressMemberId && (slot.action === "insert" || addressMemberId !== slot.memberId)) {
    return { ok: false, status: 409, error: "That email is already registered to someone on this case." };
  }

  let memberId: string;
  let previousSentAt: string | null = null;
  if (slot.action === "update") {
    const { data: previous } = await admin
      .from("case_members")
      .select("invitation_sent_at")
      .eq("id", slot.memberId)
      .maybeSingle();
    previousSentAt =
      (previous as { invitation_sent_at?: string | null } | null)?.invitation_sent_at ?? null;
    const { error: updateError } = await admin
      .from("case_members")
      .update({
        external_email: email,
        display_name: input.name,
        invitation_status: "invited",
        role: "parent",
      })
      .eq("id", slot.memberId)
      .eq("case_id", input.caseId)
      .is("user_id", null);
    if (updateError) return { ok: false, status: 500, error: "The co-parent could not be saved." };
    memberId = slot.memberId;
  } else {
    const { data: created, error: insertError } = await admin
      .from("case_members")
      .insert({
        case_id: input.caseId,
        user_id: null,
        role: "parent",
        is_primary: false,
        external_email: email,
        display_name: input.name,
        invitation_status: "invited",
      })
      .select("id")
      .single();
    if (insertError || !created) {
      return { ok: false, status: 500, error: "The co-parent could not be saved." };
    }
    memberId = (created as { id: string }).id;
  }

  const registered = await registerCaseMemberEmail(admin, {
    caseId: input.caseId,
    caseMemberId: memberId,
    email,
  });
  if (!registered.ok) {
    if (slot.action === "insert") await admin.from("case_members").delete().eq("id", memberId);
    return { ok: false, status: 500, error: registered.message };
  }
  await markReplyAddress(admin, memberId, email);

  const delivery = await deliverCoparentInvitation(admin, {
    caseId: input.caseId,
    memberId,
    email,
    inviterName: input.inviterName,
    origin: input.origin,
    previousSentAt,
  });
  return {
    ok: true,
    memberId,
    emailSent: delivery.emailSent,
    error: delivery.error,
    failure: delivery.failure,
    messageStream: delivery.messageStream,
    from: delivery.from,
  };
}
