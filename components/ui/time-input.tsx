"use client";

import { forwardRef, useCallback, type InputHTMLAttributes, type MouseEvent } from "react";
import { cn } from "@/lib/utils";

const INDICATOR_HIT_WIDTH = 32;

export type TimePickerTarget = {
  showPicker?: () => void;
  getBoundingClientRect: () => { left: number; right: number };
};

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

export const TimeInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function TimeInput({ className, disabled, onClick, ...props }, ref) {
    const handleClick = useCallback(
      (event: MouseEvent<HTMLInputElement>) => {
        onClick?.(event);
        if (event.defaultPrevented || disabled) return;
        openNativeTimePicker(event.currentTarget, event);
      },
      [disabled, onClick]
    );

    return (
      <input
        ref={ref}
        {...props}
        type="time"
        disabled={disabled}
        onClick={handleClick}
        className={cn(
          "flex h-9 min-w-[9.25rem] cursor-pointer rounded-md border border-[#E8E4DC] bg-white px-3 text-sm text-[#2D3436]",
          "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#7B9E87]",
          "disabled:cursor-not-allowed disabled:opacity-50",
          "[&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:p-1",
          className
        )}
      />
    );
  }
);
