"use client";

import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ChevronRight, ChevronDown, FileText, Image, Trash2, Pencil, X, Download, Copy } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { showErrorToast } from "@/components/ui/toaster";
import { CustodyScheduleSetup } from "@/components/custody/CustodyScheduleSetup";
import { SchoolCalendarSection } from "@/components/profile/school-calendar-section";
import { FamilyManagement } from "@/components/family/family-management";

const COURT_ORDER_TYPES = [
  { value: "parenting_plan", label: "Parenting Plan" },
  { value: "modification", label: "Modification" },
  { value: "custody_order", label: "Custody Order" },
  { value: "financial_order", label: "Financial Order" },
  { value: "restraining_order", label: "Restraining Order" },
  { value: "other", label: "Other" },
] as const;

const ACCEPT = "image/*,.pdf,application/pdf";
const ACCEPT_LABEL = "PDF, JPG, PNG";

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return "—";
  }
}

function CollapsibleCard({
  open,
  onToggle,
  title,
  children: content,
}: {
  open: boolean;
  onToggle: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="shadow-card border-border rounded-card">
      <CardHeader
        className="pb-2 px-4 pt-4 flex flex-row items-center gap-2 cursor-pointer hover:bg-muted/30 transition-colors rounded-t-card"
        onClick={onToggle}
      >
        {open ? (
          <ChevronDown className="h-5 w-5 text-foreground-secondary shrink-0" />
        ) : (
          <ChevronRight className="h-5 w-5 text-foreground-secondary shrink-0" />
        )}
        <CardTitle className="font-heading text-lg text-foreground">{title}</CardTitle>
      </CardHeader>
      {open && (
        <CardContent className="px-4 pb-4 pt-0 overflow-hidden transition-all">
          {content}
        </CardContent>
      )}
    </Card>
  );
}

export type CourtOrderRow = Record<string, unknown> & {
  id?: string;
  document_type?: string;
  custody_type?: string;
  title?: string;
  effective_date?: string | null;
  court_case_number?: string | null;
  court_jurisdiction?: string | null;
  description?: string | null;
  schedule_description?: string | null;
  is_active?: boolean;
  file_path?: string | null;
  file_name?: string | null;
};

export type CoparentRow = {
  id: string | null;
  name: string;
  email: string | null;
  status: "not_invited" | "invited" | "connected" | "external";
  invitationSentAt?: string | null;
  invitationError?: string | null;
};

export type ChildRow = {
  id: string;
  first_name: string;
  date_of_birth: string | null;
  grade_level?: string | null;
  member_status: "not_invited" | "invited" | "active";
  invited_email?: string | null;
  invited_phone?: string | null;
  profile_image?: string | null;
  pin_set_at?: string | null;
  kid_sage_tone?: string | null;
};

export type ProfileContentProps = {
  profile: { full_name?: string | null; email?: string | null; profile_image?: string | null } | null;
  userEmail: string | null;
  userId: string;
  children: ChildRow[];
  courtOrders: CourtOrderRow[];
  accountNumber: string | null;
  coparent?: CoparentRow | null;
  caseId?: string | null;
  appMode?: string | null;
  familyCode?: string | null;
};

export function ProfileContent({
  profile,
  userEmail,
  userId,
  children,
  courtOrders,
  accountNumber,
  caseId = null,
  appMode: appModeProp = null,
}: ProfileContentProps) {
  const router = useRouter();
  const [openYourInfo, setOpenYourInfo] = useState(false);
  const [openFamily, setOpenFamily] = useState(false);
  const [openCourtOrders, setOpenCourtOrders] = useState(false);
  const [openCalendarSettings, setOpenCalendarSettings] = useState(false);
  const [openCustodySchedule, setOpenCustodySchedule] = useState(true);
  const [openHolidays, setOpenHolidays] = useState(false);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [selectedCourtOrder, setSelectedCourtOrder] = useState<CourtOrderRow | null>(null);
  const [courtOrderDetailOpen, setCourtOrderDetailOpen] = useState(false);
  const [openDetailInEditMode, setOpenDetailInEditMode] = useState(false);
  const [detailEditMode, setDetailEditMode] = useState(false);
  const [detailTitle, setDetailTitle] = useState("");
  const [detailCaseNumber, setDetailCaseNumber] = useState("");
  const [detailType, setDetailType] = useState("");
  const [detailJurisdiction, setDetailJurisdiction] = useState("");
  const [detailEffectiveDate, setDetailEffectiveDate] = useState("");
  const [detailStatus, setDetailStatus] = useState("active");
  const [detailDescription, setDetailDescription] = useState("");
  const [detailSaving, setDetailSaving] = useState(false);
  const [detailSaveError, setDetailSaveError] = useState<string | null>(null);
  const [detailHistory, setDetailHistory] = useState<{ id: string; field_changed: string; old_value: string | null; new_value: string | null; changed_by_name: string | null; created_at: string }[]>([]);
  const [detailHistoryOpen, setDetailHistoryOpen] = useState(false);
  const [detailLoadingHistory, setDetailLoadingHistory] = useState(false);
  const [detailAttachFile, setDetailAttachFile] = useState<File | null>(null);
  const [detailAttachSaving, setDetailAttachSaving] = useState(false);
  const detailAttachFileRef = useRef<HTMLInputElement>(null);
  const [deleteCourtOrderConfirm, setDeleteCourtOrderConfirm] = useState<string | null>(null);
  const [deletingCourtOrderId, setDeletingCourtOrderId] = useState<string | null>(null);
  const [showAddCourtOrder, setShowAddCourtOrder] = useState(false);
  const [addFormFile, setAddFormFile] = useState<File | null>(null);
  const [addFormDragActive, setAddFormDragActive] = useState(false);
  const [addFormTitle, setAddFormTitle] = useState("");
  const [addFormType, setAddFormType] = useState<string>("parenting_plan");
  const [addFormCaseNumber, setAddFormCaseNumber] = useState("");
  const [addFormJurisdiction, setAddFormJurisdiction] = useState("");
  const [addFormEffectiveDate, setAddFormEffectiveDate] = useState("");
  const [addFormStatus, setAddFormStatus] = useState<string>("active");
  const [addFormDescription, setAddFormDescription] = useState("");
  const [addFormAnalyzing, setAddFormAnalyzing] = useState(false);
  const [addFormSuggested, setAddFormSuggested] = useState(false);
  const [addFormSaving, setAddFormSaving] = useState(false);
  const addFormFileRef = useRef<HTMLInputElement>(null);

  const [holidayYear, setHolidayYear] = useState(() => new Date().getFullYear());
  type HolidayRow = { id: string; holiday_name: string; start_date: string | null; end_date: string | null; custodial_parent: string; year: number; odd_year_parent?: string | null; even_year_parent?: string | null; notes?: string | null; is_relative?: boolean };
  const [holidays, setHolidays] = useState<HolidayRow[]>([]);
  const [holidaysLoading, setHolidaysLoading] = useState(false);
  const [holidayImporting, setHolidayImporting] = useState(false);
  const [holidayImportMessage, setHolidayImportMessage] = useState<string | null>(null);
  const [holidayImportCount, setHolidayImportCount] = useState(0);
  const [holidayImportRelative, setHolidayImportRelative] = useState<string[]>([]);
  const [holidayFormName, setHolidayFormName] = useState("");
  const [holidayFormStart, setHolidayFormStart] = useState("");
  const [holidayFormEnd, setHolidayFormEnd] = useState("");
  const [holidayFormAssigned, setHolidayFormAssigned] = useState<"user" | "coparent">("user");
  const [holidayFormSaving, setHolidayFormSaving] = useState(false);
  const [editingHolidayId, setEditingHolidayId] = useState<string | null>(null);
  const [holidayEditSaving, setHolidayEditSaving] = useState(false);
  const [holidayEditName, setHolidayEditName] = useState("");
  const [holidayEditAssigned, setHolidayEditAssigned] = useState<"user" | "coparent" | "alternating">("user");
  const [holidayEditOddYear, setHolidayEditOddYear] = useState<"user" | "coparent">("user");
  const [holidayEditEvenYear, setHolidayEditEvenYear] = useState<"user" | "coparent">("coparent");
  const [holidayEditStart, setHolidayEditStart] = useState("");
  const [holidayEditEnd, setHolidayEditEnd] = useState("");
  const [holidayEditNotes, setHolidayEditNotes] = useState("");

  useEffect(() => {
    if (!openCourtOrders || !caseId) return;
    setHolidaysLoading(true);
    fetch(`/api/holiday-custody?year=${holidayYear}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setHolidays(Array.isArray(data) ? data : []))
      .catch(() => setHolidays([]))
      .finally(() => setHolidaysLoading(false));
  }, [openCourtOrders, holidayYear, caseId]);

  useEffect(() => {
    if (courtOrderDetailOpen && selectedCourtOrder) {
      const o = selectedCourtOrder;
      const docType = (o.custody_type ?? o.document_type) as string | undefined;
      setDetailTitle((o.title as string) ?? "");
      setDetailCaseNumber((o.court_case_number as string) ?? "");
      setDetailType(docType ?? "parenting_plan");
      setDetailJurisdiction((o.court_jurisdiction as string) ?? "");
      setDetailEffectiveDate((o.effective_date as string)?.slice(0, 10) ?? "");
      setDetailStatus((o.is_active as boolean) === true ? "active" : "superseded");
      setDetailDescription((o.schedule_description ?? o.description) as string ?? "");
      setDetailEditMode(openDetailInEditMode);
      setDetailSaveError(null);
      setDetailAttachFile(null);
    }
  }, [courtOrderDetailOpen, selectedCourtOrder, openDetailInEditMode]);

  useEffect(() => {
    const orderId = selectedCourtOrder?.id;
    if (!courtOrderDetailOpen || !orderId) return;
    let cancelled = false;
    async function load() {
      setDetailLoadingHistory(true);
      try {
        const res = await fetch(`/api/profile/court-orders/${orderId}/history`);
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data)) setDetailHistory(data);
        else if (!cancelled) setDetailHistory([]);
      } catch {
        if (!cancelled) setDetailHistory([]);
      } finally {
        if (!cancelled) setDetailLoadingHistory(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [courtOrderDetailOpen, selectedCourtOrder?.id]);

  const userAvatarFileRef = useRef<HTMLInputElement>(null);
  const [userAvatarUploading, setUserAvatarUploading] = useState(false);

  type AppMode = "solo" | "partner" | "coparenting" | "solo_coparenting";
  const [appMode, setAppMode] = useState<AppMode>("partner");
  const [modeLoading, setModeLoading] = useState(false);
  const [savingMode, setSavingMode] = useState(false);

  useEffect(() => {
    if (!accountNumber) return;
    let cancelled = false;
    setModeLoading(true);
    fetch("/api/cases/settings")
      .then((res) => res.json().catch(() => ({})))
      .then((data: { mode?: string; app_mode?: string }) => {
        if (cancelled) return;
        const mode = (data.mode ?? data.app_mode) as AppMode | undefined;
        const valid: AppMode = mode && ["solo", "partner", "coparenting", "solo_coparenting"].includes(mode) ? mode : "partner";
        setAppMode(valid);
      })
      .finally(() => { if (!cancelled) setModeLoading(false); });
    return () => { cancelled = true; };
  }, [accountNumber]);


  async function saveAppMode(newMode: AppMode) {
    if (!accountNumber) return;
    setSavingMode(true);
    const prev = appMode;
    setAppMode(newMode);
    try {
      const res = await fetch("/api/cases/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: newMode, app_mode: newMode }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showErrorToast(
          (err as { error?: string }).error ?? "Failed to save app mode"
        );
        setAppMode(prev);
        return;
      }
      router.refresh();
    } finally {
      setSavingMode(false);
    }
  }

  async function handleAddFormFileSelect(file: File | null) {
    if (!file) {
      setAddFormFile(null);
      setAddFormSuggested(false);
      return;
    }
    const allowed = ["image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf"];
    if (!allowed.some((t) => file.type === t || file.type.startsWith("image/"))) return;
    setAddFormFile(file);
    setAddFormTitle(file.name.replace(/\.[^/.]+$/, "") || "");
    setAddFormAnalyzing(true);
    setAddFormSuggested(false);

    // Send file to AI for classification
    const formData = new FormData();
    formData.append("file", file);

    try {
      console.log("[court-order] Sending file to classify:", file.name);
      const res = await fetch("/api/inbox/classify", {
        method: "POST",
        body: formData,
      });
      console.log("[court-order] Classify response status:", res.status);
      if (res.ok) {
        const data = await res.json();
        console.log("[court-order] Classify result:", data);
        if (data.court_case_number) setAddFormCaseNumber(data.court_case_number);
        if (data.jurisdiction) setAddFormJurisdiction(data.jurisdiction);
        if (data.ai_description) setAddFormDescription(data.ai_description);
        setAddFormTitle(typeof data.ai_title === "string" && data.ai_title.trim() ? data.ai_title.trim() : file.name.replace(/\.[^/.]+$/, "") || "");
        if (data.ai_category) {
          // Map AI category to document type if possible
          const typeMap: Record<string, string> = {
            court_order: "parenting_plan",
            custody: "custody_order",
            legal: "modification",
          };
          setAddFormType(typeMap[data.ai_category] || data.ai_category);
        }
        if (data.ai_date) setAddFormEffectiveDate(String(data.ai_date).slice(0, 10));
        setAddFormSuggested(true);
      } else {
        const err = await res.text();
        console.error("[court-order] Classify failed:", err);
      }
    } catch (e) {
      console.error("[court-order] Classify error:", e);
    } finally {
      setAddFormAnalyzing(false);
    }
  }


  async function handleUserAvatarFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    e.target.value = "";
    if (!file) return;
    const allowedTypes = ["image/jpeg", "image/png"];
    if (!allowedTypes.includes(file.type)) {
      showErrorToast("Unsupported file type. Use JPG or PNG.");
      return;
    }
    const maxSizeBytes = 2 * 1024 * 1024;
    if (file.size > maxSizeBytes) {
      showErrorToast("File too large. Max 2MB.");
      return;
    }
    setUserAvatarUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/profile/avatar", {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showErrorToast(
          (data as { error?: string }).error ?? "Failed to upload photo."
        );
        return;
      }
      router.refresh();
    } finally {
      setUserAvatarUploading(false);
    }
  }


  async function confirmDeleteCourtOrder() {
    const id = deleteCourtOrderConfirm;
    if (!id) return;
    setDeletingCourtOrderId(id);
    try {
      const res = await fetch(`/api/profile/court-orders/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showErrorToast(
          (data as { error?: string }).error ?? "Failed to delete court order"
        );
        return;
      }
      setDeleteCourtOrderConfirm(null);
      setCourtOrderDetailOpen(false);
      setSelectedCourtOrder(null);
      router.refresh();
    } finally {
      setDeletingCourtOrderId(null);
    }
  }

  const allSectionsOpen = openYourInfo && openFamily && openCourtOrders;

  async function copyAccountNumber() {
    if (!accountNumber) return;
    try {
      await navigator.clipboard.writeText(accountNumber);
    } catch {
      // ignore
    }
  }

  return (
    <div className="space-y-6">
      <input
        ref={userAvatarFileRef}
        type="file"
        accept="image/jpeg,image/png"
        className="hidden"
        onChange={handleUserAvatarFileChange}
      />
      <p className="text-xs md:text-sm text-foreground-secondary mb-4">Your info, court orders, and family.</p>

      <div className="flex justify-start">
        <button
          type="button"
          className="text-xs text-foreground-secondary hover:text-foreground underline cursor-pointer bg-transparent border-none p-0"
          onClick={() => {
            if (allSectionsOpen) {
              setOpenYourInfo(false);
              setOpenCourtOrders(false);
              setOpenFamily(false);
            } else {
              setOpenYourInfo(true);
              setOpenCourtOrders(true);
              setOpenFamily(true);
            }
          }}
        >
          {allSectionsOpen ? "Collapse all" : "Expand all"}
        </button>
      </div>
      <CollapsibleCard
        open={openYourInfo}
        onToggle={() => setOpenYourInfo((o) => !o)}
        title="Your Info"
      >
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={userAvatarUploading}
              onClick={() => userAvatarFileRef.current?.click()}
              className="relative h-16 w-16 rounded-full overflow-hidden border border-border/60 bg-muted flex items-center justify-center text-lg font-semibold text-foreground"
            >
              {profile?.profile_image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={profile.profile_image}
                  alt={profile.full_name ?? "Your avatar"}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span>
                  {(profile?.full_name ?? userEmail ?? "?")
                    .trim()
                    .charAt(0)
                    .toUpperCase() || "?"}
                </span>
              )}
            </button>
            <div className="flex flex-col items-start gap-1.5">
              <p className="text-xs text-foreground-secondary">
                Profile photo
              </p>
              {profile?.profile_image ? (
                <>
                  <button
                    type="button"
                    disabled={userAvatarUploading}
                    onClick={() => userAvatarFileRef.current?.click()}
                    className="text-xs text-primary hover:underline disabled:opacity-60"
                  >
                    {userAvatarUploading ? "Uploading…" : "Change photo"}
                  </button>
                  <button
                    type="button"
                    disabled={userAvatarUploading}
                    onClick={() => {
                      void (async () => {
                        try {
                          const res = await fetch("/api/profile/avatar/delete", {
                            method: "POST",
                          });
                          const data = await res.json().catch(() => ({}));
                          if (!res.ok) {
                            const msg =
                              (data as { message?: string }).message ??
                              "Could not delete photo.";
                            showErrorToast(msg);
                            return;
                          }
                          router.refresh();
                        } catch {
                          showErrorToast("Could not delete photo.");
                        }
                      })();
                    }}
                    className="text-xs text-foreground-secondary hover:underline disabled:opacity-60"
                  >
                    Delete photo
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={userAvatarUploading}
                  onClick={() => userAvatarFileRef.current?.click()}
                  className="text-xs text-primary hover:underline disabled:opacity-60"
                >
                  {userAvatarUploading ? "Uploading…" : "Upload photo"}
                </button>
              )}
            </div>
          </div>
          <div>
            <label className="text-xs font-medium text-foreground-secondary">Name</label>
            <p className="text-sm text-foreground mt-0.5">{profile?.full_name ?? "—"}</p>
          </div>
          <div>
            <label className="text-xs font-medium text-foreground-secondary">Email</label>
            <p className="text-sm text-foreground mt-0.5">{profile?.email ?? userEmail ?? "—"}</p>
          </div>
          <div>
            <label className="text-xs font-medium text-foreground-secondary">Account number</label>
            <div className="flex items-center gap-2 mt-0.5">
              <p className="text-sm text-foreground">{accountNumber ?? "—"}</p>
              {accountNumber && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 w-7 p-0 text-foreground-secondary hover:text-foreground"
                  onClick={copyAccountNumber}
                  aria-label="Copy account number"
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
          <div>
            <label className="text-xs font-medium text-foreground-secondary">App Mode</label>
            {!accountNumber ? (
              <p className="text-sm text-foreground-secondary mt-0.5">Add a court order to set app mode.</p>
            ) : modeLoading ? (
              <p className="text-sm text-foreground-secondary mt-0.5">Loading…</p>
            ) : (
              <div className="mt-1.5">
                <select
                  value={appMode}
                  onChange={(e) => saveAppMode(e.target.value as AppMode)}
                  disabled={savingMode}
                  className="flex h-9 w-full max-w-sm rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground"
                >
                  <option value="solo">Solo — Track schedules, expenses, and documents on your own.</option>
                  <option value="partner">Partner — Shared calendar and messaging with your co-parent.</option>
                  <option value="coparenting">Coparenting — AI-moderated messaging and court-ready records.</option>
                  <option value="solo_coparenting">Solo Coparenting — Co-parent emails in; AI organizes and analyzes for you.</option>
                </select>
              </div>
            )}
          </div>
          <div className="pt-4 mt-4 border-t border-border space-y-3" />
        </div>
      </CollapsibleCard>

      <CollapsibleCard
        open={openCourtOrders}
        onToggle={() => setOpenCourtOrders((o) => !o)}
        title="Court Orders"
      >
        <div className="space-y-4">
          <Button
            size="sm"
            className="w-full sm:w-auto rounded-full h-10 text-sm bg-[#7B9E87] hover:bg-[#6A8A78] text-white gap-2"
            onClick={() => {
              setAddFormFile(null);
              setAddFormTitle("");
              setAddFormType("parenting_plan");
              setAddFormCaseNumber("");
              setAddFormJurisdiction("");
              setAddFormEffectiveDate("");
              setAddFormDescription("");
              setAddFormSuggested(false);
              setAddFormAnalyzing(false);
              setShowAddCourtOrder(true);
            }}
          >
            <FileText className="h-4 w-4 shrink-0" />
            Add Court Order
          </Button>

          <div className="max-w-lg">
            {courtOrders.filter((o) => !(o as { deleted_at?: string | null }).deleted_at).length === 0 ? (
              <p className="text-sm text-foreground-secondary py-2">No court orders uploaded yet.</p>
            ) : (
              <div className="rounded-card border border-border bg-background overflow-hidden">
                <div className="grid grid-cols-[2fr_1fr_1fr_1fr] gap-2 text-xs font-medium text-foreground-secondary border-b border-border py-1.5 px-2 bg-muted/40">
                  <span className="text-left">Title</span>
                  <span className="text-left">Type</span>
                  <span className="text-left">Date</span>
                  <span>Actions</span>
                </div>
                <ul>
                  {courtOrders
                    .filter((o) => !(o as { deleted_at?: string | null }).deleted_at)
                    .map((order) => {
                      const id = String(order.id ?? order);
                      const docType = (order.custody_type ?? order.document_type) as string | undefined;
                      const typeLabel = COURT_ORDER_TYPES.find((t) => t.value === docType)?.label ?? docType ?? "Court Order";
                      const orderTitle = (order.title as string) ?? "—";
                      return (
                        <li key={id} className="border-b border-border last:border-b-0">
                          <div
                            className="grid grid-cols-[2fr_1fr_1fr_1fr] gap-2 items-center py-2 px-2 min-w-0 cursor-pointer hover:bg-muted/50 transition-colors"
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              setOpenDetailInEditMode(false);
                              setSelectedCourtOrder(order);
                              setCourtOrderDetailOpen(true);
                            }}
                            onKeyDown={(e) => e.key === "Enter" && (setOpenDetailInEditMode(false), setSelectedCourtOrder(order), setCourtOrderDetailOpen(true))}
                          >
                            <span className="min-w-0 text-xs text-foreground break-words flex items-center gap-1.5 flex-wrap" title={orderTitle !== "—" ? orderTitle : undefined}>
                              {orderTitle}
                              <span
                                className={cn(
                                  "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                                  (order.is_active as boolean) === true
                                    ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400"
                                    : "bg-muted text-foreground-secondary"
                                )}
                              >
                                {(order.is_active as boolean) === true ? "Active" : "Superseded"}
                              </span>
                            </span>
                            <span className="min-w-0 truncate rounded-full bg-muted px-2 py-0.5 text-xs text-foreground-secondary">{typeLabel}</span>
                            <span className="min-w-0 truncate text-xs text-foreground-secondary">{formatDate(order.effective_date as string | null)}</span>
                            <div className="flex items-center justify-end gap-0.5 min-w-0" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                className="p-1 rounded text-foreground-secondary hover:text-foreground"
                                aria-label="Edit"
                                onClick={() => {
                                  setOpenDetailInEditMode(true);
                                  setSelectedCourtOrder(order);
                                  setCourtOrderDetailOpen(true);
                                }}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              {(order.file_path as string) ? (
                                <button
                                  type="button"
                                  className="p-1 rounded text-foreground-secondary hover:text-foreground"
                                  aria-label="Download"
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    const res = await fetch(`/api/profile/court-orders/${order.id}/download`).catch(() => null);
                                    if (res?.ok) {
                                      const data = await res.json().catch(() => ({}));
                                      if (data?.url) window.open(data.url, "_blank");
                                    }
                                  }}
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="p-1 rounded text-foreground-secondary hover:text-destructive"
                                aria-label="Delete"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDeleteCourtOrderConfirm(order.id ?? null);
                                }}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                </ul>
              </div>
            )}
          </div>
        </div>
      </CollapsibleCard>

      <CollapsibleCard
        open={openCalendarSettings}
        onToggle={() => setOpenCalendarSettings((o) => !o)}
        title="Calendar Settings"
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-foreground-secondary">Custody schedule, school calendars, and holidays</p>

          {(appModeProp === "coparenting" || appModeProp === "solo_coparenting") && caseId && (
            <div className="pt-4 border-t border-border">
              <button
                type="button"
                className="flex items-center gap-2 w-full text-left"
                onClick={() => setOpenCustodySchedule((o) => !o)}
              >
                {openCustodySchedule ? <ChevronDown className="h-4 w-4 text-foreground-secondary shrink-0" /> : <ChevronRight className="h-4 w-4 text-foreground-secondary shrink-0" />}
                <h3 className="text-sm font-semibold text-foreground">Custody Schedule</h3>
              </button>
              {openCustodySchedule && (
                <div className="mt-3 space-y-4">
                  <CustodyScheduleSetup
                    caseId={caseId}
                    userId={userId}
                    onSave={() => router.refresh()}
                  />
                </div>
              )}
            </div>
          )}

          {caseId && (
            <div id="school-calendar-section" className="pt-4 border-t border-border">
              <SchoolCalendarSection caseId={caseId} children={children} />
            </div>
          )}

          {caseId && (
            <div className="pt-4 border-t border-border">
              <button
                type="button"
                className="flex items-center gap-2 w-full text-left"
                onClick={() => setOpenHolidays((o) => !o)}
              >
                {openHolidays ? <ChevronDown className="h-4 w-4 text-foreground-secondary shrink-0" /> : <ChevronRight className="h-4 w-4 text-foreground-secondary shrink-0" />}
                <h3 className="text-sm font-semibold text-foreground">Holidays & Special Days</h3>
              </button>
              {openHolidays && (
                <div className="mt-3 space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                <Label htmlFor="holiday-year" className="text-xs text-foreground-secondary">Year</Label>
                <select
                  id="holiday-year"
                  value={holidayYear}
                  onChange={(e) => setHolidayYear(parseInt(e.target.value, 10))}
                  className="h-8 rounded-card border border-border bg-background px-2 text-sm"
                >
                  {[new Date().getFullYear() - 1, new Date().getFullYear(), new Date().getFullYear() + 1].map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={holidayImporting}
                  onClick={async () => {
                    setHolidayImportMessage(null);
                    setHolidayImporting(true);
                    try {
                      const res = await fetch("/api/holiday-custody/import", { method: "POST" });
                      const data = await res.json().catch(() => ({}));
                      if (!res.ok) {
                        showErrorToast(data?.error ?? "Import failed");
                        return;
                      }
                      const count = typeof data.imported === "number" ? data.imported : 0;
                      const relativeNames = Array.isArray(data.relative) ? data.relative : [];
                      setHolidayImportCount(count);
                      setHolidayImportMessage(
                        relativeNames.length === 0
                          ? `✅ ${count} holidays imported.`
                          : "relative"
                      );
                      setHolidayImportRelative(relativeNames);
                      const refetch = await fetch(`/api/holiday-custody?year=${holidayYear}`);
                      const list = await refetch.json().catch(() => []);
                      setHolidays(Array.isArray(list) ? list : []);
                      setTimeout(() => { setHolidayImportMessage(null); setHolidayImportRelative([]); }, 8000);
                    } finally {
                      setHolidayImporting(false);
                    }
                  }}
                  className="gap-1.5"
                >
                  {holidayImporting ? (
                    <>
                      <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden />
                      Importing…
                    </>
                  ) : (
                    "Import from court order"
                  )}
                </Button>
              </div>
              {holidayImportMessage && (
                <div className="text-sm text-green-600 dark:text-green-400 space-y-1">
                  {holidayImportMessage === "relative" ? (
                    <>
                      <p>✅ {holidayImportCount} holidays imported.</p>
                      <p>📅 {holidayImportRelative.join(", ")} need school calendar dates.</p>
                      <p>
                        <a href="#school-calendar-section" className="underline hover:no-underline focus:outline-none">Add your school calendar below</a> to complete these.
                      </p>
                    </>
                  ) : (
                    <p>{holidayImportMessage}</p>
                  )}
                </div>
              )}
              {holidaysLoading ? (
                <p className="text-sm text-foreground-secondary">Loading…</p>
              ) : (
                <div className="rounded-card border border-border bg-background overflow-hidden">
                  {holidays.length === 0 ? (
                    <p className="text-sm text-foreground-secondary py-3 px-2">No holidays or special days for this year.</p>
                  ) : (
                    <ul>
                      {holidays.map((h) => (
                        <li key={h.id} className="border-b border-border last:border-b-0">
                          <div className="flex items-center justify-between gap-2 py-2 px-2 hover:bg-muted/30">
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-foreground truncate">{h.holiday_name}</p>
                              <p className="text-xs text-foreground-secondary">
                                {h.start_date != null ? (
                                  <>
                                    {new Date(h.start_date).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                                    {" – "}
                                    {new Date(h.end_date ?? h.start_date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                                    {" · "}
                                    {h.custodial_parent === "user" ? "With you" : h.custodial_parent === "coparent" ? "With Co-Parent" : "Alternates (odd/even)"}
                                  </>
                                ) : (
                                  <>
                                    <span className="text-amber-600 dark:text-amber-500 text-sm">📅 Needs school calendar</span>
                                    {" · "}
                                    {h.custodial_parent === "user" ? "With you" : h.custodial_parent === "coparent" ? "With Co-Parent" : "Alternates (odd/even)"}
                                  </>
                                )}
                              </p>
                            </div>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                className="p-1.5 rounded text-foreground-secondary hover:text-foreground hover:bg-muted"
                                aria-label="Edit"
                                onClick={() => {
                                  setEditingHolidayId(h.id);
                                  setHolidayEditName(h.holiday_name);
                                  setHolidayEditAssigned((h.custodial_parent === "user" || h.custodial_parent === "coparent" || h.custodial_parent === "alternating") ? h.custodial_parent : "user");
                                  setHolidayEditOddYear((h.odd_year_parent === "user" || h.odd_year_parent === "coparent") ? h.odd_year_parent : "user");
                                  setHolidayEditEvenYear((h.even_year_parent === "user" || h.even_year_parent === "coparent") ? h.even_year_parent : "coparent");
                                  setHolidayEditStart(h.start_date ?? "");
                                  setHolidayEditEnd(h.end_date ?? "");
                                  setHolidayEditNotes(h.notes ?? "");
                                }}
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                className="p-1.5 rounded text-foreground-secondary hover:text-destructive hover:bg-muted"
                                aria-label="Delete"
                                onClick={async () => {
                                  const res = await fetch(`/api/holiday-custody/${h.id}`, { method: "DELETE" });
                                  if (res.ok) {
                                    setHolidays((prev) => prev.filter((x) => x.id !== h.id));
                                    if (editingHolidayId === h.id) setEditingHolidayId(null);
                                    router.refresh();
                                  }
                                }}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                          {editingHolidayId === h.id && (
                            <div className="border-t border-border bg-muted/20 px-3 py-3 space-y-3">
                              <p className="text-xs font-medium text-foreground-secondary">Edit holiday</p>
                              <div className="grid gap-2 sm:grid-cols-2">
                                <div>
                                  <Label className="text-xs">Holiday name</Label>
                                  <Input value={holidayEditName} onChange={(e) => setHolidayEditName(e.target.value)} className="mt-0.5" placeholder="e.g. Spring Break" />
                                </div>
                                <div>
                                  <Label className="text-xs block mb-1">Assigned to</Label>
                                  <div className="inline-flex rounded-full border border-border bg-background p-0.5">
                                    {(["user", "coparent", "alternating"] as const).map((v) => (
                                      <button
                                        key={v}
                                        type="button"
                                        onClick={() => setHolidayEditAssigned(v)}
                                        className={cn("px-3 py-1 text-xs rounded-full", holidayEditAssigned === v ? "bg-[#7B9E87] text-white" : "text-foreground-secondary hover:text-foreground")}
                                      >
                                        {v === "user" ? "With Me" : v === "coparent" ? "With Co-Parent" : "Alternating"}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              </div>
                              {holidayEditAssigned === "alternating" && (
                                <div className="grid gap-2 sm:grid-cols-2">
                                  <div>
                                    <Label className="text-xs">Odd year</Label>
                                    <select value={holidayEditOddYear} onChange={(e) => setHolidayEditOddYear(e.target.value as "user" | "coparent")} className="h-8 w-full rounded-card border border-border bg-background px-2 text-sm mt-0.5">
                                      <option value="user">With Me</option>
                                      <option value="coparent">With Co-Parent</option>
                                    </select>
                                  </div>
                                  <div>
                                    <Label className="text-xs">Even year</Label>
                                    <select value={holidayEditEvenYear} onChange={(e) => setHolidayEditEvenYear(e.target.value as "user" | "coparent")} className="h-8 w-full rounded-card border border-border bg-background px-2 text-sm mt-0.5">
                                      <option value="user">With Me</option>
                                      <option value="coparent">With Co-Parent</option>
                                    </select>
                                  </div>
                                </div>
                              )}
                              <div className="grid gap-2 sm:grid-cols-2">
                                <div>
                                  <Label className="text-xs">Start date</Label>
                                  <Input type="date" value={holidayEditStart} onChange={(e) => setHolidayEditStart(e.target.value.slice(0, 10))} className="mt-0.5" />
                                </div>
                                <div>
                                  <Label className="text-xs">End date</Label>
                                  <Input type="date" value={holidayEditEnd} onChange={(e) => setHolidayEditEnd(e.target.value.slice(0, 10))} className="mt-0.5" />
                                </div>
                              </div>
                              <div>
                                <Label className="text-xs">Notes (optional)</Label>
                                <Input value={holidayEditNotes} onChange={(e) => setHolidayEditNotes(e.target.value)} className="mt-0.5" placeholder="Optional notes" />
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <Button size="sm" className="rounded-full h-9 bg-[#7B9E87] hover:bg-[#6A8A78] text-white" disabled={holidayEditSaving || !holidayEditName.trim()} onClick={async () => {
                                  setHolidayEditSaving(true);
                                  try {
                                    const payload: Record<string, unknown> = {
                                      holiday_name: holidayEditName.trim(),
                                      custodial_parent: holidayEditAssigned,
                                      odd_year_parent: holidayEditAssigned === "alternating" ? holidayEditOddYear : null,
                                      even_year_parent: holidayEditAssigned === "alternating" ? holidayEditEvenYear : null,
                                      start_date: holidayEditStart ? holidayEditStart.slice(0, 10) : null,
                                      end_date: holidayEditEnd ? holidayEditEnd.slice(0, 10) : null,
                                      notes: holidayEditNotes.trim() || null,
                                    };
                                    if (h.is_relative && (holidayEditStart || holidayEditEnd)) payload.is_relative = false;
                                    const res = await fetch(`/api/holiday-custody/${h.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
                                    const data = await res.json().catch(() => ({}));
                                    if (res.ok) {
                                      setHolidays((prev) => prev.map((x) => (x.id === h.id ? (data as HolidayRow) : x)));
                                      setEditingHolidayId(null);
                                      router.refresh();
                                    } else {
                                      showErrorToast((data as { error?: string }).error ?? "Failed to update holiday");
                                    }
                                  } finally {
                                    setHolidayEditSaving(false);
                                  }
                                }}>
                                  {holidayEditSaving ? "Saving…" : "Save"}
                                </Button>
                                <Button type="button" variant="outline" size="sm" className="rounded-full h-9" disabled={holidayEditSaving} onClick={() => setEditingHolidayId(null)}>Cancel</Button>
                                <Button type="button" variant="ghost" size="sm" className="rounded-full h-9 text-destructive hover:text-destructive hover:bg-destructive/10" disabled={holidayEditSaving} onClick={async () => {
                                  const res = await fetch(`/api/holiday-custody/${h.id}`, { method: "DELETE" });
                                  if (res.ok) {
                                    setHolidays((prev) => prev.filter((x) => x.id !== h.id));
                                    setEditingHolidayId(null);
                                    router.refresh();
                                  }
                                }}>Delete</Button>
                              </div>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              <div className="rounded-card border border-border bg-muted/20 p-3 space-y-3">
                <p className="text-xs font-medium text-foreground-secondary">Add holiday or special day</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="holiday-name" className="text-xs">Holiday name</Label>
                    <Input
                      id="holiday-name"
                      value={holidayFormName}
                      onChange={(e) => setHolidayFormName(e.target.value)}
                      placeholder="e.g. Spring Break"
                      className="mt-0.5"
                    />
                  </div>
                  <div className="flex gap-2">
                    <div className="flex-1">
                      <Label htmlFor="holiday-start" className="text-xs">Start date</Label>
                      <Input
                        id="holiday-start"
                        type="date"
                        value={holidayFormStart}
                        onChange={(e) => setHolidayFormStart(e.target.value.slice(0, 10))}
                        className="mt-0.5"
                      />
                    </div>
                    <div className="flex-1">
                      <Label htmlFor="holiday-end" className="text-xs">End date</Label>
                      <Input
                        id="holiday-end"
                        type="date"
                        value={holidayFormEnd}
                        onChange={(e) => setHolidayFormEnd(e.target.value.slice(0, 10))}
                        className="mt-0.5"
                      />
                    </div>
                  </div>
                </div>
                <div>
                  <Label className="text-xs block mb-1">Assigned to</Label>
                  <div className="inline-flex rounded-full border border-border bg-background p-0.5">
                    <button
                      type="button"
                      onClick={() => setHolidayFormAssigned("user")}
                      className={cn(
                        "px-3 py-1 text-xs rounded-full",
                        holidayFormAssigned === "user" ? "bg-[#7B9E87] text-white" : "text-foreground-secondary hover:text-foreground"
                      )}
                    >
                      With Me
                    </button>
                    <button
                      type="button"
                      onClick={() => setHolidayFormAssigned("coparent")}
                      className={cn(
                        "px-3 py-1 text-xs rounded-full",
                        holidayFormAssigned === "coparent" ? "bg-[#7B9E87] text-white" : "text-foreground-secondary hover:text-foreground"
                      )}
                    >
                      With Co-Parent
                    </button>
                  </div>
                </div>
                <Button
                  size="sm"
                  className="rounded-full h-9 bg-[#7B9E87] hover:bg-[#6A8A78] text-white"
                  disabled={holidayFormSaving || !holidayFormName.trim() || !holidayFormStart || !holidayFormEnd}
                  onClick={async () => {
                    setHolidayFormSaving(true);
                    try {
                      const res = await fetch("/api/holiday-custody", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          holiday_name: holidayFormName.trim(),
                          start_date: holidayFormStart.slice(0, 10),
                          end_date: holidayFormEnd.slice(0, 10),
                          custodial_parent: holidayFormAssigned,
                          year: holidayYear,
                        }),
                      });
                      const data = await res.json().catch(() => ({}));
                      if (res.ok) {
                        setHolidayFormName("");
                        setHolidayFormStart("");
                        setHolidayFormEnd("");
                        const row = data as { id: string; holiday_name: string; start_date: string; end_date: string; custodial_parent: string; year: number };
                        setHolidays((prev) => [...prev, row]);
                        router.refresh();
                      } else {
                        showErrorToast((data as { error?: string }).error ?? "Failed to add holiday");
                      }
                    } finally {
                      setHolidayFormSaving(false);
                    }
                  }}
                >
                  {holidayFormSaving ? "Saving…" : "Save"}
                </Button>
              </div>
                </div>
              )}
            </div>
          )}
        </div>
      </CollapsibleCard>

      <CollapsibleCard
        open={openFamily}
        onToggle={() => setOpenFamily((o) => !o)}
        title="Family"
      >
        <FamilyManagement />
      </CollapsibleCard>

      {courtOrderDetailOpen && selectedCourtOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="court-order-detail-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setCourtOrderDetailOpen(false);
              setSelectedCourtOrder(null);
            }
          }}
        >
          <div
            className="bg-background border border-border rounded-card shadow-card max-w-md w-full max-h-[90vh] overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {(() => {
              const o = selectedCourtOrder;
              const docType = (o.custody_type ?? o.document_type) as string | undefined;
              const typeLabel = COURT_ORDER_TYPES.find((t) => t.value === docType)?.label ?? docType ?? "Court Order";
              const caseNum = (o.court_case_number as string) ?? "—";
              const statusLabel = (o.is_active as boolean) === true ? "Active" : "Superseded";
              const filePath = (o.file_path as string) ?? null;
              const fileDisplayName = filePath ? filePath.split("/").pop() ?? null : null;
              const hasFile = !!filePath;

              function historyFieldLabel(field: string): string {
                const m: Record<string, string> = {
                  court_case_number: "Case number",
                  custody_type: "Document type",
                  court_jurisdiction: "Jurisdiction",
                  effective_date: "Effective date",
                  is_active: "Status",
                  schedule_description: "Description",
                  title: "Title",
                };
                return m[field] ?? field;
              }

              function formatHistoryTimestamp(iso: string) {
                return new Date(iso).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                });
              }

              return (
                <>
                  <div className="p-4 border-b border-border flex items-center justify-between shrink-0">
                    <h2 id="court-order-detail-title" className="font-heading text-lg font-semibold text-foreground">
                      {caseNum} — {typeLabel}
                    </h2>
                    <button
                      type="button"
                      className="p-1.5 rounded-full text-foreground-secondary hover:bg-muted hover:text-foreground"
                      aria-label="Close"
                      onClick={() => { setCourtOrderDetailOpen(false); setSelectedCourtOrder(null); }}
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                  <div
                    className="p-4 overflow-y-auto space-y-4 flex-1"
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <div>
                      <p className="text-xs text-foreground-secondary mb-0.5">File</p>
                      {hasFile ? (
                        <button
                          type="button"
                          className="text-sm text-foreground underline cursor-pointer hover:text-primary focus:outline-none focus:ring-2 focus:ring-ring rounded"
                          onClick={async () => {
                            const res = await fetch(`/api/profile/court-orders/${o.id}/download`).catch(() => null);
                            if (res?.ok) {
                              const data = await res.json().catch(() => ({}));
                              if (data?.url) window.open(data.url, "_blank");
                            }
                          }}
                        >
                          {fileDisplayName ?? "View / download"}
                        </button>
                      ) : (
                        <>
                          <p className="text-sm text-foreground">No file attached</p>
                          <div className="mt-2 flex items-center gap-2">
                            <input
                              ref={detailAttachFileRef}
                              type="file"
                              accept=".pdf,image/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) setDetailAttachFile(f);
                              }}
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="rounded-full h-8 text-xs"
                              disabled={detailAttachSaving}
                              onClick={() => detailAttachFileRef.current?.click()}
                            >
                              {detailAttachSaving ? "Uploading…" : detailAttachFile ? detailAttachFile.name : "Choose file"}
                            </Button>
                            {detailAttachFile && (
                              <Button
                                type="button"
                                size="sm"
                                className="rounded-full h-8 text-xs bg-[#7B9E87] hover:bg-[#6A8A78] text-white"
                                disabled={detailAttachSaving}
                                onClick={async () => {
                                  if (!detailAttachFile || !o.id) return;
                                  setDetailAttachSaving(true);
                                  try {
                                    const fd = new FormData();
                                    fd.append("file", detailAttachFile);
                                    const res = await fetch(`/api/profile/court-orders/${o.id}/attach-file`, { method: "POST", body: fd });
                                  const data = await res.json().catch(() => ({}));
                                  if (!res.ok) {
                                    showErrorToast(
                                      (data as { error?: string }).error ??
                                        "Failed to attach file"
                                    );
                                    return;
                                  }
                                    setSelectedCourtOrder({ ...o, file_path: (data as { file_path?: string }).file_path ?? null });
                                    setDetailAttachFile(null);
                                    router.refresh();
                                  } finally {
                                    setDetailAttachSaving(false);
                                  }
                                }}
                              >
                                Attach
                              </Button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                    {!detailEditMode ? (
                      <>
                        <div>
                          <p className="text-xs text-foreground-secondary mb-0.5">Document title</p>
                          <p className="text-sm text-foreground">{(o.title as string) || "—"}</p>
                        </div>
                        <div>
                          <p className="text-xs text-foreground-secondary mb-0.5">Case number</p>
                          <p className="text-sm text-foreground">{caseNum}</p>
                        </div>
                        <div>
                          <p className="text-xs text-foreground-secondary mb-0.5">Document type</p>
                          <p className="text-sm text-foreground">{typeLabel}</p>
                        </div>
                        <div>
                          <p className="text-xs text-foreground-secondary mb-0.5">Jurisdiction</p>
                          <p className="text-sm text-foreground">{(o.court_jurisdiction as string) || "—"}</p>
                        </div>
                        <div>
                          <p className="text-xs text-foreground-secondary mb-0.5">Effective date</p>
                          <p className="text-sm text-foreground">{formatDate(o.effective_date as string | null)}</p>
                        </div>
                        <div>
                          <p className="text-xs text-foreground-secondary mb-0.5">Status</p>
                          <p className="text-sm text-foreground">{statusLabel}</p>
                        </div>
                        <div>
                          <p className="text-xs text-foreground-secondary mb-0.5">Description</p>
                          <p className="text-sm text-foreground whitespace-pre-wrap">{(o.schedule_description ?? o.description) as string || "—"}</p>
                        </div>
                      </>
                    ) : (
                      <>
                        {detailSaveError && <p className="text-xs text-alert" role="alert">{detailSaveError}</p>}
                        <div className="space-y-2">
                          <Label className="text-xs font-medium">Document title</Label>
                          <input
                            type="text"
                            value={detailTitle}
                            onChange={(e) => setDetailTitle(e.target.value)}
                            placeholder="e.g. Parenting Plan, Custody Order"
                            className={cn("flex h-8 w-full rounded-card border border-input bg-background px-2 py-1 text-xs", "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label className="text-xs font-medium">Case number</Label>
                          <input
                            type="text"
                            value={detailCaseNumber}
                            onChange={(e) => setDetailCaseNumber(e.target.value)}
                            placeholder="e.g. 2024-DR-12345"
                            className={cn("flex h-8 w-full rounded-card border border-input bg-background px-2 py-1 text-xs", "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label className="text-xs font-medium">Document type</Label>
                          <select
                            value={detailType}
                            onChange={(e) => setDetailType(e.target.value)}
                            className={cn("flex h-8 w-full rounded-card border border-input bg-background px-2 py-1 text-xs", "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
                          >
                            {COURT_ORDER_TYPES.map((t) => (
                              <option key={t.value} value={t.value}>{t.label}</option>
                            ))}
                          </select>
                        </div>
                        <div className="space-y-2">
                          <Label className="text-xs font-medium">Jurisdiction</Label>
                          <input
                            type="text"
                            value={detailJurisdiction}
                            onChange={(e) => setDetailJurisdiction(e.target.value)}
                            placeholder="e.g. Denver District Court"
                            className={cn("flex h-8 w-full rounded-card border border-input bg-background px-2 py-1 text-xs", "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label className="text-xs font-medium">Effective date</Label>
                          <input
                            type="date"
                            value={detailEffectiveDate}
                            onChange={(e) => setDetailEffectiveDate(e.target.value)}
                            className={cn("flex h-8 w-full rounded-card border border-input bg-background px-2 py-1 text-xs", "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label className="text-xs font-medium">Status</Label>
                          <select
                            value={detailStatus}
                            onChange={(e) => setDetailStatus(e.target.value)}
                            className={cn("flex h-8 w-full rounded-card border border-input bg-background px-2 py-1 text-xs", "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
                          >
                            <option value="active">Active</option>
                            <option value="superseded">Superseded</option>
                            <option value="pending">Pending (for orders not yet in effect)</option>
                            <option value="expired">Expired</option>
                          </select>
                        </div>
                        <div className="space-y-2">
                          <Label className="text-xs font-medium">Brief description</Label>
                          <textarea
                            value={detailDescription}
                            onChange={(e) => setDetailDescription(e.target.value)}
                            placeholder="Optional summary"
                            rows={3}
                            className={cn("flex w-full rounded-card border border-input bg-background px-2 py-1 text-xs resize-y", "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
                          />
                        </div>
                      </>
                    )}

                    <section className="space-y-2 border-t border-border pt-4 mt-4">
                      <button
                        type="button"
                        onClick={() => setDetailHistoryOpen((prev) => !prev)}
                        className="flex w-full items-center justify-between text-xs font-semibold uppercase tracking-wide text-foreground-secondary/80 hover:text-foreground"
                      >
                        <span>Edit history</span>
                        <span className="text-[10px]">{detailHistoryOpen ? "▾" : "▸"}</span>
                      </button>
                      {detailHistoryOpen && (
                        <div className="rounded-card border border-border/60 bg-background-secondary/40 px-3 py-2">
                          {detailLoadingHistory ? (
                            <p className="text-xs text-foreground-secondary">Loading history…</p>
                          ) : detailHistory.length === 0 ? (
                            <p className="text-xs text-foreground-secondary">No changes recorded yet.</p>
                          ) : (
                            <ul className="space-y-1 text-xs text-foreground-secondary">
                              {detailHistory.map((h) => (
                                <li key={h.id}>
                                  <span>{historyFieldLabel(h.field_changed)} changed to {h.new_value ?? "—"}</span>
                                  <span className="ml-1">
                                    by {h.changed_by_name ?? "Unknown"} — {formatHistoryTimestamp(h.created_at)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </section>
                  </div>

                  {!detailEditMode && (
                    <div className="p-4 border-t border-border flex justify-end shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        className="rounded-full h-8 text-xs bg-[#7B9E87] hover:bg-[#6A8A78] text-white"
                        onClick={() => setDetailEditMode(true)}
                      >
                        Edit
                      </Button>
                    </div>
                  )}
                  {detailEditMode && (
                    <div className="p-4 border-t border-border flex gap-2 justify-between items-center shrink-0">
                      <button
                        type="button"
                        className="text-xs text-red-600 hover:text-red-700 hover:underline cursor-pointer bg-transparent border-none p-0"
                        onClick={() => setDeleteCourtOrderConfirm(selectedCourtOrder?.id ?? null)}
                      >
                        Delete
                      </button>
                      <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="rounded-full h-8 text-xs"
                        onClick={() => {
                          setDetailEditMode(false);
                          setDetailSaveError(null);
                          setCourtOrderDetailOpen(false);
                          setSelectedCourtOrder(null);
                        }}
                        disabled={detailSaving}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="rounded-full h-8 text-xs bg-[#7B9E87] hover:bg-[#6A8A78] text-white"
                        disabled={detailSaving}
                        onClick={async () => {
                          if (!selectedCourtOrder?.id) return;
                          const orig = selectedCourtOrder;
                          const origTitle = (orig.title as string) ?? "";
                          const origCase = (orig.court_case_number as string) ?? "";
                          const origType = (orig.custody_type ?? orig.document_type) as string ?? "parenting_plan";
                          const origJuris = (orig.court_jurisdiction as string) ?? "";
                          const origDate = (orig.effective_date as string)?.slice(0, 10) ?? "";
                          const origActive = (orig.is_active as boolean) === true;
                          const origDesc = (orig.schedule_description ?? orig.description) as string ?? "";
                          const historyEntries: { field_changed: string; old_value: string | null; new_value: string }[] = [];
                          if (detailTitle.trim() !== origTitle) historyEntries.push({ field_changed: "title", old_value: origTitle || null, new_value: detailTitle.trim() });
                          if (detailCaseNumber.trim() !== origCase) historyEntries.push({ field_changed: "court_case_number", old_value: origCase || null, new_value: detailCaseNumber.trim() });
                          if (detailType !== origType) historyEntries.push({ field_changed: "custody_type", old_value: COURT_ORDER_TYPES.find((t) => t.value === origType)?.label ?? origType, new_value: COURT_ORDER_TYPES.find((t) => t.value === detailType)?.label ?? detailType });
                          if (detailJurisdiction.trim() !== origJuris) historyEntries.push({ field_changed: "court_jurisdiction", old_value: origJuris || null, new_value: detailJurisdiction.trim() });
                          if (detailEffectiveDate !== origDate) historyEntries.push({ field_changed: "effective_date", old_value: origDate || null, new_value: detailEffectiveDate || "" });
                          if ((detailStatus === "active") !== origActive) historyEntries.push({ field_changed: "is_active", old_value: origActive ? "Active" : "Superseded", new_value: detailStatus === "active" ? "Active" : "Superseded" });
                          if (detailDescription.trim() !== origDesc) historyEntries.push({ field_changed: "schedule_description", old_value: origDesc || null, new_value: detailDescription.trim() });
                          setDetailSaving(true);
                          setDetailSaveError(null);
                          try {
                            const res = await fetch(`/api/profile/court-orders/${selectedCourtOrder.id}`, {
                              method: "PATCH",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                title: detailTitle.trim() || null,
                                court_case_number: detailCaseNumber.trim() || null,
                                custody_type: detailType,
                                court_jurisdiction: detailJurisdiction.trim() || null,
                                effective_date: detailEffectiveDate || null,
                                schedule_description: detailDescription.trim() || null,
                                is_active: detailStatus === "active",
                                ...(historyEntries.length > 0 ? { history: historyEntries } : {}),
                              }),
                            });
                            const data = await res.json().catch(() => ({}));
                            if (!res.ok) throw new Error((data as { error?: string }).error ?? "Save failed");
                            router.refresh();
                            setDetailEditMode(false);
                            const histRes = await fetch(`/api/profile/court-orders/${selectedCourtOrder.id}/history`);
                            if (histRes.ok) {
                              const histData = await histRes.json();
                              if (Array.isArray(histData)) setDetailHistory(histData);
                            }
                            setCourtOrderDetailOpen(false);
                            setSelectedCourtOrder(null);
                          } catch (e) {
                            setDetailSaveError(e instanceof Error ? e.message : "Save failed");
                          } finally {
                            setDetailSaving(false);
                          }
                        }}
                      >
                        {detailSaving ? "Saving…" : "Save"}
                      </Button>
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}

      {showAddCourtOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-court-order-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setAddFormFile(null);
              setAddFormTitle("");
              setAddFormType("parenting_plan");
              setAddFormCaseNumber("");
              setAddFormJurisdiction("");
              setAddFormEffectiveDate("");
              setAddFormDescription("");
              setAddFormSuggested(false);
              setAddFormAnalyzing(false);
              setShowAddCourtOrder(false);
            }
          }}
        >
          <div
            className="bg-background border border-border rounded-card shadow-card max-w-md w-full mx-4 p-6 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 id="add-court-order-title" className="font-heading text-lg font-semibold text-foreground">
                Add Court Order
              </h2>
              <button
                type="button"
                className="p-1.5 rounded-full text-foreground-secondary hover:bg-muted hover:text-foreground"
                aria-label="Close"
                onClick={() => {
                  setAddFormFile(null);
                  setAddFormTitle("");
                  setAddFormType("parenting_plan");
                  setAddFormCaseNumber("");
                  setAddFormJurisdiction("");
                  setAddFormEffectiveDate("");
                  setAddFormDescription("");
                  setAddFormSuggested(false);
                  setAddFormAnalyzing(false);
                  setShowAddCourtOrder(false);
                }}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-4">
              <div className="space-y-2">
                <div
                  onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); setAddFormDragActive(true); }}
                  onDragLeave={(e) => { e.preventDefault(); setAddFormDragActive(false); }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    setAddFormDragActive(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) handleAddFormFileSelect(f);
                  }}
                  className={cn(
                    "rounded-card border border-dashed flex flex-col items-center justify-center min-h-[80px] py-4 px-3 text-center transition-colors",
                    addFormDragActive ? "border-primary bg-primary/5" : "border-border bg-background-secondary/30"
                  )}
                >
                  <input
                    ref={addFormFileRef}
                    type="file"
                    accept={ACCEPT}
                    className="hidden"
                    onChange={(e) => handleAddFormFileSelect(e.target.files?.[0] ?? null)}
                  />
                  {!addFormFile ? (
                    <>
                      <p className="text-xs text-foreground-secondary">Drop file or click to browse</p>
                      <p className="text-[11px] text-foreground-secondary mt-1">{ACCEPT_LABEL}</p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-2 h-7 text-xs rounded-full"
                        onClick={() => addFormFileRef.current?.click()}
                        disabled={addFormAnalyzing}
                      >
                        {addFormAnalyzing ? "Analyzing…" : "Choose file"}
                      </Button>
                    </>
                  ) : (
                    <div className="w-full flex items-center gap-2 p-2 rounded-card border border-border bg-background">
                      {addFormFile.type.startsWith("image/") ? <Image className="h-8 w-8 shrink-0 text-foreground-secondary" /> : <FileText className="h-8 w-8 shrink-0 text-foreground-secondary" />}
                      <div className="min-w-0 flex-1 text-left">
                        <p className="text-xs truncate">{addFormFile.name}</p>
                        <p className="text-[11px] text-foreground-secondary">{formatSize(addFormFile.size)}</p>
                      </div>
                      <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => addFormFileRef.current?.click()}>Replace</Button>
                      <button type="button" className="p-1.5 rounded hover:bg-muted" onClick={() => handleAddFormFileSelect(null)} aria-label="Remove"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  )}
                </div>
                {addFormAnalyzing && (
                  <div className="flex items-center gap-2 text-xs text-foreground-secondary py-2">
                    <svg className="animate-spin h-4 w-4 text-[#7B9E87]" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    Reading your document...
                  </div>
                )}
                {!addFormAnalyzing && addFormSuggested && <p className="text-xs text-muted-foreground">Fields auto-filled based on your file. Review before saving.</p>}
              </div>
              <div className="space-y-2">
                <Label className="text-xs font-medium">Document title</Label>
                <input
                  type="text"
                  value={addFormTitle}
                  onChange={(e) => setAddFormTitle(e.target.value)}
                  placeholder="e.g. Parenting Plan, Custody Order"
                  className={cn("flex h-8 w-full rounded-card border border-input bg-background px-2 py-1 text-xs", "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs font-medium">Document type</Label>
                <select
                  value={addFormType}
                  onChange={(e) => setAddFormType(e.target.value)}
                  className={cn("flex h-8 w-full rounded-card border border-input bg-background px-2 py-1 text-xs", "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
                >
                  {COURT_ORDER_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label className="text-xs font-medium">Court case number</Label>
                <input
                  type="text"
                  value={addFormCaseNumber}
                  onChange={(e) => setAddFormCaseNumber(e.target.value)}
                  placeholder="e.g. 2024-DR-12345"
                  className={cn("flex h-8 w-full rounded-card border border-input bg-background px-2 py-1 text-xs", "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs font-medium">Jurisdiction</Label>
                <input
                  type="text"
                  value={addFormJurisdiction}
                  onChange={(e) => setAddFormJurisdiction(e.target.value)}
                  placeholder="e.g. Denver District Court"
                  className={cn("flex h-8 w-full rounded-card border border-input bg-background px-2 py-1 text-xs", "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs font-medium">Effective date</Label>
                <input
                  type="date"
                  value={addFormEffectiveDate}
                  onChange={(e) => setAddFormEffectiveDate(e.target.value)}
                  className={cn("flex h-8 w-full rounded-card border border-input bg-background px-2 py-1 text-xs", "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs font-medium">Status</Label>
                <select
                  value={addFormStatus}
                  onChange={(e) => setAddFormStatus(e.target.value)}
                  className={cn("flex h-8 w-full rounded-card border border-input bg-background px-2 py-1 text-xs", "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
                >
                  <option value="active">Active</option>
                  <option value="superseded">Superseded</option>
                  <option value="pending">Pending (for orders not yet in effect)</option>
                  <option value="expired">Expired</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label className="text-xs font-medium">Brief description</Label>
                <textarea
                  value={addFormDescription}
                  onChange={(e) => setAddFormDescription(e.target.value)}
                  placeholder="Optional summary"
                  rows={3}
                  className={cn("flex w-full rounded-card border border-input bg-background px-2 py-1 text-xs resize-y", "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
                />
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  className="rounded-full h-8 text-xs bg-[#7B9E87] hover:bg-[#6A8A78] text-white"
                  disabled={addFormSaving}
                  onClick={async () => {
                    setAddFormSaving(true);
                    try {
                      const titleValue = addFormTitle.trim() || (addFormFile ? addFormFile.name.replace(/\.[^/.]+$/, "") : null) || null;
                      let res: Response;
                      if (addFormFile) {
                        const formData = new FormData();
                        formData.append("file", addFormFile);
                        formData.append("title", titleValue ?? "");
                        formData.append("document_type", addFormType);
                        formData.append("case_number", addFormCaseNumber || "");
                        formData.append("jurisdiction", addFormJurisdiction || "");
                        formData.append("effective_date", addFormEffectiveDate || "");
                        formData.append("description", addFormDescription || "");
                        formData.append("status", addFormStatus);
                        formData.append("userId", userId);
                        res = await fetch("/api/profile/court-orders", { method: "POST", body: formData });
                      } else {
                        res = await fetch("/api/profile/court-orders", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            title: titleValue,
                            document_type: addFormType,
                            case_number: addFormCaseNumber || null,
                            jurisdiction: addFormJurisdiction || null,
                            effective_date: addFormEffectiveDate || null,
                            description: addFormDescription || null,
                            status: addFormStatus,
                            userId: userId,
                          }),
                        });
                      }
                      if (!res.ok) {
                        const err = await res.json().catch(() => ({}));
                        showErrorToast(
                          (err as { error?: string }).error ??
                            "Failed to save court order"
                        );
                        return;
                      }
                      setShowAddCourtOrder(false);
                      router.refresh();
                    } finally {
                      setAddFormSaving(false);
                    }
                  }}
                >
                  {addFormSaving ? "Saving…" : "Save Court Order"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-full h-8 text-xs"
                  onClick={() => {
                    setAddFormFile(null);
                    setAddFormTitle("");
                    setAddFormType("parenting_plan");
                    setAddFormCaseNumber("");
                    setAddFormJurisdiction("");
                    setAddFormEffectiveDate("");
                    setAddFormDescription("");
                    setAddFormSuggested(false);
                    setAddFormAnalyzing(false);
                    setShowAddCourtOrder(false);
                  }}
                  disabled={addFormSaving}
                >
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {deleteCourtOrderConfirm !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-court-order-title"
          onClick={(e) => e.target === e.currentTarget && setDeleteCourtOrderConfirm(null)}
        >
          <div className="bg-background border border-border rounded-card shadow-card max-w-sm w-full mx-4 p-4">
            <h3 id="delete-court-order-title" className="font-heading text-base font-semibold text-foreground mb-2">
              Delete court order?
            </h3>
            <p className="text-sm text-foreground-secondary mb-4">
              Are you sure you want to delete this court order?
            </p>
            <div className="flex gap-2 justify-end">
              <Button variant="outline" size="sm" className="rounded-full" onClick={() => setDeleteCourtOrderConfirm(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                className="rounded-full bg-alert hover:bg-alert/90"
                onClick={confirmDeleteCourtOrder}
                disabled={deletingCourtOrderId === deleteCourtOrderConfirm}
              >
                {deletingCourtOrderId === deleteCourtOrderConfirm ? "Deleting…" : "Delete"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
