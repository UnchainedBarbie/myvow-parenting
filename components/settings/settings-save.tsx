"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { showErrorToast, showSuccessToast } from "@/components/ui/toaster";
import { SettingsActionButton } from "@/components/settings/settings-ui";

export type SettingsSaveSection = {
  id: string;
  dirty: boolean;
  valid: boolean;
  save: () => Promise<void>;
  discard: () => void;
};

type SettingsSaveContextValue = {
  dirty: boolean;
  saving: boolean;
  register: (section: SettingsSaveSection) => void;
  unregister: (id: string) => void;
  confirmLeave: () => boolean;
  saveChanges: () => Promise<void>;
  discardChanges: () => void;
  valid: boolean;
};

const SettingsSaveContext = createContext<SettingsSaveContextValue | null>(null);

export function SettingsSaveProvider({ children }: { children: ReactNode }) {
  const sectionsRef = useRef(new Map<string, SettingsSaveSection>());
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const register = useCallback((section: SettingsSaveSection) => {
    sectionsRef.current.set(section.id, section);
    setRevision((value) => value + 1);
  }, []);

  const unregister = useCallback((id: string) => {
    sectionsRef.current.delete(id);
    setRevision((value) => value + 1);
  }, []);

  const sections = useMemo(() => [...sectionsRef.current.values()], [revision]);
  const dirty = sections.some((section) => section.dirty);
  const valid = sections.every((section) => !section.dirty || section.valid);

  const confirmLeave = useCallback(() => {
    if (!dirty) return true;
    return window.confirm("You have unsaved Settings changes. Leave without saving?");
  }, [dirty]);

  const saveChanges = useCallback(async () => {
    if (savingRef.current || !dirty || !valid) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const pending = [...sectionsRef.current.values()].filter((section) => section.dirty);
      for (const section of pending) {
        await section.save();
      }
      showSuccessToast("Changes saved");
    } catch (error) {
      showErrorToast(error instanceof Error ? error.message : "Changes could not be saved.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [dirty, valid]);

  const discardChanges = useCallback(() => {
    if (savingRef.current) return;
    for (const section of sectionsRef.current.values()) {
      if (section.dirty) section.discard();
    }
  }, []);

  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    }
    function onClick(event: MouseEvent) {
      if (!dirty || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const link = target?.closest("a[href]") as HTMLAnchorElement | null;
      if (!link) return;
      const href = link.getAttribute("href") ?? "";
      if (!href || href.startsWith("#") || href.startsWith("/settings")) return;
      if (!confirmLeave()) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    function onPopState() {
      if (!dirty) return;
      if (!confirmLeave()) {
        window.history.pushState(null, "", window.location.href);
      }
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPopState);
    };
  }, [confirmLeave, dirty]);

  const contextValue = useMemo(
    () => ({ dirty, saving, register, unregister, confirmLeave, saveChanges, discardChanges, valid }),
    [confirmLeave, dirty, discardChanges, register, saveChanges, saving, unregister, valid]
  );

  return <SettingsSaveContext.Provider value={contextValue}>{children}</SettingsSaveContext.Provider>;
}

export function SettingsSaveBar() {
  const value = useContext(SettingsSaveContext);
  if (!value?.dirty) return null;
  return (
    <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#E8E4DC] bg-[#F7F5F1] px-3 py-2">
      <p className="text-sm text-[#2D3436]">You have unsaved changes.</p>
      <div className="flex flex-wrap items-center gap-2">
        <SettingsActionButton type="button" onClick={value.discardChanges} disabled={value.saving}>
          Discard
        </SettingsActionButton>
        <SettingsActionButton
          type="button"
          variant="primary"
          onClick={() => void value.saveChanges()}
          disabled={value.saving || !value.valid}
        >
          {value.saving ? "Saving…" : "Save Changes"}
        </SettingsActionButton>
      </div>
    </div>
  );
}

export function useSettingsSave() {
  const value = useContext(SettingsSaveContext);
  if (!value) throw new Error("Settings save is unavailable.");
  return value;
}

export function useOptionalSettingsSave() {
  return useContext(SettingsSaveContext);
}

export function useSettingsSaveSection(section: SettingsSaveSection) {
  const value = useContext(SettingsSaveContext);
  const register = value?.register;
  const unregister = value?.unregister;
  const sectionRef = useRef(section);
  sectionRef.current = section;

  useEffect(() => {
    if (!register) return;
    register({
      id: section.id,
      dirty: section.dirty,
      valid: section.valid,
      save: () => sectionRef.current.save(),
      discard: () => sectionRef.current.discard(),
    });
  }, [register, section.dirty, section.id, section.valid]);

  useEffect(() => {
    if (!unregister) return;
    return () => unregister(section.id);
  }, [section.id, unregister]);
}
