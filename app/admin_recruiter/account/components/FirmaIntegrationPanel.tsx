"use client";

import { useEffect, useState } from "react";
import { useAccountData } from "@/app/admin_recruiter/hooks/useAccountData";
import {
  AccountErrorBanner,
  AccountLoadingSkeleton,
  AccountSuccessBanner,
} from "./AccountFormStatus";
import {
  E_SIGNATURE_SETTINGS_LABEL,
  E_SIGNATURE_USER_ERRORS,
  E_SIGNATURE_WORKSPACE_LABEL,
  sanitizeESignatureUserMessage,
} from "@/lib/e-signature/user-facing";

type FirmaSettingsResponse = {
  firma_workspace_id: string | null;
  effective_workspace_id: string | null;
  env_fallback_workspace_id: string | null;
  source: "tenant" | "env" | null;
  firma_workspace_provisioning_status?: string | null;
  firma_workspace_provisioning_error?: string | null;
};

export default function FirmaIntegrationPanel() {
  const { organization, loading, error } = useAccountData();
  const [firmaWorkspaceId, setFirmaWorkspaceId] = useState("");
  const [effectiveWorkspaceId, setEffectiveWorkspaceId] = useState<string | null>(null);
  const [source, setSource] = useState<"tenant" | "env" | null>(null);
  const [provisioningStatus, setProvisioningStatus] = useState<string | null>(null);
  const [provisioningError, setProvisioningError] = useState<string | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [provisioning, setProvisioning] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadSettings() {
      if (!organization?.id) {
        setSettingsLoading(false);
        return;
      }

      setSettingsLoading(true);
      try {
        const res = await fetch("/api/admin/tenant-firma-settings", { cache: "no-store" });
        const payload = (await res.json().catch(() => ({}))) as FirmaSettingsResponse & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(
            sanitizeESignatureUserMessage(
              payload.error,
              `Failed to load ${E_SIGNATURE_SETTINGS_LABEL}`
            )
          );
        }
        if (cancelled) return;
        setFirmaWorkspaceId(payload.firma_workspace_id ?? "");
        setEffectiveWorkspaceId(payload.effective_workspace_id);
        setSource(payload.source);
        setProvisioningStatus(payload.firma_workspace_provisioning_status ?? null);
        // The stored error is the provider's raw diagnostic (workspace ids, endpoints). It is for
        // logs only; admins get a plain message.
        setProvisioningError(
          !payload.effective_workspace_id && payload.firma_workspace_provisioning_error ? E_SIGNATURE_USER_ERRORS.workspaceUnavailable : null
        );
      } catch (err) {
        if (!cancelled) {
          setSaveError(
            sanitizeESignatureUserMessage(
              err instanceof Error ? err.message : null,
              `Failed to load ${E_SIGNATURE_SETTINGS_LABEL}`
            )
          );
        }
      } finally {
        if (!cancelled) setSettingsLoading(false);
      }
    }

    void loadSettings();
    return () => {
      cancelled = true;
    };
  }, [organization?.id]);

  const handleProvisionWorkspace = async () => {
    if (!organization?.id) return;

    setProvisioning(true);
    setSaveError(null);
    setSaveSuccess(null);

    try {
      const res = await fetch("/api/admin/tenant-firma-settings/provision-workspace", {
        method: "POST",
      });
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        firmaProvisioning?: {
          status: string;
          workspaceId?: string | null;
          message?: string | null;
        };
      };
      if (!res.ok) {
        throw new Error(
          sanitizeESignatureUserMessage(payload.error, E_SIGNATURE_USER_ERRORS.workspaceUnavailable)
        );
      }

      const result = payload.firmaProvisioning;
      if (result?.status === "created" && result.workspaceId) {
        setFirmaWorkspaceId(result.workspaceId);
        setEffectiveWorkspaceId(result.workspaceId);
        setSource("tenant");
        setProvisioningStatus("created");
        setProvisioningError(null);
        setSaveSuccess(`${E_SIGNATURE_WORKSPACE_LABEL} created successfully.`);
      } else if (result?.status === "already_configured" && result.workspaceId) {
        setFirmaWorkspaceId(result.workspaceId);
        setEffectiveWorkspaceId(result.workspaceId);
        setSource("tenant");
        setSaveSuccess(`${E_SIGNATURE_WORKSPACE_LABEL} is already configured.`);
      } else {
        const message = sanitizeESignatureUserMessage(
          result?.message,
          E_SIGNATURE_USER_ERRORS.workspaceUnavailable
        );
        setProvisioningStatus("failed");
        setProvisioningError(message);
        setSaveError(message);
      }
    } catch (err) {
      setSaveError(
        sanitizeESignatureUserMessage(
          err instanceof Error ? err.message : null,
          E_SIGNATURE_USER_ERRORS.workspaceUnavailable
        )
      );
    } finally {
      setProvisioning(false);
    }
  };

  const showProvisionButton =
    !effectiveWorkspaceId && !firmaWorkspaceId.trim() &&
    (provisioningStatus === "failed" || provisioningStatus === "not_configured" || !effectiveWorkspaceId);

  if (loading || settingsLoading) {
    return <AccountLoadingSkeleton rows={3} />;
  }

  if (error) {
    return <AccountErrorBanner message={error} />;
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4">
        <h2 className="text-lg font-semibold text-slate-900">{E_SIGNATURE_SETTINGS_LABEL}</h2>
        <p className="mt-1 text-sm text-slate-600">
          Signature templates and applicant signing requests are created in your organization&apos;s
          e-signature workspace.
        </p>
      </div>

      {saveError ? <AccountErrorBanner message={saveError} /> : null}
      {saveSuccess ? <AccountSuccessBanner message={saveSuccess} /> : null}

      {!effectiveWorkspaceId ? (
        <div
          className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
          role="status"
        >
          {E_SIGNATURE_USER_ERRORS.workspaceNotConfigured} Template publishing and applicant signing
          will fail until a workspace is available.
        </div>
      ) : null}

      <div className="space-y-4">
        <div className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-700">
          <p>
            <span className="font-medium">Status:</span>{" "}
            {/* Connection status only: workspace ids are provider internals (BUG-548). */}
            {source === "tenant" && effectiveWorkspaceId
              ? "Connected"
              : source === "env" && effectiveWorkspaceId
                ? "Connected (shared platform workspace)"
                : "Not connected"}
          </p>
        </div>

        {provisioningError ? (
          <p className="text-sm text-amber-800">{provisioningError}</p>
        ) : null}

        {showProvisionButton ? (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleProvisionWorkspace()}
              disabled={provisioning}
              className="inline-flex h-10 items-center justify-center rounded-[6px] border bg-white px-4 text-sm font-medium transition hover:bg-[color:color-mix(in_srgb,var(--brand-secondary)_8%,white)] disabled:opacity-60"
              style={{ color: "var(--brand-secondary)", borderColor: "var(--brand-secondary)" }}
            >
              {provisioning
                ? `Creating ${E_SIGNATURE_WORKSPACE_LABEL}…`
                : `Create ${E_SIGNATURE_WORKSPACE_LABEL}`}
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
