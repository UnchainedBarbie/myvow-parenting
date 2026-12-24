"use client";

import { useCallback, useEffect, useState } from "react";

export function useBreakPresentation() {
  const [endsAt, setEndsAt] = useState<string | null>(null);
  const [includeHeld, setIncludeHeld] = useState(false);

  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/messages/cool-off");
      const data = (await res.json().catch(() => ({}))) as { active?: { ends_at?: string } | null };
      const nextEnds = data.active?.ends_at ?? null;
      setEndsAt(nextEnds);
      if (!nextEnds) setIncludeHeld(false);
    } catch {
      setEndsAt(null);
    }
  }, []);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("include_held") === "1") {
      setIncludeHeld(true);
    }
    void reload();
    const timer = window.setInterval(() => void reload(), 60_000);
    function onFocus() {
      void reload();
    }
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [reload]);

  return {
    active: Boolean(endsAt),
    endsAt,
    includeHeld,
    setIncludeHeld,
    reload,
  };
}

export function BreakPresentationBar({
  endsAt,
  includeHeld,
  onToggleHeld,
}: {
  endsAt: string | null;
  includeHeld: boolean;
  onToggleHeld: (next: boolean) => void;
}) {
  if (!endsAt) return null;
  const until = new Date(endsAt).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#5C6568]">
      <span>You&apos;re taking a break until {until}. New co-parent chats stay quiet.</span>
      <button
        type="button"
        className="rounded-full border border-[#E8E4DC] bg-white px-2.5 py-0.5 text-[12px] font-medium text-[#2D3436] hover:bg-[#F7F5F1]"
        onClick={() => onToggleHeld(!includeHeld)}
      >
        {includeHeld ? "Hide held communications" : "View held communications"}
      </button>
    </div>
  );
}
