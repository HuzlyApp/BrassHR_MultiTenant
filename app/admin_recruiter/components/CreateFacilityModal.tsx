"use client";

import { useEffect, useMemo, useState } from "react";
import { validateClientCompanyName } from "@/lib/clients/validation";
import { X } from "lucide-react";
import { readServiceAreaApiMessage } from "@/lib/service-area/copy";
import toast from "react-hot-toast";
import AddressAutocompleteField from "@/app/components/signup/AddressAutocompleteField";
import SearchableSelectField from "@/app/tenant-onboarding/SearchableSelectField";
import {
  AddressField,
  FIELD,
  FieldLabel,
  TextField,
} from "../account/components/account-form-fields";
import AccountCheckbox from "../account/components/AccountCheckbox";
import { validateFacilityLocationFields } from "@/lib/facilities/address";
import type { FacilityFormInput, FacilityListItem } from "@/lib/facilities/types";
import { LOCATION_RADIUS_METERS, LOCATION_STATUSES, LOCATION_TIMEZONES, normalizeLocationStatus } from "@/lib/facilities/location-fields";
import LocationDepartmentsEditor, {
  draftsToDepartments,
  type LocationDepartmentDraft,
} from "@/app/admin_recruiter/facilities/LocationDepartmentsEditor";
import { useAddressAutocomplete } from "@/lib/mapbox/use-address-autocomplete";
import type { AddressSuggestion } from "@/lib/mapbox/address-validation-types";
import { formatPhoneNumber, normalizePhoneInput } from "@/lib/phone";
import { supabaseBrowser } from "@/lib/supabase-browser";
import {
  emailValidationMessage,
  phoneValidationMessage,
} from "@/lib/tenant/business-info-validation";
import { getStateCodeFromName, getStateNameFromCode } from "@/lib/us-state-names";

type Props = {
  open: boolean;
  workerId?: string;
  initialClientId?: string;
  /** SMB work sites belong to the company, so the client organization picker stays hidden. */
  hideClientOrganization?: boolean;
  onClose: () => void;
  onSuccess: (result: { assigned: boolean; facilityId?: string }) => void;
  onAssignExisting?: (facilityId: string) => Promise<void>;
};

const EMPTY_FORM: FacilityFormInput = {
  name: "",
  streetAddress: "",
  city: "",
  state: "",
  zipCode: "",
  mailingAddress: "",
  facilityType: "",
  phone: "",
  email: "",
  contactPerson: "",
  notes: "",
  timezone: "America/New_York",
  clockInRadiusMeters: 150,
  status: "active",
};

type StateRow = { code: string; name: string };

export default function CreateFacilityModal({
  open,
  workerId,
  initialClientId = "",
  hideClientOrganization = false,
  onClose,
  onSuccess,
  onAssignExisting,
}: Props) {
  const [form, setForm] = useState<FacilityFormInput>(EMPTY_FORM);
  const [clientOptions, setClientOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [clientLoadError, setClientLoadError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof FacilityFormInput, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [duplicateFacility, setDuplicateFacility] = useState<FacilityListItem | null>(null);
  const [assigningDuplicate, setAssigningDuplicate] = useState(false);
  const [assignToCandidate, setAssignToCandidate] = useState(true);
  const [stateRows, setStateRows] = useState<StateRow[]>([]);
  const [stateOptions, setStateOptions] = useState<string[]>([]);
  const [cityOptions, setCityOptions] = useState<string[]>([]);
  const [locationLoading, setLocationLoading] = useState(true);
  const [citiesLoading, setCitiesLoading] = useState(false);
  const [departmentDrafts, setDepartmentDrafts] = useState<LocationDepartmentDraft[]>([{ name: "", positions: "" }]);

  const addressAutocomplete = useAddressAutocomplete(form.streetAddress, {
    city: form.city,
    state: form.state,
    zipCode: form.zipCode,
  });

  useEffect(() => {
    if (!open) return;
    setForm({ ...EMPTY_FORM, clientId: initialClientId });
    setDepartmentDrafts([{ name: "", positions: "" }]);
    setErrors({});
    setDuplicateFacility(null);
    setAssigningDuplicate(false);
    setAssignToCandidate(true);
  }, [open, initialClientId]);

  useEffect(() => {
    if (!open || hideClientOrganization) return;
    let active = true;
    setClientLoadError(null);
    void fetch("/api/admin/facilities", { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "Could not load client organizations.");
        if (active) setClientOptions(payload.clients ?? []);
      })
      .catch((error) => { if (active) { setClientOptions([]); setClientLoadError(error instanceof Error ? error.message : "Could not load client organizations."); } });
    return () => { active = false; };
  }, [open, hideClientOrganization]);

  useEffect(() => {
    if (!open) return;

    let active = true;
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
  }, [open]);

  const selectedStateCode = useMemo(() => {
    const fromRows = stateRows.find((row) => row.name === form.state)?.code;
    if (fromRows) return fromRows;
    const fromName = getStateCodeFromName(form.state);
    if (fromName) return fromName;
    const trimmed = form.state.trim().toUpperCase();
    if (trimmed.length === 2 && getStateNameFromCode(trimmed)) return trimmed;
    return "";
  }, [form.state, stateRows]);

  useEffect(() => {
    if (!open || !selectedStateCode || selectedStateCode.length !== 2) {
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
  }, [open, selectedStateCode]);

  const effectiveCityOptions = useMemo(() => {
    const current = form.city.trim();
    if (!current || cityOptions.includes(current)) return cityOptions;
    return [...cityOptions, current].sort((a, b) => a.localeCompare(b));
  }, [form.city, cityOptions]);

  const effectiveStateOptions = useMemo(() => {
    const current = form.state.trim();
    if (!current) return stateOptions;
    if (stateOptions.includes(current)) return stateOptions;
    const fromCode = getStateNameFromCode(current);
    if (fromCode && stateOptions.includes(fromCode)) return stateOptions;
    return [...stateOptions, fromCode || current].sort((a, b) => a.localeCompare(b));
  }, [form.state, stateOptions]);

  const displayStateValue = useMemo(() => {
    const raw = form.state.trim();
    if (!raw) return "";
    if (stateOptions.includes(raw) || effectiveStateOptions.includes(raw)) return raw;
    const fromCode = getStateNameFromCode(raw);
    if (fromCode && (stateOptions.includes(fromCode) || effectiveStateOptions.includes(fromCode))) {
      return fromCode;
    }
    return raw;
  }, [effectiveStateOptions, form.state, stateOptions]);

  const stateOptionsUnavailable = !locationLoading && stateOptions.length === 0;

  if (!open) return null;

  function updateField<K extends keyof FacilityFormInput>(key: K, value: FacilityFormInput[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
    if (duplicateFacility) setDuplicateFacility(null);
  }

  function handleStateChange(value: string) {
    setForm((current) => ({ ...current, state: value, city: "" }));
    setErrors((current) => ({ ...current, state: undefined, city: undefined }));
    if (duplicateFacility) setDuplicateFacility(null);
  }

  function handleSelectAddressSuggestion(suggestion: AddressSuggestion) {
    const components = addressAutocomplete.selectSuggestion(suggestion);
    const stateName = components.state
      ? getStateNameFromCode(components.state) ?? components.state
      : "";

    setForm((current) => ({
      ...current,
      streetAddress: components.address1 || current.streetAddress,
      city: components.city || current.city,
      state: stateName || current.state,
      zipCode: components.zipCode || current.zipCode,
    }));
    setErrors((current) => ({
      ...current,
      streetAddress: undefined,
      city: undefined,
      state: undefined,
      zipCode: undefined,
    }));
    if (duplicateFacility) setDuplicateFacility(null);
  }

  function validateClient(): boolean {
    const nextErrors: Partial<Record<keyof FacilityFormInput, string>> = {};
    if (
      !hideClientOrganization &&
      (!form.clientId || !clientOptions.some((client) => client.id === form.clientId))
    ) {
      nextErrors.clientId = "Choose a client organization.";
    }
    const nameError = validateClientCompanyName(
      form.name,
      hideClientOrganization ? "Work site name" : "Location name"
    );
    if (nameError) nextErrors.name = nameError;
    if (!form.streetAddress.trim()) nextErrors.streetAddress = "Street address is required.";
    Object.assign(nextErrors, validateFacilityLocationFields(form.city, displayStateValue, form.zipCode));

    const phoneError = phoneValidationMessage(form.phone ?? "", { required: false });
    if (phoneError) nextErrors.phone = phoneError;

    const emailError = emailValidationMessage(form.email ?? "", { required: false });
    if (emailError) nextErrors.email = emailError;

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!validateClient()) return;

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        ...form,
        state: displayStateValue || form.state,
        phone: form.phone ? normalizePhoneInput(form.phone) : "",
        email: form.email?.trim().toLowerCase() ?? "",
        assignToWorker: workerId ? assignToCandidate : false,
        timezone: form.timezone || "America/New_York",
        clockInRadiusMeters: form.clockInRadiusMeters ?? 150,
        departments: draftsToDepartments(departmentDrafts),
        status: normalizeLocationStatus(form.status),
      };
      if (workerId) payload.workerId = workerId;

      const res = await fetch("/api/admin/facilities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        field?: keyof FacilityFormInput;
        duplicate?: boolean;
        facility?: FacilityListItem & { id?: string };
        assigned?: boolean;
        message?: string;
        addressWarning?: string;
      };

      if (res.status === 409 && json.duplicate && json.facility) {
        setDuplicateFacility(json.facility);
        return;
      }

      if (!res.ok) {
        console.error("[CreateFacilityModal] create failed", json);
        const msg = readServiceAreaApiMessage(json, json.message || "Failed to create facility.");
        if (json.field) {
          setErrors((current) => ({ ...current, [json.field as keyof FacilityFormInput]: msg }));
        }
        toast.error(msg);
        return;
      }

      toast.success(
        json.assigned
          ? hideClientOrganization
            ? "Work site created and assigned successfully."
            : "Location created and assigned successfully."
          : hideClientOrganization
            ? "Work site created successfully."
            : "Location created successfully."
      );
      if (json.addressWarning) toast(json.addressWarning, { icon: "⚠️", duration: 10000 });
      onSuccess({ assigned: Boolean(json.assigned), facilityId: json.facility?.id });
      onClose();
    } catch (error) {
      console.error("[CreateFacilityModal] create error", error);
      toast.error(hideClientOrganization ? "Failed to create work site." : "Failed to create location.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAssignDuplicate() {
    if (!duplicateFacility || !onAssignExisting) return;
    setAssigningDuplicate(true);
    try {
      await onAssignExisting(duplicateFacility.id);
      toast.success("Existing facility assigned successfully.");
      onSuccess({ assigned: true });
      onClose();
    } catch (error) {
      console.error("[CreateFacilityModal] assign duplicate error", error);
      toast.error(error instanceof Error ? error.message : "Failed to assign facility.");
    } finally {
      setAssigningDuplicate(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-70 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-facility-title"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-[760px] flex-col overflow-hidden rounded-[22px] bg-white shadow-[0_18px_38px_rgba(2,8,23,0.2)]"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[#E5E7EB] bg-white px-8 py-6">
          <h2 id="create-facility-title" className="text-2xl font-semibold leading-none text-[#1F2937]">
            {hideClientOrganization ? "Create Work Site" : "Add Location"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-black text-white"
            aria-label={hideClientOrganization ? "Close create work site modal" : "Close add location modal"}
          >
            <X className="h-7 w-7" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-8 py-6">
          {duplicateFacility ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-900">
              <div className="font-medium">This facility already exists.</div>
              <div className="mt-2">
                <div>{duplicateFacility.name}</div>
                <div className="text-amber-800">{duplicateFacility.primaryAddress}</div>
              </div>
              <button
                type="button"
                onClick={handleAssignDuplicate}
                disabled={assigningDuplicate}
                className="mt-4 inline-flex h-10 items-center justify-center rounded-lg bg-(--brand-primary) px-4 text-sm font-medium text-white disabled:opacity-60"
              >
                {assigningDuplicate ? "Assigning..." : "Assign existing facility instead"}
              </button>
            </div>
          ) : null}

          {hideClientOrganization ? null : (
            <>
              <label className="block">
                <FieldLabel required>Client organization</FieldLabel>
                <select className={FIELD} value={form.clientId ?? ""} aria-invalid={Boolean(errors.clientId)}
                  onChange={(event) => updateField("clientId", event.target.value)}>
                  <option value="">Select a client organization</option>
                  {clientOptions.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
                </select>
                {errors.clientId ? <span role="alert" className="mt-1 block text-xs text-red-600">{errors.clientId}</span> : null}
              </label>
              {clientLoadError ? <p role="alert" className="text-sm text-red-600">{clientLoadError}</p> : null}
              {!clientLoadError && clientOptions.length === 0 ? <p className="text-xs text-[#64748B]">Create a client organization before adding a location.</p> : null}
            </>
          )}

          <div>
          <TextField
            label={hideClientOrganization ? "Work Site Name" : "Location name"}
            required
            value={form.name}
            onChange={(value) => updateField("name", value)}
            error={errors.name}
          />
          <p className="text-xs text-slate-500">{form.name.length}/120 characters; plain text only</p>
          </div>

          <AddressAutocompleteField
            variant="facility"
            label="Primary Address / Street Address"
            required
            value={form.streetAddress}
            onChange={(value) => updateField("streetAddress", value)}
            onSelectSuggestion={handleSelectAddressSuggestion}
            suggestions={addressAutocomplete.suggestions}
            isLoading={addressAutocomplete.isLoading}
            isOpen={addressAutocomplete.isOpen}
            onFocus={addressAutocomplete.openSuggestions}
            onCloseSuggestions={addressAutocomplete.closeSuggestions}
            isVerified={addressAutocomplete.isAddressVerified}
            searchError={addressAutocomplete.searchError}
            placeholder="Start typing your street address"
            helperText="Start typing to search"
            error={errors.streetAddress}
          />

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
            <SearchableSelectField
              label="State"
              required
              loading={locationLoading}
              disabled={locationLoading || stateOptionsUnavailable}
              value={displayStateValue}
              onChange={handleStateChange}
              placeholder={
                locationLoading
                  ? "Loading…"
                  : stateOptionsUnavailable
                    ? "No states found"
                    : "Search state"
              }
              searchPlaceholder="Type to search states"
              options={effectiveStateOptions}
              error={errors.state}
              emptyMessage="No states found. Try another search."
            />
            <SearchableSelectField
              label="City"
              required
              allowCustom
              disabled={!displayStateValue || stateOptionsUnavailable}
              loading={citiesLoading}
              value={form.city}
              onChange={(value) => updateField("city", value)}
              placeholder={
                stateOptionsUnavailable
                  ? "No states found"
                  : !displayStateValue
                    ? "Select state first"
                    : citiesLoading
                      ? "Loading…"
                      : "Search or type city"
              }
              searchPlaceholder="Search or type city name"
              options={effectiveCityOptions}
              error={errors.city}
              emptyMessage="Type a city name above to use it."
            />
            <TextField
              label="ZIP Code"
              required
              value={form.zipCode}
              onChange={(value) => updateField("zipCode", value.replace(/[^\d-]/g, "").slice(0, 10))}
              error={errors.zipCode}
            />
          </div>

          <AddressField
            label="Secondary Address / Mailing Address"
            value={form.mailingAddress ?? ""}
            onChange={(value) => updateField("mailingAddress", value)}
          />

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <TextField
              label={hideClientOrganization ? "Work Site Type" : "Facility Type"}
              value={form.facilityType ?? ""}
              onChange={(value) => updateField("facilityType", value)}
            />
            <TextField
              label="Phone Number"
              type="tel"
              value={form.phone ?? ""}
              onChange={(value) => updateField("phone",
                value.trim() && (!/\d/.test(value) || /[^\d()+ .-]/.test(value))
                  ? value : formatPhoneNumber(value)
              )}
              placeholder="(555) 555-5555"
              error={errors.phone}
            />
            <TextField
              label="Email"
              type="email"
              value={form.email ?? ""}
              onChange={(value) => updateField("email", value)}
              error={errors.email}
            />
            <TextField
              label="Contact Person"
              value={form.contactPerson ?? ""}
              onChange={(value) => updateField("contactPerson", value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <label className="block">
              <FieldLabel>Time zone</FieldLabel>
              <select
                className={FIELD}
                aria-label="Time zone"
                value={form.timezone ?? "America/New_York"}
                onChange={(event) => updateField("timezone", event.target.value)}
              >
                {LOCATION_TIMEZONES.map((zone) => (
                  <option key={zone.value} value={zone.value}>{zone.label}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <FieldLabel>Clock-in radius (geofence)</FieldLabel>
              <select
                className={FIELD}
                aria-label="Clock-in radius"
                value={form.clockInRadiusMeters ?? 150}
                onChange={(event) => updateField("clockInRadiusMeters", Number(event.target.value))}
              >
                {LOCATION_RADIUS_METERS.map((radius) => (
                  <option key={radius} value={radius}>{radius} m</option>
                ))}
              </select>
            </label>
          </div>

          <LocationDepartmentsEditor value={departmentDrafts} onChange={setDepartmentDrafts} />

          <label className="block">
            <FieldLabel>Status</FieldLabel>
            <select
              className={FIELD}
              aria-label="Status"
              value={normalizeLocationStatus(form.status)}
              onChange={(event) => updateField("status", normalizeLocationStatus(event.target.value))}
            >
              {LOCATION_STATUSES.map((status) => (
                <option key={status.value} value={status.value}>{status.label}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <FieldLabel>Notes</FieldLabel>
            <textarea
              value={form.notes ?? ""}
              onChange={(event) => updateField("notes", event.target.value)}
              rows={4}
              className={`${FIELD} min-h-[96px] resize-y py-3`}
            />
          </label>

          {workerId ? (
            <label className="flex cursor-pointer items-center gap-3">
              <AccountCheckbox
                checked={assignToCandidate}
                onChange={(event) => setAssignToCandidate(event.target.checked)}
              />
              <span className="text-sm leading-5 text-[#374151]">
                Assign this facility to the current applicant after creating
              </span>
            </label>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-3 border-t border-[#E5E7EB] bg-white px-8 py-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 items-center justify-center rounded-lg border border-[#D1D5DB] px-4 text-sm font-medium text-[#374151]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-10 items-center justify-center rounded-lg bg-(--brand-primary) px-5 text-sm font-medium text-white disabled:opacity-60"
          >
            {submitting ? "Creating..." : hideClientOrganization ? "Create Work Site" : "Add Location"}
          </button>
        </div>
      </form>
    </div>
  );
}
