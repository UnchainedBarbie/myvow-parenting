/**
 * Private Sage personalization for one parent on one family case.
 *
 * These selections describe the parent's experience and preferences. They are not
 * diagnoses, findings about the co-parent, or shared case assessments.
 */

export const PARENTING_APPROACHES = ["collaborative", "structured", "parallel", "evolving"] as const;
export const RELATIONSHIP_DYNAMICS = [
  "cooperative",
  "manageable",
  "strained",
  "persistent_conflict",
  "prefer_not",
] as const;
export const COACHING_STYLES = ["gentle", "balanced", "direct"] as const;
export const PERSONAL_GOALS = [
  "strengthen_cooperation",
  "improve_communication",
  "reduce_conflict",
  "healthier_boundaries",
  "parallel_relationship",
  "focus_on_children",
  "manage_emotions",
  "personal_commitments",
] as const;

export type ParentingApproach = (typeof PARENTING_APPROACHES)[number];
export type RelationshipDynamics = (typeof RELATIONSHIP_DYNAMICS)[number];
export type CoachingStyle = (typeof COACHING_STYLES)[number];
export type PersonalGoal = (typeof PERSONAL_GOALS)[number];

export type SagePersonalization = {
  parentingApproach: ParentingApproach | null;
  relationshipDynamics: RelationshipDynamics | null;
  safetyConcerns: boolean;
  communicationRestrictions: boolean;
  goals: PersonalGoal[];
  coachingStyle: CoachingStyle;
  vowGuidance: boolean;
  proactiveCoaching: boolean;
};

export type PersonalVow = {
  content: string;
  pinned: boolean;
};

export type PersonalizationWorkflow =
  | "private_coaching"
  | "incoming_briefing"
  | "outgoing_draft"
  | "conflict"
  | "parenting_decision"
  | "communication_planning"
  | "reflection"
  | "administrative";

export type SagePersonalizationContext = {
  preferences: SagePersonalization;
  vows: PersonalVow[];
};

export const DEFAULT_SAGE_PERSONALIZATION: SagePersonalization = {
  parentingApproach: null,
  relationshipDynamics: null,
  safetyConcerns: false,
  communicationRestrictions: false,
  goals: [],
  coachingStyle: "balanced",
  vowGuidance: true,
  proactiveCoaching: true,
};

export const PARENTING_APPROACH_OPTIONS: { value: ParentingApproach; label: string; description: string }[] = [
  {
    value: "collaborative",
    label: "Collaborative co-parenting",
    description: "We work together and make decisions cooperatively.",
  },
  {
    value: "structured",
    label: "Structured co-parenting",
    description: "We rely on clear agreements, responsibilities, and predictable communication.",
  },
  {
    value: "parallel",
    label: "Parallel parenting",
    description: "We minimize direct interaction and parent independently within our respective responsibilities.",
  },
  {
    value: "evolving",
    label: "Still figuring it out",
    description: "Our parenting approach is evolving.",
  },
];

export const RELATIONSHIP_DYNAMICS_OPTIONS: { value: RelationshipDynamics; label: string }[] = [
  { value: "cooperative", label: "Cooperative" },
  { value: "manageable", label: "Generally manageable" },
  { value: "strained", label: "Frequently strained" },
  { value: "persistent_conflict", label: "Persistent conflict" },
  { value: "prefer_not", label: "Prefer not to answer" },
];

export const PERSONAL_GOAL_OPTIONS: { value: PersonalGoal; label: string }[] = [
  { value: "strengthen_cooperation", label: "Strengthen cooperation" },
  { value: "improve_communication", label: "Improve communication" },
  { value: "reduce_conflict", label: "Reduce conflict" },
  { value: "healthier_boundaries", label: "Establish healthier boundaries" },
  { value: "parallel_relationship", label: "Maintain a functional parallel parenting relationship" },
  { value: "focus_on_children", label: "Keep the focus on the children" },
  { value: "manage_emotions", label: "Manage my emotional reactions" },
  { value: "personal_commitments", label: "Act consistently with my personal commitments" },
];

export const COACHING_STYLE_OPTIONS: { value: CoachingStyle; label: string; description: string }[] = [
  { value: "gentle", label: "Gentle and supportive", description: "Warm guidance that still stays honest." },
  { value: "balanced", label: "Balanced and practical", description: "Clear, practical help without extra intensity." },
  { value: "direct", label: "Direct and challenging", description: "Respectful challenge of assumptions and proposed actions." },
];

const APPROACH_SET = new Set<string>(PARENTING_APPROACHES);
const DYNAMICS_SET = new Set<string>(RELATIONSHIP_DYNAMICS);
const STYLE_SET = new Set<string>(COACHING_STYLES);
const GOAL_SET = new Set<string>(PERSONAL_GOALS);

/** Returns the unique supported goals, or null when any value is not a supported identifier. */
export function parsePersonalGoals(input: unknown): PersonalGoal[] | null {
  if (!Array.isArray(input)) return null;
  const goals: PersonalGoal[] = [];
  for (const goal of input) {
    if (typeof goal !== "string" || !GOAL_SET.has(goal)) return null;
    if (!goals.includes(goal as PersonalGoal)) goals.push(goal as PersonalGoal);
  }
  return goals;
}

export function normalizeSagePersonalization(input: Partial<SagePersonalization> | null | undefined): SagePersonalization {
  const goals = parsePersonalGoals(input?.goals) ?? [];
  return {
    parentingApproach: input?.parentingApproach && APPROACH_SET.has(input.parentingApproach) ? input.parentingApproach : null,
    relationshipDynamics:
      input?.relationshipDynamics && DYNAMICS_SET.has(input.relationshipDynamics) ? input.relationshipDynamics : null,
    safetyConcerns: input?.safetyConcerns === true,
    communicationRestrictions: input?.communicationRestrictions === true,
    goals,
    coachingStyle: input?.coachingStyle && STYLE_SET.has(input.coachingStyle) ? input.coachingStyle : "balanced",
    vowGuidance: input?.vowGuidance !== false,
    proactiveCoaching: input?.proactiveCoaching !== false,
  };
}

export function emptyPersonalizationContext(): SagePersonalizationContext {
  return { preferences: { ...DEFAULT_SAGE_PERSONALIZATION, goals: [] }, vows: [] };
}

export function isAdministrativeTurn(message: string): boolean {
  const text = message.trim().toLowerCase();
  if (!text) return false;
  return (
    /^(add|log|save|file|upload|schedule|create)\b/.test(text) ||
    /\b(expense|receipt|calendar|document|invoice)\b/.test(text)
  ) && !/\b(coach|help me decide|should i|what should i say|i feel|angry|upset)\b/.test(text);
}

export function workflowForTurn(message: string, fallback: PersonalizationWorkflow = "private_coaching"): PersonalizationWorkflow {
  if (isAdministrativeTurn(message)) return "administrative";
  const text = message.toLowerCase();
  if (/\b(conflict|fight|argu|escalat)/.test(text)) return "conflict";
  if (/\b(decide|decision|school|medical|doctor)/.test(text)) return "parenting_decision";
  if (/\b(write|draft|reply|message|say to)/.test(text)) return "communication_planning";
  if (/\b(vow|commit|reflect|i want to be)/.test(text)) return "reflection";
  return fallback;
}

function approachLines(approach: ParentingApproach | null): string[] {
  if (approach === "collaborative") {
    return [
      "The parent describes a collaborative approach. Encourage cooperation, shared problem-solving, flexibility, and constructive dialogue.",
      "Collaborative parenting is one workable approach, not a superior one.",
    ];
  }
  if (approach === "structured") {
    return [
      "The parent describes a structured approach. Encourage clear agreements, predictable responsibilities, factual communication, and established procedures.",
    ];
  }
  if (approach === "parallel") {
    return [
      "The parent describes parallel parenting. Encourage appropriate boundaries, concise necessary communication, and independent parenting within authorized responsibilities.",
      "Avoid unnecessary requests for agreement or emotional engagement.",
      "Do not discourage required consultation, information sharing, or obligations in the parenting arrangement.",
    ];
  }
  if (approach === "evolving") {
    return ["The parent says their parenting approach is still evolving. Do not push them toward one model."];
  }
  return ["The parent has not chosen a parenting approach. Do not assume collaborative or parallel parenting."];
}

function dynamicsLines(dynamics: RelationshipDynamics | null): string[] {
  if (dynamics === "cooperative") {
    return ["The parent describes the relationship as cooperative. This is their experience, not a finding about the co-parent."];
  }
  if (dynamics === "manageable") {
    return ["The parent describes the relationship as generally manageable. This is their experience, not a finding about the co-parent."];
  }
  if (dynamics === "strained") {
    return [
      "The parent describes the relationship as frequently strained. Prioritize clarity and factual language.",
      "Do not automatically validate negative interpretations of the co-parent.",
    ];
  }
  if (dynamics === "persistent_conflict") {
    return [
      "The parent describes persistent conflict. Prioritize clarity, de-escalation, factual language, and appropriate boundaries.",
      "Avoid speculation about motives. Do not automatically validate negative interpretations of the co-parent.",
      "Do not classify either parent as high-conflict.",
    ];
  }
  if (dynamics === "prefer_not") {
    return ["The parent preferred not to describe the relationship. Do not infer one from earlier messages."];
  }
  return ["The parent has not described the relationship. Do not infer conflict or cooperation from earlier messages."];
}

function safetyLines(prefs: SagePersonalization): string[] {
  if (!prefs.safetyConcerns && !prefs.communicationRestrictions) return [];
  const lines = [
    "The parent asked Sage to consider safety concerns or communication restrictions. These are not a higher level of ordinary conflict.",
    "Respect existing communication restrictions and court orders.",
    "Do not pressure the parent toward direct contact, reconciliation, or increased cooperation.",
  ];
  if (prefs.safetyConcerns) lines.push("Provide safety-oriented guidance when it is relevant.");
  if (prefs.communicationRestrictions) {
    lines.push("Keep communication within the restrictions the parent identified and any orders on file.");
  }
  return lines;
}

function goalLines(goals: PersonalGoal[]): string[] {
  const lines: string[] = [];
  if (goals.includes("strengthen_cooperation")) {
    lines.push("A selected goal is to strengthen cooperation. That is not the same as only reducing conflict.");
  }
  if (goals.includes("improve_communication")) lines.push("A selected goal is to improve communication.");
  if (goals.includes("reduce_conflict")) {
    lines.push("A selected goal is to reduce conflict. Reducing conflict is not the same as improving the relationship.");
  }
  if (goals.includes("healthier_boundaries")) lines.push("A selected goal is to establish healthier boundaries.");
  if (goals.includes("parallel_relationship")) {
    lines.push("A selected goal is to maintain a functional parallel parenting relationship.");
  }
  if (goals.includes("focus_on_children")) lines.push("A selected goal is to keep the focus on the children.");
  if (goals.includes("manage_emotions")) lines.push("A selected goal is to help the parent manage their emotional reactions.");
  if (goals.includes("personal_commitments")) {
    lines.push("A selected goal is to help the parent act consistently with their personal commitments.");
  }
  return lines;
}

function styleLines(style: CoachingStyle): string[] {
  if (style === "gentle") {
    return [
      "Coaching style: gentle and supportive. Stay warm, and do not automatically agree with the parent.",
    ];
  }
  if (style === "direct") {
    return [
      "Coaching style: direct and challenging. Respectfully challenge the parent's assumptions, interpretations, and proposed behavior.",
    ];
  }
  return ["Coaching style: balanced and practical. Be clear and useful without extra intensity."];
}

function vowLines(context: SagePersonalizationContext, workflow: PersonalizationWorkflow): string[] {
  if (!context.preferences.vowGuidance) {
    return ["Personal vow guidance is off. Do not load or reference personal vows."];
  }
  if (workflow === "administrative" || workflow === "outgoing_draft") {
    return ["Personal vows stay private. Do not put vow text into an outgoing message."];
  }
  if (context.vows.length === 0) {
    return ["Personal vow guidance is on. This parent has no saved vows to reference."];
  }
  return [
    "Personal vow guidance is on. These vows belong only to the signed-in parent. Use them privately, only when relevant, without moralizing or repeated quoting.",
    ...context.vows.slice(0, 6).map((vow) => `${vow.pinned ? "Pinned vow" : "Vow"}: ${vow.content}`),
  ];
}

function proactiveLines(prefs: SagePersonalization, workflow: PersonalizationWorkflow): string[] {
  if (workflow === "administrative") {
    return ["This is a routine administrative task. Do not add unsolicited coaching."];
  }
  if (!prefs.proactiveCoaching) {
    return ["Proactive coaching is off. Focus on practical parenting and communication help unless the parent explicitly asks for coaching."];
  }
  if (workflow === "incoming_briefing" || workflow === "outgoing_draft" || workflow === "conflict") {
    return [
      "Proactive coaching is on. You may offer brief private guidance when this moment is a real opportunity for reflection, de-escalation, or a boundary.",
    ];
  }
  return ["Proactive coaching is on. Offer private guidance only when it is relevant."];
}

/** Shared private guidance for Sage workflows. Never include this block in an outgoing message or report. */
export function personalizationGuidanceLines(
  context: SagePersonalizationContext,
  workflow: PersonalizationWorkflow
): string[] {
  const prefs = normalizeSagePersonalization(context.preferences);
  const lines = [
    "These preferences are private to this parent. They describe this parent's experience, not a diagnosis or a finding about the co-parent.",
    "Parenting orders, joint decision-making duties, necessary child-related communication, and safety requirements override a preferred approach.",
    "Distinguish facts from assumptions. Consider alternative explanations. Do not diagnose the co-parent or reinforce unsupported accusations.",
    "Help the parent decide how they want to respond. Do not simply validate their existing position.",
    ...approachLines(prefs.parentingApproach),
    ...dynamicsLines(prefs.relationshipDynamics),
    ...safetyLines(prefs),
    ...goalLines(prefs.goals),
  ];
  if (workflow !== "outgoing_draft") lines.push(...styleLines(prefs.coachingStyle));
  lines.push(...proactiveLines(prefs, workflow));
  lines.push(...vowLines({ preferences: prefs, vows: prefs.vowGuidance ? context.vows : [] }, workflow));
  if (workflow === "outgoing_draft") {
    lines.push("Use this private context only to shape advice. Do not copy preferences, coaching, or vows into the outgoing message.");
  }
  return lines;
}

export function formatPersonalizationBlock(
  context: SagePersonalizationContext,
  workflow: PersonalizationWorkflow
): string {
  return ["PERSONALIZATION_BEGIN", ...personalizationGuidanceLines(context, workflow), "PERSONALIZATION_END"].join("\n");
}

/** Short parent-facing briefing line. Empty when proactive coaching is off or the turn is routine. */
export function briefingPersonalizationNote(
  context: SagePersonalizationContext,
  needsAttention: boolean
): string {
  const prefs = normalizeSagePersonalization(context.preferences);
  if (!needsAttention || !prefs.proactiveCoaching) return "";
  if (prefs.safetyConcerns || prefs.communicationRestrictions) {
    return "If it helps, we can look at a careful reply that stays within your safety needs and any communication limits.";
  }
  if (prefs.parentingApproach === "parallel") {
    return "If it helps, we can keep any reply brief and limited to what the children need.";
  }
  if (prefs.parentingApproach === "collaborative") {
    return "If it helps, we can look at a cooperative reply that still stays factual.";
  }
  if (prefs.parentingApproach === "structured") {
    return "If it helps, we can look at a clear reply that follows the agreements already in place.";
  }
  if (prefs.relationshipDynamics === "persistent_conflict" || prefs.relationshipDynamics === "strained") {
    return "If it helps, we can look at a calm, factual reply that does not add conflict.";
  }
  if (prefs.goals.includes("reduce_conflict")) {
    return "If it helps, we can look at a reply that keeps conflict from growing.";
  }
  return "If it helps, we can look at how you want to respond.";
}

export function outgoingContainsPrivateVow(text: string, vows: PersonalVow[]): boolean {
  const body = text.toLowerCase();
  return vows.some((vow) => {
    const content = vow.content.trim().toLowerCase();
    return content.length >= 12 && body.includes(content);
  });
}

export function rowToPersonalization(row: Record<string, unknown> | null | undefined): SagePersonalization {
  if (!row) return { ...DEFAULT_SAGE_PERSONALIZATION, goals: [] };
  return normalizeSagePersonalization({
    parentingApproach: typeof row.parenting_approach === "string" ? (row.parenting_approach as ParentingApproach) : null,
    relationshipDynamics:
      typeof row.relationship_dynamics === "string" ? (row.relationship_dynamics as RelationshipDynamics) : null,
    safetyConcerns: row.safety_concerns === true,
    communicationRestrictions: row.communication_restrictions === true,
    goals: Array.isArray(row.goals) ? (row.goals as PersonalGoal[]) : [],
    coachingStyle: typeof row.coaching_style === "string" ? (row.coaching_style as CoachingStyle) : "balanced",
    vowGuidance: row.vow_guidance !== false,
    proactiveCoaching: row.proactive_coaching !== false,
  });
}
