"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  BookOpen,
  Check,
  CircleHelp,
  Copy,
  Eye,
  KeyRound,
  Link2,
  MoreHorizontal,
  Plus,
  Trash2,
  Webhook,
} from "lucide-react";
import ApiKeyViewModal from "@/app/admin_recruiter/settings/ApiKeyViewModal";
import IntegrationsApiDocs from "@/app/admin_recruiter/settings/IntegrationsApiDocs";
import { IntegrationBrandIcon } from "@/app/admin_recruiter/settings/integration-icons";

type ApiKeyRow = {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

type IntegrationCategory =
  | "hr-payroll"
  | "communication"
  | "productivity"
  | "ai"
  | "automation";

type IntegrationTab = "all" | IntegrationCategory | "api-docs";

type IntegrationItem = {
  id: string;
  name: string;
  description: string;
  category: IntegrationCategory;
  accent: string;
  initialConnected?: boolean;
  connectedOn?: string;
};

const CATEGORY_LABELS: Record<IntegrationCategory, string> = {
  "hr-payroll": "HR & Payroll",
  communication: "Communication",
  productivity: "Productivity",
  ai: "AI",
  automation: "Automation",
};

const TABS: { id: IntegrationTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "hr-payroll", label: "HR & Payroll" },
  { id: "communication", label: "Communication" },
  { id: "productivity", label: "Productivity" },
  { id: "ai", label: "AI" },
  { id: "automation", label: "Automation" },
  { id: "api-docs", label: "Brass HR API Documentation" },
];

const INTEGRATIONS: IntegrationItem[] = [
  {
    id: "quickbooks",
    name: "Quickbooks",
    description: "Sync payroll, invoices, and accounting data with BrassHR.",
    category: "hr-payroll",
    accent: "#2CA01C",
    initialConnected: true,
    connectedOn: "Jan 12, 2026",
  },
  {
    id: "adp",
    name: "ADP",
    description: "Connect workforce and payroll records for hiring updates.",
    category: "hr-payroll",
    accent: "#D0271D",
  },
  {
    id: "gusto",
    name: "Gusto",
    description: "Automate onboarding and payroll for new hires.",
    category: "hr-payroll",
    accent: "#F45D48",
    initialConnected: true,
    connectedOn: "Feb 03, 2026",
  },
  {
    id: "xero",
    name: "Xero",
    description: "Keep finance and staffing costs aligned in one place.",
    category: "hr-payroll",
    accent: "#13B5EA",
  },
  {
    id: "slack",
    name: "Slack",
    description: "Get hiring alerts and candidate updates in your channels.",
    category: "communication",
    accent: "#4A154B",
    initialConnected: true,
    connectedOn: "Mar 18, 2026",
  },
  {
    id: "teams",
    name: "Microsoft Teams",
    description: "Notify recruiters and managers inside Teams.",
    category: "communication",
    accent: "#5059C9",
  },
  {
    id: "google-calendar",
    name: "Google Calendar",
    description: "Schedule interviews and sync availability automatically.",
    category: "productivity",
    accent: "#4285F4",
    initialConnected: true,
    connectedOn: "Jan 28, 2026",
  },
  {
    id: "google-drive",
    name: "Google Drive",
    description: "Store offer letters and onboarding files securely.",
    category: "productivity",
    accent: "#0F9D58",
  },
  {
    id: "calendly",
    name: "Calendly",
    description: "Let candidates book screening and interview slots.",
    category: "productivity",
    accent: "#006BFF",
  },
  {
    id: "notion",
    name: "Notion",
    description: "Push hiring notes and checklists into Notion workspaces.",
    category: "productivity",
    accent: "#111111",
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    description: "Draft job posts, outreach, and screening summaries.",
    category: "ai",
    accent: "#10A37F",
  },
  {
    id: "grok",
    name: "Grok",
    description: "Use AI assistance for recruiting research and insights.",
    category: "ai",
    accent: "#1A1A1A",
    initialConnected: true,
    connectedOn: "Apr 02, 2026",
  },
  {
    id: "webhook",
    name: "Webhook",
    description: "Send real-time BrassHR events to your own endpoints.",
    category: "automation",
    accent: "#012352",
  },
  {
    id: "zapier",
    name: "Zapier",
    description: "Automate workflows across thousands of apps.",
    category: "automation",
    accent: "#FF4A00",
  },
  {
    id: "make",
    name: "Make",
    description: "Build visual automations for hiring operations.",
    category: "automation",
    accent: "#6D0FF2",
  },
  {
    id: "custom-api",
    name: "Custom API",
    description: "Use BrassHR inbound API keys for custom integrations.",
    category: "automation",
    accent: "#0EA5A4",
  },
];

const inputClassName =
  "h-9 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm text-[#111827] outline-none focus-visible:ring-2 focus-visible:ring-[#012352]/30 disabled:bg-[#F8FAFC]";

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString();
}

/** Never render the broken phrase "Connected on today". */
export function formatIntegrationConnectedLabel(
  connectedOn?: string | null,
  now: Date = new Date()
): string {
  const raw = connectedOn?.trim();
  if (!raw || /^today$/i.test(raw)) return "Connected today";

  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    const sameDay =
      parsed.getFullYear() === now.getFullYear() &&
      parsed.getMonth() === now.getMonth() &&
      parsed.getDate() === now.getDate();
    if (sameDay) return "Connected today";
    return `Connected on ${parsed.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    })}`;
  }

  // Already a display string like "Jan 12, 2026"
  return `Connected on ${raw}`;
}

function IntegrationCard({
  item,
  connected,
  onConnect,
  onDisconnect,
}: {
  item: IntegrationItem;
  connected: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <article className="flex flex-col rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-sm shadow-slate-900/[0.02]">
      <div className="flex items-start gap-3">
        <IntegrationBrandIcon id={item.id} name={item.name} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold text-[#0F172A]">{item.name}</h3>
          <p className="mt-1 line-clamp-2 text-xs leading-5 text-[#64748B]">{item.description}</p>
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#F1F5F9] pt-3">
        {connected ? (
          <>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECFDF5] px-2.5 py-1 text-xs font-medium text-[#047857]">
              <Check className="h-3.5 w-3.5" aria-hidden />
              Connected
            </span>
            <div className="relative">
              <button
                type="button"
                aria-label={`${item.name} options`}
                onClick={() => setMenuOpen((open) => !open)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F8FAFC]"
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden />
              </button>
              {menuOpen ? (
                <div className="absolute right-0 top-9 z-20 min-w-[140px] rounded-lg border border-[#E5E7EB] bg-white py-1 shadow-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onDisconnect();
                    }}
                    className="block w-full px-3 py-2 text-left text-sm text-[#B91C1C] hover:bg-red-50"
                  >
                    Disconnect
                  </button>
                </div>
              ) : null}
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={onConnect}
            disabled={item.id !== "custom-api"}
            title={item.id !== "custom-api" ? "Provider connection setup is not available yet." : undefined}
            className="inline-flex h-9 w-full items-center justify-center rounded-lg border border-[#012352] px-3 text-sm font-medium text-[#012352] hover:bg-[#F8FAFC] min-[500px]:w-auto"
          >
            {item.id === "custom-api" ? "Manage API access" : "Not available yet"}
          </button>
        )}
      </div>
    </article>
  );
}

function ApiDocumentationTab() {
  const [keys, setKeys] = useState<ApiKeyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [revealedById, setRevealedById] = useState<Record<string, string>>({});
  const [viewingKey, setViewingKey] = useState<ApiKeyRow | null>(null);
  const [viewingCreated, setViewingCreated] = useState(false);

  const loadKeys = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/integrations/api-keys", { cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Could not load API keys");
      setKeys((payload.keys ?? []) as ApiKeyRow[]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load API keys");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadKeys();
  }, [loadKeys]);

  async function createKey() {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error("Enter a name for this API key");
      return;
    }
    setCreating(true);
    try {
      const created = await createKeyRequest(trimmed);
      setName("");
      toast.success("API key created");
      await loadKeys();
      openCreatedKey(created);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not create API key");
    } finally {
      setCreating(false);
    }
  }

  async function createKeyRequest(keyName: string): Promise<ApiKeyRow & { apiKey: string }> {
    const response = await fetch("/api/admin/integrations/api-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: keyName }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "Could not create API key");
    const created = payload.key ?? {};
    const apiKey = String(created.apiKey ?? "");
    if (!created.id || !apiKey) throw new Error("Could not create API key");
    return {
      id: String(created.id),
      name: String(created.name ?? keyName),
      keyPrefix: String(created.keyPrefix ?? ""),
      scopes: Array.isArray(created.scopes) ? created.scopes : ["inbound"],
      lastUsedAt: created.lastUsedAt ?? null,
      revokedAt: created.revokedAt ?? null,
      createdAt: String(created.createdAt ?? new Date().toISOString()),
      apiKey,
    };
  }

  function openCreatedKey(created: ApiKeyRow & { apiKey: string }) {
    const row: ApiKeyRow = {
      id: created.id,
      name: created.name,
      keyPrefix: created.keyPrefix,
      scopes: created.scopes,
      lastUsedAt: created.lastUsedAt,
      revokedAt: created.revokedAt,
      createdAt: created.createdAt,
    };
    setRevealedById((current) => ({ ...current, [row.id]: created.apiKey }));
    setViewingKey(row);
    setViewingCreated(true);
  }

  function openViewKey(key: ApiKeyRow) {
    setViewingKey(key);
    setViewingCreated(false);
  }

  async function replaceKey(key: ApiKeyRow) {
    if (
      !window.confirm(
        `Create a replacement for "${key.name}"? The current key will be revoked and integrations using it must be updated.`
      )
    ) {
      return;
    }
    setReplacingId(key.id);
    try {
      const created = await createKeyRequest(key.name);
      const revokeResponse = await fetch(`/api/admin/integrations/api-keys/${key.id}`, {
        method: "DELETE",
      });
      const revokePayload = await revokeResponse.json().catch(() => ({}));
      await loadKeys();
      openCreatedKey(created);
      if (!revokeResponse.ok) {
        toast.error(
          revokePayload.error ||
            "Replacement key created, but the previous key could not be revoked. Revoke it manually."
        );
        return;
      }
      toast.success("Replacement API key created");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not create replacement API key");
    } finally {
      setReplacingId(null);
    }
  }

  async function revokeKey(keyId: string) {
    if (!window.confirm("Revoke this API key? Existing integrations using it will stop working.")) {
      return;
    }
    setRevokingId(keyId);
    try {
      const response = await fetch(`/api/admin/integrations/api-keys/${keyId}`, {
        method: "DELETE",
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Could not revoke API key");
      toast.success("API key revoked");
      await loadKeys();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not revoke API key");
    } finally {
      setRevokingId(null);
    }
  }

  async function copyKey(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Copied to clipboard");
    } catch {
      toast.error("Could not copy");
    }
  }

  function copyListedKey(key: ApiKeyRow) {
    const secret = revealedById[key.id];
    if (secret) {
      void copyKey(secret);
      return;
    }
    openViewKey(key);
  }

  const activeKeys = keys.filter((key) => !key.revokedAt);
  const revokedKeys = keys.filter((key) => key.revokedAt);

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E5E7EB] bg-white p-5">
        <div className="mb-4 flex items-start gap-3">
          <div className="mt-0.5 rounded-lg bg-[#F3F4F6] p-2 text-[#012352]">
            <KeyRound className="h-4 w-4" aria-hidden />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[#111827]">Inbound API keys</h2>
            <p className="mt-1 text-xs leading-5 text-[#6B7280]">
              Keys authenticate{" "}
              <code className="rounded bg-[#F3F4F6] px-1 py-0.5 text-[11px]">POST /api/v1/jobs</code>,{" "}
              <code className="rounded bg-[#F3F4F6] px-1 py-0.5 text-[11px]">GET /api/v1/jobs/search</code>,{" "}
              <code className="rounded bg-[#F3F4F6] px-1 py-0.5 text-[11px]">POST /api/v1/applicants/resume</code>, and{" "}
              <code className="rounded bg-[#F3F4F6] px-1 py-0.5 text-[11px]">GET /api/v1/applicants/search</code>.
              Send the key as <code className="rounded bg-[#F3F4F6] px-1 py-0.5 text-[11px]">Authorization: Bearer</code>{" "}
              or <code className="rounded bg-[#F3F4F6] px-1 py-0.5 text-[11px]">X-API-Key</code>.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="block min-w-0 flex-1 text-xs text-[#374151]">
            Key name
            <input
              className={`${inputClassName} mt-1`}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. iLabor production"
              maxLength={120}
              disabled={creating}
            />
          </label>
          <button
            type="button"
            onClick={() => void createKey()}
            disabled={creating || !name.trim()}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-[#012352] px-4 text-sm font-medium text-white disabled:opacity-50"
          >
            <Plus className="h-4 w-4" aria-hidden />
            {creating ? "Creating…" : "Create API key"}
          </button>
        </div>
      </section>

      <section className="rounded-xl border border-[#E5E7EB] bg-white p-5">
        <h2 className="text-sm font-semibold text-[#111827]">Active keys</h2>
        {loading ? (
          <p className="mt-3 text-xs text-[#6B7280]">Loading…</p>
        ) : activeKeys.length === 0 ? (
          <p className="mt-3 text-xs text-[#6B7280]">No active API keys yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-[#E5E7EB]">
            {activeKeys.map((key) => (
              <li
                key={key.id}
                className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#111827]">{key.name}</p>
                  <p className="mt-1 text-[11px] text-[#6B7280]">
                    {key.keyPrefix}… · Created {formatDate(key.createdAt)} · Last used{" "}
                    {formatDate(key.lastUsedAt)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openViewKey(key)}
                    className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-[#E5E7EB] px-3 text-sm text-[#111827]"
                    aria-label={`View ${key.name}`}
                  >
                    <Eye className="h-4 w-4" aria-hidden />
                    View
                  </button>
                  <button
                    type="button"
                    onClick={() => copyListedKey(key)}
                    className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-[#E5E7EB] px-3 text-sm text-[#111827]"
                    aria-label={`Copy ${key.name}`}
                  >
                    <Copy className="h-4 w-4" aria-hidden />
                    Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => void revokeKey(key.id)}
                    disabled={revokingId === key.id}
                    className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-[#FECACA] px-3 text-sm text-[#B91C1C] disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                    {revokingId === key.id ? "Revoking…" : "Revoke"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {revokedKeys.length > 0 ? (
        <section className="rounded-xl border border-[#E5E7EB] bg-white p-5">
          <h2 className="text-sm font-semibold text-[#111827]">Revoked keys</h2>
          <ul className="mt-3 divide-y divide-[#E5E7EB]">
            {revokedKeys.map((key) => (
              <li
                key={key.id}
                className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-sm text-[#6B7280]">{key.name}</p>
                  <p className="mt-1 text-[11px] text-[#9CA3AF]">
                    {key.keyPrefix}… · Revoked {formatDate(key.revokedAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openViewKey(key)}
                  className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-[#E5E7EB] px-3 text-sm text-[#111827]"
                  aria-label={`View ${key.name}`}
                >
                  <Eye className="h-4 w-4" aria-hidden />
                  View
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <IntegrationsApiDocs />

      <ApiKeyViewModal
        open={Boolean(viewingKey)}
        onOpenChange={(open) => {
          if (!open) {
            setViewingKey(null);
            setViewingCreated(false);
          }
        }}
        apiKey={viewingKey}
        secret={viewingKey ? revealedById[viewingKey.id] ?? null : null}
        created={viewingCreated}
        replacing={Boolean(viewingKey && replacingId === viewingKey.id)}
        onCopy={(value) => void copyKey(value)}
        onReplace={
          viewingKey && !viewingKey.revokedAt
            ? () => void replaceKey(viewingKey)
            : undefined
        }
        formatDate={formatDate}
      />
    </div>
  );
}

export default function IntegrationsSettingsPanel() {
  const [activeTab, setActiveTab] = useState<IntegrationTab>("all");
  const [connectedIds, setConnectedIds] = useState<Set<string>>(
    () => new Set()
  );
  const [connectedOnById, setConnectedOnById] = useState<Record<string, string>>(
    () => ({})
  );
  const connectedItems = useMemo(
    () => INTEGRATIONS.filter((item) => connectedIds.has(item.id)),
    [connectedIds]
  );

  const visibleCategories = useMemo(() => {
    const categories = (
      Object.keys(CATEGORY_LABELS) as IntegrationCategory[]
    ).filter((category) => activeTab === "all" || activeTab === category);
    return categories.map((category) => ({
      category,
      label: CATEGORY_LABELS[category],
      items: INTEGRATIONS.filter((item) => item.category === category),
    }));
  }, [activeTab]);

  function connectIntegration(id: string) {
    const name = INTEGRATIONS.find((item) => item.id === id)?.name || "This provider";
    toast.error(`${name} connection setup is not available yet.`);
  }

  function disconnectIntegration(id: string) {
    setConnectedIds((current) => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
    setConnectedOnById((current) => {
      if (!(id in current)) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
    toast.success("Integration disconnected");
  }

  return (
    <div className="w-full min-w-0">
      <div className="mb-5">
        <h1 className="text-lg font-semibold leading-6 tracking-tight text-[#012352]">
          Integrations
        </h1>
        <p className="mt-1 text-sm text-[#64748B]">
          Connect BrassHR with favorite tools to streamline your workflow.
        </p>
      </div>

      <div
        className="mb-6 flex flex-wrap items-stretch gap-x-5 gap-y-2 border-b border-[#E5E7EB]"
        role="tablist"
        aria-label="Integration categories"
      >
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`relative max-w-full whitespace-normal break-words pb-3 text-left text-sm font-medium transition-colors ${
                active ? "text-[#012352]" : "text-[#64748B] hover:text-[#0F172A]"
              }`}
            >
              {tab.label}
              {active ? (
                <span className="absolute bottom-0 left-0 h-[2px] w-full rounded-full bg-[#012352]" />
              ) : null}
            </button>
          );
        })}
      </div>

      {activeTab === "api-docs" ? (
        <ApiDocumentationTab />
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-8">
            {visibleCategories.map(({ category, label, items }) => (
              <section key={category}>
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold text-[#0F172A]">{label}</h2>
                  {activeTab === "all" ? (
                    <button
                      type="button"
                      onClick={() => setActiveTab(category)}
                      className="text-xs font-medium text-[#012352] hover:underline"
                    >
                      View All
                    </button>
                  ) : null}
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  {items.map((item) => (
                    <IntegrationCard
                      key={item.id}
                      item={item}
                      connected={connectedIds.has(item.id)}
                      onConnect={() => {
                        if (item.id === "custom-api") {
                          setActiveTab("api-docs");
                          return;
                        }
                        connectIntegration(item.id);
                      }}
                      onDisconnect={() => disconnectIntegration(item.id)}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>

          <aside className="space-y-4 xl:sticky xl:top-4 xl:self-start">
            <section className="rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-sm shadow-slate-900/[0.02]">
              <div className="mb-3 flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#0F172A]">Connected Integrations</h2>
                  <p className="mt-0.5 text-xs text-[#64748B]">
                    {connectedItems.length} of {INTEGRATIONS.length} connected
                  </p>
                </div>
                <Link2 className="h-4 w-4 text-[#94A3B8]" aria-hidden />
              </div>
              {connectedItems.length === 0 ? (
                <p className="text-xs text-[#94A3B8]">No integrations connected yet.</p>
              ) : (
                <ul className="divide-y divide-[#F1F5F9]">
                  {connectedItems.map((item) => (
                    <li key={item.id} className="flex items-center gap-3 py-3">
                      <IntegrationBrandIcon id={item.id} name={item.name} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-[#0F172A]">{item.name}</p>
                        <p className="text-[11px] text-[#64748B]">
                          {formatIntegrationConnectedLabel(
                            connectedOnById[item.id] ?? item.connectedOn
                          )}
                        </p>
                      </div>
                      <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#047857]">
                        Active
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-sm shadow-slate-900/[0.02]">
              <div className="flex items-start gap-2">
                <span className="mt-0.5 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#EEF2FF] text-[#012352]">
                  <Webhook className="h-4 w-4" aria-hidden />
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-[#0F172A]">Webhook</h2>
                  <p className="mt-1 text-xs leading-5 text-[#64748B]">
                    Webhook delivery is not available yet. You will be able to configure endpoints and
                    event subscriptions here once it launches.
                  </p>
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-[#E5E7EB] bg-[#F8FAFC] p-4">
              <div className="flex items-start gap-3">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#012352] shadow-sm">
                  <CircleHelp className="h-4 w-4" aria-hidden />
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-[#0F172A]">Need help?</h2>
                  <p className="mt-1 text-xs leading-5 text-[#64748B]">
                    Learn more about Integrations and how to set them up.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("api-docs")}
                    className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-[#012352] hover:underline"
                  >
                    <BookOpen className="h-3.5 w-3.5" aria-hidden />
                    Open API Documentation
                  </button>
                </div>
              </div>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
