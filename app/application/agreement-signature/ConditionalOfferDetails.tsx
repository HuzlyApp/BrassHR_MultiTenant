"use client";

import { useEffect, useState } from "react";
import type { ConditionalOfferSnapshot } from "@/lib/onboarding/conditional-offer";

const OFFER_ROWS: Array<{ key: keyof ConditionalOfferSnapshot; label: string }> = [
  { key: "position", label: "Position" },
  { key: "client", label: "Client" },
  { key: "location", label: "Location" },
  { key: "employmentType", label: "Employment type" },
  { key: "schedule", label: "Schedule" },
  { key: "compensation", label: "Compensation" },
];

export default function ConditionalOfferDetails({
  applicantId,
  applicationId,
  tenantSlug,
  onSentChange,
}: {
  applicantId: string | null;
  applicationId: string | null;
  tenantSlug: string | null;
  onSentChange: (sent: boolean) => void;
}) {
  const [offer, setOffer] = useState<ConditionalOfferSnapshot | null>(null);
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!applicantId) {
      setLoading(false);
      onSentChange(false);
      return;
    }
    const controller = new AbortController();
    const params = new URLSearchParams({ applicantId });
    if (tenantSlug) params.set("tenant", tenantSlug);
    if (applicationId) params.set("applicationId", applicationId);
    setLoading(true);
    fetch(`/api/onboarding/conditional-offer?${params}`, { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as {
          sent?: boolean;
          offer?: ConditionalOfferSnapshot | null;
          error?: string;
        };
        if (!res.ok) throw new Error(json.error || "Could not load your conditional offer");
        const nextSent = json.sent === true;
        setSent(nextSent);
        setOffer(nextSent ? json.offer ?? null : null);
        onSentChange(nextSent);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "Could not load your conditional offer");
        onSentChange(false);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [applicantId, applicationId, tenantSlug, onSentChange]);

  if (loading) return <p className="text-sm text-slate-500">Loading your conditional offer…</p>;
  if (error) return <p className="text-sm text-red-700">{error}</p>;
  if (!sent) {
    return (
      <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        Your recruiter will send the conditional offer. You can review the details and sign after it is sent.
      </p>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
      <p className="font-medium text-slate-900">Conditional offer</p>
      <p className="mt-1 text-slate-600">Review these details, then sign below.</p>
      {offer ? (
        <dl className="mt-3 space-y-3">
          {OFFER_ROWS.map((row) => {
            const value = offer[row.key];
            if (!value) return null;
            return (
              <div key={row.key} className="flex justify-between gap-3">
                <dt className="text-slate-500">{row.label}</dt>
                <dd className="text-right font-medium text-slate-800">{value}</dd>
              </div>
            );
          })}
        </dl>
      ) : (
        <p className="mt-3 text-slate-600">Your recruiter sent this conditional offer. Sign below to continue.</p>
      )}
    </div>
  );
}
