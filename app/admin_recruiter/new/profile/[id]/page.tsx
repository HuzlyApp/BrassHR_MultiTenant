"use client";

import { withScreenCache, useScreenState, useScreenLoading, useScreenFetch } from "@/lib/caching/screen-cache";

import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { useSeededTenantEdition } from "@/lib/admin/hooks/use-staff-module-access";
import { editionTerms } from "@/lib/tenant/edition-terminology";
import {
  CANDIDATE_PIPELINE_REFRESH_EVENT,
  dispatchCandidatePipelineRefresh,
  type CandidatePipelineRefreshDetail,
} from "@/lib/admin/candidate-pipeline-events";
import { useCandidateDetailChrome, useCandidateDetailChromeActive } from "../../../components/CandidateDetailChrome";
import CandidateCommunicationDialog from "../../../components/CandidateCommunicationDialog";
import DetailedCandidateHeader from "../../../components/DetailedCandidateHeader";
import DetailedTabs from "../../../components/DetailedTabs";
import CandidateDetailLoader from "../../../components/CandidateDetailLoader";
// import ProfileSubTabs from "../../../components/ProfileSubTabs";
import AssignFacilityModal from "../../../components/AssignFacilityModal";
import AddWorkerSkillModal from "../../../components/AddWorkerSkillModal";
import UpdateEducationModal from "../../../components/UpdateEducationModal";
import UpdateExperienceModal from "../../../components/UpdateExperienceModal";
import {
  experienceDescriptionBullets,
  workerProfileExperienceTitle,
} from "@/lib/admin/worker-profile-experience";
import { workerProfileEducationTitle } from "@/lib/admin/worker-profile-education";
import { CandidateApplicationStatusControl, CandidateStatusHistoryPanel } from "../../../components/CandidateApplicationStatusControl";
import CandidateNotesPanel from "../../../components/CandidateNotesPanel";
import CandidateDetailEditableField from "../../../components/CandidateDetailEditableField";
import CandidateDetailPayRateField from "../../../components/CandidateDetailPayRateField";
import CandidateDetailSelectField, {
  type SelectOption,
} from "../../../components/CandidateDetailSelectField";
import type { WorkerPayRatePeriod } from "@/lib/admin/worker-pay-rate";
import CandidateDetailCityField from "../../../components/CandidateDetailCityField";
import CandidateDetailResumeField from "../../../components/CandidateDetailResumeField";
import CandidateDetailReferenceField, {
  type ReferenceFormValue,
} from "../../../components/CandidateDetailReferenceField";
import {
  CANDIDATE_DETAIL_FIELDS_GRID_CLASS,
  CANDIDATE_DETAIL_LABEL_CELL_CLASS,
  CANDIDATE_DETAIL_VALUE_CELL_CLASS,
} from "../../../components/candidate-detail-field-layout";
import {
  formatReferenceDisplay,
  isMissingCandidateValue,
  isPlaceholderPhone,
  isPlaceholderZip,
  referenceIsMissing,
} from "@/lib/admin/worker-profile-field-display";
import {
  formatActivityDetailSummary,
  humanizeActivityAction,
} from "@/lib/admin/humanize-activity-action";
import { activityNoteSnippet } from "@/lib/admin/load-worker-activity";
import {
  candidateProfileSectionHref,
  PROFILE_YEARS_EXPERIENCE_ANCHOR_ID,
  scrollToProfileField,
} from "@/lib/admin/candidate-profile-sections";
import {
  formatPhoneForDisplay,
  formatPhoneForEdit,
} from "@/lib/admin/worker-profile-field-client";
import { isHealthcareProfessionIndustry } from "@/lib/ai-catalog/industry-catalog";
import {
  fetchStaffDetailJson,
  workerProfileApiUrl,
} from "@/lib/admin/staff-detail-fetch-cache";
import BrandedHistoryIcon from "../../../components/BrandedHistoryIcon";
import BrandedStepperCompleteIcon from "../../../components/BrandedStepperCompleteIcon";
import {
  Briefcase,
  Calendar,
  FileText,
  LogOut,
  Menu,
  Settings,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  X,
} from "lucide-react";

type OnboardingStep = {
  id: string;
  label: string;
  state: "complete" | "in_progress" | "pending";
  detail?: string;
  phase?: "pre_hire" | "post_hire";
};

type ProfilePayload = {
  job_id?: string | null;
  job_requisition_id?: string | null;
  job_source_type?: string | null;
  job_industry_key?: string | null;
  profession_industry_key?: string | null;
  application_applied_at?: string | null;
  worker: {
    id: string;
    first_name: string | null;
    last_name: string | null;
    email: string | null;
    phone: string | null;
    address1: string | null;
    address2: string | null;
    city: string | null;
    state: string | null;
    zip: string | null;
    job_role: string | null;
    created_at: string | null;
    updated_at: string | null;
    status: string;
    status_label: string;
    job_id?: string | null;
    date_of_birth: string | null;
    years_experience: number | null;
    hourly_rate: string | null;
    pay_rate_period?: string | null;
    allied_health_role?: string | null;
    specialty?: string | null;
    ssn_last_four: string | null;
    profile_photo_url?: string | null;
  };
  documents: {
    updated_at: string | null;
    nursing_license_url: boolean;
    tb_test_url: boolean;
    cpr_certification_url: boolean;
    identity_uploaded: boolean;
  } | null;
  references: Array<{ id: string; name: string; phone: string | null; email: string | null }>;
  skillAssessments: { completed: number; total: number; rows?: Array<Record<string, unknown>> };
  onboardingSteps: OnboardingStep[];
  onboardingCompletion?: {
    completedSteps: number;
    totalSteps: number;
    percent: number;
  };
  onboardingSubmission?: {
    submittedAt: string;
    submittedWithIncompleteSteps: boolean;
    incompleteStepKeys: string[];
    incompleteStepLabels: string[];
  } | null;
  activity: { source: string; created_at: string | null; updated_at: string | null };
  activity_logs?: Array<{
    id: string | null;
    action: string | null;
    entity_type: string | null;
    entity_id: string | null;
    details: Record<string, unknown> | null;
    created_at: string | null;
  }>;
  activity_history?: Array<{
    id: string | null;
    action: string | null;
    entity_type: string | null;
    entity_id: string | null;
    details: Record<string, unknown> | null;
    actor_name?: string | null;
    created_at: string | null;
  }>;
  requirements: {
    resume_path: string | null;
    resume_url: string | null;
  } | null;
  nursing_licenses?: Array<{
    id?: string | null;
    license_url: string | null;
    state: string | null;
    license_type: string | null;
    license_type_key?: string | null;
    expires_at: string | null;
  }>;
  profile_license?: {
    id: string | null;
    license_type: string;
    license_type_label: string;
    license_number: string | null;
    expires_at: string | null;
    has_file: boolean;
    status: string | null;
    uploaded_at: string | null;
  } | null;
  education?: {
    source: string;
    resume_available: boolean;
    items: Array<{
      title?: string | null;
      institution?: string;
      degree?: string;
      field?: string | null;
      start_date?: string | null;
      end_date?: string | null;
      gpa?: string | null;
    }>;
  };
  experience?: {
    years: number | null;
    job_role: string | null;
    positions: string[];
    role_assignments: Array<{ role: string | null; job_category_name: string | null }>;
    source?: string;
    resume_available?: boolean;
    items?: Array<{
      company?: string;
      position?: string;
      start_date?: string | null;
      end_date?: string | null;
      location?: string | null;
      description?: string | null;
      achievements?: string[];
    }>;
  };
  skills?: {
    positions: string[];
    role_assignments: Array<{ role: string | null; job_category_name: string | null }>;
    assessed_categories: Array<{ category_title: string | null; completed: boolean }>;
  };
  facilities_assigned?: Array<{
    assignment_id: string | null;
    assigned_at: string | null;
    status: string | null;
    shift_title: string | null;
    facility_name: string | null;
    facility_address: string | null;
  }>;
  profile_skills?: Array<{
    id: string;
    skill_name: string;
    created_at: string | null;
  }>;
  notes?: Array<Record<string, unknown>>;
};

function formatDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { timeZone: "America/New_York",  year: "numeric", month: "2-digit", day: "2-digit" });
}

function formatRelative(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const diff = Date.now() - d.getTime();
  const days = Math.floor(diff / 86_400_000);
  if (days < 1) return "Today";
  if (days === 1) return "1 day ago";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}

function formatDateTimeLabel(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const datePart = d.toLocaleDateString("en-US", { timeZone: "America/New_York", 
    month: "2-digit",
    day: "2-digit",
    year: "numeric",
  });
  const timePart = d.toLocaleTimeString("en-US", { timeZone: "America/New_York", 
    hour: "numeric",
    minute: "2-digit",
  });
  return `${datePart} - ${timePart}`;
}

function referenceToFormValue(
  ref: ProfilePayload["references"][number] | undefined
): ReferenceFormValue {
  const name = (ref?.name ?? "").trim();
  const parts = name.split(/\s+/).filter(Boolean);
  const first = parts[0] ?? "";
  const last = parts.slice(1).join(" ");
  return {
    first,
    last,
    email: ref?.email ?? "",
    phone: ref?.phone ?? "",
  };
}

function formatYearsExperience(value: number | null | undefined) {
  if (value == null || Number.isNaN(value)) return "—";
  return `${value} yrs`;
}

/** Figma profile cards: white surfaces, 8px radius, 14px semibold titles, 20px gutters. */
const PROFILE_CARD_CLASS = "w-full min-w-0 overflow-hidden rounded-lg bg-white";
const PROFILE_CARD_HEADER_CLASS =
  "flex h-[45px] shrink-0 items-center justify-between gap-2 border-b border-[#E5E7EB] px-5";
const PROFILE_CARD_TITLE_CLASS = "text-sm font-semibold leading-5 text-[#111827]";
const PROFILE_ADD_LINK_CLASS =
  "inline-flex shrink-0 items-center text-xs font-semibold leading-4 text-[color:var(--brand-primary)] transition-opacity hover:opacity-80";

function ProfileSectionNavLink({
  href,
  ariaLabel,
  openEditAnchorId,
}: {
  href: string;
  ariaLabel: string;
  openEditAnchorId?: string;
}) {
  const hashIndex = href.indexOf("#");
  const path = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
  const hash = hashIndex >= 0 ? href.slice(hashIndex + 1) : "";

  return (
    <Link
      href={href}
      aria-label={ariaLabel}
      className={PROFILE_ADD_LINK_CLASS}
      onClick={(event) => {
        if (!hash || typeof window === "undefined") return;
        if (window.location.pathname !== path) return;
        event.preventDefault();
        scrollToProfileField(hash, Boolean(openEditAnchorId && hash === openEditAnchorId));
      }}
    >
      + Add
    </Link>
  );
}

function formatDobForEdit(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const year = d.getFullYear();
  return `${month}/${day}/${year}`;
}

  function NewApplicantProfilePage() {
  const screenFetch = useScreenFetch();
  const pathname = usePathname();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const applicantId = params?.id;
  const chromeActive = useCandidateDetailChromeActive();
  const detailChrome = useCandidateDetailChrome();

  const isWorkerRoute = pathname?.startsWith("/admin_recruiter/workers/") ?? false;
  const base = "/admin_recruiter/new";

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useScreenLoading(true, "NewApplicantProfilePage.data");
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useScreenState<ProfilePayload | null>("NewApplicantProfilePage.data", null, true);
  const [commOpen, setCommOpen] = useState(false);
  const pageLoading = loading;
  const [approvingForWork, setApprovingForWork] = useState(false);
  const profileTerms = editionTerms(useSeededTenantEdition());
  const approveAsWorkerLabel = profileTerms.approveAsWorker;
  const [fieldSaving, setFieldSaving] = useState(false);
  const [fieldOptions, setFieldOptions] = useScreenState<{
    states: SelectOption[];
    cities: SelectOption[];
    alliedHealthRoles: SelectOption[];
    licenseTypes: SelectOption[];
    workerStateCode: string;
    workerStateName: string;
  } | null>("NewApplicantProfilePage.fieldOptions", null, true);
  const [cityOptions, setCityOptions] = useScreenState<SelectOption[]>("NewApplicantProfilePage.cityOptions", [], true);
  const [citiesLoading, setCitiesLoading] = useState(false);
  const [showAssignFacilityModal, setShowAssignFacilityModal] = useState(false);
  const [showAddSkillModal, setShowAddSkillModal] = useState(false);
  const [showUpdateEducationModal, setShowUpdateEducationModal] = useState(false);
  const [showUpdateExperienceModal, setShowUpdateExperienceModal] = useState(false);
  const [unassignedFacilityCount, setUnassignedFacilityCount] = useState(0);
  const [showPostHireOnboardingSteps, setShowPostHireOnboardingSteps] = useState(false);

  async function reloadProfile() {
    if (!applicantId) return;
    const { ok, payload: json } = await fetchStaffDetailJson<ProfilePayload & { error?: string }>(
      workerProfileApiUrl(applicantId),
      { bust: true }
    );
    if (!ok) throw new Error(json.error || "Failed to reload profile");
    setData(json);
    detailChrome?.refresh();
  }

  async function reloadFacilityMeta() {
    if (!applicantId) return;
    try {
      const res = await screenFetch(
        `/api/admin/facility-assignments?workerId=${encodeURIComponent(applicantId)}`,
        { cache: "no-store" }
      );
      const json = (await res.json()) as {
        meta?: { unassignedCount?: number };
        potential?: unknown[];
      };
      if (!res.ok) return;
      setUnassignedFacilityCount(
        json.meta?.unassignedCount ?? (Array.isArray(json.potential) ? json.potential.length : 0)
      );
    } catch (e) {
      console.error(e);
    }
  }

  function profileExpectedUpdatedAt(): string | undefined {
    return data?.worker?.updated_at?.trim() || undefined;
  }

  async function saveWorkerField(field: string, value: string) {
    if (!applicantId) return;
    setFieldSaving(true);
    try {
      const res = await screenFetch("/api/admin/worker-profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workerId: applicantId,
          field,
          value,
          expectedUpdatedAt: profileExpectedUpdatedAt(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Could not save");
      }
      await reloadProfile();
      dispatchCandidatePipelineRefresh(applicantId);
      toast.success("Saved");
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not save";
      toast.error(message);
      throw e;
    } finally {
      setFieldSaving(false);
    }
  }

  async function savePayRate(value: { amount: string; period: WorkerPayRatePeriod }) {
    if (!applicantId) return;
    setFieldSaving(true);
    try {
      const res = await screenFetch("/api/admin/worker-profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workerId: applicantId,
          field: "pay_rate",
          value,
          expectedUpdatedAt: profileExpectedUpdatedAt(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Could not save");
      }
      await reloadProfile();
      toast.success("Saved");
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not save";
      toast.error(message);
      throw e;
    } finally {
      setFieldSaving(false);
    }
  }

  async function saveReference(referenceIndex: number, value: ReferenceFormValue) {
    if (!applicantId) return;
    setFieldSaving(true);
    try {
      const res = await screenFetch("/api/admin/worker-profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workerId: applicantId,
          field: "reference",
          referenceIndex,
          value,
          expectedUpdatedAt: profileExpectedUpdatedAt(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not save reference");
      await reloadProfile();
      toast.success("Saved");
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not save";
      toast.error(message);
      throw e;
    } finally {
      setFieldSaving(false);
    }
  }

  useEffect(() => {
    let cancelled = false;

    async function run() {
      if (!applicantId) {
        setLoading(false);
        return;
      }

      setShowPostHireOnboardingSteps(false);
      setLoading(true);
      setError(null);

      try {
        const { ok, payload: json } = await fetchStaffDetailJson<ProfilePayload & { error?: string }>(
          workerProfileApiUrl(applicantId)
        );
        if (!ok) throw new Error(json.error || "Failed to load profile");
        if (!cancelled) setData(json);
      } catch (e) {
        const message = e instanceof Error ? e.message : "Failed to load";
        console.error(e);
        if (!cancelled) {
          setError(message);
          setData(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [applicantId, setData, setLoading]);

  useEffect(() => {
    if (!applicantId) return;
    function handlePipelineRefresh(event: Event) {
      const detail = (event as CustomEvent<CandidatePipelineRefreshDetail>).detail;
      if (detail?.workerId !== applicantId) return;
      void reloadProfile().catch(() => undefined);
    }
    window.addEventListener(CANDIDATE_PIPELINE_REFRESH_EVENT, handlePipelineRefresh);
    return () => {
      window.removeEventListener(CANDIDATE_PIPELINE_REFRESH_EVENT, handlePipelineRefresh);
    };
  }, [applicantId]);

  useEffect(() => {
    if (!applicantId) return;
    let cancelled = false;

    void (async () => {
      try {
        const res = await screenFetch(
          `/api/admin/facility-assignments?workerId=${encodeURIComponent(applicantId)}`,
          { cache: "no-store" }
        );
        const json = (await res.json()) as {
          meta?: { unassignedCount?: number };
          potential?: unknown[];
        };
        if (!res.ok || cancelled) return;
        setUnassignedFacilityCount(
          json.meta?.unassignedCount ?? (Array.isArray(json.potential) ? json.potential.length : 0)
        );
      } catch (e) {
        console.error(e);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [applicantId, screenFetch]);

  useEffect(() => {
    if (pageLoading || typeof window === "undefined") return;
    if (window.location.hash !== `#${PROFILE_YEARS_EXPERIENCE_ANCHOR_ID}`) return;
    scrollToProfileField(PROFILE_YEARS_EXPERIENCE_ANCHOR_ID, true);
  }, [pageLoading]);

  useEffect(() => {
    let cancelled = false;

    async function loadFieldOptions() {
      if (!applicantId) return;
      try {
        const res = await screenFetch(
          `/api/admin/worker-profile/field-options?workerId=${encodeURIComponent(applicantId)}`
        );
        const json = (await res.json()) as {
          states?: SelectOption[];
          cities?: SelectOption[];
          alliedHealthRoles?: SelectOption[];
          licenseTypes?: SelectOption[];
          workerStateCode?: string;
          workerStateName?: string;
          error?: string;
        };
        if (!res.ok || cancelled) return;
        setFieldOptions({
          states: json.states ?? [],
          cities: json.cities ?? [],
          alliedHealthRoles: json.alliedHealthRoles ?? [],
          licenseTypes: json.licenseTypes ?? [],
          workerStateCode: json.workerStateCode ?? "",
          workerStateName: json.workerStateName ?? "",
        });
        setCityOptions(json.cities ?? []);
      } catch (e) {
        console.error(e);
      }
    }

    void loadFieldOptions();
    return () => {
      cancelled = true;
    };
  }, [applicantId, data?.worker.state, data?.worker.job_role, screenFetch, setFieldOptions, setCityOptions]);

  const loadCitiesForState = useCallback(
    async (stateCode: string) => {
      if (!applicantId || !stateCode) {
        setCityOptions([]);
        return;
      }
      setCitiesLoading(true);
      try {
        const res = await screenFetch(
          `/api/admin/worker-profile/field-options?workerId=${encodeURIComponent(applicantId)}&stateCode=${encodeURIComponent(stateCode)}`
        );
        const json = (await res.json()) as { cities?: SelectOption[] };
        if (res.ok) setCityOptions(json.cities ?? []);
      } finally {
        setCitiesLoading(false);
      }
    },
    [applicantId, screenFetch, setCityOptions]
  );

  async function saveCityWithState(city: string, stateCode: string) {
    if (!applicantId) return;
    setFieldSaving(true);
    try {
      const res = await screenFetch("/api/admin/worker-profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workerId: applicantId,
          field: "city_with_state",
          value: { city, state: stateCode },
          expectedUpdatedAt: profileExpectedUpdatedAt(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not save location");

      await reloadProfile();
      toast.success("Saved");
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not save";
      toast.error(message);
      throw e;
    } finally {
      setFieldSaving(false);
    }
  }

  const w = data?.worker;
  const candidateName = useMemo(() => {
    const n = `${w?.first_name ?? ""} ${w?.last_name ?? ""}`.trim();
    return n || "Applicant";
  }, [w?.first_name, w?.last_name]);
  const candidateRole = w?.job_role?.trim() || "—";
  const candidateLocation = useMemo(() => {
    const parts = [w?.city ?? "", w?.state ?? "", w?.zip ?? ""].filter(Boolean);
    return parts.length ? parts.join(", ") : "—";
  }, [w?.city, w?.state, w?.zip]);

  const id = applicantId ?? "";

  // Dedicated healthcare fields — do not fall back to job title / experience.
  const alliedHealthRoleValue = (w?.allied_health_role ?? "").trim();
  const specialtyValue = (w?.specialty ?? "").trim();

  // Show only when this candidate's job/profession is healthcare-family.
  const showHealthcareProfessionFields =
    isHealthcareProfessionIndustry(data?.job_industry_key) ||
    isHealthcareProfessionIndustry(data?.profession_industry_key);

  // License type / expiry helpers — UI rows commented out (profession documents cover this).
  // const licenseTypeKey = useMemo(() => {
  //   return (
  //     data?.profile_license?.license_type ??
  //     data?.nursing_licenses?.[0]?.license_type_key ??
  //     ""
  //   );
  // }, [data?.profile_license?.license_type, data?.nursing_licenses]);
  //
  // const licenseTypeDisplay = useMemo(() => {
  //   return (
  //     data?.profile_license?.license_type_label ??
  //     data?.nursing_licenses?.[0]?.license_type ??
  //     ""
  //   );
  // }, [data?.profile_license?.license_type_label, data?.nursing_licenses]);
  //
  // const licenseExpiresAt = useMemo(() => {
  //   return data?.profile_license?.expires_at ?? data?.nursing_licenses?.[0]?.expires_at ?? null;
  // }, [data?.profile_license?.expires_at, data?.nursing_licenses]);

  const applyingStateCode = useMemo(() => {
    const raw = (w?.state ?? "").trim();
    if (!raw) return fieldOptions?.workerStateCode ?? "";
    if (raw.length === 2) return raw.toUpperCase();
    return (
      fieldOptions?.states.find((s) => s.label.toLowerCase() === raw.toLowerCase())?.value ?? raw
    );
  }, [w?.state, fieldOptions]);

  const applyingStateDisplay = useMemo(() => {
    if (!applyingStateCode) return "";
    return (
      fieldOptions?.states.find((s) => s.value === applyingStateCode)?.label ??
      fieldOptions?.workerStateName ??
      w?.state ??
      ""
    );
  }, [applyingStateCode, fieldOptions, w?.state]);

  const resumeAttached = Boolean(data?.requirements?.resume_url || data?.requirements?.resume_path);

  const onboardingCompleted = useMemo(
    () => (data?.onboardingSteps ?? []).length > 0 && (data?.onboardingSteps ?? []).every((s) => s.state === "complete"),
    [data]
  );

  const preHireOnboardingSteps = useMemo(
    () =>
      (data?.onboardingSteps ?? []).filter(
        (step) => (step.phase ?? "pre_hire") !== "post_hire"
      ),
    [data]
  );

  const postHireOnboardingSteps = useMemo(
    () =>
      (data?.onboardingSteps ?? []).filter((step) => step.phase === "post_hire"),
    [data]
  );

  // Collapsed: pre-hire only. Expanded (View more): pre-hire + post-hire.
  const visibleOnboardingSteps = useMemo(() => {
    if (showPostHireOnboardingSteps) {
      return [...preHireOnboardingSteps, ...postHireOnboardingSteps];
    }
    return preHireOnboardingSteps;
  }, [
    preHireOnboardingSteps,
    postHireOnboardingSteps,
    showPostHireOnboardingSteps,
  ]);

  const onboardingSectionMinHeight = useMemo(() => {
    const stepCount = Math.max(visibleOnboardingSteps.length, 1);
    const stepRowHeight = 76;
    const viewMoreRow = postHireOnboardingSteps.length > 0 ? 40 : 0;
    return 44 + 40 + viewMoreRow + stepCount * stepRowHeight;
  }, [visibleOnboardingSteps.length, postHireOnboardingSteps.length]);

  const profileSectionLinks = useMemo(
    () => ({
      facilities: candidateProfileSectionHref("facilities", id, isWorkerRoute),
    }),
    [id, isWorkerRoute]
  );

  const educationItems = useMemo(() => data?.education?.items ?? [], [data]);
  const experienceItems = useMemo(() => data?.experience?.items ?? [], [data]);

  const profileSkills = data?.profile_skills ?? [];
  const canAssignMoreFacilities = unassignedFacilityCount > 0;

  const handleApproveForWork = async () => {
    if (!applicantId) return;
    router.push(`/admin_recruiter/new/final-approval/${encodeURIComponent(applicantId)}`);
  };

  return (
    <div className="flex min-h-screen bg-zinc-50 overflow-hidden">
      {/* Legacy Nexus sidebar overlays CandidateDetailChrome tabs — hide when chrome is active. */}
      <div
        className={`fixed inset-y-0 left-0 z-50 w-72 bg-[#0A1F1C] text-white transform transition-transform lg:translate-x-0 ${
          chromeActive ? "hidden" : sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-full flex-col">
          <div className="px-6 py-8 flex items-center gap-3 border-b border-white/10">
            <div className="w-10 h-10 bg-white rounded-2xl flex items-center justify-center">
              <span className="text-[#0A1F1C] font-bold text-3xl">N</span>
            </div>
            <div>
              <div className="font-semibold text-2xl tracking-tight">Nexus</div>
              <div className="text-xs text-teal-400 -mt-1">MedPro Staffing</div>
            </div>
          </div>

          <nav className="flex-1 px-3 py-8 space-y-1">
            <div className="px-4 text-xs uppercase tracking-widest text-teal-400/70 mb-4">
              PERSONAL SETTINGS
            </div>
            <a
              href="#"
              className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-white/10 rounded-2xl"
            >
              Profile
            </a>
            <a
              href="#"
              className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-white/10 rounded-2xl"
            >
              Account
            </a>

            <div className="px-4 pt-8 text-xs uppercase tracking-widest text-teal-400/70 mb-4">
              TEAM MANAGEMENT
            </div>

            {[
              { label: "Candidates", href: "/admin_recruiter/candidates", icon: Users },
              { label: "New", href: "/admin_recruiter/new", icon: UserPlus },
              { label: "Pending", href: "/admin_recruiter/pending", icon: UserCheck },
              { label: "Approved", href: "/admin_recruiter/approved", icon: UserCheck },
              { label: "Disapproved", href: "/admin_recruiter/disapproved", icon: UserX },
              { label: "Workers", href: "/admin_recruiter/workers", icon: Briefcase },
              { label: "Schedule", href: "/admin_recruiter/schedule", icon: Calendar },
            ].map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href;
              return (
                <Link
                  key={`${item.href}-${item.label}`}
                  href={item.href}
                  className={`flex items-center gap-3 px-4 py-3 text-sm rounded-2xl transition-all ${
                    isActive ? "bg-white/10 text-white" : "text-white/80 hover:bg-white/10"
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  {item.label}
                </Link>
              );
            })}

            <div className="px-4 pt-10">
              <a
                href="#"
                className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-white/10 rounded-2xl"
              >
                <Settings className="w-5 h-5" /> Settings
              </a>
            </div>
          </nav>

          <div className="p-6 border-t border-white/10">
            <button className="flex w-full items-center gap-3 px-4 py-3 text-sm text-red-400 hover:bg-white/10 rounded-2xl">
              <LogOut className="w-5 h-5" /> Sign out
            </button>
          </div>
        </div>
      </div>

      <div className={`flex-1 flex flex-col overflow-hidden ${chromeActive ? "" : "lg:pl-72"}`}>
        <header
          className={`h-16 border-b bg-white flex items-center px-6 justify-between ${
            chromeActive ? "hidden" : ""
          }`}
        >
          <div className="flex items-center gap-4">
            <button onClick={() => setSidebarOpen((v) => !v)} className="lg:hidden text-gray-600">
              {sidebarOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
            <div className="font-semibold text-2xl">{isWorkerRoute ? "Worker" : "New Applicant"}</div>
          </div>

          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2 bg-emerald-100 text-emerald-700 px-4 py-1 rounded-full text-sm">
              <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
              Online
            </div>

            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="font-medium text-sm">Sean Smith</div>
                <div className="text-xs text-gray-600">Manager</div>
              </div>
              <img
                src="https://i.pravatar.cc/128?u=sean"
                alt="Sean Smith"
                className="w-9 h-9 rounded-full object-cover"
              />
            </div>
          </div>
        </header>

        <div className="flex-1 w-full min-w-0 overflow-auto admin-recruiter-page-pad">
          <div className="admin-recruiter-content-width">
            {error ? (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                {error}
              </div>
            ) : null}

            {pageLoading && !chromeActive ? (
              <CandidateDetailLoader label="Loading profile..." />
            ) : (
              <>
            {!chromeActive ? (
              <>
            <DetailedCandidateHeader
              name={candidateName}
              role={candidateRole}
              profilePhotoUrl={w?.profile_photo_url}
              workerId={applicantId}
              candidateEmail={w?.email ?? null}
              phone={w?.phone ? formatPhoneForDisplay(w.phone) : null}
              location={candidateLocation}
              statusLabel={w?.status_label ?? null}
              applicationDate={formatDate(data?.application_applied_at ?? w?.created_at)}
              jobId={
                (data?.job_source_type ?? "").toLowerCase() === "msp"
                  ? w?.job_id?.trim() || data?.job_id?.trim() || null
                  : null
              }
              source={data?.activity?.source ?? null}
              progressPercent={
                preHireOnboardingSteps.length > 0
                  ? Math.round(
                      (preHireOnboardingSteps.filter((step) => step.state === "complete").length /
                        preHireOnboardingSteps.length) *
                        100
                    )
                  : (data?.onboardingCompletion?.percent ?? null)
              }
              progressInProgress={
                data?.onboardingSteps
                  ? preHireOnboardingSteps.filter((step) => step.state === "in_progress").length
                  : null
              }
              progressUpcoming={
                data?.onboardingSteps
                  ? preHireOnboardingSteps.filter((step) => step.state === "pending").length
                  : null
              }
              progressDate={formatDate(
                data?.application_applied_at ?? w?.updated_at ?? w?.created_at
              )}
              onMessageClick={() => setCommOpen(true)}
              messageDisabled={!w?.email?.trim() && !w?.phone?.trim()}
              hasApplication={Boolean(
                data?.job_requisition_id?.trim() ||
                  data?.job_id?.trim() ||
                  w?.job_id?.trim()
              )}
            />
            <DetailedTabs
              applicantId={applicantId}
              activeTab="Profile"
              workerStatus={w?.status ?? null}
            />
            <CandidateCommunicationDialog
              open={commOpen}
              onClose={() => setCommOpen(false)}
              workerId={applicantId ?? ""}
              candidateName={candidateName}
              email={w?.email ?? null}
              phone={w?.phone ?? null}
            />
              </>
            ) : null}
            {/* Profile sub-tabs (Details / Resume / Notes) — Resume is a top-level Figma tab now.
            <ProfileSubTabs applicantId={applicantId} activeTab="Details" />
            */}
            {pageLoading ? (
              <CandidateDetailLoader label="Loading profile..." />
            ) : (
              <>
            {applicantId ? (
              <AssignFacilityModal
                open={showAssignFacilityModal}
                workerId={applicantId}
                onClose={() => setShowAssignFacilityModal(false)}
                onAssigned={async () => {
                  await Promise.all([reloadProfile(), reloadFacilityMeta()]);
                }}
              />
            ) : null}
            {applicantId ? (
              <AddWorkerSkillModal
                open={showAddSkillModal}
                workerId={applicantId}
                onClose={() => setShowAddSkillModal(false)}
                onAdded={reloadProfile}
              />
            ) : null}
            {applicantId ? (
              <UpdateEducationModal
                open={showUpdateEducationModal}
                workerId={applicantId}
                initialItems={data?.education?.items}
                onClose={() => setShowUpdateEducationModal(false)}
                onSaved={reloadProfile}
              />
            ) : null}
            {applicantId ? (
              <UpdateExperienceModal
                open={showUpdateExperienceModal}
                workerId={applicantId}
                initialItems={data?.experience?.items}
                onClose={() => setShowUpdateExperienceModal(false)}
                onSaved={reloadProfile}
              />
            ) : null}

            <div className="w-full min-w-0 admin-recruiter-content-width overflow-x-hidden">
              <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
                <section className="flex min-w-0 flex-col gap-5">
                  <div className={PROFILE_CARD_CLASS}>
                    <div className={PROFILE_CARD_HEADER_CLASS}>
                      <h2 className={PROFILE_CARD_TITLE_CLASS}>Applicant Details</h2>
                    </div>

                    <div className={CANDIDATE_DETAIL_FIELDS_GRID_CLASS}>
                      <CandidateDetailEditableField
                        label="First Name"
                        displayValue={w?.first_name ?? "—"}
                        editValue={w?.first_name ?? ""}
                        fieldKind="person_name"
                        isMissing={isMissingCandidateValue(w?.first_name)}
                        saving={fieldSaving}
                        onSave={(value) => saveWorkerField("first_name", value)}
                      />
                      <CandidateDetailEditableField
                        label="Last Name"
                        displayValue={w?.last_name ?? "—"}
                        editValue={w?.last_name ?? ""}
                        fieldKind="person_name"
                        isMissing={isMissingCandidateValue(w?.last_name)}
                        saving={fieldSaving}
                        onSave={(value) => saveWorkerField("last_name", value)}
                      />
                      <CandidateDetailEditableField
                        label="Date of Birth(MM/DD/YYYY)"
                        displayValue={w?.date_of_birth ? formatDate(w.date_of_birth) : "—"}
                        editValue={formatDobForEdit(w?.date_of_birth)}
                        fieldKind="date_of_birth"
                        isMissing={isMissingCandidateValue(w?.date_of_birth)}
                        placeholder="MM/DD/YYYY"
                        maskUntilRevealed
                        saving={fieldSaving}
                        onSave={(value) => saveWorkerField("date_of_birth", value)}
                      />
                      <CandidateDetailEditableField
                        label="Email Address"
                        displayValue={w?.email ?? "—"}
                        editValue={w?.email ?? ""}
                        fieldKind="email"
                        isMissing={isMissingCandidateValue(w?.email)}
                        highlightValue
                        saving={fieldSaving}
                        onSave={(value) => saveWorkerField("email", value)}
                      />
                      <CandidateDetailEditableField
                        anchorId={PROFILE_YEARS_EXPERIENCE_ANCHOR_ID}
                        label="Total Years of Experience in Your Profession"
                        displayValue={formatYearsExperience(w?.years_experience)}
                        editValue={w?.years_experience != null ? String(w.years_experience) : ""}
                        fieldKind="years_experience"
                        isMissing={w?.years_experience == null}
                        placeholder="Years"
                        saving={fieldSaving}
                        onSave={(value) => saveWorkerField("years_experience", value)}
                      />
                      <CandidateDetailEditableField
                        label="Address"
                        displayValue={w?.address1 ?? "—"}
                        editValue={w?.address1 ?? ""}
                        fieldKind="address"
                        isMissing={isMissingCandidateValue(w?.address1)}
                        saving={fieldSaving}
                        onSave={(value) => saveWorkerField("address1", value)}
                      />
                      <CandidateDetailCityField
                        label="City"
                        displayValue={w?.city ?? "—"}
                        editValue={w?.city ?? ""}
                        isMissing={isMissingCandidateValue(w?.city)}
                        stateCode={applyingStateCode}
                        stateDisplay={applyingStateDisplay}
                        states={fieldOptions?.states ?? []}
                        cities={cityOptions}
                        citiesLoading={citiesLoading}
                        saving={fieldSaving}
                        onLoadCities={loadCitiesForState}
                        onSave={saveCityWithState}
                      />
                      <CandidateDetailEditableField
                        label="Zip Code"
                        displayValue={w?.zip ?? "—"}
                        editValue={w?.zip ?? ""}
                        fieldKind="zip"
                        isMissing={isMissingCandidateValue(w?.zip) || isPlaceholderZip(w?.zip)}
                        placeholder="12345"
                        saving={fieldSaving}
                        onSave={(value) => saveWorkerField("zip", value)}
                      />
                      <CandidateDetailEditableField
                        label="Phone Number"
                        displayValue={formatPhoneForDisplay(w?.phone)}
                        editValue={formatPhoneForEdit(w?.phone)}
                        fieldKind="phone"
                        isMissing={isMissingCandidateValue(w?.phone) || isPlaceholderPhone(w?.phone)}
                        placeholder="(555) 555-5555"
                        saving={fieldSaving}
                        onSave={(value) => saveWorkerField("phone", value)}
                      />
                      <CandidateDetailEditableField
                        label="Last Four Digits of SSN"
                        displayValue={w?.ssn_last_four ?? "—"}
                        editValue={w?.ssn_last_four ?? ""}
                        fieldKind="ssn_last_four"
                        isMissing={isMissingCandidateValue(w?.ssn_last_four)}
                        placeholder="1234"
                        maskUntilRevealed
                        saving={fieldSaving}
                        onSave={(value) => saveWorkerField("ssn_last_four", value)}
                      />
                      <div className="contents">
                        <div className={CANDIDATE_DETAIL_LABEL_CELL_CLASS}>
                          Current Status
                        </div>
                        <div className={CANDIDATE_DETAIL_VALUE_CELL_CLASS}>
                          <CandidateApplicationStatusControl
                            workerId={applicantId}
                            fallbackStatus={w?.status_label}
                            actionLabel={/closed|rejected|disapproved|archived/i.test(w?.status_label || w?.status || "") ? "Reactivate" : undefined}
                            onStatusChanged={(status) => {
                              dispatchCandidatePipelineRefresh(applicantId, status);
                              void reloadProfile().catch((error: unknown) => toast.error(error instanceof Error ? error.message : "Could not refresh the candidate."));
                            }}
                          />
                        </div>
                      </div>
                      <CandidateDetailPayRateField
                        amount={w?.hourly_rate}
                        period={w?.pay_rate_period}
                        isMissing={isMissingCandidateValue(w?.hourly_rate)}
                        saving={fieldSaving}
                        onSave={savePayRate}
                      />
                      {/* Primary Practice Setting — not needed on candidate details; facilities are shown in Facilities Assigned.
                      <div className="contents">
                        <div className="border-b border-[#E5E7EB] px-3 py-3 text-[14px] font-normal leading-5 text-[#374151] sm:border-r sm:px-5">
                          Primary Practice Setting
                        </div>
                        <div className="border-b border-[#E5E7EB] px-3 py-3 text-[14px] font-normal leading-5 break-all text-[#111827] sm:px-5">
                          {data?.facilities_assigned?.[0]?.facility_name ?? candidateLocation}
                        </div>
                      </div>
                      */}
                      {showHealthcareProfessionFields ? (
                        <>
                          <CandidateDetailSelectField
                            label="Primary Allied Health Role (for Healthcare only)"
                            displayValue={alliedHealthRoleValue || "—"}
                            editValue={alliedHealthRoleValue}
                            isMissing={isMissingCandidateValue(alliedHealthRoleValue)}
                            options={fieldOptions?.alliedHealthRoles ?? []}
                            optionsLoading={!fieldOptions}
                            placeholder="Pick allied health role"
                            saving={fieldSaving}
                            onSave={(value) => saveWorkerField("allied_health_role", value)}
                          />
                          <CandidateDetailEditableField
                            label="Specialty"
                            displayValue={specialtyValue || "—"}
                            editValue={specialtyValue}
                            fieldKind="short_text"
                            isMissing={isMissingCandidateValue(specialtyValue)}
                            placeholder="Enter specialty"
                            saving={fieldSaving}
                            onSave={(value) => saveWorkerField("specialty", value)}
                          />
                        </>
                      ) : null}
                      {/* License type / expiry — handled via profession documents & Attachments, not needed here.
                      <CandidateDetailSelectField
                        label="Professional License / Certification Type"
                        displayValue={licenseTypeDisplay || "—"}
                        editValue={licenseTypeKey}
                        isMissing={isMissingCandidateValue(licenseTypeKey)}
                        options={fieldOptions?.licenseTypes ?? []}
                        optionsLoading={!fieldOptions}
                        placeholder="Pick license type"
                        saving={fieldSaving}
                        onSave={(value) => saveWorkerField("license_type", value)}
                      />
                      <CandidateDetailEditableField
                        label="License Expiration Date"
                        displayValue={licenseExpiresAt ? formatDate(licenseExpiresAt) : "—"}
                        editValue={formatDobForEdit(licenseExpiresAt)}
                        fieldKind="date_of_birth"
                        isMissing={isMissingCandidateValue(licenseExpiresAt)}
                        placeholder="MM/DD/YYYY"
                        saving={fieldSaving}
                        onSave={(value) => saveWorkerField("license_expires_at", value)}
                      />
                      */}
                      <CandidateDetailSelectField
                        label="Which State are you applying for?"
                        displayValue={applyingStateDisplay || "—"}
                        editValue={applyingStateCode}
                        isMissing={
                          isMissingCandidateValue(applyingStateCode) &&
                          isMissingCandidateValue(w?.state)
                        }
                        options={fieldOptions?.states ?? []}
                        optionsLoading={!fieldOptions}
                        placeholder="Pick state"
                        saving={fieldSaving}
                        onSave={(value) => saveWorkerField("state", value)}
                      />
                      <CandidateDetailResumeField
                        label="Resume file"
                        attached={resumeAttached}
                        resumeHref={`${base}/profile/resume/${id}`}
                      />
                    </div>
                  </div>

                  <div className={PROFILE_CARD_CLASS}>
                    <div className={PROFILE_CARD_HEADER_CLASS}>
                      <h2 className={PROFILE_CARD_TITLE_CLASS}>References</h2>
                    </div>
                    <div className={CANDIDATE_DETAIL_FIELDS_GRID_CLASS}>
                      <CandidateDetailReferenceField
                        label="Reference 1 (Name, Email, Phone, Relationship)"
                        displayValue={formatReferenceDisplay(data?.references?.[0])}
                        value={referenceToFormValue(data?.references?.[0])}
                        isMissing={referenceIsMissing(data?.references?.[0])}
                        saving={fieldSaving}
                        onSave={(value) => saveReference(0, value)}
                      />
                      <CandidateDetailReferenceField
                        label="Reference 2 (Name, Email, Phone, Relationship)"
                        displayValue={formatReferenceDisplay(data?.references?.[1])}
                        value={referenceToFormValue(data?.references?.[1])}
                        isMissing={referenceIsMissing(data?.references?.[1])}
                        saving={fieldSaving}
                        onSave={(value) => saveReference(1, value)}
                      />
                      <CandidateDetailReferenceField
                        label="Reference 3 (Name, Email, Phone, Relationship)"
                        displayValue={formatReferenceDisplay(data?.references?.[2])}
                        value={referenceToFormValue(data?.references?.[2])}
                        isMissing={referenceIsMissing(data?.references?.[2])}
                        saving={fieldSaving}
                        onSave={(value) => saveReference(2, value)}
                      />
                    </div>
                  </div>

                  <div className={PROFILE_CARD_CLASS}>
                    <div className={PROFILE_CARD_HEADER_CLASS}>
                      <h2 className={PROFILE_CARD_TITLE_CLASS}>Activity History</h2>
                    </div>
                    <div className="px-5 py-3">
                    <div>
                      {(data?.activity_history ?? []).length === 0 ? (
                        <div className="py-3 text-xs text-[#6B7280]">No activity history found.</div>
                      ) : (
                        (data?.activity_history ?? []).slice(0, 6).map((entry, idx) => {
                          const detailText =
                            formatActivityDetailSummary(entry.action, entry.details) ||
                            activityNoteSnippet(entry.details);
                          const actorLabel = entry.actor_name?.trim() || null;
                          return (
                          <div
                            key={entry.id ?? `history-${idx}`}
                            className={`flex items-start gap-3 py-2.5 ${idx < (data?.activity_history ?? []).slice(0, 6).length - 1 ? "border-b border-[#E5E7EB]" : ""}`}
                          >
                            <BrandedHistoryIcon className="mt-0.5 h-6 w-6 shrink-0" />
                            <div className="flex min-w-0 flex-1 flex-col gap-y-1">
                              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                                <div className="text-sm font-medium leading-5 text-[#012352]">
                                  {humanizeActivityAction(entry.action)}
                                  {actorLabel ? (
                                    <span className="ml-2 text-xs font-normal text-[#6B7280]">
                                      by {actorLabel}
                                    </span>
                                  ) : null}
                                </div>
                                <div className="text-[10px] leading-[15px] text-[#6B7280]">
                                  {formatRelative(entry.created_at)} • {formatDateTimeLabel(entry.created_at)}
                                </div>
                              </div>
                              {detailText ? (
                                <div className="text-xs leading-4 text-[#475569]">{detailText}</div>
                              ) : null}
                            </div>
                          </div>
                          );
                        })
                      )}
                    </div>
                    </div>
                  </div>
                </section>

                <section className="flex w-full min-w-0 flex-col gap-5">
                  <div className={PROFILE_CARD_CLASS}>
                      <div className={PROFILE_CARD_HEADER_CLASS}>
                        <h2 className={PROFILE_CARD_TITLE_CLASS}>Education</h2>
                        <button
                          type="button"
                          onClick={() => setShowUpdateEducationModal(true)}
                          className={PROFILE_ADD_LINK_CLASS}
                          aria-label="Add education"
                        >
                          + Add
                        </button>
                      </div>
                      <div className="space-y-3 px-5 pb-5 pt-4">
                        <div className="flex items-center gap-2 text-xs text-[#6B7280]">
                          <span>Source</span>
                          <span className="inline-flex h-7 min-w-[72px] items-center rounded-md border border-[#E5E7EB] bg-white px-2.5 text-[#334155]">
                            All
                          </span>
                        </div>
                        {educationItems.length > 0 ? (
                          <div className="space-y-2.5">
                            {educationItems.map((item, index) => {
                              const title =
                                item.institution?.trim() ||
                                workerProfileEducationTitle(
                                  { title: item.title ?? null, degree: item.degree ?? "" },
                                  `Education ${index + 1}`
                                );
                              const subtitle = [item.degree?.trim(), item.field?.trim()]
                                .filter(Boolean)
                                .join(" · ");
                              const graduated = item.end_date?.trim();
                              return (
                                <div
                                  key={`education-${index}-${title}`}
                                  className="flex items-start gap-3 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-3"
                                >
                                  <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-white text-[#64748B] ring-1 ring-[#E5E7EB]">
                                    <FileText className="h-4 w-4" aria-hidden />
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                                      <div className="min-w-0">
                                        <div className="truncate text-sm font-semibold text-[#0F172A]">
                                          {title}
                                        </div>
                                        {subtitle ? (
                                          <div className="mt-0.5 break-words text-xs text-[#64748B]">
                                            {subtitle}
                                          </div>
                                        ) : null}
                                      </div>
                                      {graduated ? (
                                        <div className="shrink-0 text-xs text-[#64748B]">
                                          Year Graduated {graduated}
                                        </div>
                                      ) : null}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="text-xs text-[#6B7280]">No education details on file yet.</div>
                        )}
                      </div>
                  </div>

                    <div className={PROFILE_CARD_CLASS}>
                      <div className={PROFILE_CARD_HEADER_CLASS}>
                        <h2 className={PROFILE_CARD_TITLE_CLASS}>Experience</h2>
                        <button
                          type="button"
                          onClick={() => setShowUpdateExperienceModal(true)}
                          className={PROFILE_ADD_LINK_CLASS}
                          aria-label="Add experience"
                        >
                          + Add
                        </button>
                      </div>
                      <div className="space-y-3 px-5 pb-5 pt-4">
                        <div className="flex items-center gap-2 text-xs text-[#6B7280]">
                          <span>Source</span>
                          <span className="inline-flex h-7 min-w-[72px] items-center rounded-md border border-[#E5E7EB] bg-white px-2.5 text-[#334155]">
                            All
                          </span>
                        </div>
                        {experienceItems.length > 0 ? (
                          <div className="space-y-2.5">
                            {experienceItems.map((item, index) => {
                              const title = workerProfileExperienceTitle(
                                {
                                  position: item.position ?? "",
                                  company: item.company ?? "",
                                },
                                `Experience ${index + 1}`
                              );
                              const bullets = experienceDescriptionBullets({
                                description: item.description ?? null,
                                achievements: item.achievements,
                              });
                              const meta = [
                                item.company?.trim(),
                                [item.start_date, item.end_date].filter(Boolean).join(" – "),
                                item.location?.trim(),
                              ]
                                .filter(Boolean)
                                .join(" · ");
                              return (
                                <div
                                  key={`experience-${index}-${title}`}
                                  className="flex items-start gap-3 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-3"
                                >
                                  <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-white text-[#64748B] ring-1 ring-[#E5E7EB]">
                                    <FileText className="h-4 w-4" aria-hidden />
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <div className="text-sm font-semibold text-[#0F172A]">{title}</div>
                                    {meta ? (
                                      <div className="mt-0.5 break-words text-xs text-[#64748B]">
                                        {meta}
                                      </div>
                                    ) : null}
                                    {bullets.length > 0 ? (
                                      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-[#475569]">
                                        {bullets.map((bullet) => (
                                          <li key={bullet} className="break-words">
                                            {bullet}
                                          </li>
                                        ))}
                                      </ul>
                                    ) : null}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="text-xs text-[#6B7280]">
                            No experience from resume parsing yet. Click + Add to enter roles.
                          </div>
                        )}
                      </div>
                    </div>

                    <div className={PROFILE_CARD_CLASS}>
                      <div className={PROFILE_CARD_HEADER_CLASS}>
                        <h2 className={PROFILE_CARD_TITLE_CLASS}>Skills</h2>
                        <button
                          type="button"
                          onClick={() => setShowAddSkillModal(true)}
                          aria-label="Add skill"
                          className={PROFILE_ADD_LINK_CLASS}
                        >
                          + Add
                        </button>
                      </div>
                      <div className="px-5 pb-5 pt-4">
                      <div className="text-xs text-[#6B7280]">Positions</div>
                      <div className="mt-2 break-words text-sm text-[#111827]">
                        {data?.skills?.positions?.length ? data.skills.positions.join(", ") : "N/A"}
                      </div>
                      <div className="mt-3 text-xs text-[#6B7280]">Skills</div>
                      <div className="mt-2">
                        {profileSkills.length > 0 ? (
                          <div className="flex flex-wrap gap-2">
                            {profileSkills.map((skill) => (
                              <span
                                key={skill.id}
                                className="inline-flex rounded-md bg-[#F1F5F9] px-2.5 py-1 text-xs font-medium text-[#334155]"
                              >
                                {skill.skill_name}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <div className="text-sm text-[#6B7280]">No skills added yet.</div>
                        )}
                      </div>
                      </div>
                    </div>

                    <div className={PROFILE_CARD_CLASS}>
                      <div className={PROFILE_CARD_HEADER_CLASS}>
                        <h2 className={`${PROFILE_CARD_TITLE_CLASS} min-w-0 truncate`}>
                          {profileTerms.facilities} Assigned
                        </h2>
                        {canAssignMoreFacilities ? (
                          <button
                            type="button"
                            onClick={() => setShowAssignFacilityModal(true)}
                            className={PROFILE_ADD_LINK_CLASS}
                          >
                            + Add
                          </button>
                        ) : (
                          <ProfileSectionNavLink
                            href={profileSectionLinks.facilities}
                            ariaLabel={`Open ${profileTerms.facility.toLowerCase()} assignments`}
                          />
                        )}
                      </div>
                      <div className="px-5 pb-5 pt-4">
                        <div className="min-w-0 text-xs text-[#6B7280]">
                          {data?.facilities_assigned?.length ? (
                            <div className="space-y-2">
                              {data.facilities_assigned.map((facility, index) => (
                                <div key={facility.assignment_id ?? `${facility.facility_name}-${index}`}>
                                  <div className="break-words text-sm font-medium text-[#111827]">
                                    {facility.facility_name || facility.shift_title || "Assignment"}
                                  </div>
                                  {facility.facility_address ? (
                                    <div className="mt-0.5 break-words text-xs text-[#6B7280]">
                                      {facility.facility_address}
                                    </div>
                                  ) : null}
                                </div>
                              ))}
                            </div>
                          ) : (
                            `This candidate is not added to ${profileTerms.facilities.toLowerCase()} yet`
                          )}
                        </div>
                      </div>
                    </div>

                    <div
                      className={PROFILE_CARD_CLASS}
                      style={{ minHeight: `${onboardingSectionMinHeight}px` }}
                    >
                      <div className={PROFILE_CARD_HEADER_CLASS}>
                        <h2 className={`${PROFILE_CARD_TITLE_CLASS} min-w-0 truncate`}>
                          Onboarding Progress
                          {visibleOnboardingSteps.length > 0 ? (
                            <span className="ml-2 inline-block text-xs font-normal text-[#6B7280]">
                              {
                                visibleOnboardingSteps.filter((step) => step.state === "complete")
                                  .length
                              }
                              /{visibleOnboardingSteps.length} (
                              {Math.round(
                                (visibleOnboardingSteps.filter((step) => step.state === "complete")
                                  .length /
                                  visibleOnboardingSteps.length) *
                                  100
                              )}
                              %)
                            </span>
                          ) : null}
                        </h2>
                        <span className="shrink-0 whitespace-nowrap rounded-full bg-[#DCFCE7] px-2.5 py-1 text-[10px] font-semibold leading-[15px] text-[#15803D]">
                          {onboardingCompleted ? "Completed" : "In Progress"}
                        </span>
                      </div>

                      <div className="p-3 sm:p-5">
                      {data?.onboardingSubmission?.submittedWithIncompleteSteps ? (
                        <div
                          role="status"
                          className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-900 sm:px-4"
                        >
                          <p className="font-semibold">Submitted with incomplete onboarding items</p>
                          {data.onboardingSubmission.incompleteStepLabels.length > 0 ? (
                            <p className="mt-1 break-words">
                              Missing: {data.onboardingSubmission.incompleteStepLabels.join(", ")}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                      <div className="relative space-y-0 text-xs text-gray-600">
                        <div className="absolute left-4 top-8 bottom-8 w-[2px] -translate-x-1/2 bg-[#E5E7EB]" />
                        {visibleOnboardingSteps.map((s, idx) => {
                          const isFirstPostHire =
                            showPostHireOnboardingSteps &&
                            s.phase === "post_hire" &&
                            visibleOnboardingSteps[idx - 1]?.phase !== "post_hire";
                          const stepNumber = idx + 1;
                          return (
                            <div key={s.id}>
                              {isFirstPostHire ? (
                                <div className="relative z-10 mb-1 ml-11 pt-2 text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                                  Post-hire steps
                                </div>
                              ) : null}
                              <div className="flex min-h-[64px] items-center gap-3 py-1 sm:min-h-[76px] sm:gap-4">
                                <div className="relative flex h-[64px] w-8 shrink-0 items-center justify-center sm:h-[76px]">
                                  {s.state === "complete" ? (
                                    <BrandedStepperCompleteIcon className="relative z-10 h-8 w-8" />
                                  ) : (
                                    <div className="relative z-10 grid h-8 w-8 place-items-center rounded-full border-[1.5px] border-[#D1D5DB] bg-white text-[13px] font-semibold leading-none tabular-nums text-[#9CA3AF]">
                                      {stepNumber}
                                    </div>
                                  )}
                                </div>
                                <div className="flex min-h-[64px] min-w-0 flex-1 flex-col justify-center gap-1 py-1 sm:min-h-[76px]">
                                  <div className="break-words text-[14px] font-semibold leading-5 text-[#111827]">
                                    {s.label}
                                  </div>
                                  {s.detail ? (
                                    <div className="break-words text-[12px] leading-5 text-[#6B7280]">
                                      {s.detail}
                                    </div>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                        {loading ? (
                          <div className="text-gray-600">Loading progress…</div>
                        ) : null}
                      </div>
                      {postHireOnboardingSteps.length > 0 ? (
                        <div className="mt-3 flex justify-end border-t border-[#EEF2F6] pt-3">
                          <button
                            type="button"
                            onClick={() =>
                              setShowPostHireOnboardingSteps((current) => !current)
                            }
                            className="text-xs font-semibold text-[color:var(--brand-primary,#BC8B41)] hover:underline"
                          >
                            {showPostHireOnboardingSteps
                              ? "View less"
                              : `View more (${postHireOnboardingSteps.length} post-hire)`}
                          </button>
                        </div>
                      ) : null}
                      </div>
                    </div>

                    <CandidateNotesPanel
                      workerId={id}
                      candidateName={candidateName}
                      layout="sidebar"
                    />

                    {/* Skill assessments / Remarks / Status History — not shown on Profile sidebar.
                    <div className={PROFILE_CARD_CLASS}>
                      <div className={PROFILE_CARD_HEADER_CLASS}>
                        <h2 className={PROFILE_CARD_TITLE_CLASS}>Skill assessments</h2>
                      </div>
                      <div className="px-5 py-4">
                      <div className="text-xs text-[#6B7280]">
                        Completed {data?.skillAssessments.completed ?? 0} of {data?.skillAssessments.total ?? 0}{" "}
                        tracked quizzes.
                      </div>
                      </div>
                    </div>

                  <div className={PROFILE_CARD_CLASS}>
                    <div className={PROFILE_CARD_HEADER_CLASS}>
                      <h2 className={PROFILE_CARD_TITLE_CLASS}>Remarks</h2>
                    </div>
                    <div className="px-5 py-4">
                    <div className="mb-4 text-xs text-[#6B7280]">For job recommendation</div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                      <button
                        type="button"
                        onClick={handleApproveForWork}
                        disabled={approvingForWork || !applicantId}
                        className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-[#0D9488] px-4 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60 sm:h-9 sm:w-auto"
                      >
                        {approvingForWork ? "Opening…" : approveAsWorkerLabel}
                      </button>
                      <button
                        type="button"
                        className="inline-flex h-10 w-full items-center justify-center rounded-lg border border-[#99D8D3] bg-white px-4 text-xs font-semibold text-[#0D9488] sm:h-9 sm:w-auto"
                      >
                        Reactivate
                      </button>
                      <Link
                        href="/admin_recruiter/new"
                        className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-[color:var(--brand-primary)] px-4 text-xs font-semibold text-white transition hover:brightness-95 sm:h-9 sm:w-auto"
                      >
                        Back to New list
                      </Link>
                    </div>
                    </div>
                  </div>

                  <CandidateStatusHistoryPanel workerId={id} layout="sidebar" />
                    */}
                </section>
              </div>
            </div>
              </>
            )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default withScreenCache("candidates", NewApplicantProfilePage, "NewApplicantProfilePage.data");
