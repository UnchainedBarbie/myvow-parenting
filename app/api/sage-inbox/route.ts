import { NextRequest, NextResponse } from "next/server";
import { createClient, getServiceRoleClient } from "@/lib/supabase/server";
import type { ClassifyPayload } from "@/lib/ai-classify";
import {
  buildAlternateTypeResult,
  mergeClassifyIntoToolInput,
  type ChatAttachmentMeta,
} from "@/lib/sage/process-chat-attachment";
import {
  isCalendarUpdateProposal,
  isFormExecuteProposal,
  isLogDocumentProposal,
  isLogExpenseProposal,
} from "@/lib/sage/proposal-kind";
import {
  finalizeExecutedProposal,
  reviseProposal,
  supersededExecutionError,
  type ProposalRecord,
} from "@/lib/sage/proposal-lifecycle";
import {
  approvedMessageBody,
  deliverParentMessage,
  messageSendDecision,
} from "@/lib/messages/deliver-parent-message";
import {
  prepareOutgoingProposals,
  RECIPIENT_CLARIFICATION,
  resolveReplyRecipient,
  resolveSendingChannel,
} from "@/lib/messages/reply-recipient";
import { loadConversationSendGuard } from "@/lib/messages/historical-recipient";
import { outgoingLifecycle, transmissionStarted } from "@/lib/messages/outgoing-lifecycle";
import { ordinarySendBlocked } from "@/lib/communication/send-restrictions";
import {
  cancelScheduledSend,
  loadSendingDelayMinutes,
  scheduleApprovedSend,
  supersedeScheduledSend,
} from "@/lib/communication/scheduled-sends";
import { parentMarkedUrgent } from "@/lib/communication/urgent";
import { reviewGate, reviewGateFailure } from "@/lib/messages/review-receipt";
import { attachmentIntent, type AttachmentOutcome } from "@/lib/messages/send-safety";
import { waitUntil } from "@vercel/functions";
import { closeStaleMessageSelections } from "@/lib/sage/chat-control";
import { reopenOwnQuestions, resolveOwnQuestions } from "@/lib/sage/clarification-lifecycle";
import { AMBIGUOUS_CASE_MESSAGE, resolveActiveCase } from "@/lib/cases/resolve-active-case";
import { loadBreakHold, messageIsHeld, wantsHeldCommunications } from "@/lib/communication/break-presentation";

/**
 * A proposal that finishes (saved, sent) or is dismissed resolves the parent questions asked for it.
 * An undo reopens the questions that proposal closed. Other questions in the plan stay as they are.
 */
function settleOwnQuestions(
  proposals: PlanProposal[],
  index: number,
  change: "completed" | "dismissed" | "undone",
  row: { item_type?: string | null; source_type?: string | null },
  now: string
): void {
  const records = proposals as unknown as Record<string, unknown>[];
  const result =
    change === "undone"
      ? (() => {
          const reopened = reopenOwnQuestions(records, index);
          return { proposals: reopened.proposals, touched: reopened.reopened };
        })()
      : (() => {
          const resolved = resolveOwnQuestions(records, index, change, {
            itemType: row.item_type ?? null,
            sourceType: row.source_type ?? null,
            now,
          });
          return { proposals: resolved.proposals, touched: resolved.resolved };
        })();
  for (const touched of result.touched) {
    proposals[touched] = result.proposals[touched] as unknown as PlanProposal;
  }
}

/** The exact text the parent approved after the shared outbound review, and proof of that review. */
type ReviewedMessage = {
  proposal_index?: unknown;
  text?: unknown;
  receipt?: unknown;
  unavailable_ack?: unknown;
  edit_unreviewed_ack?: unknown;
};

export const runtime = "nodejs";

type PlanProposal = {
  type?: string;
  draft?: string;
  revised_text?: string | null;
  depends_on?: string | null;
  requires_approval?: boolean;
  approved?: boolean;
  approved_at?: string;
  chosen_date?: string;
  status?: string;
  id?: string;
  superseded_by?: string | null;
  supersedes?: string | null;
  replacement_item_id?: string | null;
  waived_at?: string;
  selection_options?: unknown;
  unblocked?: boolean;
  executed?: boolean;
  executed_at?: string;
  result_event_id?: string;
  result_expense_id?: string;
  result_document_id?: string;
  result_message_id?: string;
  delivery_status?: string;
  delivered_at?: string | null;
  send_claim_at?: string;
  transmission_status?: string | null;
  scheduled_send_at?: string | null;
  send_error?: string | null;
  sending_channel?: string | null;
  sending_address?: string | null;
  sent_at?: string | null;
  civil_review_status?: string | null;
  /** How the shared outbound review ran for the exact text that was sent. */
  review_status?: string;
  /** Whether the file travelled with the message, recorded at send. */
  attachment_delivery?: AttachmentOutcome;
  recipient_name?: string | null;
  recipient_email?: string | null;
  recipient_unresolved?: boolean | null;
  recipient_clarification?: string | null;
  channel_error?: string | null;
  subject?: string | null;
  save_error?: string;
  attached_document_id?: string;
  attached_file_name?: string;
  attached_file_url?: string;
  title?: string;
  description?: string;
  category?: string;
  date?: string | null;
};

async function planForClient(
  admin: ReturnType<typeof getServiceRoleClient>,
  userId: string,
  row: { case_id?: string | null; source_type?: string | null; source_id?: string | null },
  plan: SagePlan
): Promise<SagePlan> {
  const caseId = (row.case_id ?? "").trim();
  const proposals = Array.isArray(plan.proposals) ? plan.proposals : [];
  if (!caseId || proposals.length === 0) return plan;
  let conversationId: string | null = null;
  if (row.source_type === "message" && row.source_id) {
    const { data: sourceMessage } = await admin
      .from("messages")
      .select("conversation_id")
      .eq("id", row.source_id)
      .maybeSingle();
    conversationId =
      ((sourceMessage as { conversation_id?: string | null } | null)?.conversation_id ?? "").trim() || null;
  }
  const next = await prepareOutgoingProposals(admin, {
    caseId,
    senderId: userId,
    conversationId,
    proposals,
  });
  return { ...plan, proposals: next };
}

type SagePlan = {
  status?: string;
  proposals?: PlanProposal[];
  reasoning?: string;
  [key: string]: unknown;
};

const SAGE_ITEM_SELECT =
  "id, item_type, domain, summary, evidence_excerpt, urgency, action_required, child_ids, tool_input, plan, status, flagged, created_at";

/** Matches the title written when a chat is created, before a topic title replaces it. */
const DEFAULT_SAGE_SESSION_TITLE =
  /^Sage Session — [A-Z][a-z]{2} \d{1,2}, \d{4}$/;

/** The Sage chat title, set once for the session. Later turns do not rewrite it. */
async function sageChatTitle(
  admin: ReturnType<typeof getServiceRoleClient>,
  userId: string,
  sourceId: string | null
): Promise<string | null> {
  if (!sourceId) return null;
  const { data: source } = await admin
    .from("sage_journal_messages")
    .select("session_id")
    .eq("id", sourceId)
    .maybeSingle();
  const sessionId =
    typeof (source as { session_id?: string | null } | null)?.session_id === "string"
      ? (source as { session_id: string }).session_id
      : null;
  if (!sessionId) return null;
  const { data: session } = await admin
    .from("sage_sessions")
    .select("title")
    .eq("id", sessionId)
    .eq("user_id", userId)
    .maybeSingle();
  const title =
    typeof (session as { title?: string | null } | null)?.title === "string"
      ? (session as { title: string }).title.trim()
      : "";
  if (!title || DEFAULT_SAGE_SESSION_TITLE.test(title)) return null;
  return title;
}

function asClassifyPayload(value: unknown): ClassifyPayload | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const o = value as Record<string, unknown>;
  if (o.type !== "document" && o.type !== "expense" && o.type !== "event") {
    return null;
  }
  if (typeof o.confidence !== "number") return null;
  return value as ClassifyPayload;
}

function toolInputRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function attachmentFromProposal(
  p: PlanProposal,
  input: Record<string, unknown> | null
): ChatAttachmentMeta | null {
  const fromProposal =
    typeof p.attached_document_id === "string" ? p.attached_document_id.trim() : "";
  const fromInput =
    typeof input?.attached_document_id === "string"
      ? input.attached_document_id.trim()
      : "";
  const document_id = fromProposal || fromInput;
  if (!document_id) return null;
  const file_name =
    (typeof p.attached_file_name === "string" && p.attached_file_name.trim()) ||
    (typeof input?.attached_file_name === "string" &&
      String(input.attached_file_name).trim()) ||
    "file";
  const url =
    (typeof p.attached_file_url === "string" && p.attached_file_url.trim()) ||
    (typeof input?.attached_file_url === "string" &&
      String(input.attached_file_url).trim()) ||
    `/api/documents/${document_id}/download`;
  return { document_id, file_name, url };
}

function filedTitle(p: PlanProposal, attachment: ChatAttachmentMeta | null): string {
  const fromProposal = typeof p.title === "string" ? p.title.trim() : "";
  return fromProposal || attachment?.file_name || "document";
}

async function insertFiledConfirmation(opts: {
  admin: ReturnType<typeof getServiceRoleClient>;
  userId: string;
  sourceId: string | null;
  title: string;
}): Promise<Record<string, unknown> | null> {
  let sessionId: string | null = null;
  if (opts.sourceId) {
    const { data: sourceMsg } = await opts.admin
      .from("sage_journal_messages")
      .select("session_id")
      .eq("id", opts.sourceId)
      .maybeSingle();
    sessionId =
      typeof sourceMsg?.session_id === "string" ? sourceMsg.session_id : null;
  }
  const content = `Filed “${opts.title}” in your documents.`;
  const sagePayload: Record<string, unknown> = {
    user_id: opts.userId,
    role: "sage",
    content,
    created_at: new Date().toISOString(),
    ...(sessionId ? { session_id: sessionId } : {}),
  };
  const { data: sageRow, error: sageErr } = await opts.admin
    .from("sage_journal_messages")
    .insert(sagePayload)
    .select("id, user_id, role, content, created_at, session_id")
    .single();
  if (sageErr) {
    console.warn("[sage-inbox/POST] filed confirmation insert failed:", sageErr.message);
    return null;
  }
  return {
    ...(sageRow as Record<string, unknown>),
    sage_item: null,
  };
}

/**
 * GET /api/sage-inbox?status=open|flagged|archived|all
 * Authenticated parent user.
 * Returns sage_items for the user's case that are visible to them.
 * Chat-sourced rows (source_type = 'chat') stay in the conversation UI, not here.
 * Default status=open (status ≠ archived).
 * flagged = flagged = true (any archive status).
 */
export async function GET(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const admin = getServiceRoleClient();
    const activeCase = await resolveActiveCase(admin, user.id, {
      requestedCaseId: req.nextUrl.searchParams.get("case_id"),
    });
    if (activeCase.status === "error") {
      console.error("[sage-inbox/GET] Error loading membership:", activeCase.message);
      return NextResponse.json({ error: "Internal server error" }, { status: 500 });
    }
    if (activeCase.status === "ambiguous") {
      return NextResponse.json({ error: AMBIGUOUS_CASE_MESSAGE, code: "case_ambiguous" }, { status: 409 });
    }
    if (!activeCase.caseId) {
      return NextResponse.json({ error: "No case found" }, { status: 403 });
    }

    const caseId = activeCase.caseId;
    const statusParam = (req.nextUrl.searchParams.get("status") ?? "open").toLowerCase();
    const statusFilter =
      statusParam === "archived" ||
      statusParam === "flagged" ||
      statusParam === "all"
        ? statusParam
        : "open";

    let query = admin
      .from("sage_items")
      .select(
        "id, item_type, domain, summary, evidence_excerpt, urgency, action_required, child_ids, tool_input, plan, status, flagged, created_at, source_type, source_id"
      )
      .eq("case_id", caseId)
      .eq("visible_to", user.id)
      .neq("source_type", "chat")
      .order("created_at", { ascending: false });

    if (statusFilter === "archived") {
      query = query.eq("status", "archived");
    } else if (statusFilter === "flagged") {
      query = query.eq("flagged", true);
    } else if (statusFilter === "open") {
      query = query.neq("status", "archived");
    }
    // "all" — no status/flag filter

    const { data: items, error: itemsError } = await query;

    if (itemsError) {
      console.error("[sage-inbox/GET] Error loading sage_items:", itemsError);
      return NextResponse.json({ error: "Failed to load sage items" }, { status: 500 });
    }

    const filled = [];
    for (const item of items ?? []) {
      const record = item as {
        plan?: { proposals?: PlanProposal[] } | null;
        source_type?: string | null;
        source_id?: string | null;
      };
      const proposals = Array.isArray(record.plan?.proposals) ? record.plan!.proposals! : [];
      let conversationId: string | null = null;
      if (record.source_type === "message" && record.source_id) {
        const { data: sourceMessage } = await admin
          .from("messages")
          .select("conversation_id")
          .eq("id", record.source_id)
          .maybeSingle();
        conversationId = ((sourceMessage as { conversation_id?: string | null } | null)?.conversation_id ?? "").trim() || null;
      }
      const nextProposals = await prepareOutgoingProposals(admin, {
        caseId,
        senderId: user.id,
        conversationId,
        proposals,
      });
      filled.push({
        ...record,
        plan: record.plan ? { ...record.plan, proposals: nextProposals } : record.plan,
      });
    }
    const includeHeld = wantsHeldCommunications(req.nextUrl.searchParams.get("include_held"));
    if (includeHeld) return NextResponse.json(filled);
    const hold = await loadBreakHold(admin, user.id);
    return NextResponse.json(
      filled.filter((item) => {
        const record = item as { source_type?: string | null; source_id?: string | null };
        if ((record.source_type ?? "").trim().toLowerCase() !== "message") return true;
        return !messageIsHeld(hold, record.source_id);
      })
    );
  } catch (e) {
    console.error("[sage-inbox/GET] Unhandled error:", e);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/**
 * POST /api/sage-inbox
 * Body variants:
 *  - { id, action: "agree"|"dismiss"|"undo", proposal_indexes, dates? }
 *  - { id, action: "revise", proposal_index, revised_text }
 *  - { id, action: "execute", proposal_index, event_id? | expense_id? }
 *  - { id, action: "save_failed", proposal_index, save_error?, event_id?, expense_id?, document_id? }
 * Records approval/waiver/undo/revise/execute on plan.proposals — does NOT execute calendar/email/expense itself
 * (calendar create happens client-side via AddEventForm; expense create via ExpenseForm;
 *  execute only marks the proposal done).
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as {
      id?: string | null;
      action?: string | null;
      proposal_indexes?: unknown;
      proposal_index?: unknown;
      revised_text?: unknown;
      event_id?: unknown;
      expense_id?: unknown;
      document_id?: unknown;
      filed_title?: unknown;
      save_error?: unknown;
      dates?: Record<string, string> | null;
      reviewed_message?: unknown;
      acknowledge_attachment_omission?: unknown;
      conversation_id?: unknown;
      email_thread_id?: unknown;
      urgent?: unknown;
    } | null;

    const id = body?.id ? String(body.id) : "";
    const action =
      body?.action === "agree" ||
      body?.action === "dismiss" ||
      body?.action === "undo" ||
      body?.action === "revise" ||
      body?.action === "execute" ||
      body?.action === "save_failed"
        ? body.action
        : null;

    if (!id || !action) {
      return NextResponse.json(
        { success: false, error: "Invalid id or action" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const admin = getServiceRoleClient();
    const { data: row, error: fetchError } = await admin
      .from("sage_items")
      .select("id, plan, case_id, source_id, source_type, item_type, tool_input, visible_to")
      .eq("id", id)
      .eq("visible_to", user.id)
      .maybeSingle();

    if (fetchError) {
      console.error("[sage-inbox/POST] Failed to load sage_item:", fetchError);
      return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
    }

    if (!row) {
      return NextResponse.json({ success: false, error: "Item not found" }, { status: 404 });
    }

    const plan = (
      row.plan && typeof row.plan === "object" ? { ...(row.plan as SagePlan) } : { proposals: [] }
    ) as SagePlan;

    const proposals = Array.isArray(plan.proposals)
      ? plan.proposals.map((p) => ({ ...p }))
      : [];

    if (action === "revise") {
      const idx =
        typeof body?.proposal_index === "number" && Number.isInteger(body.proposal_index)
          ? body.proposal_index
          : -1;
      const revisedText =
        typeof body?.revised_text === "string" ? body.revised_text.trim() : "";
      if (idx < 0 || idx >= proposals.length || !revisedText) {
        return NextResponse.json(
          { success: false, error: "Invalid proposal_index or revised_text" },
          { status: 400 }
        );
      }
      const p = proposals[idx];
      if (!p || !p.type || p.type === "note_only") {
        return NextResponse.json(
          { success: false, error: "Proposal is not revisable" },
          { status: 400 }
        );
      }
      const replaced = supersededExecutionError(proposals, idx, id);
      if (replaced) {
        return NextResponse.json({ success: false, ...replaced }, { status: 409 });
      }
      if (
        p.status === "waived_by_user" ||
        (p.type === "reply_coparent" && transmissionStarted(p)) ||
        (p.type !== "reply_coparent" && (p.executed === true || p.approved === true))
      ) {
        return NextResponse.json(
          { success: false, error: "already sent, cannot revise" },
          { status: 400 }
        );
      }
      if (p.type === "reply_coparent") {
        const { data: openSend } = await admin
          .from("scheduled_outgoing_sends")
          .select("id, status")
          .eq("user_id", user.id)
          .eq("sage_item_id", id)
          .eq("proposal_index", idx)
          .in("status", ["scheduled", "held", "sending"])
          .maybeSingle();
        const open = openSend as { id?: string; status?: string } | null;
        if (open?.status === "sending") {
          return NextResponse.json(
            { success: false, error: "Sending has started, so this message cannot be edited." },
            { status: 409 }
          );
        }
        if (open?.id) {
          await supersedeScheduledSend(admin, { userId: user.id, id: open.id });
        }
      }
      const revised = reviseProposal(proposals, idx, { revised_text: revisedText });
      if (!revised) {
        return NextResponse.json(
          { success: false, error: "Proposal is not revisable" },
          { status: 400 }
        );
      }
      const updatedPlan: SagePlan = { ...plan, proposals: revised.proposals as PlanProposal[] };
      const { error: updateError } = await admin
        .from("sage_items")
        .update({ plan: updatedPlan })
        .eq("id", id)
        .eq("visible_to", user.id);
      if (updateError) {
        console.error("[sage-inbox/POST] Failed to save revise:", updateError);
        return NextResponse.json(
          { success: false, error: updateError.message ?? "Failed to save revise" },
          { status: 500 }
        );
      }
      return NextResponse.json({
        success: true,
        plan: await planForClient(admin, user.id, row as { case_id?: string | null; source_type?: string | null; source_id?: string | null }, updatedPlan),
      });
    }

    if (action === "save_failed") {
      const idx =
        typeof body?.proposal_index === "number" && Number.isInteger(body.proposal_index)
          ? body.proposal_index
          : -1;
      if (idx < 0 || idx >= proposals.length) {
        return NextResponse.json(
          { success: false, error: "Invalid proposal_index" },
          { status: 400 }
        );
      }
      const p = proposals[idx];
      if (!p || p.type === "note_only") {
        return NextResponse.json(
          { success: false, error: "Proposal cannot be retried" },
          { status: 400 }
        );
      }
      const replaced = supersededExecutionError(proposals, idx, id);
      if (replaced) {
        return NextResponse.json({ success: false, ...replaced }, { status: 409 });
      }
      if (p.executed === true) {
        return NextResponse.json({ success: true, plan });
      }
      const eventId =
        typeof body?.event_id === "string" && body.event_id.trim() ? body.event_id.trim() : "";
      const expenseId =
        typeof body?.expense_id === "string" && body.expense_id.trim()
          ? body.expense_id.trim()
          : "";
      const documentId =
        typeof body?.document_id === "string" && body.document_id.trim()
          ? body.document_id.trim()
          : "";
      const saveError =
        typeof body?.save_error === "string" && body.save_error.trim()
          ? body.save_error.trim().slice(0, 300)
          : "Save didn't finish.";
      proposals[idx] = {
        ...p,
        status: "save_failed",
        save_error: saveError,
        ...(eventId ? { result_event_id: eventId } : {}),
        ...(expenseId ? { result_expense_id: expenseId } : {}),
        ...(documentId ? { result_document_id: documentId } : {}),
      };
      const updatedPlan: SagePlan = { ...plan, proposals };
      const { error: updateError } = await admin
        .from("sage_items")
        .update({ plan: updatedPlan, status: "in_progress" })
        .eq("id", id)
        .eq("visible_to", user.id);
      if (updateError) {
        console.error("[sage-inbox/POST] Failed to save failure:", updateError);
        return NextResponse.json(
          { success: false, error: updateError.message ?? "Failed to record save failure" },
          { status: 500 }
        );
      }
      return NextResponse.json({
        success: true,
        plan: await planForClient(admin, user.id, row as { case_id?: string | null; source_type?: string | null; source_id?: string | null }, updatedPlan),
      });
    }

    if (action === "execute") {
      const idx =
        typeof body?.proposal_index === "number" && Number.isInteger(body.proposal_index)
          ? body.proposal_index
          : -1;
      const eventId =
        typeof body?.event_id === "string" && body.event_id.trim()
          ? body.event_id.trim()
          : "";
      const expenseId =
        typeof body?.expense_id === "string" && body.expense_id.trim()
          ? body.expense_id.trim()
          : "";
      const documentId =
        typeof body?.document_id === "string" && body.document_id.trim()
          ? body.document_id.trim()
          : "";
      const filedTitleFromBody =
        typeof body?.filed_title === "string" ? body.filed_title.trim() : "";
      if (idx < 0 || idx >= proposals.length) {
        return NextResponse.json(
          { success: false, error: "Invalid proposal_index" },
          { status: 400 }
        );
      }
      const p = proposals[idx];
      if (!p || !isFormExecuteProposal(p.type)) {
        return NextResponse.json(
          { success: false, error: "Proposal is not executable" },
          { status: 400 }
        );
      }
      const replaced = supersededExecutionError(proposals, idx, id);
      if (replaced) {
        return NextResponse.json({ success: false, ...replaced }, { status: 409 });
      }
      if (isCalendarUpdateProposal(p.type) && !eventId) {
        return NextResponse.json(
          { success: false, error: "Invalid event_id" },
          { status: 400 }
        );
      }
      if (isCalendarUpdateProposal(p.type)) {
        const caseId = (row as { case_id?: string | null }).case_id;
        const { data: eventRow, error: eventErr } = await admin
          .from("calendar_events")
          .select("id")
          .eq("id", eventId)
          .eq("case_id", caseId ?? "")
          .is("deleted_at", null)
          .maybeSingle();
        if (eventErr || !eventRow) {
          return NextResponse.json(
            { success: false, error: "Calendar event was not saved." },
            { status: 400 }
          );
        }
      }
      if (isLogExpenseProposal(p.type) && !expenseId) {
        return NextResponse.json(
          { success: false, error: "Invalid expense_id" },
          { status: 400 }
        );
      }
      const toolInputForExecute = toolInputRecord(
        (row as { tool_input?: unknown }).tool_input
      );
      const documentAttachment = isLogDocumentProposal(p.type)
        ? attachmentFromProposal(p, toolInputForExecute)
        : null;
      if (isLogDocumentProposal(p.type) && !documentId && !documentAttachment) {
        return NextResponse.json(
          { success: false, error: "Invalid document_id" },
          { status: 400 }
        );
      }
      if (p.executed === true) {
        return NextResponse.json(
          { success: false, error: "already executed" },
          { status: 400 }
        );
      }
      const resultDocumentId =
        documentId || documentAttachment?.document_id || "";
      const finalized = finalizeExecutedProposal(p as ProposalRecord, {
        ...(isCalendarUpdateProposal(p.type) && eventId ? { eventId } : {}),
        ...(isLogExpenseProposal(p.type) && expenseId ? { expenseId } : {}),
        ...(isLogDocumentProposal(p.type) && resultDocumentId
          ? { documentId: resultDocumentId, title: filedTitleFromBody || p.title }
          : {}),
      });
      if (finalized.alreadyExecuted) {
        return NextResponse.json(
          { success: false, error: "already executed" },
          { status: 400 }
        );
      }
      proposals[idx] = finalized.proposal as PlanProposal;
      settleOwnQuestions(proposals, idx, "completed", row as { item_type?: string | null; source_type?: string | null }, new Date().toISOString());
      const updatedPlan: SagePlan = { ...plan, proposals };
      const { error: updateError } = await admin
        .from("sage_items")
        .update({ plan: updatedPlan, status: "in_progress" })
        .eq("id", id)
        .eq("visible_to", user.id);
      if (updateError) {
        console.error("[sage-inbox/POST] Failed to save execute:", updateError);
        return NextResponse.json(
          { success: false, error: updateError.message ?? "Failed to mark executed" },
          { status: 500 }
        );
      }
      if (isLogDocumentProposal(p.type)) {
        const title =
          filedTitleFromBody || filedTitle(p, documentAttachment);
        const confirmation = await insertFiledConfirmation({
          admin,
          userId: user.id,
          sourceId: (row as { source_id?: string | null }).source_id ?? null,
          title,
        });
        return NextResponse.json({
          success: true,
          plan: await planForClient(admin, user.id, row as { case_id?: string | null; source_type?: string | null; source_id?: string | null }, updatedPlan),
          ...(confirmation ? { sage_messages: [confirmation] } : {}),
        });
      }
      return NextResponse.json({
        success: true,
        plan: await planForClient(admin, user.id, row as { case_id?: string | null; source_type?: string | null; source_id?: string | null }, updatedPlan),
      });
    }

    const indexes = Array.isArray(body?.proposal_indexes)
      ? body!.proposal_indexes.filter(
          (n): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0
        )
      : [];
    const dates =
      body?.dates && typeof body.dates === "object" && !Array.isArray(body.dates)
        ? body.dates
        : {};

    if (indexes.length === 0) {
      return NextResponse.json(
        { success: false, error: "Invalid proposal_indexes" },
        { status: 400 }
      );
    }

    for (const idx of indexes) {
      if (idx >= proposals.length) continue;
      const replaced = supersededExecutionError(proposals, idx, id);
      if (replaced) {
        return NextResponse.json({ success: false, ...replaced }, { status: 409 });
      }
    }

    const now = new Date().toISOString();
    let waivedAskClarification = false;
    let dismissedOutgoing = false;
    let undidWaivedAskClarification = false;
    const toolInput = toolInputRecord(
      (row as { tool_input?: unknown }).tool_input
    );
    const classify = asClassifyPayload(toolInput?.classify);
    type ChatFollowUp =
      | { kind: "filed"; title: string }
      | {
          kind: "alternates";
          attachment: ChatAttachmentMeta;
          classify: ClassifyPayload | null;
        };
    const chatFollowUps: ChatFollowUp[] = [];
    let chatTitle: string | null | undefined;

    for (const idx of indexes) {
      if (idx >= proposals.length) continue;
      const p = proposals[idx];
      if (!p || p.type === "note_only") continue;

      if (action === "undo") {
        if (p.type === "reply_coparent" ? transmissionStarted(p) : p.executed === true || (p.result_message_id ?? "").trim()) {
          return NextResponse.json(
            { success: false, error: "Sending has started, so this message cannot be undone." },
            { status: 400 }
          );
        }
        if (p.type === "reply_coparent") {
          await cancelScheduledSend(admin, { userId: user.id, sageItemId: id, proposalIndex: idx });
        }
        const wasWaivedAsk =
          p.type === "ask_clarification" && p.status === "waived_by_user";
        const next: PlanProposal = { ...p };
        delete next.approved;
        delete next.approved_at;
        delete next.chosen_date;
        delete next.status;
        delete next.waived_at;
        delete next.scheduled_send_at;
        proposals[idx] = next;
        settleOwnQuestions(proposals, idx, "undone", row as { item_type?: string | null; source_type?: string | null }, now);
        if (wasWaivedAsk) undidWaivedAskClarification = true;
        continue;
      }

      if (action === "agree" && p.type === "reply_coparent") {
        const life = outgoingLifecycle(p);
        if (life === "sent") {
          return NextResponse.json(
            { success: false, error: "This message was already sent." },
            { status: 409 }
          );
        }
        if (life === "sending") {
          return NextResponse.json(
            { success: false, error: "Send already in progress." },
            { status: 409 }
          );
        }
      }

      if (p.executed === true && p.type !== "reply_coparent") continue;
      if (p.status === "waived_by_user") continue;
      if (p.approved === true && p.type !== "reply_coparent") continue;
      if (p.type === "reply_coparent" && outgoingLifecycle(p) === "sent") continue;

      const blocked =
        p.depends_on != null &&
        String(p.depends_on).trim() !== "" &&
        p.unblocked !== true;
      if (action === "agree" && blocked) continue;

      if (action === "agree" && p.type === "reply_coparent") {
        const decision = messageSendDecision(p, Date.parse(now));
        if (decision === "in_progress") {
          return NextResponse.json(
            { success: false, error: "Send already in progress." },
            { status: 409 }
          );
        }
        if (decision === "already_sent") {
          return NextResponse.json(
            { success: false, error: "This message was already sent." },
            { status: 409 }
          );
        }
        const draftBody = approvedMessageBody(p);
        const caseId = (row as { case_id?: string | null }).case_id ?? "";
        if (!caseId) {
          return NextResponse.json(
            { success: false, error: "This item is not attached to a case." },
            { status: 400 }
          );
        }
        let conversationIdForSend =
          typeof body?.conversation_id === "string" ? body.conversation_id : "";
        if (!conversationIdForSend && (row as { source_type?: string | null }).source_type === "message") {
          const sourceId = (row as { source_id?: string | null }).source_id ?? "";
          if (sourceId) {
            const { data: sourceMessage } = await admin
              .from("messages")
              .select("conversation_id")
              .eq("id", sourceId)
              .maybeSingle();
            conversationIdForSend =
              ((sourceMessage as { conversation_id?: string | null } | null)?.conversation_id ?? "").trim();
          }
        }
        const sendGuard = await loadConversationSendGuard(admin, {
          caseId,
          senderId: user.id,
          conversationId: conversationIdForSend || null,
          proposalEmail: p.recipient_email,
          proposalName: p.recipient_name,
          recipientEmail: p.recipient_email,
        });
        if (sendGuard.blocked) {
          return NextResponse.json(
            { success: false, error: sendGuard.reason ?? "This conversation cannot receive a reply." },
            { status: 403 }
          );
        }
        let recipientEmail = (p.recipient_email ?? "").trim();
        let recipientName = (p.recipient_name ?? "").trim();
        if (!recipientEmail) {
          const resolved = await resolveReplyRecipient(admin, {
            caseId,
            senderId: user.id,
            conversationId: conversationIdForSend || null,
            proposalEmail: p.recipient_email,
          });
          if ("error" in resolved) {
            return NextResponse.json(
              { success: false, error: `${RECIPIENT_CLARIFICATION} ${resolved.error}` },
              { status: 400 }
            );
          }
          recipientEmail = resolved.email;
          recipientName = resolved.name;
        }
        if (!draftBody || !recipientEmail) {
          return NextResponse.json(
            {
              success: false,
              error: recipientEmail
                ? "The message is empty."
                : `${RECIPIENT_CLARIFICATION} Add the co-parent's email before sending.`,
            },
            { status: 400 }
          );
        }
        const channel = await resolveSendingChannel(admin, { userId: user.id, caseId });
        if ("error" in channel) {
          return NextResponse.json({ success: false, error: channel.error }, { status: 400 });
        }
        const [prepared] = await prepareOutgoingProposals(admin, {
          caseId,
          senderId: user.id,
          conversationId: conversationIdForSend || null,
          proposals: [{ ...p, type: "reply_coparent", draft: draftBody }],
        });
        if (prepared?.manual_submission_required) {
          return NextResponse.json(
            {
              success: false,
              error:
                prepared.manual_submission_reason ??
                "Submit this communication on Civil Communicator. MyVow will not send it directly to the co-parent.",
            },
            { status: 400 }
          );
        }
        const routingEmail = (prepared?.routing_email ?? "").trim() || null;
        if (prepared?.communication_platform === "civil_communicator" && !routingEmail) {
          return NextResponse.json(
            {
              success: false,
              error:
                "Civil Communicator is the selected communication platform. MyVow will not send this message directly to the co-parent.",
            },
            { status: 400 }
          );
        }
        // The draft goes through the shared outbound review. The parent approves the exact final text.
        const reviewedSend = body?.reviewed_message;
        const reviewedFor =
          reviewedSend && typeof reviewedSend === "object" && !Array.isArray(reviewedSend)
            ? (reviewedSend as ReviewedMessage)
            : null;
        const reviewedText = typeof reviewedFor?.text === "string" ? reviewedFor.text.trim() : "";
        const gate =
          reviewedFor && reviewedFor.proposal_index === idx && reviewedText
            ? reviewGate({
                receipt: reviewedFor.receipt,
                unavailableAcknowledged: reviewedFor.unavailable_ack === true,
                editUnreviewedAcknowledged: reviewedFor.edit_unreviewed_ack === true,
                userId: user.id,
                text: reviewedText,
              })
            : null;
        if (!gate || !gate.ok) {
          const failure = reviewGateFailure(gate && !gate.ok ? gate.reason : "missing");
          return NextResponse.json(
            { success: false, error: failure.message, code: failure.code },
            { status: 409 }
          );
        }
        if (gate.status === "edited_unreviewed_acknowledged") {
          console.warn(`[sage-inbox] sent edited text without another review user_id=${user.id}`);
        }
        const sendBody = reviewedText;
        const urgent = parentMarkedUrgent(body?.urgent);
        const blocked = await ordinarySendBlocked(admin, {
          userId: user.id,
          conversationId: conversationIdForSend || null,
          urgent,
        });
        if (blocked) {
          return NextResponse.json({ success: false, error: blocked }, { status: 403 });
        }
        const delayMinutes = urgent ? 0 : await loadSendingDelayMinutes(admin, user.id);
        if (delayMinutes > 0) {
          const scheduled = await scheduleApprovedSend(admin, {
            userId: user.id,
            caseId,
            sageItemId: id,
            proposalIndex: idx,
            proposalId: (p.id ?? "").trim() || null,
            approvedText: sendBody,
            recipientEmail,
            routingEmail,
            subject: (p.subject ?? "").trim() || null,
            conversationId: conversationIdForSend || null,
            emailThreadId:
              (prepared?.civil_reply_message_id ?? "").trim() ||
              (typeof body?.email_thread_id === "string" ? body.email_thread_id : null),
            sendingChannel: channel.channel,
            communicationPlatform: prepared?.communication_platform ?? null,
            sendAttemptId: `${id}-${idx}-${Date.now()}`,
            reviewReceipt: typeof reviewedFor?.receipt === "string" ? reviewedFor.receipt : null,
            reviewStatus: gate.status,
            approvalSource: "sage",
            delayMinutes,
          });
          if ("error" in scheduled) {
            return NextResponse.json({ success: false, error: scheduled.error }, { status: 500 });
          }
          proposals[idx] = {
            ...p,
            ...(sendBody !== draftBody ? { revised_text: sendBody } : {}),
            approved: true,
            approved_at: p.approved_at ?? new Date().toISOString(),
            review_status: gate.status,
            transmission_status: "approved",
            scheduled_send_at: scheduled.scheduledFor,
            recipient_email: recipientEmail,
          };
          await admin
            .from("sage_items")
            .update({ plan: { ...plan, proposals } })
            .eq("id", id)
            .eq("visible_to", user.id);
          return NextResponse.json({
            success: true,
            scheduled: true,
            scheduled_send_at: scheduled.scheduledFor,
            plan: await planForClient(admin, user.id, row as { case_id?: string | null; source_type?: string | null; source_id?: string | null }, { ...plan, proposals }),
          });
        }
        const withExactText: PlanProposal = {
          ...p,
          ...(sendBody !== draftBody ? { revised_text: sendBody } : {}),
          review_status: gate.status,
        };
        proposals[idx] = {
          ...withExactText,
          send_claim_at: now,
          transmission_status: "sending",
          recipient_email: recipientEmail,
          recipient_name: recipientName || withExactText.recipient_name,
        };
        const claimPlan: SagePlan = { ...plan, proposals };
        const { error: claimError } = await admin
          .from("sage_items")
          .update({ plan: claimPlan })
          .eq("id", id)
          .eq("visible_to", user.id);
        if (claimError) {
          return NextResponse.json(
            { success: false, error: "Could not reserve this send." },
            { status: 500 }
          );
        }
        const { data: claimed } = await admin
          .from("sage_items")
          .select("plan")
          .eq("id", id)
          .eq("visible_to", user.id)
          .maybeSingle();
        const claimedProposals =
          claimed &&
          typeof (claimed as { plan?: { proposals?: PlanProposal[] } }).plan === "object"
            ? ((claimed as { plan?: { proposals?: PlanProposal[] } }).plan?.proposals ?? [])
            : [];
        const claimedProposal = claimedProposals[idx];
        if (claimedProposal?.send_claim_at && claimedProposal.send_claim_at !== now) {
          return NextResponse.json(
            { success: false, error: "Send already in progress." },
            { status: 409 }
          );
        }
        if (claimedProposal && outgoingLifecycle(claimedProposal) === "sent") {
          return NextResponse.json(
            { success: false, error: "This message was already sent." },
            { status: 409 }
          );
        }
        const proposalSubject = (p.subject ?? "").trim();
        if (!proposalSubject && chatTitle === undefined) {
          chatTitle = await sageChatTitle(
            admin,
            user.id,
            (row as { source_id?: string | null }).source_id ?? null
          );
        }
        const sent = await deliverParentMessage(admin, {
          caseId,
          senderId: user.id,
          body: sendBody,
          recipientEmail,
          routingEmail,
          subject: proposalSubject || chatTitle || null,
          conversationId: conversationIdForSend || null,
          emailThreadId:
            (prepared?.civil_reply_message_id ?? "").trim() ||
            (typeof body?.email_thread_id === "string" ? body.email_thread_id : null),
          proposalId: (p.id ?? "").trim() || null,
          attachment: attachmentIntent(p),
          acknowledgeAttachmentOmission: body?.acknowledge_attachment_omission === true,
          urgent: parentMarkedUrgent(body?.urgent),
          runInBackground: (task) => waitUntil(task),
        });
        if (!sent.ok) {
          proposals[idx] = { ...p };
          delete proposals[idx].send_claim_at;
          await admin
            .from("sage_items")
            .update({ plan: { ...plan, proposals } })
            .eq("id", id)
            .eq("visible_to", user.id);
          return NextResponse.json(
            { success: false, error: sent.message, ...(sent.code ? { code: sent.code } : {}) },
            { status: sent.status }
          );
        }
        const confirmed = sent.transmissionStatus === "sent";
        proposals[idx] = {
          ...withExactText,
          approved: true,
          approved_at: p.approved_at ?? now,
          executed: confirmed,
          ...(confirmed ? { executed_at: now } : {}),
          result_message_id: sent.messageId,
          delivery_status: sent.deliveryStatus,
          transmission_status: sent.transmissionStatus,
          send_error: sent.sendError,
          sending_channel: sent.sendingChannel,
          sending_address: sent.sendingAddress,
          sent_at: sent.sentAt,
          recipient_email: sent.recipientEmail,
          recipient_name: recipientName || withExactText.recipient_name,
          attachment_delivery: sent.attachment,
        };
        delete proposals[idx].send_claim_at;
        if (confirmed) {
          settleOwnQuestions(proposals, idx, "completed", row as { item_type?: string | null; source_type?: string | null }, now);
        }
        continue;
      }

      if (action === "agree") {
        // Calendar, expense, and document must go through the form + execute, never record-only approve.
        if (isFormExecuteProposal(p.type)) continue;
        if (p.type === "reply_coparent") continue;
        const chosenDate =
          dates[String(idx)] ?? dates[idx as unknown as string] ?? undefined;
        proposals[idx] = {
          ...p,
          approved: true,
          approved_at: now,
          ...(typeof chosenDate === "string" && chosenDate.trim()
            ? { chosen_date: chosenDate.trim() }
            : {}),
        };
      } else {
        if (isLogDocumentProposal(p.type)) {
          const attachment = attachmentFromProposal(p, toolInput);
          if (attachment) {
            const { error: docErr } = await admin
              .from("documents")
              .update({ status: "dismissed" })
              .eq("id", attachment.document_id);
            if (docErr) {
              console.error("[sage-inbox/POST] document dismiss failed:", docErr);
              return NextResponse.json(
                { success: false, error: "Failed to dismiss the document." },
                { status: 500 }
              );
            }
            chatFollowUps.push({
              kind: "alternates",
              attachment,
              classify,
            });
          }
        }
        proposals[idx] = {
          ...p,
          status: "waived_by_user",
          waived_at: now,
          approved: false,
        };
        if (p.type === "reply_coparent") {
          dismissedOutgoing = true;
          for (let other = 0; other < proposals.length; other += 1) {
            if (other === idx) continue;
            const sibling = proposals[other];
            if (!sibling || sibling.executed === true) continue;
            const siblingStatus = (sibling.status ?? "").toLowerCase();
            if (
              siblingStatus === "waived_by_user" ||
              siblingStatus === "canceled" ||
              siblingStatus === "cancelled" ||
              siblingStatus === "dismissed" ||
              siblingStatus === "superseded" ||
              siblingStatus === "executed" ||
              siblingStatus === "completed"
            ) {
              continue;
            }
            const closesWithMessage =
              sibling.type === "reply_coparent" ||
              (sibling.type === "ask_clarification" && Array.isArray(sibling.selection_options));
            if (!closesWithMessage) continue;
            proposals[other] = {
              ...sibling,
              status: "waived_by_user",
              waived_at: now,
              approved: false,
            };
          }
        }
        if (p.type === "ask_clarification") {
          waivedAskClarification = true;
        } else {
          settleOwnQuestions(proposals, idx, "dismissed", row as { item_type?: string | null; source_type?: string | null }, now);
        }
      }
    }

    // v1 simplification: dismissing ANY ask_clarification proposal sets unblocked = true
    // on all OTHER proposals in that plan that had a non-null depends_on.
    if (waivedAskClarification) {
      for (let i = 0; i < proposals.length; i++) {
        const p = proposals[i];
        if (!p) continue;
        if (p.status === "waived_by_user") continue;
        if (p.depends_on != null && String(p.depends_on).trim() !== "") {
          proposals[i] = { ...p, unblocked: true };
        }
      }
    }

    if (undidWaivedAskClarification) {
      const stillHasWaivedAsk = proposals.some(
        (p) => p.type === "ask_clarification" && p.status === "waived_by_user"
      );
      if (!stillHasWaivedAsk) {
        for (let i = 0; i < proposals.length; i++) {
          const p = proposals[i];
          if (!p) continue;
          if (p.depends_on != null && String(p.depends_on).trim() !== "") {
            const next = { ...p };
            delete next.unblocked;
            proposals[i] = next;
          }
        }
      }
    }

    const updatedPlan: SagePlan = { ...plan, proposals };

    const { error: updateError } = await admin
      .from("sage_items")
      .update({ plan: updatedPlan, status: "in_progress" })
      .eq("id", id)
      .eq("visible_to", user.id);

    if (updateError) {
      console.error("[sage-inbox/POST] Failed to update plan:", updateError);
      return NextResponse.json(
        { success: false, error: updateError.message ?? "Failed to record action" },
        { status: 500 }
      );
    }

    const sageMessages: Record<string, unknown>[] = [];
    const sourceId = (row as { source_id?: string | null }).source_id ?? null;
    const caseId = (row as { case_id?: string | null }).case_id ?? null;
    if (dismissedOutgoing && caseId) {
      await closeStaleMessageSelections(admin, user.id, caseId);
    }
    let sessionId: string | null = null;
    if (sourceId) {
      const { data: sourceMsg } = await admin
        .from("sage_journal_messages")
        .select("session_id")
        .eq("id", sourceId)
        .maybeSingle();
      sessionId =
        typeof sourceMsg?.session_id === "string" ? sourceMsg.session_id : null;
    }

    for (const follow of chatFollowUps) {
      if (follow.kind === "filed") {
        const content = `Filed “${follow.title}” in your documents.`;
        const sagePayload: Record<string, unknown> = {
          user_id: user.id,
          role: "sage",
          content,
          created_at: new Date().toISOString(),
          ...(sessionId ? { session_id: sessionId } : {}),
        };
        const { data: sageRow, error: sageErr } = await admin
          .from("sage_journal_messages")
          .insert(sagePayload)
          .select("id, user_id, role, content, created_at, session_id")
          .single();
        if (sageErr) {
          console.warn("[sage-inbox/POST] filed confirmation insert failed:", sageErr.message);
          continue;
        }
        sageMessages.push({
          ...(sageRow as Record<string, unknown>),
          sage_item: null,
        });
        continue;
      }

      if (!caseId) continue;
      const alternate = buildAlternateTypeResult(
        follow.attachment,
        "document",
        sourceId ?? undefined
      );
      const followClassify = follow.classify;
      const followToolInput = followClassify
        ? {
            ...mergeClassifyIntoToolInput(
              alternate.interpretation.entities as unknown as Record<string, unknown>,
              alternate,
              followClassify,
              follow.attachment
            ),
            classify: followClassify,
          }
        : {
            attached_document_id: follow.attachment.document_id,
            attached_file_name: follow.attachment.file_name,
            attached_file_url: follow.attachment.url,
          };
      const { intent } = alternate.interpretation;
      const { data: itemRow, error: insertItemError } = await admin
        .from("sage_items")
        .insert({
          case_id: caseId,
          source_type: "chat",
          source_id: sourceId,
          visible_to: user.id,
          item_type: intent.item_type,
          domain: intent.domain,
          summary: intent.summary,
          evidence_excerpt: intent.evidence_excerpt,
          tool_name: intent.tool_name,
          action_required: intent.action_required,
          action_type: intent.action_type,
          urgency: intent.urgency,
          confidence: intent.confidence,
          tool_input: followToolInput,
          child_ids: alternate.child_ids,
          plan: alternate.plan,
          status: "pending",
        })
        .select(SAGE_ITEM_SELECT)
        .single();
      if (insertItemError || !itemRow) {
        console.error(
          "[sage-inbox/POST] alternate-type sage_items insert failed:",
          insertItemError
        );
        continue;
      }
      const content = intent.summary;
      const sagePayload: Record<string, unknown> = {
        user_id: user.id,
        role: "sage",
        content,
        created_at: new Date().toISOString(),
        ...(sessionId ? { session_id: sessionId } : {}),
        sage_item_id: itemRow.id,
      };
      const { data: sageRow, error: sageErr } = await admin
        .from("sage_journal_messages")
        .insert(sagePayload)
        .select("id, user_id, role, content, created_at, session_id, sage_item_id")
        .single();
      if (sageErr || !sageRow) {
        console.warn(
          "[sage-inbox/POST] alternate-type journal insert failed:",
          sageErr?.message
        );
        continue;
      }
      sageMessages.push({
        ...(sageRow as Record<string, unknown>),
        sage_item: itemRow,
      });
    }

    if (sessionId && sageMessages.length > 0) {
      await admin
        .from("sage_sessions")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", sessionId)
        .eq("user_id", user.id);
    }

    return NextResponse.json({
      success: true,
      plan: await planForClient(admin, user.id, row as { case_id?: string | null; source_type?: string | null; source_id?: string | null }, updatedPlan),
      ...(sageMessages[0] ? { sage_message: sageMessages[0] } : {}),
      ...(sageMessages.length > 0 ? { sage_messages: sageMessages } : {}),
    });
  } catch (e) {
    console.error("[sage-inbox/POST] Unhandled error:", e);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

/**
 * PATCH /api/sage-inbox
 * Body: { id, status?: 'archived'|'pending'|'dismissed', flagged?: boolean }
 * Updates sage_items for an item visible to the current user.
 */
export async function PATCH(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as
      | { id?: string | null; status?: string | null; flagged?: boolean | null }
      | null;

    const id = body?.id ? String(body.id) : "";
    const status =
      body?.status === "archived" ||
      body?.status === "pending" ||
      body?.status === "dismissed"
        ? body.status
        : null;
    const hasFlagged = typeof body?.flagged === "boolean";
    const flagged = hasFlagged ? body!.flagged : null;

    if (!id || (status === null && !hasFlagged)) {
      return NextResponse.json(
        { success: false, error: "Invalid id or update fields" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const updates: { status?: string; flagged?: boolean } = {};
    if (status) updates.status = status;
    if (hasFlagged) updates.flagged = flagged as boolean;

    const admin = getServiceRoleClient();
    const { error: updateError } = await admin
      .from("sage_items")
      .update(updates)
      .eq("id", id)
      .eq("visible_to", user.id);

    if (updateError) {
      console.error("[sage-inbox/PATCH] Failed to update sage_items:", updateError);
      return NextResponse.json(
        { success: false, error: updateError.message ?? "Failed to update" },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (e) {
    console.error("[sage-inbox/PATCH] Unhandled error:", e);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
