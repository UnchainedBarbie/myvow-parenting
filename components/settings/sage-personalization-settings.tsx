"use client";

import { useEffect, useState } from "react";
import { Heart, Sparkles, Target } from "lucide-react";
import { showErrorToast } from "@/components/ui/toaster";
import {
  SETTINGS_SUPPORTING,
  SettingsCheckbox,
  SettingsRow,
  SettingsSelect,
  SettingsSubsection,
  SettingsSubsectionStack,
} from "@/components/settings/settings-ui";
import {
  COACHING_STYLE_OPTIONS,
  DEFAULT_SAGE_PERSONALIZATION,
  PARENTING_APPROACH_OPTIONS,
  PERSONAL_GOAL_OPTIONS,
  RELATIONSHIP_DYNAMICS_OPTIONS,
  type CoachingStyle,
  type ParentingApproach,
  type PersonalGoal,
  type RelationshipDynamics,
  type SagePersonalization,
} from "@/lib/sage/personalization";

export function SagePersonalizationSettings() {
  const [prefs, setPrefs] = useState<SagePersonalization>({ ...DEFAULT_SAGE_PERSONALIZATION, goals: [] });
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/settings/sage-personalization")
      .then((res) => res.json())
      .then((data) => {
        if (cancelled || !data || data.error) return;
        setPrefs({
          parentingApproach: data.parentingApproach ?? null,
          relationshipDynamics: data.relationshipDynamics ?? null,
          safetyConcerns: data.safetyConcerns === true,
          communicationRestrictions: data.communicationRestrictions === true,
          goals: Array.isArray(data.goals) ? data.goals : [],
          coachingStyle: data.coachingStyle ?? "balanced",
          vowGuidance: data.vowGuidance !== false,
          proactiveCoaching: data.proactiveCoaching !== false,
        });
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function save(patch: Partial<SagePersonalization>) {
    const previous = prefs;
    const next = { ...prefs, ...patch };
    setPrefs(next);
    const res = await fetch("/api/settings/sage-personalization", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      setPrefs(previous);
      const err = await res.json().catch(() => ({}));
      showErrorToast((err as { error?: string }).error ?? "Could not save Sage preferences");
    }
  }

  function toggleGoal(goal: PersonalGoal, checked: boolean) {
    const goals = checked ? [...new Set([...prefs.goals, goal])] : prefs.goals.filter((item) => item !== goal);
    void save({ goals });
  }

  return (
    <SettingsSubsectionStack>
      <p className={SETTINGS_SUPPORTING}>
        These preferences are private to you. Sage reviews outgoing communications, and you approve the final message before it is sent.
      </p>
      <SettingsSubsection
        icon={Heart}
        title="Parenting relationship"
        description="How you currently parent together, and how you experience the relationship. These are your own descriptions, not findings about your co-parent."
      >
        <div className="space-y-3">
          <SettingsRow
            label="Parenting approach"
            description="How do you currently approach parenting together?"
            value={
              <SettingsSelect
                value={prefs.parentingApproach ?? ""}
                disabled={!loaded}
                onChange={(event) => {
                  const value = event.target.value as ParentingApproach | "";
                  void save({ parentingApproach: value || null });
                }}
              >
                <option value="">Not selected</option>
                {PARENTING_APPROACH_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </SettingsSelect>
            }
          />
          {prefs.parentingApproach ? (
            <p className={SETTINGS_SUPPORTING}>
              {PARENTING_APPROACH_OPTIONS.find((option) => option.value === prefs.parentingApproach)?.description}
            </p>
          ) : null}
          <SettingsRow
            label="Relationship dynamics"
            description="How would you describe your current co-parenting relationship?"
            value={
              <SettingsSelect
                value={prefs.relationshipDynamics ?? ""}
                disabled={!loaded}
                onChange={(event) => {
                  const value = event.target.value as RelationshipDynamics | "";
                  void save({ relationshipDynamics: value || null });
                }}
              >
                <option value="">Not selected</option>
                {RELATIONSHIP_DYNAMICS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </SettingsSelect>
            }
          />
          <SettingsCheckbox
            id="safety_concerns"
            checked={prefs.safetyConcerns}
            onChange={(checked) => void save({ safetyConcerns: checked })}
            label="Safety concerns should be considered"
            description="Sage will respect safety needs and will not treat this as ordinary conflict."
          />
          <SettingsCheckbox
            id="communication_restrictions"
            checked={prefs.communicationRestrictions}
            onChange={(checked) => void save({ communicationRestrictions: checked })}
            label="Communication restrictions should be considered"
            description="Sage will stay within existing limits and any court orders."
          />
        </div>
      </SettingsSubsection>

      <SettingsSubsection
        icon={Target}
        title="Personal goals"
        description="What would you like Sage to help you accomplish? You can change these as circumstances change."
      >
        <div className="space-y-3">
          {PERSONAL_GOAL_OPTIONS.map((option) => (
            <SettingsCheckbox
              key={option.value}
              id={`goal_${option.value}`}
              checked={prefs.goals.includes(option.value)}
              onChange={(checked) => toggleGoal(option.value, checked)}
              label={option.label}
            />
          ))}
        </div>
      </SettingsSubsection>

      <SettingsSubsection
        icon={Sparkles}
        title="Personal coaching"
        description="How Sage supports you in private. Coaching style does not change factual accuracy, safety, or communication review."
      >
        <div className="space-y-3">
          <SettingsRow
            label="Coaching style"
            value={
              <SettingsSelect
                value={prefs.coachingStyle}
                disabled={!loaded}
                onChange={(event) => void save({ coachingStyle: event.target.value as CoachingStyle })}
              >
                {COACHING_STYLE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </SettingsSelect>
            }
          />
          <p className={SETTINGS_SUPPORTING}>
            {COACHING_STYLE_OPTIONS.find((option) => option.value === prefs.coachingStyle)?.description}
          </p>
          <SettingsCheckbox
            id="vow_guidance"
            checked={prefs.vowGuidance}
            onChange={(checked) => void save({ vowGuidance: checked })}
            label="Personal vow guidance"
            description="Sage may privately help you notice when a proposed action aligns or conflicts with your own vows."
          />
          <SettingsCheckbox
            id="proactive_coaching"
            checked={prefs.proactiveCoaching}
            onChange={(checked) => void save({ proactiveCoaching: checked })}
            label="Proactive coaching"
            description="Sage may offer private guidance when a message or proposed reply is a chance to reflect, de-escalate, or set a boundary."
          />
        </div>
      </SettingsSubsection>
    </SettingsSubsectionStack>
  );
}
