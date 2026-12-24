"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarHeart } from "lucide-react";
import { showErrorToast } from "@/components/ui/toaster";
import {
  SETTINGS_SUPPORTING,
  SettingsActionButton,
  SettingsField,
  SettingsInput,
  SettingsSelect,
  SettingsSubsection,
} from "@/components/settings/settings-ui";

type HolidayRow = {
  id: string;
  holiday_name: string;
  start_date: string | null;
  end_date: string | null;
  custodial_parent: string;
  year: number;
  odd_year_parent?: string | null;
  even_year_parent?: string | null;
  notes?: string | null;
  is_relative?: boolean;
};

function parentLabel(value: string | null | undefined): string {
  if (value === "user") return "With you";
  if (value === "coparent") return "With Co-Parent";
  if (value === "alternating") return "Alternates (odd/even)";
  return "Not set";
}

export function HolidayCustodySection() {
  const router = useRouter();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [holidays, setHolidays] = useState<HolidayRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editAssigned, setEditAssigned] = useState<"user" | "coparent" | "alternating">("user");
  const [editOdd, setEditOdd] = useState<"user" | "coparent">("user");
  const [editEven, setEditEven] = useState<"user" | "coparent">("coparent");
  const [editStart, setEditStart] = useState("");
  const [editEnd, setEditEnd] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [formName, setFormName] = useState("");
  const [formStart, setFormStart] = useState("");
  const [formEnd, setFormEnd] = useState("");
  const [formAssigned, setFormAssigned] = useState<"user" | "coparent">("user");
  const [formSaving, setFormSaving] = useState(false);
  const [showAdd, setShowAdd] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/holiday-custody?year=${year}`)
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (!cancelled) setHolidays(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setHolidays([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [year]);

  function beginEdit(holiday: HolidayRow) {
    setEditingId(holiday.id);
    setEditName(holiday.holiday_name);
    setEditAssigned(
      holiday.custodial_parent === "user" || holiday.custodial_parent === "coparent" || holiday.custodial_parent === "alternating"
        ? holiday.custodial_parent
        : "user"
    );
    setEditOdd(holiday.odd_year_parent === "coparent" ? "coparent" : "user");
    setEditEven(holiday.even_year_parent === "user" ? "user" : "coparent");
    setEditStart(holiday.start_date ?? "");
    setEditEnd(holiday.end_date ?? "");
    setEditNotes(holiday.notes ?? "");
  }

  async function removeHoliday(id: string) {
    const res = await fetch(`/api/holiday-custody/${id}`, { method: "DELETE" });
    if (!res.ok) {
      showErrorToast("The holiday could not be removed.");
      return;
    }
    setHolidays((current) => current.filter((row) => row.id !== id));
    if (editingId === id) setEditingId(null);
    router.refresh();
  }

  return (
    <SettingsSubsection
      icon={CalendarHeart}
      title="Holidays & Special Days"
      description="Court-order holidays and days you add for this year."
      action={
        <SettingsActionButton type="button" onClick={() => setShowAdd((open) => !open)}>
          {showAdd ? "Cancel" : "Add Holiday or Special Day"}
        </SettingsActionButton>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <SettingsSelect className="w-28" value={String(year)} onChange={(event) => setYear(Number(event.target.value))}>
            {[year - 1, year, year + 1].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </SettingsSelect>
          <SettingsActionButton
            type="button"
            disabled={importing}
            onClick={async () => {
              setImporting(true);
              setImportMessage(null);
              try {
                const res = await fetch("/api/holiday-custody/import", { method: "POST" });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) {
                  showErrorToast((data as { error?: string }).error ?? "Import failed");
                  return;
                }
                const count = typeof (data as { imported?: number }).imported === "number" ? (data as { imported: number }).imported : 0;
                const relative = Array.isArray((data as { relative?: string[] }).relative) ? (data as { relative: string[] }).relative : [];
                setImportMessage(
                  relative.length
                    ? `${count} holidays imported. ${relative.join(", ")} need school calendar dates.`
                    : `${count} holidays imported.`
                );
                const refetch = await fetch(`/api/holiday-custody?year=${year}`);
                const list = await refetch.json().catch(() => []);
                setHolidays(Array.isArray(list) ? list : []);
              } finally {
                setImporting(false);
              }
            }}
          >
            {importing ? "Importing…" : "Import from court order"}
          </SettingsActionButton>
        </div>
        {importMessage ? <p className={SETTINGS_SUPPORTING}>{importMessage}</p> : null}
        {loading ? <p className={SETTINGS_SUPPORTING}>Loading…</p> : null}
        {!loading && holidays.length === 0 ? (
          <p className={SETTINGS_SUPPORTING}>No holidays or special days for this year. Import them from a court order, or add one yourself.</p>
        ) : null}
        <ul className="divide-y divide-[#E8E4DC]">
          {holidays.map((holiday) => (
            <li key={holiday.id} className="space-y-3 py-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-[#2D3436]">{holiday.holiday_name}</p>
                  <p className={SETTINGS_SUPPORTING}>
                    {holiday.start_date
                      ? `${holiday.start_date} – ${holiday.end_date ?? holiday.start_date} · ${parentLabel(holiday.custodial_parent)}`
                      : `Needs school calendar · ${parentLabel(holiday.custodial_parent)}`}
                  </p>
                </div>
                <div className="flex gap-2">
                  <SettingsActionButton type="button" onClick={() => beginEdit(holiday)}>
                    Edit
                  </SettingsActionButton>
                  <SettingsActionButton type="button" variant="danger" onClick={() => void removeHoliday(holiday.id)}>
                    Remove
                  </SettingsActionButton>
                </div>
              </div>
              {editingId === holiday.id ? (
                <div className="space-y-3">
                  <SettingsField label="Holiday name">
                    <SettingsInput value={editName} onChange={(event) => setEditName(event.target.value)} />
                  </SettingsField>
                  <SettingsField label="Assigned to">
                    <SettingsSelect
                      className="max-w-none"
                      value={editAssigned}
                      onChange={(event) => setEditAssigned(event.target.value as "user" | "coparent" | "alternating")}
                    >
                      <option value="user">With you</option>
                      <option value="coparent">With Co-Parent</option>
                      <option value="alternating">Alternates (odd/even)</option>
                    </SettingsSelect>
                  </SettingsField>
                  {editAssigned === "alternating" ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <SettingsField label="Odd year">
                        <SettingsSelect className="max-w-none" value={editOdd} onChange={(event) => setEditOdd(event.target.value as "user" | "coparent")}>
                          <option value="user">With you</option>
                          <option value="coparent">With Co-Parent</option>
                        </SettingsSelect>
                      </SettingsField>
                      <SettingsField label="Even year">
                        <SettingsSelect className="max-w-none" value={editEven} onChange={(event) => setEditEven(event.target.value as "user" | "coparent")}>
                          <option value="user">With you</option>
                          <option value="coparent">With Co-Parent</option>
                        </SettingsSelect>
                      </SettingsField>
                    </div>
                  ) : null}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <SettingsField label="Start date">
                      <SettingsInput type="date" value={editStart} onChange={(event) => setEditStart(event.target.value)} />
                    </SettingsField>
                    <SettingsField label="End date">
                      <SettingsInput type="date" value={editEnd} onChange={(event) => setEditEnd(event.target.value)} />
                    </SettingsField>
                  </div>
                  <SettingsField label="Notes">
                    <SettingsInput value={editNotes} onChange={(event) => setEditNotes(event.target.value)} />
                  </SettingsField>
                  <div className="flex flex-wrap gap-2">
                    <SettingsActionButton
                      type="button"
                      variant="primary"
                      disabled={editSaving || !editName.trim()}
                      onClick={async () => {
                        setEditSaving(true);
                        try {
                          const payload: Record<string, unknown> = {
                            holiday_name: editName.trim(),
                            custodial_parent: editAssigned,
                            odd_year_parent: editAssigned === "alternating" ? editOdd : null,
                            even_year_parent: editAssigned === "alternating" ? editEven : null,
                            start_date: editStart || null,
                            end_date: editEnd || null,
                            notes: editNotes.trim() || null,
                          };
                          if (holiday.is_relative && (editStart || editEnd)) payload.is_relative = false;
                          const res = await fetch(`/api/holiday-custody/${holiday.id}`, {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify(payload),
                          });
                          const data = await res.json().catch(() => ({}));
                          if (!res.ok) {
                            showErrorToast((data as { error?: string }).error ?? "Failed to update holiday");
                            return;
                          }
                          setHolidays((current) => current.map((row) => (row.id === holiday.id ? (data as HolidayRow) : row)));
                          setEditingId(null);
                          router.refresh();
                        } finally {
                          setEditSaving(false);
                        }
                      }}
                    >
                      {editSaving ? "Saving…" : "Save"}
                    </SettingsActionButton>
                    <SettingsActionButton type="button" onClick={() => setEditingId(null)}>
                      Cancel
                    </SettingsActionButton>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
        {showAdd ? (
          <div className="space-y-3">
            <SettingsField label="Holiday name">
              <SettingsInput value={formName} onChange={(event) => setFormName(event.target.value)} placeholder="e.g. Spring Break" />
            </SettingsField>
            <div className="grid gap-3 sm:grid-cols-2">
              <SettingsField label="Start date">
                <SettingsInput type="date" value={formStart} onChange={(event) => setFormStart(event.target.value)} />
              </SettingsField>
              <SettingsField label="End date">
                <SettingsInput type="date" value={formEnd} onChange={(event) => setFormEnd(event.target.value)} />
              </SettingsField>
            </div>
            <SettingsField label="Assigned to">
              <SettingsSelect
                className="max-w-none"
                value={formAssigned}
                onChange={(event) => setFormAssigned(event.target.value as "user" | "coparent")}
              >
                <option value="user">With you</option>
                <option value="coparent">With Co-Parent</option>
              </SettingsSelect>
            </SettingsField>
            <SettingsActionButton
              type="button"
              variant="primary"
              disabled={formSaving || !formName.trim() || !formStart || !formEnd}
              onClick={async () => {
                setFormSaving(true);
                try {
                  const res = await fetch("/api/holiday-custody", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      holiday_name: formName.trim(),
                      start_date: formStart.slice(0, 10),
                      end_date: formEnd.slice(0, 10),
                      custodial_parent: formAssigned,
                      year,
                    }),
                  });
                  const data = await res.json().catch(() => ({}));
                  if (!res.ok) {
                    showErrorToast((data as { error?: string }).error ?? "Failed to add holiday");
                    return;
                  }
                  setHolidays((current) => [...current, data as HolidayRow]);
                  setFormName("");
                  setFormStart("");
                  setFormEnd("");
                  setShowAdd(false);
                  router.refresh();
                } finally {
                  setFormSaving(false);
                }
              }}
            >
              {formSaving ? "Saving…" : "Save"}
            </SettingsActionButton>
          </div>
        ) : null}
      </div>
    </SettingsSubsection>
  );
}
