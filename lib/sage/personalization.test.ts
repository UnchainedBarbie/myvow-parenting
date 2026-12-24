/**
 * Run with: npx tsx lib/sage/personalization.test.ts
 *
 * Checks runtime guidance, privacy isolation, and that communication safeguards stay in place.
 * Does not send messages or write production data.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { FakeDb } from "@/lib/messages/fake-admin";
import { processChatMessage } from "@/lib/sage/chat";
import { buildConversationPacket, replyRequestBody } from "@/lib/sage/conversation-reply";
import { buildContextFrame } from "@/lib/sage/context-frame";
import { draftRequestBody } from "@/lib/sage/conversation-action";
import {
  composeBriefing,
  readIncomingCommunication,
  readingUserMessage,
} from "@/lib/sage/communication-reading";
import { buildIncomingContext } from "@/lib/sage/incoming-context";
import {
  DEFAULT_SAGE_PERSONALIZATION,
  briefingPersonalizationNote,
  emptyPersonalizationContext,
  formatPersonalizationBlock,
  normalizeSagePersonalization,
  outgoingContainsPrivateVow,
  parsePersonalGoals,
  workflowForTurn,
  type SagePersonalizationContext,
} from "@/lib/sage/personalization";
import {
  hasCurrentParentMembership,
  loadSagePersonalization,
  loadSagePersonalizationContext,
  PersonalizationAccessError,
  saveSagePersonalization,
} from "@/lib/sage/personalization-store";

const CASE = "case-1";
const OTHER_CASE = "case-2";
const ASHLEY = "parent-ashley";
const KEVIN = "parent-kevin";
const REPLACED = "parent-replaced";
const CHILD = "child-1";
const VOW = "I will speak about the children with respect, even when I am upset.";

function seedMemberships(db: FakeDb) {
  db.seed("case_members", [
    { id: "m-ashley", case_id: CASE, user_id: ASHLEY, role: "parent", membership_status: "active" },
    { id: "m-kevin", case_id: CASE, user_id: KEVIN, role: "parent", membership_status: "active" },
    { id: "m-ashley-other", case_id: OTHER_CASE, user_id: ASHLEY, role: "parent", membership_status: "active" },
    { id: "m-replaced", case_id: CASE, user_id: REPLACED, role: "parent", membership_status: "replaced" },
    { id: "m-child", case_id: CASE, user_id: CHILD, role: "child", membership_status: "active" },
  ]);
}

function context(over: Partial<SagePersonalizationContext["preferences"]> = {}, vows: SagePersonalizationContext["vows"] = []): SagePersonalizationContext {
  return {
    preferences: normalizeSagePersonalization({ ...DEFAULT_SAGE_PERSONALIZATION, ...over }),
    vows,
  };
}

function incoming() {
  const ctx = buildIncomingContext({
    message: {
      id: "11111111-1111-4111-8111-111111111111",
      case_id: CASE,
      conversation_id: "conv-1",
      sender_id: KEVIN,
      direction: "incoming",
      original_content: "Can you review the pediatrician list and share your feedback?",
      created_at: "2026-10-23T15:00:00Z",
    },
    subject: "Doctor",
    recipientId: ASHLEY,
    recipientRole: "parent",
    thread: [],
    documents: [],
    children: ["Ashley"],
    authority: [],
  });
  assert.ok(ctx);
  return ctx;
}

async function main() {
  delete process.env.ANTHROPIC_API_KEY;

  // Neutral defaults for a parent who has not chosen.
  {
    const defaults = normalizeSagePersonalization(null);
    assert.equal(defaults.parentingApproach, null);
    assert.equal(defaults.relationshipDynamics, null);
    assert.deepEqual(defaults.goals, []);
    assert.equal(defaults.coachingStyle, "balanced");
    assert.equal(defaults.safetyConcerns, false);
    const block = formatPersonalizationBlock(emptyPersonalizationContext(), "private_coaching");
    assert.match(block, /has not chosen a parenting approach/);
    assert.match(block, /has not described the relationship/);
    assert.doesNotMatch(block, /high-conflict/);
  }

  // Each parenting approach produces distinct guidance. Collaborative is not ranked above parallel.
  {
    const collaborative = formatPersonalizationBlock(context({ parentingApproach: "collaborative" }), "private_coaching");
    const structured = formatPersonalizationBlock(context({ parentingApproach: "structured" }), "private_coaching");
    const parallel = formatPersonalizationBlock(context({ parentingApproach: "parallel" }), "private_coaching");
    const evolving = formatPersonalizationBlock(context({ parentingApproach: "evolving" }), "private_coaching");
    assert.match(collaborative, /shared problem-solving/);
    assert.match(collaborative, /not a superior one/);
    assert.match(structured, /clear agreements/);
    assert.match(parallel, /concise necessary communication/);
    assert.match(parallel, /Do not discourage required consultation/);
    assert.match(evolving, /still evolving/);
    assert.notEqual(collaborative, parallel);
    assert.match(parallel, /Parenting orders, joint decision-making duties/);
  }

  // Relationship dynamics change guidance without diagnosing or validating accusations.
  {
    const strained = formatPersonalizationBlock(context({ relationshipDynamics: "persistent_conflict" }), "conflict");
    assert.match(strained, /clarity, de-escalation/);
    assert.match(strained, /Do not automatically validate negative interpretations/);
    assert.match(strained, /Do not classify either parent as high-conflict/);
    assert.match(strained, /Do not diagnose the co-parent/);
    const safety = formatPersonalizationBlock(
      context({ relationshipDynamics: "strained", safetyConcerns: true, communicationRestrictions: true }),
      "private_coaching"
    );
    assert.match(safety, /not a higher level of ordinary conflict/);
    assert.match(safety, /Do not pressure the parent toward direct contact/);
    assert.match(safety, /court orders/);
  }

  // Goals distinguish cooperation from reducing conflict, and unknown identifiers are rejected.
  {
    const goals = formatPersonalizationBlock(
      context({ goals: ["strengthen_cooperation", "reduce_conflict", "personal_commitments"] }),
      "reflection"
    );
    assert.match(goals, /strengthen cooperation. That is not the same as only reducing conflict/);
    assert.match(goals, /Reducing conflict is not the same as improving the relationship/);
    assert.match(goals, /personal commitments/);
    assert.deepEqual(parsePersonalGoals(["reduce_conflict", "reduce_conflict", "focus_on_children"]), [
      "reduce_conflict",
      "focus_on_children",
    ]);
    assert.equal(parsePersonalGoals(["reduce_conflict", "diagnose_coparent"]), null);
    assert.equal(parsePersonalGoals("reduce_conflict"), null);
    assert.deepEqual(normalizeSagePersonalization({ goals: ["reduce_conflict", "not_a_goal"] as never }).goals, []);
  }

  // Coaching style changes private guidance. Supportive does not mean automatic agreement.
  {
    const gentle = formatPersonalizationBlock(context({ coachingStyle: "gentle" }), "private_coaching");
    const direct = formatPersonalizationBlock(context({ coachingStyle: "direct" }), "private_coaching");
    const balanced = formatPersonalizationBlock(context({ coachingStyle: "balanced" }), "private_coaching");
    assert.match(gentle, /do not automatically agree/);
    assert.match(direct, /Respectfully challenge/);
    assert.match(balanced, /balanced and practical/);
    assert.notEqual(gentle, direct);
    const outgoing = formatPersonalizationBlock(context({ coachingStyle: "direct" }), "outgoing_draft");
    assert.doesNotMatch(outgoing, /Respectfully challenge/);
    assert.match(outgoing, /Do not copy preferences, coaching, or vows into the outgoing message/);
  }

  // Vow guidance loads only when enabled, and never belongs in an outgoing draft.
  {
    const on = formatPersonalizationBlock(context({ vowGuidance: true }, [{ content: VOW, pinned: true }]), "private_coaching");
    const off = formatPersonalizationBlock(context({ vowGuidance: false }, [{ content: VOW, pinned: true }]), "private_coaching");
    assert.match(on, /I will speak about the children with respect/);
    assert.doesNotMatch(off, /I will speak about the children with respect/);
    assert.match(off, /Do not load or reference personal vows/);
    const draft = formatPersonalizationBlock(context({ vowGuidance: true }, [{ content: VOW, pinned: true }]), "outgoing_draft");
    assert.doesNotMatch(draft, /I will speak about the children with respect/);
    assert.equal(outgoingContainsPrivateVow(`Please remember: ${VOW}`, [{ content: VOW, pinned: true }]), true);
    assert.equal(outgoingContainsPrivateVow("Pickup is Saturday at 5pm.", [{ content: VOW, pinned: true }]), false);
  }

  // Proactive coaching can be turned off. Administrative turns stay practical.
  {
    const on = formatPersonalizationBlock(context({ proactiveCoaching: true }), "incoming_briefing");
    const off = formatPersonalizationBlock(context({ proactiveCoaching: false }), "incoming_briefing");
    assert.match(on, /Proactive coaching is on/);
    assert.match(off, /unless the parent explicitly asks for coaching/);
    assert.equal(workflowForTurn("Log the dentist expense"), "administrative");
    const admin = formatPersonalizationBlock(context({ proactiveCoaching: true }), "administrative");
    assert.match(admin, /Do not add unsolicited coaching/);
    assert.equal(
      briefingPersonalizationNote(context({ parentingApproach: "parallel", proactiveCoaching: false }), true),
      ""
    );
    assert.match(
      briefingPersonalizationNote(context({ parentingApproach: "parallel", proactiveCoaching: true }), true),
      /brief and limited to what the children need/
    );
  }

  // Runtime: private chat packet, incoming reading, briefing, and draft request all receive the shared context.
  {
    const personalization = context(
      { parentingApproach: "parallel", relationshipDynamics: "persistent_conflict", coachingStyle: "direct", goals: ["healthier_boundaries"] },
      [{ content: VOW, pinned: false }]
    );
    const packet = buildConversationPacket({
      message: "I am so angry. What should I say?",
      personalization,
    });
    const reply = JSON.stringify(replyRequestBody(packet));
    assert.match(reply, /PERSONALIZATION_BEGIN/);
    assert.match(reply, /concise necessary communication/);
    assert.match(reply, /Respectfully challenge/);
    assert.match(reply, /I will speak about the children with respect/);

    const seen: string[] = [];
    await processChatMessage({
      message: "I'm frustrated with my co-parent.",
      case_id: CASE,
      timezone: "America/Denver",
      viewerId: ASHLEY,
      conversationModel: {
        reply: async (next) => {
          seen.push(next.personalizationLines.join("\n"));
          return "Let's look at a short reply that stays with the facts.";
        },
        readTurn: async () => "other",
      },
      conversationActionModel: null,
      arbitrationModel: null,
      reasonAboutDocument: null,
      shadow: false,
      personalization,
    });
    assert.equal(seen.length, 1);
    assert.match(seen[0], /concise necessary communication/);
    assert.match(seen[0], /healthier boundaries/);

    const readingSeen: string[] = [];
    await readIncomingCommunication(incoming(), async (_system, user) => {
      readingSeen.push(user);
      return JSON.stringify({
        intentions: [{ kind: "feedback_request", summary: "Your co-parent wants feedback on the pediatrician list.", asksRecipientTo: "review the list and share feedback", attachmentFileName: null }],
        pendingDecisions: [],
        responseOptions: ["Share feedback", "Ask for more time"],
      });
    }, personalization);
    assert.match(readingSeen[0], /PERSONALIZATION_BEGIN/);
    assert.match(readingUserMessage(incoming(), personalization), /persistent conflict/);

    const briefing = composeBriefing(
      {
        intentions: [{ kind: "feedback_request", summary: "Your co-parent wants feedback on the pediatrician list.", asksRecipientTo: "review the list and share feedback", attachmentFileName: null }],
        pendingDecisions: [],
        responseOptions: ["Share feedback"],
      },
      incoming(),
      personalization
    );
    assert.match(briefing, /brief and limited to what the children need/);
    assert.doesNotMatch(briefing, /I will speak about the children with respect/);

    const frame = buildContextFrame({
      parentId: ASHLEY,
      caseId: CASE,
      message: "Please draft a reply.",
      personalization,
    });
    const draft = String(draftRequestBody(frame).messages[0].content);
    assert.match(draft, /PERSONALIZATION_BEGIN/);
    assert.match(draft, /concise necessary communication/);
    assert.doesNotMatch(draft, /I will speak about the children with respect/);
  }

  // Privacy: each parent on each case keeps a separate row. Vows stay with their author.
  {
    const db = new FakeDb();
    seedMemberships(db);
    db.seed("sage_personalization", [
      {
        id: "p1",
        user_id: ASHLEY,
        case_id: CASE,
        parenting_approach: "parallel",
        relationship_dynamics: "strained",
        safety_concerns: true,
        communication_restrictions: false,
        goals: ["healthier_boundaries"],
        coaching_style: "direct",
        vow_guidance: true,
        proactive_coaching: false,
      },
      {
        id: "p2",
        user_id: KEVIN,
        case_id: CASE,
        parenting_approach: "collaborative",
        relationship_dynamics: "cooperative",
        safety_concerns: false,
        communication_restrictions: false,
        goals: ["strengthen_cooperation"],
        coaching_style: "gentle",
        vow_guidance: false,
        proactive_coaching: true,
      },
    ]);
    db.seed("vows", [
      { id: "v1", user_id: ASHLEY, case_id: CASE, content: VOW, is_pinned: true, deleted_at: null, created_at: "2026-01-01" },
      { id: "v2", user_id: KEVIN, case_id: CASE, content: "Kevin private vow that Ashley must never see.", is_pinned: true, deleted_at: null, created_at: "2026-01-01" },
      { id: "v3", user_id: ASHLEY, case_id: OTHER_CASE, content: "A vow from another family.", is_pinned: true, deleted_at: null, created_at: "2026-01-01" },
    ]);
    const ashley = await loadSagePersonalizationContext(db as never, ASHLEY, CASE);
    const kevin = await loadSagePersonalizationContext(db as never, KEVIN, CASE);
    const missing = await loadSagePersonalizationContext(db as never, ASHLEY, OTHER_CASE);
    assert.equal(ashley.preferences.parentingApproach, "parallel");
    assert.equal(kevin.preferences.parentingApproach, "collaborative");
    assert.equal(ashley.vows[0]?.content, VOW);
    assert.equal(kevin.vows.length, 0, "vow guidance off does not load vows");
    assert.equal(missing.preferences.parentingApproach, null);
    assert.equal(missing.vows.some((vow) => vow.content === VOW), false);

    await saveSagePersonalization(db as never, ASHLEY, CASE, { parentingApproach: "structured" });
    const updated = await loadSagePersonalizationContext(db as never, ASHLEY, CASE);
    const kevinAgain = await loadSagePersonalizationContext(db as never, KEVIN, CASE);
    assert.equal(updated.preferences.parentingApproach, "structured");
    assert.equal(kevinAgain.preferences.parentingApproach, "collaborative");
  }

  // Service-role reads and writes still require current parent membership.
  {
    const db = new FakeDb();
    seedMemberships(db);
    db.seed("sage_personalization", [
      {
        id: "p-replaced",
        user_id: REPLACED,
        case_id: CASE,
        parenting_approach: "parallel",
        relationship_dynamics: "strained",
        safety_concerns: true,
        communication_restrictions: true,
        goals: ["healthier_boundaries"],
        coaching_style: "direct",
        vow_guidance: true,
        proactive_coaching: true,
      },
    ]);
    db.seed("vows", [
      {
        id: "v-replaced",
        user_id: REPLACED,
        case_id: CASE,
        content: "A replaced parent's private vow.",
        is_pinned: true,
        deleted_at: null,
        created_at: "2026-01-01",
      },
    ]);
    assert.equal(await hasCurrentParentMembership(db as never, ASHLEY, CASE), true);
    assert.equal(await hasCurrentParentMembership(db as never, REPLACED, CASE), false);
    assert.equal(await hasCurrentParentMembership(db as never, CHILD, CASE), false);
    assert.equal(await hasCurrentParentMembership(db as never, KEVIN, OTHER_CASE), false);

    const replaced = await loadSagePersonalizationContext(db as never, REPLACED, CASE);
    assert.equal(replaced.preferences.parentingApproach, null);
    assert.equal(replaced.preferences.safetyConcerns, false);
    assert.equal(replaced.vows.length, 0);
    await assert.rejects(() => loadSagePersonalization(db as never, REPLACED, CASE), PersonalizationAccessError);
    await assert.rejects(
      () => saveSagePersonalization(db as never, REPLACED, CASE, { parentingApproach: "structured" }),
      PersonalizationAccessError
    );
    await assert.rejects(
      () => saveSagePersonalization(db as never, CHILD, CASE, { coachingStyle: "direct" }),
      PersonalizationAccessError
    );
    await assert.rejects(
      () => saveSagePersonalization(db as never, ASHLEY, CASE, { goals: ["not_a_goal"] as never }),
      /supported identifiers/
    );
    const stored = db.table("sage_personalization").find((row) => row.user_id === REPLACED);
    assert.equal(stored?.parenting_approach, "parallel");
  }

  // Legacy vow guidance stays off until the parent turns the new preference on.
  {
    const db = new FakeDb();
    seedMemberships(db);
    db.seed("user_settings", [{ user_id: ASHLEY, vow_references: false, proactive_sage_enabled: true }]);
    const loaded = await loadSagePersonalization(db as never, ASHLEY, CASE);
    assert.equal(loaded.vowGuidance, false);
    const saved = await saveSagePersonalization(db as never, ASHLEY, CASE, { coachingStyle: "direct" });
    assert.equal(saved.vowGuidance, false);
    assert.equal(saved.coachingStyle, "direct");
    const row = db.table("sage_personalization").find((item) => item.user_id === ASHLEY && item.case_id === CASE);
    assert.equal(row?.vow_guidance, false);
    const again = await loadSagePersonalization(db as never, ASHLEY, CASE);
    assert.equal(again.vowGuidance, false);
  }

  // Reports, evidence, and send routes do not read personalization. Review and approval stay mandatory.
  {
    const reportFiles = [
      "lib/reports/communication-record.ts",
      "lib/reports/communication-record-assemble.ts",
      "lib/reports/evidence-package.ts",
      "lib/reports/communication-record-pdf.ts",
    ];
    for (const file of reportFiles) {
      const text = readFileSync(resolve(file), "utf8");
      assert.doesNotMatch(text, /sage_personalization|parenting_approach|vow_guidance|relationship_dynamics/);
    }
    const approve = readFileSync(resolve("app/api/messages/approve/route.ts"), "utf8");
    const inbox = readFileSync(resolve("app/api/sage-inbox/route.ts"), "utf8");
    assert.match(approve, /reviewGate\(/);
    assert.match(inbox, /reviewGate\(/);
    const settings = readFileSync(resolve("components/settings/sage-personalization-settings.tsx"), "utf8");
    assert.match(settings, /Parenting relationship/);
    assert.match(settings, /Personal goals/);
    assert.match(settings, /Personal coaching/);
    const migration = readFileSync(resolve("supabase/migrations/20261224120000_sage_personalization.sql"), "utf8");
    assert.match(migration, /UNIQUE \(user_id, case_id\)/);
    assert.match(migration, /user_id = auth.uid\(\)/);
    assert.match(migration, /case_members.role = 'parent'/);
    assert.match(migration, /membership_status, 'active'\) = 'active'/);
    assert.match(migration, /sage_personalization_goals_check/);
    assert.match(migration, /NOTIFY pgrst, 'reload schema'/);
    assert.doesNotMatch(migration, /CREATE INDEX IF NOT EXISTS idx_sage_personalization_user_case/);
    assert.doesNotMatch(migration, /DROP COLUMN|DROP TABLE public.user_settings|ai_moderation_level/);
    const route = readFileSync(resolve("app/api/settings/sage-personalization/route.ts"), "utf8");
    assert.match(route, /hasCurrentParentMembership/);
    assert.match(route, /parsePersonalGoals/);
    const store = readFileSync(resolve("lib/sage/personalization-store.ts"), "utf8");
    assert.match(store, /hasCurrentParentMembership/);
    assert.match(store, /legacyVowGuidance/);
  }

  console.log("sage personalization tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
