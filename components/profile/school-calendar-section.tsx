"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, GraduationCap } from "lucide-react";
import {
  SETTINGS_SUPPORTING,
  SettingsActionButton,
  SettingsCheckbox,
  SettingsField,
  SettingsInput,
  SettingsSubsection,
} from "@/components/settings/settings-ui";

type ChildRow = { id: string; first_name: string };

type SchoolCalendarRow = {
  id: string;
  school_name: string | null;
  school_year: string;
  district: string | null;
  extracted_breaks?: {
    breaks?: Record<string, { start?: string; end?: string } | null>;
    key_dates?: { last_day_of_school?: string | null; first_day_of_school_next_year?: string | null };
  };
};

const BREAK_LABELS: Record<string, string> = {
  fall_break: "Fall Break",
  thanksgiving_break: "Thanksgiving Break",
  winter_break: "Winter Break",
  spring_break: "Spring Break",
  summer_break: "Summer Break",
};

function formatRange(start: string | undefined, end: string | undefined): string {
  if (!start) return "—";
  const d = (s: string) => new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return end && end !== start ? `${d(start)} – ${d(end)}` : d(start);
}

export function SchoolCalendarSection({
  caseId,
  children: childrenProp,
}: {
  caseId: string | null;
  children: ChildRow[];
}) {
  const router = useRouter();
  const [calendars, setCalendars] = useState<SchoolCalendarRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [schoolName, setSchoolName] = useState("");
  const [calendarUrl, setCalendarUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importedCalendar, setImportedCalendar] = useState<SchoolCalendarRow | null>(null);
  const [assignChecked, setAssignChecked] = useState<Record<string, boolean>>({});
  const [assignSaving, setAssignSaving] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  useEffect(() => {
    if (!caseId) return;
    setLoading(true);
    fetch(`/api/school-calendar?case_id=${encodeURIComponent(caseId)}`)
      .then((r) => r.json())
      .then((data) => setCalendars(Array.isArray(data) ? data : []))
      .catch(() => setCalendars([]))
      .finally(() => setLoading(false));
  }, [caseId, importedCalendar]);

  async function handleImport() {
    if (!caseId || !calendarUrl.trim()) return;
    setImportError(null);
    setImportedCalendar(null);
    setImporting(true);
    try {
      const res = await fetch("/api/school-calendar/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          case_id: caseId,
          calendar_url: calendarUrl.trim(),
          school_name: schoolName.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setImportError((data as { error?: string }).error ?? "Import failed");
        return;
      }
      setImportedCalendar((data as { calendar?: SchoolCalendarRow }).calendar ?? null);
      setCalendarUrl("");
      setSchoolName("");
      setAssignChecked({});
      setShowImport(false);
      router.refresh();
    } finally {
      setImporting(false);
    }
  }

  async function handleSaveAssignments() {
    if (!importedCalendar) return;
    setAssignSaving(true);
    try {
      const checked = Object.entries(assignChecked).filter(([, v]) => v).map(([id]) => id);
      await Promise.all(
        childrenProp.map((c) =>
          fetch(`/api/children/${c.id}/update`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              school_calendar_id: checked.includes(c.id) ? importedCalendar.id : null,
            }),
          })
        )
      );
      setImportedCalendar(null);
      router.refresh();
    } finally {
      setAssignSaving(false);
    }
  }

  async function handleRemove(cal: SchoolCalendarRow) {
    setRemovingId(cal.id);
    try {
      const res = await fetch(`/api/school-calendar/${cal.id}`, { method: "PATCH" });
      if (res.ok) {
        setCalendars((prev) => prev.filter((c) => c.id !== cal.id));
        if (importedCalendar?.id === cal.id) setImportedCalendar(null);
        router.refresh();
      }
    } finally {
      setRemovingId(null);
    }
  }

  function renderBreaks(cal: SchoolCalendarRow) {
    const breaks = cal.extracted_breaks?.breaks ?? {};
    const keyDates = cal.extracted_breaks?.key_dates ?? {};
    const lines: { label: string; text: string }[] = [];
    (Object.entries(breaks) as [string, { start?: string; end?: string } | null][]).forEach(([key, val]) => {
      if (val?.start) lines.push({ label: BREAK_LABELS[key] ?? key, text: formatRange(val.start, val.end ?? val.start) });
    });
    if (keyDates.last_day_of_school) lines.push({ label: "Last Day of School", text: formatRange(keyDates.last_day_of_school, undefined) });
    if (keyDates.first_day_of_school_next_year) lines.push({ label: "First Day (Next Year)", text: formatRange(keyDates.first_day_of_school_next_year, undefined) });
    return lines;
  }

  if (!caseId) return null;

  return (
    <SettingsSubsection
      icon={GraduationCap}
      title="School Calendars"
      description="School district calendars fill in holiday dates automatically."
      action={
        <SettingsActionButton type="button" onClick={() => setShowImport((open) => !open)}>
          {showImport ? "Cancel" : "Add School Calendar"}
        </SettingsActionButton>
      }
    >
      <div className="space-y-4">
        {loading ? <p className={SETTINGS_SUPPORTING}>Loading calendars…</p> : null}
        {!loading && calendars.length === 0 && !importedCalendar ? (
          <p className={SETTINGS_SUPPORTING}>No school calendars yet. Add a district calendar to fill in holiday dates.</p>
        ) : null}
        {!loading && calendars.length > 0 ? (
          <div className="space-y-2">
            {calendars.map((cal) => {
              const lines = renderBreaks(cal);
              const isExpanded = expandedId === cal.id;
              return (
                <div key={cal.id} className="border-t border-[#E8E4DC] py-2 first:border-t-0 first:pt-0">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      onClick={() => setExpandedId(isExpanded ? null : cal.id)}
                    >
                      {lines.length > 0 ? (
                        isExpanded ? (
                          <ChevronDown className="h-4 w-4 shrink-0 text-[#5C6568]" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-[#5C6568]" />
                        )
                      ) : null}
                      <span className="truncate text-sm font-medium text-[#2D3436]">
                        {cal.school_name ?? "School"} — {cal.school_year}
                      </span>
                    </button>
                    <SettingsActionButton
                      type="button"
                      variant="danger"
                      disabled={removingId === cal.id}
                      onClick={() => void handleRemove(cal)}
                    >
                      {removingId === cal.id ? "Removing…" : "Remove"}
                    </SettingsActionButton>
                  </div>
                  {isExpanded && lines.length > 0 ? (
                    <ul className={`${SETTINGS_SUPPORTING} mt-2 space-y-1 pl-6`}>
                      {lines.map(({ label, text }) => (
                        <li key={label}>
                          {label}: {text}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}

        {importedCalendar ? (
          <div className="space-y-3">
            <p className="text-sm font-medium text-[#2D3436]">
              {importedCalendar.school_name ?? "School"} — {importedCalendar.school_year}
            </p>
            <ul className={`${SETTINGS_SUPPORTING} space-y-1`}>
              {renderBreaks(importedCalendar).map(({ label, text }) => (
                <li key={label}>
                  {label}: {text}
                </li>
              ))}
            </ul>
            {childrenProp.length > 0 ? (
              <div className="space-y-2">
                <p className="text-sm font-medium text-[#2D3436]">Assign children to this school</p>
                {childrenProp.map((c) => (
                  <SettingsCheckbox
                    key={c.id}
                    id={`assign-school-${c.id}`}
                    checked={assignChecked[c.id] ?? false}
                    onChange={(checked) => setAssignChecked((p) => ({ ...p, [c.id]: checked }))}
                    label={c.first_name}
                  />
                ))}
              </div>
            ) : null}
            <SettingsActionButton type="button" variant="primary" disabled={assignSaving} onClick={() => void handleSaveAssignments()}>
              {assignSaving ? "Saving…" : "Save"}
            </SettingsActionButton>
          </div>
        ) : null}

        {showImport ? (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <SettingsField label="School name (optional)">
                <SettingsInput
                  id="school-name"
                  placeholder="e.g. Cherry Creek High School"
                  value={schoolName}
                  onChange={(e) => setSchoolName(e.target.value)}
                />
              </SettingsField>
              <SettingsField label="Calendar URL">
                <SettingsInput
                  id="calendar-url"
                  placeholder="Paste district calendar URL"
                  value={calendarUrl}
                  onChange={(e) => setCalendarUrl(e.target.value)}
                />
              </SettingsField>
            </div>
            {importError ? <p className="text-sm text-[#C3442D]">{importError}</p> : null}
            <SettingsActionButton type="button" variant="primary" disabled={importing || !calendarUrl.trim()} onClick={() => void handleImport()}>
              {importing ? "Reading calendar…" : "Import"}
            </SettingsActionButton>
          </div>
        ) : null}
      </div>
    </SettingsSubsection>
  );
}
