"use client";

import { useEffect, useMemo, useState } from "react";
import {
  readConditionalOfferSentAt,
  readConditionalOfferSnapshot,
  type ConditionalOfferSnapshot,
} from "@/lib/onboarding/conditional-offer";
import type { StepProgressRow } from "@/lib/onboarding/types";

const OFFER_ROWS: Array<{ key: keyof ConditionalOfferSnapshot; label: string }> = [
  { key: "compensation", label: "Pay rate" },
  { key: "position", label: "Position" },
  { key: "client", label: "Client" },
  { key: "location", label: "Location" },
  { key: "employmentType", label: "Employment type" },
  { key: "schedule", label: "Schedule" },
];

function offerFromProgress(rows: StepProgressRow[] | undefined, stepId: string | null): {
  sent: boolean;
  offer: ConditionalOfferSnapshot | null;
} {
  const row =
    (stepId ? rows?.find((item) => item.onboarding_step_id === stepId) : null) ??
    rows?.find((item) => readConditionalOfferSentAt(item.data)) ??
    null;
  const sent = Boolean(readConditionalOfferSentAt(row?.data));
  return { sent, offer: sent ? readConditionalOfferSnapshot(row?.data) : null };
}

export default function ConditionalOfferDetails({
  applicantId,
  applicationId,
  tenantSlug,
  stepId,
  progressRows,
  onSentChange,
}: {
  applicantId: string | null;
  applicationId: string | null;
  tenantSlug: string | null;
  stepId: string | null;
  progressRows?: StepProgressRow[];
  onSentChange: (sent: boolean) => void;
}) {
  const progressOffer = useMemo(() => offerFromProgress(progressRows, stepId), [progressRows, stepId]);
  const [offer, setOffer] = useState<ConditionalOfferSnapshot | null>(progressOffer.offer);
  const [sent, setSent] = useState(progressOffer.sent);
  const [loading, setLoading] = useState(!progressOffer.sent);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!progressOffer.sent) return;
    setSent(true);
    setOffer(progressOffer.offer);
    setLoading(false);
    onSentChange(true);
  }, [progressOffer, onSentChange]);

  useEffect(() => {
    if (!applicantId) {
      setLoading(false);
      if (!progressOffer.sent) onSentChange(false);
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
        const nextSent = json.sent === true || progressOffer.sent;
        setSent(nextSent);
        setOffer(nextSent ? json.offer ?? progressOffer.offer : null);
        onSentChange(nextSent);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        if (progressOffer.sent) {
          setSent(true);
          setOffer(progressOffer.offer);
          onSentChange(true);
          return;
        }
        setError(cause instanceof Error ? cause.message : "Could not load your conditional offer");
        onSentChange(false);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [applicantId, applicationId, tenantSlug, onSentChange, progressOffer.sent, progressOffer.offer]);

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
      <p className="mt-1 text-slate-600">Review the pay rate and offer details, then sign below.</p>
      {offer?.compensation ? (
        <p className="mt-3 text-lg font-semibold text-slate-900">Pay rate: {offer.compensation}</p>
      ) : null}
      {offer ? (
        <dl className="mt-3 space-y-3">
          {OFFER_ROWS.filter((row) => row.key !== "compensation").map((row) => {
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
