"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";

export function SettingsInfo({ about, children }: { about: string; children: ReactNode }) {
  const tooltipId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });

  function clearCloseTimer() {
    if (closeTimer.current != null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }

  function placePanel() {
    const button = buttonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const width = 280;
    const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12);
    const below = rect.bottom + 8;
    const top = below + 120 > window.innerHeight ? Math.max(12, rect.top - 128) : below;
    setPosition({ top, left });
  }

  function show() {
    clearCloseTimer();
    placePanel();
    setOpen(true);
  }

  function hide() {
    clearCloseTimer();
    setPinned(false);
    setOpen(false);
  }

  function scheduleHide() {
    if (pinned) return;
    clearCloseTimer();
    closeTimer.current = window.setTimeout(() => setOpen(false), 140);
  }

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        hide();
        buttonRef.current?.focus();
      }
    }
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      hide();
    }
    function onReposition() {
      placePanel();
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open]);

  useEffect(() => () => clearCloseTimer(), []);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[#5C6568] hover:bg-[#F7F5F1] hover:text-[#2D3436] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#7B9E87]"
        aria-label={`About ${about}`}
        aria-expanded={open}
        aria-controls={open ? tooltipId : undefined}
        aria-describedby={open ? tooltipId : undefined}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (pinned && open) {
            hide();
            return;
          }
          setPinned(true);
          show();
        }}
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") show();
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") scheduleHide();
        }}
        onFocus={show}
        onBlur={(event) => {
          if (panelRef.current?.contains(event.relatedTarget as Node)) return;
          if (!pinned) scheduleHide();
        }}
      >
        <Info className="h-3.5 w-3.5" aria-hidden />
      </button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={panelRef}
              id={tooltipId}
              role="tooltip"
              className="fixed z-[80] w-[min(280px,calc(100vw-24px))] rounded-md border border-[#E8E4DC] bg-white px-3 py-2 text-[13px] leading-5 text-[#5C6568] shadow-sm"
              style={{ top: position.top, left: position.left }}
              onPointerEnter={clearCloseTimer}
              onPointerLeave={scheduleHide}
            >
              {children}
            </div>,
            document.body
          )
        : null}
    </>
  );
}
