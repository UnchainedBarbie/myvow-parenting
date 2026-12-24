import { NextRequest, NextResponse } from "next/server";
import { createClient, getServiceRoleClient } from "@/lib/supabase/server";
import { linkUnassignedParentMessages } from "@/lib/messages/deliver-parent-message";
import { presentMessageForViewer } from "@/lib/messages/parent-message-visibility";
import { latestThreadPreview } from "@/lib/messages/thread-preview";
import { assignedChildIds } from "@/lib/messages/conversation-child-ids";
import { ALLOWED_TOPICS } from "@/lib/messages/conversation-topics";
import { isMissingRelation, isRecordCategoryId } from "@/lib/record/record-categories";
import {
  loadBreakHold,
  quietHeldConversation,
  wantsHeldCommunications,
} from "@/lib/communication/break-presentation";

type ConversationRow = {
  id: string;
  case_id: string;
  subject: string;
  child_id: string | null;
  topic: string | null;
  created_at: string;
  updated_at: string;
  status?: string | null;
};

type MessageRow = {
  id: string;
  conversation_id: string | null;
  original_content: string;
  ai_rewritten_content: string | null;
  direction: "incoming" | "outgoing";
  created_at: string;
  read_at: string | null;
  category: string | null;
  ai_classification: string | null;
  emotional_intensity_score: number | null;
  is_emergency?: boolean | null;
};

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
  const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const admin = getServiceRoleClient();

    const { data: membership } = await admin
      .from("case_members")
      .select("case_id")
      .eq("user_id", user.id)
      .limit(1)
      .maybeSingle();

    const caseId = membership?.case_id as string | null;
    console.log("[conversations.GET] membership", {
      userId: user.id,
      membership,
      caseId,
    });
    if (!caseId) {
      return NextResponse.json({ conversations: [] });
    }

    await linkUnassignedParentMessages(admin, caseId);

    const { data: conversationsRaw, error: convError } = await admin
      .from("conversations")
      .select(
        "id, case_id, subject, child_id, topic, created_at, updated_at, status"
      )
      .eq("case_id", caseId)
      .order("updated_at", { ascending: false });

    console.log("conversations query error:", convError);
    console.log("conversations data:", conversationsRaw);
    console.log("conversations count:", conversationsRaw?.length);

    console.log("[conversations.GET] conversations query result", {
      caseId,
      count: conversationsRaw?.length ?? 0,
      error: convError,
    });

    if (convError) {
      return NextResponse.json(
        { error: convError.message },
        { status: 500 }
      );
    }

    const conversations = (conversationsRaw ?? []) as ConversationRow[];
    if (conversations.length === 0) {
      return NextResponse.json({ conversations: [] });
    }

    const convIds = conversations.map((c) => c.id);
    const childIdsByConversation = new Map<string, string[]>();
    const { data: childRows, error: childLinkError } = await admin
      .from("conversation_children")
      .select("conversation_id, child_id")
      .in("conversation_id", convIds);
    if (childLinkError && !isMissingRelation(childLinkError)) {
      return NextResponse.json({ error: childLinkError.message }, { status: 500 });
    }
    for (const row of childRows ?? []) {
      const conversationId = (row as { conversation_id?: string }).conversation_id;
      const childId = (row as { child_id?: string }).child_id;
      if (!conversationId || !childId) continue;
      const list = childIdsByConversation.get(conversationId) ?? [];
      list.push(childId);
      childIdsByConversation.set(conversationId, list);
    }

    const { data: messagesRaw, error: msgError } = await admin
      .from("messages")
      .select(
        "id, conversation_id, sender_id, original_content, ai_rewritten_content, direction, created_at, read_at, category, ai_classification, emotional_intensity_score, is_emergency, delivery_status, delivered_at"
      )
      .in("conversation_id", convIds);

    console.log("[conversations.GET] messages query result", {
      convIdsCount: convIds.length,
      msgCount: messagesRaw?.length ?? 0,
      error: msgError,
    });

    if (msgError) {
      return NextResponse.json(
        { error: msgError.message },
        { status: 500 }
      );
    }

    const messages = ((messagesRaw ?? []) as (MessageRow & {
      sender_id?: string | null;
      delivery_status?: string | null;
      delivered_at?: string | null;
    })[]).flatMap((row) => {
      const view = presentMessageForViewer(row, user.id);
      if (!view.show) return [];
      return [{ ...row, direction: view.direction }];
    });

    const byConversation: Record<string, MessageRow[]> = {};
    for (const m of messages) {
      const cid = m.conversation_id;
      if (!cid) continue;
      if (!byConversation[cid]) byConversation[cid] = [];
      byConversation[cid].push(m);
    }

    // Determine which conversations have messages flagged by the current user
    const messageIds = messages.map((m) => m.id);
    const flaggedByConversation = new Set<string>();
    if (messageIds.length > 0) {
      const { data: flags } = await admin
        .from("message_user_flags")
        .select("message_id")
        .eq("user_id", user.id)
        .in("message_id", messageIds);

      if (flags && flags.length > 0) {
        const flaggedIds = new Set<string>(
          flags.map((f: { message_id: string }) => f.message_id)
        );
        for (const m of messages) {
          if (flaggedIds.has(m.id) && m.conversation_id) {
            flaggedByConversation.add(m.conversation_id);
          }
        }
      }
    }

    // Pins and conversation-level flags (private to user)
    const pinnedConversationIds = new Set<string>();
    const conversationFlaggedIds = new Set<string>();
    try {
      const { data: pins } = await admin
        .from("conversation_user_pins")
        .select("conversation_id")
        .eq("user_id", user.id)
        .in("conversation_id", convIds);
      if (pins) {
        for (const p of pins as { conversation_id: string }[]) {
          pinnedConversationIds.add(p.conversation_id);
        }
      }
    } catch {
      // table may not exist yet
    }
    try {
      const { data: convFlags } = await admin
        .from("conversation_user_flags")
        .select("conversation_id")
        .eq("user_id", user.id)
        .in("conversation_id", convIds);
      if (convFlags) {
        for (const f of convFlags as { conversation_id: string }[]) {
          conversationFlaggedIds.add(f.conversation_id);
        }
      }
    } catch {
      // table may not exist yet
    }

    const summaries = conversations.map((c) => {
      const list = (byConversation[c.id] ?? []).slice().sort((a, b) => {
        if (a.created_at < b.created_at) return -1;
        if (a.created_at > b.created_at) return 1;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
      const latest = latestThreadPreview(list);
      const unreadCount = list.filter(
        (m) => m.direction === "incoming" && m.read_at == null
      ).length;
      const lastPreview = latest.preview;

      const rawTopicTag = (c.topic ?? "General").trim();
      const category: string = ALLOWED_TOPICS.has(rawTopicTag)
        ? rawTopicTag
        : "General";

      // Derive tone (calm / elevated) from AI classification / intensity
      let tone: "calm" | "elevated" = "calm";
      let hasEmergencyMessage = false;
      for (const m of list) {
        const cls = (m.ai_classification ?? "").toLowerCase();
        const intensity =
          typeof m.emotional_intensity_score === "number"
            ? Number(m.emotional_intensity_score)
            : 0;
        if (
          ["escalatory", "threatening", "coercive", "manipulative"].includes(cls) ||
          intensity >= 0.7
        ) {
          tone = "elevated";
        }
        if (m.is_emergency) {
          hasEmergencyMessage = true;
        }
        if (tone === "elevated" && hasEmergencyMessage) {
          break;
        }
      }

      const rawStatus = (c.status as string | null)?.toLowerCase().trim() ?? "open";
      // Treat legacy "resolved" as "archived" for UI purposes.
      const normalizedStatus =
        rawStatus === "archived" || rawStatus === "resolved" ? "archived" : "open";
      const status: "open" | "archived" = normalizedStatus === "archived" ? "archived" : "open";
      const topicTag = category;

      return {
        id: c.id,
        case_id: c.case_id,
        subject: c.subject,
        child_id: c.child_id,
        child_ids: assignedChildIds({
          childIds: childIdsByConversation.get(c.id) ?? [],
          childId: c.child_id,
        }),
        created_at: c.created_at,
        updated_at: c.updated_at,
        last_message_preview: lastPreview,
        last_message_created_at: latest.created_at,
        unread_count: unreadCount,
        category: topicTag,
        message_count: list.length,
        has_flagged_by_me: flaggedByConversation.has(c.id),
        conversation_flagged_by_me: conversationFlaggedIds.has(c.id),
        pinned_by_me: pinnedConversationIds.has(c.id),
        status,
        tone,
        has_emergency: hasEmergencyMessage,
      };
    });

    const includeHeld = wantsHeldCommunications(request.nextUrl.searchParams.get("include_held"));
    const hold = includeHeld ? null : await loadBreakHold(admin, user.id);
    const presented = hold
      ? summaries.map((summary) =>
          quietHeldConversation(summary, hold, byConversation[summary.id] ?? [], latestThreadPreview)
        )
      : summaries;

    // Pinned first, then by updated_at desc
    presented.sort((a, b) => {
      const aPinned = (a as { pinned_by_me?: boolean }).pinned_by_me ?? false;
      const bPinned = (b as { pinned_by_me?: boolean }).pinned_by_me ?? false;
      if (aPinned && !bPinned) return -1;
      if (!aPinned && bPinned) return 1;
      return (b.updated_at || "").localeCompare(a.updated_at || "");
    });

    return NextResponse.json({ conversations: presented });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load conversations" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const admin = getServiceRoleClient();

    const {
      data: membership,
      error: membershipError,
    } = await admin
      .from("case_members")
      .select("case_id")
      .eq("user_id", user.id)
      .limit(1)
      .maybeSingle();

    if (membershipError) {
      return NextResponse.json(
        { error: membershipError.message },
        { status: 500 }
      );
    }

    const caseId = membership?.case_id as string | null;
    if (!caseId) {
      return NextResponse.json(
        { error: "No active case" },
        { status: 400 }
      );
    }

    const body = await request.json();
    const { subject, child_id, category, topic, record_categories } = body as {
      subject?: string;
      child_id?: string | null;
      category?: string | null;
      topic?: string | null;
      record_categories?: unknown;
    };

    const trimmedSubject = (subject ?? "").trim();
    if (!trimmedSubject) {
      return NextResponse.json(
        { error: "Subject is required" },
        { status: 400 }
      );
    }

    const topicValue = (topic ?? category ?? "").trim();
    if (!topicValue || !ALLOWED_TOPICS.has(topicValue)) {
      return NextResponse.json(
        {
          error:
            "Topic is required and must be one of: " +
            [...ALLOWED_TOPICS].join(", "),
        },
        { status: 400 }
      );
    }

    const { data, error } = await admin
      .from("conversations")
      .insert({
        case_id: caseId,
        subject: trimmedSubject,
        child_id: child_id || null,
        topic: topicValue,
        created_by: user.id,
      })
      .select("id, case_id, subject, child_id, created_at, updated_at")
      .single();

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: 500 }
      );
    }

    const createdChildId = (data as { id?: string; child_id?: string | null } | null)?.child_id;
    if (data?.id && createdChildId) {
      const linked = await admin
        .from("conversation_children")
        .insert({ conversation_id: data.id, child_id: createdChildId });
      if (linked.error && !isMissingRelation(linked.error)) {
        return NextResponse.json(
          { conversation: data, children_error: linked.error.message },
          { status: 201 }
        );
      }
    }

    const recordCategories = Array.isArray(record_categories)
      ? [...new Set(record_categories.filter((value): value is string => typeof value === "string" && isRecordCategoryId(value)))]
      : [];
    let categoriesAvailable = true;
    if (recordCategories.length > 0 && data?.id) {
      const { error: categoryError } = await admin.from("conversation_categories").insert(
        recordCategories.map((categoryId) => ({
          conversation_id: data.id,
          case_id: caseId,
          category: categoryId,
          created_by: user.id,
        }))
      );
      if (categoryError && isMissingRelation(categoryError)) {
        categoriesAvailable = false;
      } else if (categoryError) {
        return NextResponse.json(
          { conversation: data, categories_error: categoryError.message },
          { status: 201 }
        );
      }
    }

    return NextResponse.json({ conversation: data, categories_available: categoriesAvailable });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to create conversation" },
      { status: 500 }
    );
  }
}

