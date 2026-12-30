"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import { parseTimeInput } from "@/lib/time";
import { cn } from "@/lib/utils";

const INDICATOR_HIT_WIDTH = 32;
const HOURS = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, "0"));
export const TIME_MINUTES = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, "0"));
const PERIODS = ["AM", "PM"] as const;

export type TimePeriod = (typeof PERIODS)[number];

export type TimePickerTarget = {
  showPicker?: () => void;
  getBoundingClientRect: () => { left: number; right: number };
};

export function normalizeTimeInputValue(value: string | number | readonly string[] | undefined): string {
  if (typeof value !== "string") return "";
  const match = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(value.trim());
  if (!match) return "";
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours > 23 || minutes > 59) return "";
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function twelveHourParts(value: string): { hour: string; minute: string; period: TimePeriod } | null {
  const normalized = normalizeTimeInputValue(value);
  if (!normalized) return null;
  const [hourText, minute] = normalized.split(":");
  const hours = Number(hourText);
  return {
    hour: String(hours % 12 || 12).padStart(2, "0"),
    minute,
    period: hours < 12 ? "AM" : "PM",
  };
}

export function composeTimeValue(hour: string, minute: string, period: TimePeriod): string {
  const hour12 = Number(hour);
  const minutes = Number(minute);
  if (!Number.isInteger(hour12) || hour12 < 1 || hour12 > 12) return "";
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 59) return "";
  const hours = period === "AM" ? (hour12 === 12 ? 0 : hour12) : hour12 === 12 ? 12 : hour12 + 12;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function formatTimeInputDisplay(value: string): string {
  const parts = twelveHourParts(value);
  if (!parts) return "";
  return `${parts.hour}:${parts.minute} ${parts.period}`;
}

/** Opens the native time picker from a click inside the field. Keyboard activation is left to the browser. */
export function openNativeTimePicker(
  input: TimePickerTarget,
  event: { detail: number; clientX: number }
): "opened" | "skipped" | "unsupported" | "failed" {
  if (event.detail === 0) return "skipped";
  if (typeof input.showPicker !== "function") return "unsupported";

  const rect = input.getBoundingClientRect();
  const clickedNativeIndicator = event.clientX >= rect.right - INDICATOR_HIT_WIDTH && event.clientX <= rect.right + 4;
  if (clickedNativeIndicator) return "skipped";

  try {
    input.showPicker();
    return "opened";
  } catch {
    return "failed";
  }
}

function emitChange(onChange: InputHTMLAttributes<HTMLInputElement>["onChange"], value: string) {
  if (!onChange) return;
  onChange({
    target: { value },
    currentTarget: { value },
  } as ChangeEvent<HTMLInputElement>);
}

export const TimeInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function TimeInput(
    { className, disabled, onClick, onChange, onBlur, value, defaultValue, id, required, name, ...props },
    ref
  ) {
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const rootRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const minuteRefs = useRef<Record<string, HTMLButtonElement | null>>({});
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState(() => formatTimeInputDisplay(normalizeTimeInputValue(value ?? defaultValue)));
    const [position, setPosition] = useState({ top: 0, left: 0 });
    const normalized =
      typeof value === "string" ? normalizeTimeInputValue(value) : parseTimeInput(draft) ?? normalizeTimeInputValue(draft);
    const draftValue = parseTimeInput(draft) ?? normalizeTimeInputValue(draft) ?? normalized;
    const parts = twelveHourParts(draftValue) ?? { hour: "12", minute: "00", period: "PM" as TimePeriod };
    const wasOpen = useRef(false);

    const setInputRef = useCallback(
      (node: HTMLInputElement | null) => {
        inputRef.current = node;
        if (typeof ref === "function") ref(node);
        else if (ref) ref.current = node;
      },
      [ref]
    );

    useEffect(() => {
      if (typeof value === "string") setDraft(formatTimeInputDisplay(normalizeTimeInputValue(value)));
    }, [value]);

    const placePanel = useCallback(() => {
      const root = rootRef.current;
      if (!root) return;
      const rect = root.getBoundingClientRect();
      const width = 228;
      const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12);
      const below = rect.bottom + 6;
      const top = below + 220 > window.innerHeight ? Math.max(12, rect.top - 226) : below;
      setPosition({ top, left });
    }, []);

    const commit = useCallback(
      (next: string) => {
        setDraft(formatTimeInputDisplay(next));
        emitChange(onChange, next);
      },
      [onChange]
    );

    const choose = useCallback(
      (next: { hour?: string; minute?: string; period?: TimePeriod }) => {
        const hour = next.hour ?? parts.hour;
        const minute = next.minute ?? parts.minute;
        const period = next.period ?? parts.period;
        const composed = composeTimeValue(hour, minute, period);
        if (!composed) return;
        setDraft(formatTimeInputDisplay(composed));
        emitChange(onChange, composed);
      },
      [onChange, parts.hour, parts.minute, parts.period]
    );

    useEffect(() => {
      if (wasOpen.current && !open) {
        const parsed = parseTimeInput(draft) ?? normalizeTimeInputValue(draft);
        if (parsed && parsed !== normalized) commit(parsed);
      }
      wasOpen.current = open;
    }, [open, draft, normalized, commit]);

    useEffect(() => {
      if (!open) return;
      placePanel();
      minuteRefs.current[parts.minute]?.scrollIntoView({ block: "nearest" });
      function onKey(event: globalThis.KeyboardEvent) {
        if (event.key === "Escape") {
          setOpen(false);
          inputRef.current?.focus();
        }
      }
      function onPointerDown(event: PointerEvent) {
        const target = event.target as Node;
        if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
        setOpen(false);
      }
      document.addEventListener("keydown", onKey);
      document.addEventListener("pointerdown", onPointerDown);
      window.addEventListener("resize", placePanel);
      window.addEventListener("scroll", placePanel, true);
      return () => {
        document.removeEventListener("keydown", onKey);
        document.removeEventListener("pointerdown", onPointerDown);
        window.removeEventListener("resize", placePanel);
        window.removeEventListener("scroll", placePanel, true);
      };
    }, [open, parts.minute, placePanel]);

    const handleClick = useCallback(
      (event: MouseEvent<HTMLInputElement>) => {
        onClick?.(event);
        if (event.defaultPrevented || disabled) return;
        setOpen(true);
      },
      [disabled, onClick]
    );

    const handleBlur = useCallback(
      (event: FocusEvent<HTMLInputElement>) => {
        if (panelRef.current?.contains(event.relatedTarget as Node)) {
          onBlur?.(event);
          return;
        }
        const parsed = parseTimeInput(draft) ?? normalizeTimeInputValue(draft);
        if (parsed) commit(parsed);
        else if (!draft.trim()) commit("");
        else setDraft(formatTimeInputDisplay(normalized));
        onBlur?.(event);
      },
      [commit, draft, normalized, onBlur]
    );

    const handleKeyDown = useCallback(
      (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === "ArrowDown" || event.key === "Enter") {
          event.preventDefault();
          setOpen(true);
        }
      },
      []
    );

    const panel = useMemo(() => {
      if (!open || typeof document === "undefined") return null;
      return createPortal(
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Choose time"
          className="fixed z-[90] flex gap-1 rounded-md border border-[#E8E4DC] bg-white p-2 shadow-sm"
          style={{ top: position.top, left: position.left }}
        >
          <TimeColumn
            label="Hour"
            options={HOURS}
            selected={parts.hour}
            onSelect={(hour) => choose({ hour })}
          />
          <TimeColumn
            label="Minute"
            options={TIME_MINUTES}
            selected={parts.minute}
            optionRef={(minute, node) => {
              minuteRefs.current[minute] = node;
            }}
            onSelect={(minute) => choose({ minute })}
          />
          <TimeColumn
            label="AM or PM"
            options={[...PERIODS]}
            selected={parts.period}
            onSelect={(period) => choose({ period: period as TimePeriod })}
          />
        </div>,
        document.body
      );
    }, [choose, open, parts.hour, parts.minute, parts.period, position.left, position.top]);

    return (
      <div ref={rootRef} className="relative inline-flex min-w-[9.25rem]">
        <input
          {...props}
          ref={setInputRef}
          id={inputId}
          name={name}
          type="text"
          inputMode="text"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          required={required}
          value={draft}
          placeholder="hh:mm AM"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={handleClick}
          onChange={(event) => {
            const next = event.target.value;
            setDraft(next);
            const parsed = parseTimeInput(next) ?? normalizeTimeInputValue(next);
            if (parsed) emitChange(onChange, parsed);
          }}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          className={cn(
            "flex h-9 w-full min-w-[9.25rem] cursor-pointer rounded-md border border-[#E8E4DC] bg-white px-3 text-sm text-[#2D3436]",
            "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#7B9E87]",
            "disabled:cursor-not-allowed disabled:opacity-50",
            className
          )}
        />
        {panel}
      </div>
    );
  }
);

function TimeColumn({
  label,
  options,
  selected,
  onSelect,
  optionRef,
}: {
  label: string;
  options: string[];
  selected: string;
  onSelect: (value: string) => void;
  optionRef?: (value: string, node: HTMLButtonElement | null) => void;
}) {
  return (
    <div className="flex w-[4.25rem] flex-col">
      <p className="px-1 pb-1 text-center text-[11px] font-medium text-[#5C6568]">{label}</p>
      <div role="listbox" aria-label={label} className="max-h-48 overflow-y-auto">
        {options.map((option) => {
          const active = option === selected;
          return (
            <button
              key={option}
              ref={(node) => optionRef?.(option, node)}
              type="button"
              role="option"
              aria-selected={active}
              className={cn(
                "flex h-8 w-full items-center justify-center rounded text-sm",
                active ? "bg-[#7B9E87] text-white" : "text-[#2D3436] hover:bg-[#F7F5F1]"
              )}
              onClick={() => onSelect(option)}
            >
              {option}
            </button>
          );
        })}
      </div>
    </div>
  );
}
