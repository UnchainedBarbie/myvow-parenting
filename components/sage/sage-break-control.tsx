"use client";

import { useEffect, useState } from "react";
import { showErrorToast } from "@/components/ui/toaster";
import { COOL_OFF_HOUR_OPTIONS } from "@/lib/communication/sending-delay";

export function SageBreakControl() {
  const [endsAt, setEndsAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [choosingDuration, setChoosingDuration] = useState(false);
  const [hours, setHours] = useState<(typeof COOL_OFF_HOUR_OPTIONS)[number]>(4);

  useEffect(() => {
    fetch("/api/messages/cool-off")
      .then((res) => res.json())
      .then((data) => setEndsAt((data as { active?: { ends_at?: string } }).active?.ends_at ?? null))
      .catch(() => undefined);
  }, []);

  return (
    <div className="flex flex-wrap items-center gap-2 text-[13px] text-[#5C6568]">
      {endsAt ? (
        <>
          <span>
            Break active until{" "}
            {new Date(endsAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
            . Incoming messages are still received. New co-parent chats stay quiet until you choose to view them. Approved messages waiting to send stay held until you confirm them.
          </span>
          <button
            type="button"
            disabled={busy}
            className="rounded-full border border-[#E8E4DC] bg-white px-3 py-1 text-[13px] font-medium text-[#2D3436] hover:bg-[#F7F5F1] disabled:opacity-50"
            onClick={async () => {
              setBusy(true);
              try {
                const res = await fetch("/api/messages/cool-off", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ end_early: true }),
                });
                if (res.ok) setEndsAt(null);
                else showErrorToast("Could not end the break.");
              } finally {
                setBusy(false);
              }
            }}
          >
            End break
          </button>
        </>
      ) : choosingDuration ? (
        <>
          <span>Duration</span>
          {COOL_OFF_HOUR_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              disabled={busy}
              className={`rounded-full border px-3 py-1 text-[13px] font-medium disabled:opacity-50 ${
                hours === option
                  ? "border-[#7C8B6E] bg-[#F2F5EF] text-[#5B7A52]"
                  : "border-[#E8E4DC] bg-white text-[#2D3436] hover:bg-[#F7F5F1]"
              }`}
              onClick={() => setHours(option)}
            >
              {option === 1 ? "1 hour" : `${option} hours`}
            </button>
          ))}
          <button
            type="button"
            disabled={busy}
            className="rounded-full border border-[#E8E4DC] bg-white px-3 py-1 text-[13px] font-medium text-[#2D3436] hover:bg-[#F7F5F1] disabled:opacity-50"
            onClick={async () => {
              setBusy(true);
              try {
                const res = await fetch("/api/messages/cool-off", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ hours }),
                });
                const data = await res.json().catch(() => ({}));
                if (res.ok && data.ends_at) {
                  setEndsAt(data.ends_at);
                  setChoosingDuration(false);
                } else showErrorToast((data as { error?: string }).error ?? "Could not start a break.");
              } finally {
                setBusy(false);
              }
            }}
          >
            Start break
          </button>
          <button
            type="button"
            disabled={busy}
            className="rounded-full border border-[#E8E4DC] bg-white px-3 py-1 text-[13px] font-medium text-[#2D3436] hover:bg-[#F7F5F1] disabled:opacity-50"
            onClick={() => setChoosingDuration(false)}
          >
            Cancel
          </button>
        </>
      ) : (
        <button
          type="button"
          disabled={busy}
          className="rounded-full border border-[#E8E4DC] bg-white px-3 py-1 text-[13px] font-medium text-[#2D3436] hover:bg-[#F7F5F1] disabled:opacity-50"
          onClick={() => setChoosingDuration(true)}
        >
          Take a break
        </button>
      )}
    </div>
  );
}
