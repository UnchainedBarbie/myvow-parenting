"use client";

import { useEffect, useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

export function DocumentForwardingAddress() {
  const [address, setAddress] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/ingest/address")
      .then((res) => res.json().catch(() => ({})))
      .then((data: { ingest_email?: string | null }) => {
        if (!cancelled) setAddress(data.ingest_email ?? null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="mb-4 rounded-card border border-border bg-muted/20 p-3 space-y-2">
      <p className="text-xs font-medium text-foreground-secondary">Document forwarding address</p>
      {loading ? (
        <p className="text-sm text-foreground-secondary">Loading…</p>
      ) : address ? (
        <>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm text-foreground break-all">{address}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 w-7 p-0 text-foreground-secondary hover:text-foreground"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(address);
                } catch {
                  // ignore
                }
              }}
              aria-label="Copy document forwarding address"
            >
              <Copy className="h-4 w-4" />
            </Button>
          </div>
          <p className="text-xs text-foreground-secondary">
            Forward receipts, school notices, and other documents to this address. They will appear here for review.
          </p>
        </>
      ) : (
        <p className="text-sm text-foreground-secondary">Not configured yet.</p>
      )}
    </div>
  );
}
