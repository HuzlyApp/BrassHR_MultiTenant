"use client";

import { useRememberCachedRoute } from "@/lib/caching/cached-route";
import { usePageScroll } from "@/lib/caching/use-page-scroll";
import { useApplicationQuery, useCachedPageState, useInvalidateApplicationResource, usePrefetchApplicationResource } from "@/lib/caching/application-query";

import {
  firstClientLocationError,
  validateClientCompanyName,
  validateClientLocationFields,
  type ClientLocationFieldErrors,
} from "@/lib/clients/validation";

import { clientLoginSchema } from "@/lib/clients/login-input";
import { useModulePermission } from "@/lib/admin/hooks/use-staff-module-access";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Users,
  FolderOpen,
  ClipboardList,
  UserCheck,
  ArrowUpDown,
  Plus,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import AddressAutocompleteField from "@/app/components/signup/AddressAutocompleteField";
import DashboardPageLoader from "@/app/admin_recruiter/components/DashboardPageLoader";
import { MobileCollapsibleMetrics } from "@/app/admin_recruiter/components/MobileCollapsibleMetrics";
import SearchableSelectField from "@/app/tenant-onboarding/SearchableSelectField";
import type { ClientTableRow, ClientsMetrics } from "@/app/api/admin/clients/route";
import type { AddressSuggestion } from "@/lib/mapbox/address-validation-types";
import { useAddressAutocomplete } from "@/lib/mapbox/use-address-autocomplete";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { getStateCodeFromName, getStateNameFromCode } from "@/lib/us-state-names";

const EMPTY_METRICS: ClientsMetrics = {
  activeClients: 0,
  facilitiesCount: 0,
  programsCount: 0,
  directHireCount: 0,
  openOrders: 0,
  unfilledThisWeek: 0,
  onAssignment: 0,
  directHireOpens: 0,
};

function statusBadgeClass(status: string) {
  switch (status.toLowerCase()) {
    case "onboarded":
      return "bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE]";
    case "active":
      return "bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]";
    case "hiring for them":
      return "bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A]";
    default:
      return "bg-[#F1F5F9] text-[#475569] border border-[#E2E8F0]";
  }
}

function pageNumbers(current: number, total: number): number[] {
  if (total <= 5) return Array.from({ length: total }, (_, i) => i + 1);
  const start = Math.max(1, Math.min(current - 2, total - 4));
  return Array.from({ length: 5 }, (_, i) => start + i);
}

export default function ClientsPage() {
  const { canEdit: canManageUsers } = useModulePermission("settings_company");
  const [createLogin, setCreateLogin] = useState(false);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [createdClientId, setCreatedClientId] = useState<string | null>(null);
  const [searchDraft, setSearchDraft] = useCachedPageState("clients.searchDraft", "");
  const [query, setQuery] = useCachedPageState("clients.query", "");
  const [showArchived, setShowArchived] = useCachedPageState("clients.archived", false);
  const [page, setPage] = useCachedPageState("clients.page", 1);
  const [pageSize, setPageSize] = useCachedPageState("clients.pageSize", 5);
  const [sortField, setSortField] = useCachedPageState<keyof ClientTableRow>("clients.sort", "company_name");
  const [sortAsc, setSortAsc] = useCachedPageState("clients.sortAsc", true);
  const params = new URLSearchParams({ page: String(page), limit: String(pageSize), q: query, ...(showArchived ? { archived: "1" } : {}) });
  const clientQuery = useApplicationQuery<{ clients?: ClientTableRow[]; total?: number; totalPages?: number; page?: number; metrics?: ClientsMetrics }>("clients", `/api/admin/clients?${params}`);
  useRememberCachedRoute("clients", `/api/admin/clients?${params}`, ClientsPage);
  const clients = useMemo(() => clientQuery.data?.clients ?? [], [clientQuery.data?.clients]);
  const totalResults = clientQuery.data?.total ?? 0;
  const totalPages = Math.max(1, clientQuery.data?.totalPages ?? 1);
  const metrics = clientQuery.data?.metrics ?? EMPTY_METRICS;
  const loading = clientQuery.isLoading;
  usePageScroll(Boolean(clientQuery.data));
  const loadData = useInvalidateApplicationResource("clients");
  const prefetchClient = usePrefetchApplicationResource("clients");

  // Add Client Modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [locationFieldErrors, setLocationFieldErrors] = useState<ClientLocationFieldErrors>({});
  const [newCompanyName, setNewCompanyName] = useState("");
  const [newContactPerson, setNewContactPerson] = useState("");
  const [newStreetAddress, setNewStreetAddress] = useState("");
  const [newCity, setNewCity] = useState("");
  const [newState, setNewState] = useState("");
  const [newZipCode, setNewZipCode] = useState("");
  const [stateRows, setStateRows] = useState<Array<{ code: string; name: string }>>([]);
  const [stateOptions, setStateOptions] = useState<string[]>([]);
  const [cityOptions, setCityOptions] = useState<string[]>([]);
  const [locationLoading, setLocationLoading] = useState(false);
  const [citiesLoading, setCitiesLoading] = useState(false);

  const addressAutocomplete = useAddressAutocomplete(newStreetAddress, {
    city: newCity,
    state: newState,
    zipCode: newZipCode,
  });

  const selectedStateCode = useMemo(() => {
    const fromRows = stateRows.find((row) => row.name === newState)?.code;
    if (fromRows) return fromRows;
    const fromName = getStateCodeFromName(newState);
    if (fromName) return fromName;
    const trimmed = newState.trim().toUpperCase();
    if (trimmed.length === 2 && getStateNameFromCode(trimmed)) return trimmed;
    return "";
  }, [newState, stateRows]);

  useEffect(() => {
    if (!addModalOpen) return;

    let active = true;
    setLocationLoading(true);
    void (async () => {
      try {
        const { data, error } = await supabaseBrowser
          .from("signup_us_states")
          .select("code, name")
          .order("sort_order", { ascending: true })
          .order("name", { ascending: true });

        if (!active || error || !data?.length) return;

        const states = data.map((row) => ({
          code: String(row.code),
          name: String(row.name),
        }));
        setStateRows(states);
        setStateOptions(states.map((row) => row.name));
      } finally {
        if (active) setLocationLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [addModalOpen]);

  useEffect(() => {
    if (!addModalOpen || !selectedStateCode || selectedStateCode.length !== 2) {
      setCityOptions([]);
      setCitiesLoading(false);
      return;
    }

    let active = true;
    setCitiesLoading(true);
    void (async () => {
      try {
        const { data, error } = await supabaseBrowser
          .from("signup_us_cities")
          .select("city_name")
          .eq("state_code", selectedStateCode)
          .order("sort_order", { ascending: true })
          .order("city_name", { ascending: true });

        if (!active) return;
        if (error) {
          setCityOptions([]);
          return;
        }

        setCityOptions((data ?? []).map((row) => String(row.city_name)));
      } catch {
        if (active) setCityOptions([]);
      } finally {
        if (active) setCitiesLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [addModalOpen, selectedStateCode]);

  const effectiveCityOptions = useMemo(() => {
    const current = newCity.trim();
    if (!current || cityOptions.includes(current)) return cityOptions;
    return [...cityOptions, current].sort((a, b) => a.localeCompare(b));
  }, [newCity, cityOptions]);

  const effectiveStateOptions = useMemo(() => {
    const current = newState.trim();
    if (!current) return stateOptions;
    if (stateOptions.includes(current)) return stateOptions;
    const fromCode = getStateNameFromCode(current);
    if (fromCode && stateOptions.includes(fromCode)) return stateOptions;
    return [...stateOptions, fromCode || current].sort((a, b) => a.localeCompare(b));
  }, [newState, stateOptions]);

  const displayStateValue = useMemo(() => {
    const raw = newState.trim();
    if (!raw) return "";
    if (stateOptions.includes(raw) || effectiveStateOptions.includes(raw)) return raw;
    const fromCode = getStateNameFromCode(raw);
    if (fromCode && (stateOptions.includes(fromCode) || effectiveStateOptions.includes(fromCode))) {
      return fromCode;
    }
    return raw;
  }, [effectiveStateOptions, newState, stateOptions]);

  const stateOptionsUnavailable = !locationLoading && stateOptions.length === 0;
  const cityOptionsUnavailable =
    Boolean(displayStateValue) && !citiesLoading && effectiveCityOptions.length === 0;

  function resetAddClientForm() {
    setCreateLogin(false); setLoginEmail(""); setLoginPassword(""); setCreatedClientId(null);
    setNewCompanyName("");
    setNewContactPerson("");
    setNewStreetAddress("");
    setNewCity("");
    setNewState("");
    setNewZipCode("");
    setCityOptions([]);
    setCreateError(null);
    setLocationFieldErrors({});
  }

  useEffect(() => {
    if (!addModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAddModalOpen(false);
        resetAddClientForm();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [addModalOpen]);

  function handleSelectAddressSuggestion(suggestion: AddressSuggestion) {
    const components = addressAutocomplete.selectSuggestion(suggestion);
    const stateName = components.state
      ? getStateNameFromCode(components.state) ?? components.state
      : "";

    setNewStreetAddress(components.address1 || newStreetAddress);
    if (components.city) setNewCity(components.city);
    if (stateName) setNewState(stateName);
    if (components.zipCode) setNewZipCode(components.zipCode);
  }

  useEffect(() => {
    if (clientQuery.error) toast.error(clientQuery.error.message);
  }, [clientQuery.error]);

  useEffect(() => {
    if (clientQuery.data?.page && clientQuery.data.page !== page) setPage(clientQuery.data.page);
  }, [clientQuery.data?.page, page, setPage]);

  const handleSort = (field: keyof ClientTableRow) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  const sortedClients = useMemo(() => {
    return [...clients].sort((a, b) => {
      const valA = a[sortField];
      const valB = b[sortField];
      if (valA == null) return 1;
      if (valB == null) return -1;
      if (typeof valA === "number" && typeof valB === "number") {
        return sortAsc ? valA - valB : valB - valA;
      }
      return sortAsc
        ? String(valA).localeCompare(String(valB))
        : String(valB).localeCompare(String(valA));
    });
  }, [clients, sortField, sortAsc]);

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    const nameError = validateClientCompanyName(newCompanyName);
    if (nameError) {
      setCreateError(nameError);
      setLocationFieldErrors({});
      return;
    }
    const stateForValidation = displayStateValue || newState;
    const nextLocationErrors = validateClientLocationFields(newCity, stateForValidation, newZipCode);
    const locationError = firstClientLocationError(nextLocationErrors);
    if (locationError) {
      setLocationFieldErrors(nextLocationErrors);
      setCreateError(locationError);
      return;
    }
    setCreateError(null);
    setLocationFieldErrors({});

    if (createLogin) {
      const login = clientLoginSchema.safeParse({ email: loginEmail, password: loginPassword });
      if (!login.success) { setCreateError(login.error.issues[0].message); return; }
    }
    setSaving(true);
    try {
      let clientId = createdClientId;
      if (!clientId) {
        const res = await fetch("/api/admin/clients", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            companyName: newCompanyName.trim(),
            address: newStreetAddress.trim() || null,
            city: newCity.trim() || null,
            state: selectedStateCode || newState.trim() || null,
            zipCode: newZipCode.trim() || null,
            contactPerson: newContactPerson.trim() || null,
            w2Capable: true,
          }),
        });

        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as {
            error?: string;
            field?: keyof ClientLocationFieldErrors;
          };
          if (err.field) {
            setLocationFieldErrors({ [err.field]: err.error || "Invalid location." });
          }
          throw new Error(err.error || "Failed to create client.");
        }

        const result = await res.json();
        clientId = result.client?.id;
        if (createLogin && !clientId) throw new Error("Client created, but its login could not be configured. Open User Management to finish setup.");
        setCreatedClientId(clientId);
      }
      if (createLogin && clientId) {
        const response = await fetch(`/api/admin/clients/${encodeURIComponent(clientId)}/login`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: loginEmail.trim(), password: loginPassword }),
        });
        if (!response.ok) {
          const failure = await response.json().catch(() => ({}));
          throw new Error(`Client created. Login setup failed: ${failure.error || "Please retry."}`);
        }
      }
      toast.success(createLogin ? "Client and login created successfully!" : "Client registered successfully!");
      setAddModalOpen(false);
      resetAddClientForm();
      await loadData();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Error creating client.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] px-4 py-6 md:px-8">
      {/* Page Header — Add Client stays top-right on web */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Clients</h1>
          <p className="mt-1 text-sm text-[#64748B]">Manage Clients</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setCreateError(null);
            setAddModalOpen(true);
          }}
          className="inline-flex h-10 w-full shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-semibold text-white shadow-sm transition hover:brightness-95 active:scale-[0.98] sm:w-auto"
          style={{ backgroundColor: "var(--brand-primary, #BC8B41)" }}
        >
          <Plus className="h-4 w-4" strokeWidth={2.5} />
          <span>Add Client</span>
        </button>
      </div>

      {/* Mobile: search + Search on row 1, archive on row 2. Desktop: left-aligned compact search + archive. */}
      <form
        className="mb-4 flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-start"
        onSubmit={(event) => {
          event.preventDefault();
          setQuery(searchDraft.trim());
          setPage(1);
        }}
      >
        <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
          <label className="sr-only" htmlFor="client-search">
            Search clients
          </label>
          <input
            id="client-search"
            type="search"
            className="h-10 w-full min-w-0 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-primary)] sm:w-[280px] sm:max-w-[280px]"
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            placeholder="Search clients or contacts"
          />
          <button
            className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#334155]"
            type="submit"
          >
            Search
          </button>
        </div>
        <button
          className="inline-flex h-10 w-full shrink-0 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm whitespace-nowrap text-[#334155] sm:w-auto"
          type="button"
          aria-pressed={showArchived}
          onClick={() => {
            setShowArchived((value) => !value);
            setPage(1);
          }}
        >
          {showArchived ? "Show active clients" : "Show archived clients"}
        </button>
      </form>
      <div className="mb-6">
        <MobileCollapsibleMetrics className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {/* Card 1: Active clients */}
          <div className="flex h-full items-center gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#F3E8FF] text-[#9333EA]">
              <Users className="h-6 w-6" />
            </div>
            <div>
              <div className="text-xs font-medium text-[#64748B]">Active clients</div>
              <div className="text-2xl font-bold tracking-tight text-[#0F172A]">
                {loading ? "—" : metrics.activeClients}
              </div>
              <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                {loading ? "—" : metrics.facilitiesCount} facilities
                {metrics.directHireCount > 0 ? ` • ${metrics.directHireCount} direct hire` : ""}
              </div>
            </div>
          </div>

          {/* Card 2: Open orders */}
          <div className="flex h-full items-center gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#FEE2E2] text-[#EF4444]">
              <FolderOpen className="h-6 w-6" />
            </div>
            <div>
              <div className="text-xs font-medium text-[#64748B]">Open orders</div>
              <div className="text-2xl font-bold tracking-tight text-[#0F172A]">
                {loading ? "—" : metrics.openOrders}
              </div>
              <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                {loading ? "—" : metrics.unfilledThisWeek} unfilled this week
              </div>
            </div>
          </div>

          {/* Card 3: On assignment */}
          <div className="flex h-full items-center gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#E0F2FE] text-[#0284C7]">
              <ClipboardList className="h-6 w-6" />
            </div>
            <div>
              <div className="text-xs font-medium text-[#64748B]">On assignment</div>
              <div className="text-2xl font-bold tracking-tight text-[#0F172A]">
                {loading ? "—" : metrics.onAssignment}
              </div>
              <div className="mt-0.5 text-[11px] text-[#94A3B8]">W2 + EOR</div>
            </div>
          </div>

          {/* Card 4: Direct-hire opens */}
          <div className="flex h-full items-center gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#FEF9C3] text-[#CA8A04]">
              <UserCheck className="h-6 w-6" />
            </div>
            <div>
              <div className="text-xs font-medium text-[#64748B]">Direct-hire opens</div>
              <div className="text-2xl font-bold tracking-tight text-[#0F172A]">
                {loading ? "—" : metrics.directHireOpens}
              </div>
              <div className="mt-0.5 text-[11px] text-[#94A3B8]">Client will employ them</div>
            </div>
          </div>
        </MobileCollapsibleMetrics>
      </div>

      {/* Main Table */}
      <div className="w-full overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-sm">
        <div className="-mx-px overflow-x-auto overscroll-x-contain [-webkit-overflow-scrolling:touch]">
          <table className="w-full min-w-[850px] border-collapse text-left xl:min-w-full">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC]">
                <th
                  onClick={() => handleSort("company_name")}
                  className="cursor-pointer px-6 py-3.5 text-xs font-semibold text-[#64748B] hover:text-[#0F172A]"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Client</span>
                    <ArrowUpDown className="h-3 w-3 text-[#94A3B8]" />
                  </div>
                </th>
                <th
                  onClick={() => handleSort("client_contact")}
                  className="cursor-pointer px-6 py-3.5 text-xs font-semibold text-[#64748B] hover:text-[#0F172A]"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Client Contact</span>
                    <ArrowUpDown className="h-3 w-3 text-[#94A3B8]" />
                  </div>
                </th>
                <th
                  onClick={() => handleSort("open_orders")}
                  className="cursor-pointer px-6 py-3.5 text-center text-xs font-semibold text-[#64748B] hover:text-[#0F172A]"
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span>Open orders</span>
                    <ArrowUpDown className="h-3 w-3 text-[#94A3B8]" />
                  </div>
                </th>
                <th
                  onClick={() => handleSort("on_assignment")}
                  className="cursor-pointer px-6 py-3.5 text-center text-xs font-semibold text-[#64748B] hover:text-[#0F172A]"
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span>On assignment</span>
                    <ArrowUpDown className="h-3 w-3 text-[#94A3B8]" />
                  </div>
                </th>
                <th
                  onClick={() => handleSort("status")}
                  className="cursor-pointer px-6 py-3.5 text-right text-xs font-semibold text-[#64748B] hover:text-[#0F172A]"
                >
                  <div className="flex items-center justify-end gap-1.5">
                    <span>Status</span>
                    <ArrowUpDown className="h-3 w-3 text-[#94A3B8]" />
                  </div>
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-[#F1F5F9]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center">
                    <DashboardPageLoader />
                  </td>
                </tr>
              ) : sortedClients.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-sm text-[#64748B]">
                    No clients registered yet.
                  </td>
                </tr>
              ) : (
                sortedClients.map((row, idx) => (
                  <tr key={row.id || idx} className="transition-colors hover:bg-[#F8FAFC]/70">
                    <td className="px-6 py-4 font-medium text-sm text-[#BC8B41] hover:underline cursor-pointer">
                      <Link href={`/admin_recruiter/clients/${row.id}`} onMouseEnter={() => prefetchClient(`/api/admin/clients/${encodeURIComponent(row.id)}`)} onFocus={() => prefetchClient(`/api/admin/clients/${encodeURIComponent(row.id)}`)} className="block max-w-64 truncate" title={row.company_name}>
                        {row.company_name}
                      </Link>
                    </td>
                    <td className="px-6 py-4 text-sm text-[#334155]">{row.client_contact}</td>
                    <td className="min-w-48 max-w-80 break-words px-6 py-4 text-sm text-[#334155]">
                      {row.facilities?.length ? (
                        <ul className="space-y-1">
                          {row.facilities.map((facility) => (
                            <li key={facility.id}>
                              <Link
                                href={`/admin_recruiter/facilities?client=${encodeURIComponent(row.id)}&facility=${encodeURIComponent(facility.id)}`}
                                className="text-[#BC8B41] hover:underline focus-visible:underline"
                              >
                                {facility.name}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-[#64748B]">No facilities assigned</span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-center font-medium text-sm text-[#0F172A]">
                      {row.open_orders}
                    </td>
                    <td className="px-6 py-4 text-center font-medium text-sm text-[#0F172A]">
                      {row.on_assignment}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <span
                        className={`inline-flex items-center rounded-md px-3 py-1 text-xs font-semibold leading-none ${statusBadgeClass(
                          row.status
                        )}`}
                      >
                        {row.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-col gap-4 border-t border-[#E2E8F0] px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-[#64748B]">
            {loading ? "Loading clients…" : <>
            Showing <span className="font-semibold text-[#0F172A]">{sortedClients.length}</span> of{" "}
            <span className="font-semibold text-[#0F172A]">{totalResults}</span> results
            </>}
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 text-xs text-[#64748B]">
              <span>Show</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="h-8 rounded-md border border-[#E2E8F0] bg-white px-2 text-xs font-medium text-[#0F172A] outline-none"
              >
                <option value={5}>5</option>
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
              </select>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage(page - 1)}
                className="rounded-md border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium text-[#475569] transition hover:bg-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Previous
              </button>

              {pageNumbers(page, totalPages).map((pageNumber) => (
                <button
                  key={pageNumber}
                  type="button"
                  onClick={() => setPage(pageNumber)}
                  disabled={loading}
                  className="h-7 w-7 rounded-md text-xs font-semibold transition"
                  style={{
                    backgroundColor:
                      page === pageNumber ? "var(--brand-secondary, #012352)" : "#FFFFFF",
                    color: page === pageNumber ? "#FFFFFF" : "#475569",
                    border: page === pageNumber ? "none" : "1px solid #E2E8F0",
                  }}
                >
                  {pageNumber}
                </button>
              ))}

              <button
                type="button"
                disabled={page >= totalPages || loading}
                onClick={() => setPage(page + 1)}
                onMouseEnter={() => { if (page < totalPages) { const next = new URLSearchParams(params); next.set("page", String(page + 1)); prefetchClient(`/api/admin/clients?${next}`); } }}
                onFocus={() => { if (page < totalPages) { const next = new URLSearchParams(params); next.set("page", String(page + 1)); prefetchClient(`/api/admin/clients?${next}`); } }}
                className="rounded-md border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium text-[#475569] transition hover:bg-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Add Client Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div role="dialog" aria-modal="true" aria-labelledby="add-client-title" className="w-full max-w-lg rounded-2xl bg-white shadow-xl transition-all">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] px-6 py-4">
              <div>
                <h3 id="add-client-title" className="text-lg font-bold text-[#0F172A]">Add Client Organization</h3>
                <p className="text-xs text-[#64748B]">Register a new client company</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAddModalOpen(false);
                  resetAddClientForm();
                }}
                className="rounded-lg p-1 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form noValidate onSubmit={handleCreateClient} className="space-y-4 px-6 py-5">
              {createError ? <p role="alert" className="text-sm text-red-600">{createError}</p> : null}
              <fieldset disabled={saving || Boolean(createdClientId)} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#334155]">
                  Company Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="e.g. SummitBridge Staffing"
                  aria-label="Company Name"
                  value={newCompanyName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewCompanyName(val);
                    const trimmed = val.trim();
                    if (trimmed.length === 1) {
                      setCreateError("Company name must be at least 2 characters.");
                    } else if (createError === "Company name must be at least 2 characters." && trimmed.length >= 2) {
                      setCreateError(null);
                    } else if (!trimmed && createError === "Company name must be at least 2 characters.") {
                      setCreateError(null);
                    }
                  }}
                  onBlur={() => {
                    const trimmed = newCompanyName.trim();
                    if (trimmed.length > 0 && trimmed.length < 2) {
                      setCreateError("Company name must be at least 2 characters.");
                    }
                  }}
                  className="h-10 w-full rounded-lg border border-[#CBD5E1] px-3 text-sm text-[#0F172A] outline-none transition focus:border-[color:var(--brand-primary,#BC8B41)]"
                />
                <p className="mt-1 text-xs text-[#64748B]">{newCompanyName.length}/120 characters (minimum 2 characters)</p>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#334155]">Client Contact Person</label>
                <input
                  type="text"
                  placeholder="e.g. Michael Anderson"
                  value={newContactPerson}
                  onChange={(e) => setNewContactPerson(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#CBD5E1] px-3 text-sm text-[#0F172A] outline-none transition focus:border-[color:var(--brand-primary,#BC8B41)]"
                />
              </div>

              <AddressAutocompleteField
                variant="facility"
                label="Street Address"
                value={newStreetAddress}
                onChange={setNewStreetAddress}
                onSelectSuggestion={handleSelectAddressSuggestion}
                suggestions={addressAutocomplete.suggestions}
                isLoading={addressAutocomplete.isLoading}
                isOpen={addressAutocomplete.isOpen}
                onFocus={addressAutocomplete.openSuggestions}
                onCloseSuggestions={addressAutocomplete.closeSuggestions}
                isVerified={addressAutocomplete.isAddressVerified}
                searchError={addressAutocomplete.searchError}
                placeholder="Start typing street address"
                helperText="Start typing to search with Mapbox"
              />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <SearchableSelectField
                  label="State"
                  loading={locationLoading}
                  disabled={locationLoading || stateOptionsUnavailable}
                  value={displayStateValue}
                  onChange={(value) => {
                    setNewState(value);
                    setNewCity("");
                    setLocationFieldErrors((current) => ({
                      ...current,
                      state: undefined,
                      city: undefined,
                      zipCode: undefined,
                    }));
                  }}
                  placeholder={
                    locationLoading
                      ? "Loading…"
                      : stateOptionsUnavailable
                        ? "No states found"
                        : "Search state"
                  }
                  searchPlaceholder="Type to search states"
                  options={effectiveStateOptions}
                  emptyMessage="No states found. Try another search."
                  error={locationFieldErrors.state}
                />
                <SearchableSelectField
                  label="City"
                  disabled={!displayStateValue || stateOptionsUnavailable || cityOptionsUnavailable}
                  loading={citiesLoading}
                  value={newCity}
                  onChange={(value) => {
                    setNewCity(value);
                    setLocationFieldErrors((current) => ({
                      ...current,
                      city: undefined,
                      zipCode: undefined,
                    }));
                  }}
                  placeholder={
                    stateOptionsUnavailable || cityOptionsUnavailable
                      ? "No cities found"
                      : !displayStateValue
                        ? "Select state first"
                        : citiesLoading
                          ? "Loading…"
                          : "Search city"
                  }
                  searchPlaceholder="Type to search cities"
                  options={effectiveCityOptions}
                  emptyMessage="No cities found. Try another search."
                  error={locationFieldErrors.city}
                />
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#334155]">Zip Code</label>
                  <input
                    type="text"
                    placeholder="10001"
                    value={newZipCode}
                    onChange={(e) => {
                      setNewZipCode(e.target.value.slice(0, 10));
                      setLocationFieldErrors((current) => ({ ...current, zipCode: undefined }));
                    }}
                    aria-invalid={Boolean(locationFieldErrors.zipCode)}
                    className={`h-10 w-full rounded-lg border px-3 text-sm text-[#0F172A] outline-none transition focus:border-[color:var(--brand-primary,#BC8B41)] ${
                      locationFieldErrors.zipCode ? "border-rose-400" : "border-[#CBD5E1]"
                    }`}
                  />
                  {locationFieldErrors.zipCode ? (
                    <p className="mt-1 text-xs text-rose-600">{locationFieldErrors.zipCode}</p>
                  ) : null}
                </div>
              </div>

              </fieldset>
              {canManageUsers && <fieldset disabled={saving} className="space-y-3 rounded-lg border border-[#E2E8F0] p-4">
                <legend className="px-1 text-sm font-semibold">Client login and permissions</legend>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={createLogin} disabled={Boolean(createdClientId)} onChange={e => { setCreateLogin(e.target.checked); setLoginPassword(""); }} />Create client login</label>
                {createLogin && <>
                  <label className="block text-sm">Client email<input type="email" autoComplete="off" required value={loginEmail} onChange={e => setLoginEmail(e.target.value)} className="mt-1 block h-10 w-full rounded-lg border border-[#CBD5E1] px-3" /></label>
                  <label className="block text-sm">Client password<input type="password" autoComplete="new-password" required value={loginPassword} onChange={e => setLoginPassword(e.target.value)} className="mt-1 block h-10 w-full rounded-lg border border-[#CBD5E1] px-3" /></label>
                  <p className="text-xs text-[#64748B]">Use 12–128 characters with uppercase, lowercase, a number, and a symbol. The Client role has read-only access to facility managers, applicants, and workers in assigned facilities. Manage facility permissions in User Management.</p>
                </>}
              </fieldset>}
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => {
                    setAddModalOpen(false);
                    resetAddClientForm();
                  }}
                  className="h-10 rounded-lg border border-[#CBD5E1] px-4 text-sm font-semibold text-[#475569] hover:bg-[#F1F5F9]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex h-10 items-center justify-center rounded-lg px-5 text-sm font-semibold text-white shadow-sm transition hover:brightness-95 disabled:opacity-50"
                  style={{ backgroundColor: "var(--brand-primary, #BC8B41)" }}
                >
                  {saving ? "Saving..." : createdClientId ? "Retry client login" : "Create Client"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
