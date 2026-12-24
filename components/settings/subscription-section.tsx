"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { showErrorToast, showSuccessToast } from "@/components/ui/toaster";
import {
  SETTINGS_SUPPORTING,
  SettingsActionButton,
  SettingsRow,
  SettingsSubsection,
} from "@/components/settings/settings-ui";
import {
  PLAN_CATALOG,
  planById,
  planPriceId,
  planStatusLabel,
  type PlanDefinition,
  type PlanId,
} from "@/lib/billing/plans";

type SubscriptionResponse = {
  subscription_status: string | null;
  subscription_tier: string | null;
  subscription_period_end: string | null;
  pilot_user: boolean | null;
};

export function SubscriptionSection() {
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [state, setState] = useState<SubscriptionResponse | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [busyPlan, setBusyPlan] = useState<PlanId | null>(null);
  const [portalLoading, setPortalLoading] = useState(false);

  useEffect(() => {
    const upgraded = searchParams.get("upgraded");
    if (upgraded === "true") {
      showSuccessToast("You're all set!");
    }
  }, [searchParams]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch("/api/stripe/subscription");
        if (!res.ok) {
          throw new Error("Failed to load subscription");
        }
        const data = (await res.json()) as SubscriptionResponse;
        if (!cancelled) setState(data);
      } catch {
        if (!cancelled) {
          showErrorToast("Unable to load subscription status.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading && !state) {
    return <p className={SETTINGS_SUPPORTING}>Loading subscription…</p>;
  }

  const pilot = state?.pilot_user === true;
  const plan = planById(state?.subscription_tier);
  const statusLabel = planStatusLabel({
    status: state?.subscription_status,
    periodEnd: state?.subscription_period_end,
    pilot,
  });
  const paidPlan = plan.id !== "free";
  const canUpgrade = plan.id !== "pro";

  async function handleUpgrade(next: PlanDefinition) {
    const priceId = planPriceId(next);
    if (!priceId) {
      showErrorToast("Subscription price is not configured.");
      return;
    }
    setBusyPlan(next.id);
    try {
      const res = await fetch("/api/stripe/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ price_id: priceId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data?.pilot) {
          showSuccessToast("You're on our pilot plan and already free for life.");
          return;
        }
        throw new Error(data?.message ?? "Failed to start checkout");
      }
      if (data?.pilot) {
        showSuccessToast("You're on our pilot plan and already free for life.");
        return;
      }
      if (typeof data?.url === "string") {
        window.location.href = data.url;
      } else {
        throw new Error("No checkout URL returned");
      }
    } catch {
      showErrorToast("Unable to start checkout. Please try again.");
    } finally {
      setBusyPlan(null);
    }
  }

  async function handleManagePortal() {
    setPortalLoading(true);
    try {
      const res = await fetch("/api/stripe/portal");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 403 && data?.error) {
          showErrorToast(data.error);
          return;
        }
        throw new Error(data?.message ?? "Failed to open billing portal");
      }
      if (typeof data?.url === "string") {
        window.location.href = data.url;
      } else {
        throw new Error("No portal URL returned");
      }
    } catch {
      showErrorToast("Unable to open billing portal. Please try again.");
    } finally {
      setPortalLoading(false);
    }
  }

  if (pilot) {
    return (
      <div className="space-y-3">
        <SettingsRow
          label="Current plan"
          value="Pilot Member — Free for Life"
          description="Thank you for being an early believer in MyVow."
        />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <SettingsRow
        label="Current plan"
        value={plan.name}
        action={
          <>
            {paidPlan ? (
              <SettingsActionButton type="button" disabled={portalLoading} onClick={() => void handleManagePortal()}>
                {portalLoading ? "Opening…" : "Manage Subscription"}
              </SettingsActionButton>
            ) : null}
            <SettingsActionButton type="button" variant="primary" onClick={() => setCompareOpen((open) => !open)}>
              {canUpgrade ? "Upgrade Plan" : "Compare Plans"}
            </SettingsActionButton>
          </>
        }
      />
      {paidPlan ? <SettingsRow label="Price" value={plan.priceLabel} /> : null}
      {paidPlan ? <SettingsRow label="Status" value={statusLabel} /> : null}
      {compareOpen ? (
        <SettingsSubsection title="Plan comparison">
          <div className="space-y-4">
            {PLAN_CATALOG.map((item) => (
              <div key={item.id} className="space-y-1">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-sm font-medium text-[#2D3436]">
                    {item.name}
                    {item.id === plan.id ? " · Current" : ""}
                  </p>
                  <p className="text-sm text-[#2D3436]">{item.priceLabel}</p>
                </div>
                <ul className={`space-y-0.5 ${SETTINGS_SUPPORTING}`}>
                  {item.features.map((feature) => (
                    <li key={feature}>{feature}</li>
                  ))}
                </ul>
                {item.id !== "free" && item.id !== plan.id ? (
                  <SettingsActionButton
                    type="button"
                    disabled={busyPlan === item.id}
                    onClick={() => void handleUpgrade(item)}
                  >
                    {busyPlan === item.id ? "Starting checkout…" : `Upgrade to ${item.name}`}
                  </SettingsActionButton>
                ) : null}
              </div>
            ))}
          </div>
        </SettingsSubsection>
      ) : null}
    </div>
  );
}
