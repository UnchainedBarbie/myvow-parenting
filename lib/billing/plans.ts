export type PlanId = "free" | "plus" | "pro";

export type PlanDefinition = {
  id: PlanId;
  name: string;
  priceMonthly: number;
  priceLabel: string;
  features: string[];
  entitlements: string[];
  stripePriceEnv: "NEXT_PUBLIC_STRIPE_PLUS_PRICE_ID" | "NEXT_PUBLIC_STRIPE_PRO_PRICE_ID" | null;
};

export const PLAN_CATALOG: PlanDefinition[] = [
  {
    id: "free",
    name: "Free",
    priceMonthly: 0,
    priceLabel: "Free",
    features: ["Basic scheduling, documents, and calendar"],
    entitlements: ["scheduling", "documents", "calendar"],
    stripePriceEnv: null,
  },
  {
    id: "plus",
    name: "Plus",
    priceMonthly: 12.99,
    priceLabel: "$12.99 / month",
    features: [
      "Expense tracking, exports, and shared visibility",
      "Unlimited message history",
      "Enhanced reports and exports",
      "Priority support",
    ],
    entitlements: ["expenses", "exports", "shared_visibility", "message_history", "priority_support"],
    stripePriceEnv: "NEXT_PUBLIC_STRIPE_PLUS_PRICE_ID",
  },
  {
    id: "pro",
    name: "Pro",
    priceMonthly: 24.99,
    priceLabel: "$24.99 / month",
    features: [
      "Everything in Plus",
      "AI moderation, court-ready reports, and email ingestion",
      "Advanced AI insights and flags",
      "Priority court-ready export tools",
    ],
    entitlements: [
      "ai_moderation",
      "court_ready_reports",
      "email_ingestion",
      "advanced_analytics",
      "priority_court_exports",
    ],
    stripePriceEnv: "NEXT_PUBLIC_STRIPE_PRO_PRICE_ID",
  },
];

export function planById(id: string | null | undefined): PlanDefinition {
  const normalized = (id ?? "free").trim().toLowerCase();
  if (normalized === "plus" || normalized === "standard") return PLAN_CATALOG[1]!;
  if (normalized === "pro" || normalized === "premium") return PLAN_CATALOG[2]!;
  return PLAN_CATALOG[0]!;
}

export function planPriceId(plan: PlanDefinition): string {
  if (plan.stripePriceEnv === "NEXT_PUBLIC_STRIPE_PLUS_PRICE_ID") {
    return process.env.NEXT_PUBLIC_STRIPE_PLUS_PRICE_ID ?? "";
  }
  if (plan.stripePriceEnv === "NEXT_PUBLIC_STRIPE_PRO_PRICE_ID") {
    return process.env.NEXT_PUBLIC_STRIPE_PRO_PRICE_ID ?? "";
  }
  return "";
}

export function planStatusLabel(input: {
  status: string | null | undefined;
  periodEnd: string | null | undefined;
  pilot: boolean;
}): string {
  if (input.pilot) return "Pilot member";
  const status = (input.status ?? "").trim().toLowerCase();
  if (status === "canceled" || status === "cancel_at_period_end") {
    return "Canceling at the end of the billing period";
  }
  if (status === "trialing") return "Trial";
  if (status === "active") {
    if (input.periodEnd) {
      const date = new Date(input.periodEnd);
      if (!Number.isNaN(date.getTime())) {
        return `Active · Renews on ${date.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        })}`;
      }
    }
    return "Active";
  }
  return "No paid subscription";
}
