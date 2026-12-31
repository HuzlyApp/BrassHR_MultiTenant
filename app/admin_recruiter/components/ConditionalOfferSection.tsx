"use client";

import type { ConditionalOfferInspection } from "@/lib/onboarding/conditional-offer";

const OFFER_FIELDS: Array<{ key: keyof NonNullable<ConditionalOfferInspection["details"]>; label: string }> = [
  { key: "position", label: "Position" },
  { key: "jobNumber", label: "Requisition" },
  { key: "client", label: "Client" },
  { key: "location", label: "Location" },
  { key: "employmentType", label: "Employment type" },
  { key: "schedule", label: "Schedule" },
];

function formatDateTime(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function ConditionalOfferSection({
  offer,
  agreedPayRate,
  onAgreedPayRateChange,
  disabled,
}: {
  offer: ConditionalOfferInspection;
  agreedPayRate: string;
  onAgreedPayRateChange: (value: string) => void;
  disabled?: boolean;
}) {
  const sentAt = formatDateTime(offer.sentAt);
  const previousTitle = offer.previousStep.title ?? "the previous step";
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h3 className="text-sm font-semibold text-slate-900">Conditional offer</h3>
      <p className="mt-0.5 text-xs text-slate-500">
        What the candidate sees before signing. Start date is left off this conditional offer.
      </p>

      {offer.sentAt ? (
        <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          Conditional offer sent{sentAt ? ` on ${sentAt} ET` : ""}.
        </p>
      ) : offer.previousStep.ready ? (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Send this conditional offer to the candidate. They can review the details and sign after you send it.
        </p>
      ) : (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Send the conditional offer after {previousTitle} is optional or completed.
        </p>
      )}

      {offer.details ? (
        <>
          {offer.sentAt && offer.details.compensation ? (
            <div className="mt-3 flex justify-between gap-3 text-sm">
              <span className="text-slate-500">Pay rate</span>
              <span className="text-right font-medium text-slate-800">{offer.details.compensation}</span>
            </div>
          ) : null}
          <dl className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {OFFER_FIELDS.map((field) => {
              const value = offer.details?.[field.key];
              return (
                <div key={field.key} className="min-w-0">
                  <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{field.label}</dt>
                  <dd className="mt-0.5 break-words text-sm text-slate-800">{value || "—"}</dd>
                </div>
              );
            })}
          </dl>
        </>
      ) : (
        <p className="mt-3 text-sm text-slate-600">This application isn&apos;t linked to a job requisition.</p>
      )}

      <label className="mt-4 block text-sm font-medium text-slate-700">
        Agreed pay rate ($/hr) <span className="font-normal text-slate-500">(optional)</span>
        <input
          type="text"
          inputMode="decimal"
          value={agreedPayRate}
          onChange={(event) => onAgreedPayRateChange(event.target.value)}
          disabled={disabled}
          placeholder="e.g. 20.00"
          className="mt-1 w-full max-w-xs rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-[color:var(--brand-primary)] focus:outline-none focus:ring-1 focus:ring-[color:var(--brand-primary)]"
        />
      </label>
      <p className="mt-1 text-xs text-slate-500">
        Leave this blank to send the offer without a pay rate. The candidate sees the rate only when you enter one.
      </p>
    </section>
  );
}
