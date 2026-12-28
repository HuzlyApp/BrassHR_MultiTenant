"use client";

import { withScreenCache, useScreenFetch } from "@/lib/caching/screen-cache";

import { ApiQueryError, useApplicationQuery, useInvalidateApplicationResource } from "@/lib/caching/application-query";

import Link from "next/link";
import { ResourceNotFound } from "@/app/admin_recruiter/components/ResourceNotFound";
import toast from "react-hot-toast";
import { ArrowLeft, Building2, MapPin, Phone, Pencil, Archive, RotateCcw, UserRound } from "lucide-react";
import { validateClientCompanyName } from "@/lib/clients/validation";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useModulePermission } from "@/lib/admin/hooks/use-staff-module-access";
import { parseContactPersonFromAbout } from "@/lib/facilities/address";
import { detailLoadError, notFoundMessage } from "@/lib/ui/not-found-message";
import ClientMessages from "../ClientMessages";
import ClientPortalPermissionsCard from "../ClientPortalPermissionsCard";
import LinkExistingFacility from "@/app/admin_recruiter/facilities/LinkExistingFacility";

type Client = {
  id: string;
  company_name: string;
  address: string | null;
  city: string | null;
  state: string | null;
  zip_code: string | null;
  archived_at: string | null;
  updated_at: string;
};
type Facility = {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  about: string | null;
  archived_at: string | null;
};

const PRIMARY_BUTTON =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-semibold text-white shadow-sm transition hover:brightness-95 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60";
const SECONDARY_BUTTON =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] transition hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-60";
const SECTION_CARD = "rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm sm:p-6";
const INPUT_CLASS =
  "mt-1.5 block h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#0F172A] outline-none transition focus:border-[color:var(--brand-primary)]";

function formatClientAddress(client: Client) {
  return [client.address, client.city, client.state, client.zip_code].filter(Boolean).join(", ");
}

  function ClientDetailPage() {
  const screenFetch = useScreenFetch();
  const { clientId } = useParams<{ clientId: string }>();
  const { canEdit } = useModulePermission("organization");

  const detail = useApplicationQuery<{ client: Client; facilities?: Facility[] }>("clients", `/api/admin/clients/${encodeURIComponent(clientId)}`);
  const client = detail.data?.client ?? null;
  const facilities = useMemo(() => detail.data?.facilities ?? [], [detail.data?.facilities]);
  const loading = detail.isLoading;
  const [mutationError, setError] = useState<string | null>(null);
  const error = mutationError ?? (detail.error ? detailLoadError("Client", detail.error instanceof ApiQueryError ? detail.error.status : 500, detail.error.message) : null);
  const load = useInvalidateApplicationResource("clients");
  const [name, setName] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const addressLine = useMemo(() => (client ? formatClientAddress(client) : ""), [client]);
  const activeFacilities = useMemo(
    () => facilities.filter((facility) => !facility.archived_at).length,
    [facilities],
  );

  async function update(action: "edit" | "archive" | "restore") {
    if (!client || busy || !canEdit) return;
    if (action === "edit") {
      const nameError = validateClientCompanyName(name);
      if (nameError) {
        setError(nameError);
        return;
      }
    }
    if (
      action !== "edit" &&
      !window.confirm(
        `${action === "archive" ? "Archive" : "Restore"} ${client.company_name}? Facilities and history will be preserved.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await screenFetch(`/api/admin/clients/${encodeURIComponent(clientId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, companyName: action === "edit" ? name : client.company_name, expectedUpdatedAt: client.updated_at }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not update client.");
      setEditing(false);

      await load();
      toast.success(
        action === "edit" ? "Client updated." : action === "archive" ? "Client archived." : "Client restored.",
      );
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not update client.");
    } finally {
      setBusy(false);
    }
  }

  if (!loading && !client && error === notFoundMessage("Client")) {
    return <ResourceNotFound resource="Client" href="/admin_recruiter/clients" listLabel="Clients" />;
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] px-4 py-6 md:px-8">
      <Link
        href="/admin_recruiter/clients"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[#64748B] transition hover:text-[#0F172A]"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to clients
      </Link>

      {error ? (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]"
        >
          {error}
          <button type="button" className="ml-3 font-semibold underline underline-offset-2" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : null}

      {loading ? (
        <div role="status" className="mt-8 space-y-4" aria-label="Loading client">
          <div className="h-10 w-64 animate-pulse rounded-lg bg-[#E2E8F0]" />
          <div className="h-40 animate-pulse rounded-xl bg-[#E2E8F0]" />
          <div className="h-56 animate-pulse rounded-xl bg-[#E2E8F0]" />
          <p className="sr-only">Loading client…</p>
        </div>
      ) : client ? (
        <div className="mt-5 space-y-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">{client.company_name}</h1>
                {client.archived_at ? (
                  <span className="inline-flex items-center rounded-md border border-[#E2E8F0] bg-[#F1F5F9] px-2.5 py-1 text-xs font-semibold text-[#475569]">
                    Archived
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 py-1 text-xs font-semibold text-[#059669]">
                    Active
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-[#64748B]">
                {activeFacilities} active facilit{activeFacilities === 1 ? "y" : "ies"}
                {facilities.length !== activeFacilities
                  ? ` · ${facilities.length} total`
                  : ""}
              </p>
            </div>

            {canEdit ? (
              <div className="flex flex-wrap gap-2">
                {!client.archived_at ? (
                  <button
                    type="button"
                    disabled={busy}
                    className={SECONDARY_BUTTON}
                    onClick={() => {
                      setName(client.company_name);
                      setEditing(true);
                      setError(null);
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                    Edit client
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={busy}
                  className={client.archived_at ? PRIMARY_BUTTON : SECONDARY_BUTTON}
                  style={client.archived_at ? { backgroundColor: "var(--brand-primary, #BC8B41)" } : undefined}
                  onClick={() => void update(client.archived_at ? "restore" : "archive")}
                >
                  {client.archived_at ? <RotateCcw className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                  {client.archived_at ? "Restore client" : "Archive client"}
                </button>
              </div>
            ) : null}
          </div>

          {editing ? (
            <form
              className={SECTION_CARD}
              onSubmit={(event) => {
                event.preventDefault();
                void update("edit");
              }}
            >
              <h2 className="text-base font-semibold text-[#0F172A]">Edit company name</h2>
              <p className="mt-1 text-sm text-[#64748B]">This name appears across jobs, facilities, and staffing views.</p>
              <label className="mt-4 block text-sm font-medium text-[#334155]">
                Company name
                <input
                  className={INPUT_CLASS}
                  required
                  minLength={2}
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    setError(null);
                  }}
                />
              </label>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={busy}
                  className={PRIMARY_BUTTON}
                  style={{ backgroundColor: "var(--brand-primary, #BC8B41)" }}
                >
                  {busy ? "Saving…" : "Save client"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className={SECONDARY_BUTTON}
                  onClick={() => {
                    setName(client.company_name);
                    setEditing(false);
                    setError(null);
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : null}

          <section className={SECTION_CARD}>
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#2563EB]">
                <MapPin className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-[#0F172A]">Client address</h2>
                <p className="mt-1 text-sm leading-6 text-[#334155]">
                  {addressLine || "No address on file"}
                </p>
              </div>
            </div>
          </section>

          <section className={SECTION_CARD}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F3E8FF] text-[#9333EA]">
                  <Building2 className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-[#0F172A]">Facilities and contacts</h2>
                  <p className="mt-1 text-sm text-[#64748B]">Locations and people linked to this client.</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {canEdit && !client.archived_at ? (
                  <LinkExistingFacility initialClientId={clientId} onLinked={async () => { await load(); }} />
                ) : null}
                <Link
                  href={`/admin_recruiter/facilities?client=${encodeURIComponent(clientId)}`}
                  className={`${SECONDARY_BUTTON} no-underline`}
                >
                  Manage facilities
                </Link>
              </div>
            </div>

            {facilities.length ? (
              <ul className="mt-5 grid grid-cols-1 gap-3 lg:grid-cols-2">
                {facilities.map((facility) => {
                  const contact = parseContactPersonFromAbout(facility.about);
                  return (
                    <li
                      key={facility.id}
                      className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="text-sm font-semibold text-[#0F172A]">{facility.name}</p>
                        {facility.archived_at ? (
                          <span className="inline-flex items-center rounded-md border border-[#E2E8F0] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#64748B]">
                            Archived
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-2 text-sm text-[#475569]">{facility.address || "No address on file"}</p>
                      {contact ? (
                        <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-[#334155]">
                          <UserRound className="h-3.5 w-3.5 text-[#94A3B8]" />
                          {contact}
                        </p>
                      ) : null}
                      {facility.phone ? (
                        <a
                          className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-[color:var(--brand-primary,#BC8B41)] hover:underline"
                          href={`tel:${facility.phone}`}
                        >
                          <Phone className="h-3.5 w-3.5" />
                          {facility.phone}
                        </a>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-5 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-8 text-center text-sm text-[#64748B]">
                No facilities linked to this client.
              </p>
            )}
          </section>

          <ClientPortalPermissionsCard clientId={clientId} clientName={client.company_name} />

          <ClientMessages clientId={clientId} />
        </div>
      ) : !error ? (
        <p role="alert" className="mt-8 text-sm font-medium text-[#B91C1C]">
          {notFoundMessage("Client")}
        </p>
      ) : null}
    </div>
  );
}

export default withScreenCache("clients", ClientDetailPage, null);
