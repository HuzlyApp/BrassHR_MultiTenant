"use client";

import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Copy, Eye, EyeOff, KeyRound, X } from "lucide-react";

export type ApiKeyViewDetails = {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  apiKey: ApiKeyViewDetails | null;
  secret: string | null;
  created?: boolean;
  replacing?: boolean;
  onCopy: (value: string) => void;
  onReplace?: () => void;
  formatDate: (value: string | null) => string;
};

function maskSecret(value: string): string {
  if (value.length <= 8) return "•".repeat(value.length);
  return `${value.slice(0, 12)}${"•".repeat(Math.max(8, value.length - 12))}`;
}

export default function ApiKeyViewModal({
  open,
  onOpenChange,
  apiKey,
  secret,
  created = false,
  replacing = false,
  onCopy,
  onReplace,
  formatDate,
}: Props) {
  const [revealed, setRevealed] = useState(true);
  const canShowSecret = Boolean(secret);
  const displayValue = secret
    ? revealed
      ? secret
      : maskSecret(secret)
    : apiKey
      ? `${apiKey.keyPrefix}…`
      : "";

  useEffect(() => {
    if (open) setRevealed(true);
  }, [open, apiKey?.id, secret]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[200] bg-black/40" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-[201] flex max-h-[min(92dvh,100dvh)] w-full flex-col overflow-hidden rounded-t-2xl border border-[#E5E7EB] bg-white shadow-xl outline-none min-[700px]:inset-x-auto min-[700px]:bottom-auto min-[700px]:left-1/2 min-[700px]:top-1/2 min-[700px]:w-[min(560px,calc(100vw-48px))] min-[700px]:-translate-x-1/2 min-[700px]:-translate-y-1/2 min-[700px]:rounded-2xl">
          <div className="relative flex items-start gap-3 px-5 pb-3 pt-5 pr-14">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#012352]">
              <KeyRound className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-sm font-semibold text-[#111827]">
                {created ? "API key created" : "View API key"}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs leading-5 text-[#64748B]">
                {created
                  ? "Copy this key now and store it securely. You can view and copy it again from this list until you leave the page."
                  : canShowSecret
                    ? "This full API key is still available in this browser session."
                    : "Review this key’s details. The original secret cannot be shown again."}
              </Dialog.Description>
            </div>
            <Dialog.Close
              type="button"
              className="absolute right-3 top-3 inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#1D2739] text-white transition hover:opacity-90"
              aria-label="Close"
            >
              <X className="h-4 w-4" strokeWidth={2.5} />
            </Dialog.Close>
          </div>

          {apiKey ? (
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-4">
              <dl className="grid gap-3 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-4 text-xs sm:grid-cols-2">
                <div>
                  <dt className="text-[#6B7280]">Name</dt>
                  <dd className="mt-1 text-sm font-medium text-[#111827]">{apiKey.name}</dd>
                </div>
                <div>
                  <dt className="text-[#6B7280]">Status</dt>
                  <dd className="mt-1 text-sm font-medium text-[#111827]">
                    {apiKey.revokedAt ? "Revoked" : "Active"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#6B7280]">Created</dt>
                  <dd className="mt-1 text-[#111827]">{formatDate(apiKey.createdAt)}</dd>
                </div>
                <div>
                  <dt className="text-[#6B7280]">Last used</dt>
                  <dd className="mt-1 text-[#111827]">{formatDate(apiKey.lastUsedAt)}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-[#6B7280]">Scopes</dt>
                  <dd className="mt-1 text-[#111827]">
                    {apiKey.scopes.length > 0 ? apiKey.scopes.join(", ") : "inbound"}
                  </dd>
                </div>
              </dl>

              <div>
                <p className="text-xs font-medium text-[#374151]">
                  {canShowSecret ? "Full API key" : "API key"}
                </p>
                <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                  <code className="block min-w-0 flex-1 break-all rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 font-mono text-xs text-[#111827]">
                    {displayValue}
                  </code>
                  <div className="flex shrink-0 gap-2">
                    {canShowSecret ? (
                      <button
                        type="button"
                        onClick={() => setRevealed((value) => !value)}
                        className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm text-[#111827]"
                        aria-label={revealed ? "Hide API key" : "Show full API key"}
                      >
                        {revealed ? (
                          <EyeOff className="h-4 w-4" aria-hidden />
                        ) : (
                          <Eye className="h-4 w-4" aria-hidden />
                        )}
                        {revealed ? "Hide" : "Show"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        if (secret) onCopy(secret);
                      }}
                      disabled={!secret}
                      className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm text-[#111827] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Copy className="h-4 w-4" aria-hidden />
                      Copy
                    </button>
                  </div>
                </div>
              </div>

              {!canShowSecret && !apiKey.revokedAt ? (
                <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3">
                  <p className="text-xs font-medium text-[#92400E]">
                    The full API key was shown only when this key was created. BrassHR stores a
                    secure hash, so the original secret cannot be displayed or copied later.
                  </p>
                  <p className="mt-1 text-xs leading-5 text-[#92400E]">
                    Create a replacement key to get a new secret you can view and copy. The current
                    key will be revoked after the replacement is created.
                  </p>
                </div>
              ) : null}

              {created ? (
                <p className="text-xs leading-5 text-[#92400E]">
                  Copy this key now. After you leave this page, BrassHR cannot show the original
                  secret again.
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-col-reverse gap-2 border-t border-[#F1F5F9] px-5 py-4 min-[700px]:flex-row min-[700px]:justify-end">
            {!canShowSecret && !apiKey?.revokedAt && onReplace ? (
              <button
                type="button"
                onClick={onReplace}
                disabled={replacing}
                className="inline-flex h-9 items-center justify-center rounded-lg bg-[#012352] px-4 text-sm font-medium text-white disabled:opacity-50"
              >
                {replacing ? "Creating replacement…" : "Create replacement key"}
              </button>
            ) : null}
            <Dialog.Close
              type="button"
              className="inline-flex h-9 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white px-4 text-sm font-medium text-[#111827]"
            >
              Close
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
