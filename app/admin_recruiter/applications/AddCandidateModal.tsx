"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
} from "react";
import { Check, Loader2, X } from "lucide-react";
import type {
  AdminResumeNameReview,
  AdminResumeParsePreview,
} from "@/app/api/admin/add-candidate-from-resume/parse/route";
import BrandedUploadIcon from "@/app/components/BrandedUploadIcon";
import { BulkDataImport } from "@/app/admin_recruiter/components/BulkDataImport";
import BrandedSvgIcon from "@/app/components/BrandedSvgIcon";
import SuccessModal from "@/app/components/SuccessModal";
import ErrorModal from "@/app/components/ErrorModal";
import { useTenantBranding } from "@/app/components/tenant/TenantBrandingContext";
import { brandingToCssVars } from "@/lib/tenant/tenant-branding";
import ImportCandidatesModal from "@/app/admin_recruiter/applications/ImportCandidatesModal";
import SearchableSelectField from "@/app/tenant-onboarding/SearchableSelectField";
import { validateAddCandidateField } from "@/lib/jobs/add-candidate-validation";
import { PERSON_NAME_MAX_LENGTH, validatePersonName } from "@/lib/person-name";
import { validateResumeUploadFile } from "@/lib/resume/validate-resume-upload";
import { putResumeToSignedUrl } from "@/lib/resume/put-signed-resume";
import { buildWorkerResumeFileName } from "@/lib/resume/worker-resume-file-name";
import { readServiceAreaApiMessage, SERVICE_AREA_COPY } from "@/lib/service-area/copy";
import { locationFromFreeText, normalizeStateCode } from "@/lib/service-area/normalize";
import { useServiceAreaPreview } from "@/lib/service-area/use-service-area-preview";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { getStateCodeFromName, getStateNameFromCode } from "@/lib/us-state-names";
import { useMatchAnalysisProvider } from "@/app/admin_recruiter/applications/MatchAnalysisModelSelect";

type ResumeTab = "files" | "paste";

type ParseState = "idle" | "parsing" | "parsed" | "failed";

type StateRow = { code: string; name: string };

type JobLocationSource = {
  location?: string | null;
  facility?: string | null;
  facility_name?: string | null;
  postal_code?: string | null;
  worksite_city?: string | null;
  worksite_state?: string | null;
  worksite_postal_code?: string | null;
};

/** Resolve work city/state from the job worksite (not the resume address). */
function workLocationFromJob(job: JobLocationSource): {
  city: string;
  stateName: string;
  stateCode: string;
  postalCode: string;
} {
  const worksiteCity = String(job.worksite_city ?? "").trim();
  const worksiteStateCode = normalizeStateCode(job.worksite_state);
  if (worksiteCity && worksiteStateCode) {
    return {
      city: worksiteCity,
      stateCode: worksiteStateCode,
      stateName: getStateNameFromCode(worksiteStateCode) || worksiteStateCode,
      postalCode:
        String(job.worksite_postal_code ?? "").trim() ||
        String(job.postal_code ?? "").trim() ||
        "",
    };
  }

  const freeText =
    String(job.facility ?? "").trim() ||
    String(job.location ?? "").trim() ||
    String(job.facility_name ?? "").trim() ||
    "";
  const parsed = locationFromFreeText(
    freeText,
    job.worksite_postal_code || job.postal_code || null
  );
  const stateCode = normalizeStateCode(parsed.state);
  return {
    city: parsed.city,
    stateCode,
    stateName: stateCode ? getStateNameFromCode(stateCode) || stateCode : "",
    postalCode: parsed.postalCode || String(job.postal_code ?? "").trim() || "",
  };
}

const PARSE_FAILED_FALLBACK =
  "Resume parsing failed. A readable resume file or pasted resume text is required. You can correct the extracted fields below before adding the candidate.";
const MIN_PASTED_RESUME_LENGTH = 80;

export type AddCandidateJobOption = {
  id: string;
  title: string;
};

type AddCandidateModalProps = {
  open: boolean;
  onClose: () => void;
  jobId?: string;
  jobTitle?: string | null;
  /** Optional job worksite text used when the job record has no usable location. */
  jobLocation?: string | null;
  /** When set, shows a job picker as the first field (used on All candidates). */
  jobOptions?: AddCandidateJobOption[];
  onSuccess?: () => void;
};

const FIELD_LABEL_CLASS = "mb-1.5 block text-sm font-normal text-[#6B7280]";
const FIELD_INPUT_CLASS =
  "w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2.5 text-sm text-[#334155] outline-none transition placeholder:text-[#94A3B8] focus:border-[color:var(--brand-primary)] focus:ring-2 focus:ring-[color:color-mix(in_srgb,var(--brand-primary)_12%,transparent)]";

/** Build searchable labels; disambiguate duplicate job titles with a short id. */
function buildJobPickerLabels(options: AddCandidateJobOption[]): {
  labels: string[];
  labelById: Map<string, string>;
  idByLabel: Map<string, string>;
} {
  const titleCounts = new Map<string, number>();
  for (const option of options) {
    const title = option.title.trim() || "Untitled job";
    titleCounts.set(title, (titleCounts.get(title) ?? 0) + 1);
  }
  const labelById = new Map<string, string>();
  const idByLabel = new Map<string, string>();
  const labels: string[] = [];
  for (const option of options) {
    const title = option.title.trim() || "Untitled job";
    const label =
      (titleCounts.get(title) ?? 0) > 1
        ? `${title} (${option.id.slice(0, 8)})`
        : title;
    labelById.set(option.id, label);
    idByLabel.set(label, option.id);
    labels.push(label);
  }
  return { labels, labelById, idByLabel };
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const rounded = value >= 10 || unitIndex === 0 ? Math.round(value) : Number(value.toFixed(1));
  return `${rounded} ${units[unitIndex]}`;
}

function ResumeTabBar({
  activeTab,
  onChange,
}: {
  activeTab: ResumeTab;
  onChange: (tab: ResumeTab) => void;
}) {
  const tabs: { id: ResumeTab; label: string }[] = [
    { id: "files", label: "Select Files" },
    { id: "paste", label: "Paste Resume Text" },
  ];

  return (
    <div className="flex w-full rounded-lg bg-[#F1F5F9] p-1">
      {tabs.map((tab) => {
        const active = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={`flex-1 rounded-md px-3 py-2 text-sm font-medium transition ${
              active
                ? "border border-[#E2E8F0] bg-white text-[#334155] shadow-sm"
                : "border border-transparent text-[#64748B] hover:text-[#334155]"
            }`}
            aria-selected={active}
            role="tab"
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

function buildResumeTitle(firstName: string, lastName: string): string {
  if (!firstName.trim() && !lastName.trim()) return "";
  return buildWorkerResumeFileName({
    firstName,
    lastName,
    originalFileName: "resume.pdf",
  }).replace(/\.pdf$/i, "");
}

function ParseStatusBadge({ state }: { state: ParseState }) {
  if (state === "idle") return null;

  const styles: Record<Exclude<ParseState, "idle">, { label: string; className: string }> = {
    parsing: { label: "PARSING…", className: "border-[#CBD5E1] bg-[#F1F5F9] text-[#475569]" },
    parsed: { label: "PARSED", className: "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]" },
    failed: { label: "PARSE FAILED", className: "border-[#FCA5A5] bg-[#FEF2F2] text-[#B91C1C]" },
  };
  const { label, className } = styles[state];

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide ${className}`}
    >
      {label}
    </span>
  );
}

export default function AddCandidateModal({
  open,
  onClose,
  jobId = "",
  jobTitle,
  jobLocation = null,
  jobOptions,
  onSuccess,
}: AddCandidateModalProps) {
  const branding = useTenantBranding();
  const brandVars = brandingToCssVars(branding) as CSSProperties;
  const primaryColor = branding.primaryHex || "#BC8B41";
  const secondaryColor = branding.secondaryHex || "#012352";
  const [analysisProvider] = useMatchAnalysisProvider();

  const [activeTab, setActiveTab] = useState<ResumeTab>("files");
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [workCity, setWorkCity] = useState("");
  const [workState, setWorkState] = useState("");
  const [workPostalCode, setWorkPostalCode] = useState("");
  const [relocateToJobSite, setRelocateToJobSite] = useState(false);
  const [stateRows, setStateRows] = useState<StateRow[]>([]);
  const [stateOptions, setStateOptions] = useState<string[]>([]);
  const [cityOptions, setCityOptions] = useState<string[]>([]);
  const [locationLoading, setLocationLoading] = useState(false);
  const [citiesLoading, setCitiesLoading] = useState(false);
  const [jobLocationLoading, setJobLocationLoading] = useState(false);
  const [jobLocationError, setJobLocationError] = useState<string | null>(null);
  const [resumeTitle, setResumeTitle] = useState("");
  const [resumeText, setResumeText] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [bulkImportBusy, setBulkImportBusy] = useState(false);
  const [successOpen, setSuccessOpen] = useState(false);
  const [errorOpen, setErrorOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successCandidateName, setSuccessCandidateName] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [parseState, setParseState] = useState<ParseState>("idle");
  const [parsePreview, setParsePreview] = useState<AdminResumeParsePreview | null>(null);
  const [nameReview, setNameReview] = useState<AdminResumeNameReview | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [selectedJobId, setSelectedJobId] = useState("");
  const [jobError, setJobError] = useState<string | null>(null);

  const firstNameCheck = useMemo(
    () => validatePersonName(firstName, { label: "First name" }),
    [firstName]
  );
  const lastNameCheck = useMemo(
    () => validatePersonName(lastName, { label: "Last name" }),
    [lastName]
  );
  const nameNeedsReview = Boolean(nameReview?.needsReview && nameReview.rawExtract);
  const firstNameError =
    !firstNameCheck.ok && (firstName.trim() || nameNeedsReview) ? firstNameCheck.error : null;
  const lastNameError =
    !lastNameCheck.ok && (lastName.trim() || nameNeedsReview) ? lastNameCheck.error : null;

  const showJobPicker = Boolean(jobOptions?.length) && !jobId.trim();
  const effectiveJobId = (jobId.trim() || selectedJobId).trim();
  const jobPicker = useMemo(
    () => buildJobPickerLabels(jobOptions ?? []),
    [jobOptions]
  );
  const selectedJobLabel = selectedJobId
    ? jobPicker.labelById.get(selectedJobId) ?? ""
    : "";
  const effectiveJobTitle =
    jobTitle?.trim() ||
    jobOptions?.find((option) => option.id === effectiveJobId)?.title ||
    null;

  const fileInputRef = useRef<HTMLInputElement>(null);
  /** Ignore responses from parses the recruiter has already superseded. */
  const parseRequestRef = useRef(0);
  const stagedResumeRef = useRef<{ file: File; path: string } | null>(null);
  /** Track the delayed onSuccess callback so we can clear it if modal closes early */
  const successCallbackTimeoutRef = useRef<number | null>(null);
  /** Track if onSuccess has already been called to avoid calling twice */
  const successCallbackFiredRef = useRef(false);
  /** Track when the upload completed so we can ensure minimum delay before refresh */
  const uploadCompletedAtRef = useRef<number>(0);

  const stageResume = useCallback(async (file: File) => {
    if (stagedResumeRef.current?.file === file) return stagedResumeRef.current.path;
    const response = await fetch("/api/admin/add-candidate-from-resume/upload", {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileName: file.name, fileSizeBytes: file.size, contentType: file.type }),
    });
    const payload = await response.json();
    if (!response.ok || !payload.uploadUrl || !payload.objectPath) {
      throw new Error(payload.error || "Could not start resume upload.");
    }
    await putResumeToSignedUrl(payload.uploadUrl, file);
    stagedResumeRef.current = { file, path: payload.objectPath };
    return payload.objectPath as string;
  }, []);
  const parseAbortRef = useRef<AbortController | null>(null);
  const modalBodyRef = useRef<HTMLDivElement>(null);
  const workLocationAlertRef = useRef<HTMLParagraphElement>(null);
  /** Last worksite loaded from the job, restored for each new candidate. */
  const jobWorkLocationRef = useRef<ReturnType<typeof workLocationFromJob> | null>(null);

  const resetParse = useCallback(() => {
    parseRequestRef.current += 1;
    parseAbortRef.current?.abort();
    parseAbortRef.current = null;
    setParseState("idle");
    setParsePreview(null);
    setNameReview(null);
    setParseError(null);
    setFirstName("");
    setLastName("");
    setEmail("");
    setPhone("");
  }, []);

  const resetCandidateEntry = useCallback(() => {
    setResumeFile(null);
    setResumeTitle("");
    setResumeText("");
    setFileError(null);
    setPasteError(null);
    setDragActive(false);
    const jobLocationDefaults = jobWorkLocationRef.current;
    setWorkCity(jobLocationDefaults?.city ?? "");
    setWorkState(jobLocationDefaults?.stateName ?? "");
    setWorkPostalCode(jobLocationDefaults?.postalCode ?? "");
    setRelocateToJobSite(false);
    resetParse();
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, [resetParse]);

  const resetForm = useCallback(() => {
    setActiveTab("files");
    setSelectedJobId("");
    setJobError(null);
    jobWorkLocationRef.current = null;
    resetCandidateEntry();
  }, [resetCandidateEntry]);

  const applyJobWorkLocation = useCallback((job: JobLocationSource) => {
    const next = workLocationFromJob(job);
    jobWorkLocationRef.current = next;
    setWorkCity(next.city);
    setWorkState(next.stateName);
    setWorkPostalCode(next.postalCode);
  }, []);

  useEffect(() => {
    if (!open) return;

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
  }, [open]);

  const selectedStateCode = useMemo(() => {
    const fromRows = stateRows.find((row) => row.name === workState)?.code;
    if (fromRows) return fromRows;
    const fromName = getStateCodeFromName(workState);
    if (fromName) return fromName;
    const trimmed = workState.trim().toUpperCase();
    if (trimmed.length === 2 && getStateNameFromCode(trimmed)) return trimmed;
    return "";
  }, [workState, stateRows]);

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

  useEffect(() => {
    setJobLocationError(null);
    if (!open || !effectiveJobId) {
      if (!effectiveJobId) {
        jobWorkLocationRef.current = null;
        setWorkCity("");
        setWorkState("");
        setWorkPostalCode("");
      }
      setJobLocationLoading(false);
      return;
    }

    let active = true;
    const controller = new AbortController();
    setJobLocationLoading(true);
    void (async () => {
      try {
        const response = await fetch(`/api/admin/jobs/${encodeURIComponent(effectiveJobId)}`, {
          cache: "no-store",
          credentials: "include",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        });
        const payload = (await response.json().catch(() => ({}))) as {
          job?: JobLocationSource;
        };
        if (!active) return;
        const fallbackLocation = String(jobLocation ?? "").trim();
        if (response.ok && payload.job) {
          applyJobWorkLocation({
            ...payload.job,
            location: payload.job.location || fallbackLocation || null,
          });
        } else if (fallbackLocation) {
          applyJobWorkLocation({ location: fallbackLocation });
        }
        if (!response.ok || !payload.job) {
          setJobLocationError("Could not load the job location. Confirm the work state and city below.");
        }
      } catch {
        // Keep manual entry available if job location cannot be loaded.
        const fallbackLocation = String(jobLocation ?? "").trim();
        if (active && fallbackLocation) applyJobWorkLocation({ location: fallbackLocation });
        if (active) setJobLocationError("Could not load the job location. Confirm the work state and city below.");
      } finally {
        if (active) setJobLocationLoading(false);
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [open, effectiveJobId, jobLocation, applyJobWorkLocation]);

  const effectiveCityOptions = useMemo(() => {
    const current = workCity.trim();
    if (!current || cityOptions.includes(current)) return cityOptions;
    return [...cityOptions, current].sort((a, b) => a.localeCompare(b));
  }, [workCity, cityOptions]);

  const effectiveStateOptions = useMemo(() => {
    const current = workState.trim();
    if (!current) return stateOptions;
    if (stateOptions.includes(current)) return stateOptions;
    const fromCode = getStateNameFromCode(current);
    if (fromCode && stateOptions.includes(fromCode)) return stateOptions;
    return [...stateOptions, fromCode || current].sort((a, b) => a.localeCompare(b));
  }, [workState, stateOptions]);

  const displayStateValue = useMemo(() => {
    const raw = workState.trim();
    if (!raw) return "";
    if (stateOptions.includes(raw) || effectiveStateOptions.includes(raw)) return raw;
    const fromCode = getStateNameFromCode(raw);
    if (fromCode && (stateOptions.includes(fromCode) || effectiveStateOptions.includes(fromCode))) {
      return fromCode;
    }
    return raw;
  }, [effectiveStateOptions, workState, stateOptions]);

  const stateOptionsUnavailable = !locationLoading && stateOptions.length === 0;
  const resolvedWorkStateCode = useMemo(() => {
    return (
      selectedStateCode ||
      getStateCodeFromName(workState) ||
      normalizeStateCode(workState) ||
      ""
    );
  }, [selectedStateCode, workState]);

  const runParse = useCallback(
    async (source: { file?: File | null; text?: string; title?: string }) => {
      const requestId = parseRequestRef.current + 1;
      parseRequestRef.current = requestId;
      parseAbortRef.current?.abort();
      const controller = new AbortController();
      parseAbortRef.current = controller;
      setParseState("parsing");
      setParsePreview(null);
      setNameReview(null);
      setParseError(null);
      setFirstName("");
      setLastName("");
      setEmail("");
      setPhone("");

      try {
        const form = new FormData();
        if (source.file) {
          if (source.file.size > 4 * 1024 * 1024) {
            form.set("resumeObjectPath", await stageResume(source.file));
          } else {
            form.set("resume", source.file);
          }
        } else {
          form.set("resumeText", (source.text ?? "").trim());
          if (source.title?.trim()) form.set("resumeTitle", source.title.trim());
        }

        const response = await fetch("/api/admin/add-candidate-from-resume/parse", {
          method: "POST",
          credentials: "include",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
          body: form,
        });
        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
          warning?: string | null;
          qualityOk?: boolean;
          parsed?: AdminResumeParsePreview;
          nameReview?: AdminResumeNameReview;
          extractedText?: string | null;
        };
        if (parseRequestRef.current !== requestId) return;

        const preview = payload.parsed ?? null;
        setNameReview(payload.nameReview ?? null);
        if (preview) {
          setParsePreview(preview);
          setFirstName(preview.firstName ?? "");
          setLastName(preview.lastName ?? "");
          setEmail(preview.email ?? "");
          setPhone(preview.phone ?? "");
          const autoTitle = buildResumeTitle(preview.firstName ?? "", preview.lastName ?? "");
          if (autoTitle && !source.title?.trim() && !payload.nameReview?.needsReview) setResumeTitle(autoTitle);
          const extracted = payload.extractedText?.trim() || source.text?.trim() || "";
          if (source.file && extracted) {
            setResumeText(extracted);
          } else if (source.text?.trim()) {
            setResumeText(source.text.trim());
          }
        }

        const hasIdentity = Boolean(
          preview?.firstName?.trim() && preview?.lastName?.trim() && preview?.email?.trim()
        );
        if (response.ok && hasIdentity && payload.qualityOk !== false) {
          setParseState("parsed");
          return;
        }

        setParseState("failed");
        setParseError(
          payload.warning?.trim() || payload.error?.trim() || PARSE_FAILED_FALLBACK
        );
      } catch {
        if (parseRequestRef.current !== requestId) return;
        setParseState("failed");
        setParseError("Could not parse the resume. Please check your connection and try again.");
      }
    },
    [stageResume]
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !uploading && !successOpen && !errorOpen) {
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [open, uploading, successOpen, errorOpen, onClose]);

  useEffect(() => {
    if (!open) resetForm();
  }, [open, resetForm]);

  function handleClose() {
    if (uploading || bulkImportBusy || importOpen) return;
    resetForm();
    onClose();
  }

  function validateAndSetFile(file: File | null) {
    resetParse();
    if (!file) {
      setResumeFile(null);
      setFileError(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    const validationError = validateResumeUploadFile({
      name: file.name,
      type: file.type,
      size: file.size,
    });
    if (validationError) {
      setResumeFile(null);
      setFileError(validationError);
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".doc")) {
      setResumeFile(null);
      setFileError(
        "Legacy .doc files are not supported. Please save the resume as .docx or PDF."
      );
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    setResumeFile(file);
    setFileError(null);
    void runParse({ file });
  }

  function handleParsePastedResume() {
    const text = resumeText.trim();
    if (!text) {
      setPasteError("Please paste resume text.");
      return;
    }
    if (text.length < MIN_PASTED_RESUME_LENGTH) {
      setPasteError(
        "Resume text is too short. Please paste the full resume with work history or contact details."
      );
      return;
    }
    setPasteError(null);
    void runParse({ text, title: resumeTitle });
  }

  function handleDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    setDragActive(true);
  }

  function handleDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    setDragActive(false);
  }

  function selectResumeFiles(files: FileList | null) {
    if (files && files.length > 1) {
      validateAndSetFile(null);
      setFileError("Upload one resume at a time. Please select a single PDF or DOCX file.");
      return;
    }
    validateAndSetFile(files?.[0] ?? null);
  }

  function handleDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    setDragActive(false);
    selectResumeFiles(event.dataTransfer.files);
  }

  async function handleUpload() {
    if (uploading) return;
    setFileError(null);
    setPasteError(null);

    if (!effectiveJobId) {
      const message = "Select a job before adding a candidate.";
      if (showJobPicker) {
        setJobError(message);
      } else {
        setErrorMessage(message);
        setErrorOpen(true);
      }
      return;
    }
    setJobError(null);

    if (parseState === "parsing") {
      const message = "Please wait for the resume to finish parsing.";
      if (activeTab === "files") setFileError(message);
      else setPasteError(message);
      return;
    }

    const uploadFromFile = Boolean(resumeFile);
    if (uploadFromFile) {
      if (!resumeFile) {
        setFileError("Please select a resume file to upload.");
        return;
      }
    } else {
      const text = resumeText.trim();
      if (!text) {
        setPasteError("Please paste resume text.");
        return;
      }
      if (text.length < MIN_PASTED_RESUME_LENGTH) {
        setPasteError(
          "Resume text is too short. Please paste the full resume with work history or contact details."
        );
        return;
      }
    }

    const nameError =
      (!firstNameCheck.ok && firstNameCheck.error) || (!lastNameCheck.ok && lastNameCheck.error) || null;
    const emailError = validateAddCandidateField("email", { email });
    const phoneError = validateAddCandidateField("phone", { phone });
    if (nameError || emailError || phoneError) {
      const message = nameError || emailError || phoneError || "Fill in the candidate name and email.";
      if (uploadFromFile) setFileError(message);
      else setPasteError(message);
      return;
    }
    if (!workCity.trim() || !resolvedWorkStateCode) {
      const message = "Where will they work this assignment?";
      if (uploadFromFile) setFileError(message);
      else setPasteError(message);
      return;
    }

    setUploading(true);
    try {
      const form = new FormData();
      form.set("jobId", effectiveJobId);
      if (resumeFile) {
        if (resumeFile.size > 4 * 1024 * 1024) {
          form.set("resumeObjectPath", await stageResume(resumeFile));
        } else {
          form.set("resume", resumeFile);
        }
      } else {
        form.set("resumeText", resumeText.trim());
        if (resumeTitle.trim()) form.set("resumeTitle", resumeTitle.trim());
      }
      if (firstNameCheck.ok) form.set("firstName", firstNameCheck.value);
      if (lastNameCheck.ok) form.set("lastName", lastNameCheck.value);
      if (email.trim()) form.set("email", email.trim());
      if (phone.trim()) form.set("phone", phone.trim());
      if (parsePreview) form.set("reviewedResume", JSON.stringify(parsePreview));
      if (workCity.trim()) form.set("workCity", workCity.trim());
      if (resolvedWorkStateCode) form.set("workState", resolvedWorkStateCode);
      if (workPostalCode.trim()) form.set("workPostalCode", workPostalCode.trim());
      form.set("relocateToJobSite", relocateToJobSite ? "true" : "false");
      form.set("analysisProvider", analysisProvider);

      const response = await fetch("/api/admin/add-candidate-from-resume", {
        method: "POST",
        body: form,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(readServiceAreaApiMessage(payload, "Failed to add candidate", { staff: true }));
      }

      const candidateName =
        typeof payload.candidateName === "string" ? payload.candidateName.trim() : "";
      setSuccessCandidateName(candidateName);
      resetCandidateEntry();
      setSuccessOpen(true);
      
      // Record when the upload completed
      uploadCompletedAtRef.current = Date.now();
      
      // Ensure database changes are fully committed before refreshing the list
      // Delay helps avoid race conditions with database replication or caching
      if (onSuccess) {
        // Clear any existing timeout
        if (successCallbackTimeoutRef.current !== null) {
          window.clearTimeout(successCallbackTimeoutRef.current);
        }
        successCallbackFiredRef.current = false;
        // Store the timeout ID so we can clear it if user closes modal early
        successCallbackTimeoutRef.current = window.setTimeout(() => {
          successCallbackTimeoutRef.current = null;
          successCallbackFiredRef.current = true;
          onSuccess();
        }, 500); // 500ms delay for DB commit
      }
    } catch (uploadError) {
      setErrorMessage(
        uploadError instanceof Error ? uploadError.message : "Failed to add candidate"
      );
      setErrorOpen(true);
    } finally {
      setUploading(false);
    }
  }

  function handleSuccessDismiss() {
    setSuccessOpen(false);
    
    // Clear the delayed onSuccess timeout if it hasn't fired yet
    if (successCallbackTimeoutRef.current !== null) {
      window.clearTimeout(successCallbackTimeoutRef.current);
      successCallbackTimeoutRef.current = null;
    }
    
    // Always trigger a refresh when closing
    if (onSuccess && !successCallbackFiredRef.current) {
      successCallbackFiredRef.current = true;
      
      const timeSinceUpload = Date.now() - uploadCompletedAtRef.current;
      const MIN_DELAY = 500; // Minimum 500ms to ensure DB commit
      
      if (timeSinceUpload >= MIN_DELAY) {
        // Enough time has passed, call immediately and close
        onSuccess();
        resetForm();
        onClose();
      } else {
        // Not enough time, wait before calling onSuccess and closing
        const remainingDelay = MIN_DELAY - timeSinceUpload;
        setTimeout(() => {
          onSuccess();
          resetForm();
          onClose();
        }, remainingDelay);
        // Modal success popup closes immediately but main modal stays open briefly
      }
    } else {
      // Already called or no callback
      resetForm();
      onClose();
    }
  }

  function handleAddAnother() {
    setSuccessOpen(false);
    resetCandidateEntry();
  }

  const hasResumeSource =
    Boolean(resumeFile) || resumeText.trim().length >= MIN_PASTED_RESUME_LENGTH;
  const hasIdentity = Boolean(firstName.trim() && lastName.trim() && email.trim());
  const showIdentityFields =
    parseState !== "parsing" &&
    hasResumeSource &&
    (parseState === "parsed" || parseState === "failed" || hasIdentity);
  const workLocation = useMemo(
    () =>
      workCity.trim() && resolvedWorkStateCode
        ? {
            city: workCity.trim(),
            state: resolvedWorkStateCode,
            postalCode: workPostalCode.trim() || undefined,
            locationType: "onsite" as const,
            relocateToJobSite,
          }
        : null,
    [relocateToJobSite, resolvedWorkStateCode, workCity, workPostalCode]
  );
  const workLocationPreview = useServiceAreaPreview(workLocation, "attach_candidate", {
    jobId: effectiveJobId || null,
    enabled: Boolean(effectiveJobId && workLocation),
  });
  const uploadBlockedReason = uploading ? "Uploading candidate…"
    : parseState === "parsing" ? "Please wait for the resume to finish parsing."
    : !hasResumeSource ? "Upload a resume or paste the full resume text."
    : !firstNameCheck.ok ? firstNameCheck.error
    : !lastNameCheck.ok ? lastNameCheck.error
    : validateAddCandidateField("email", { email })
      || validateAddCandidateField("phone", { phone })
      || (!effectiveJobId ? "Select a job for this candidate."
        : !workLocation ? "Where will they work this assignment?"
        : workLocationPreview.loading ? "Checking the assignment location…"
        : !workLocationPreview.allowed ? workLocationPreview.message || SERVICE_AREA_COPY.location_not_enabled
        : null);
  const canUpload = !uploadBlockedReason && !bulkImportBusy;

  useEffect(() => {
    if (!open || !showIdentityFields || workLocationPreview.loading) return;
    const message = workLocationPreview.message?.trim();
    if (!message) return;

    const scrollToAlert = () => {
      const alertEl = workLocationAlertRef.current;
      const bodyEl = modalBodyRef.current;
      if (bodyEl && alertEl) {
        const top =
          alertEl.offsetTop - Math.max(16, bodyEl.clientHeight - alertEl.offsetHeight - 32);
        bodyEl.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
        return;
      }
      if (bodyEl) {
        bodyEl.scrollTo({ top: bodyEl.scrollHeight, behavior: "smooth" });
      }
    };

    let timeoutId = 0;
    const frame = window.requestAnimationFrame(() => {
      scrollToAlert();
      timeoutId = window.setTimeout(scrollToAlert, 50);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (timeoutId) window.clearTimeout(timeoutId);
    };
  }, [
    open,
    showIdentityFields,
    workLocationPreview.loading,
    workLocationPreview.message,
  ]);

  if (!open && !successOpen && !errorOpen && !uploading && !importOpen) return null;

  return (
    <>
      {open ? (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/40 p-4"
          role="presentation"
          onClick={handleClose}
          style={brandVars}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-candidates-modal-title"
            className="relative flex max-h-[min(92vh,880px)] w-full max-w-[560px] flex-col overflow-hidden rounded-[20px] border border-[#E5E7EB] bg-white shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#E5E7EB] px-6 py-5">
              <h2
                id="add-candidates-modal-title"
                className="text-xl font-semibold leading-7 text-[#101828]"
              >
                Add Candidates
              </h2>
              <button
                type="button"
                onClick={handleClose}
                disabled={uploading || bulkImportBusy}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#101828] text-white transition hover:brightness-110 disabled:opacity-60"
                aria-label="Close"
              >
                <X className="h-3 w-3" strokeWidth={2.5} />
              </button>
            </div>

            <div
              ref={modalBodyRef}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5"
            >
              {showJobPicker ? (
                <div className="mb-4">
                  <SearchableSelectField
                    label="Select a job"
                    required
                    dense
                    disabled={uploading || bulkImportBusy}
                    value={selectedJobLabel}
                    onChange={(label) => {
                      setSelectedJobId(jobPicker.idByLabel.get(label) ?? "");
                      setJobError(null);
                    }}
                    placeholder="Select a job"
                    searchPlaceholder="Search jobs by title"
                    options={jobPicker.labels}
                    emptyMessage="No jobs found. Try another search."
                    error={jobError}
                  />
                </div>
              ) : effectiveJobTitle ? (
                <p className="mb-2 text-sm text-[#64748B]">
                  Adding candidate for{" "}
                  <span className="font-medium text-[#334155]">{effectiveJobTitle}</span>
                </p>
              ) : null}
              <p className="mb-4 text-sm text-[#64748B]">
                Review one résumé below, bulk import resumes or CSV, or import existing candidates from your talent database.
              </p>
              <BulkDataImport kind="candidates" jobId={effectiveJobId} onSuccess={onSuccess} onBusyChange={setBulkImportBusy} />

              <button
                type="button"
                disabled={uploading || !effectiveJobId}
                onClick={() => setImportOpen(true)}
                className="mb-4 inline-flex h-10 w-full items-center justify-center rounded-lg border px-4 text-sm font-medium transition hover:bg-[#F8FAFC] disabled:opacity-60"
                style={{ borderColor: primaryColor, color: primaryColor }}
              >
                Import Candidates
              </button>

              <ResumeTabBar
                activeTab={activeTab}
                onChange={(tab) => {
                  setActiveTab(tab);
                  setFileError(null);
                  setPasteError(null);
                }}
              />

              <div className="mt-5">
                {activeTab === "files" ? (
                  <div
                    className={`rounded-[10px] border-2 border-dashed bg-white p-4 transition ${
                      fileError || parseState === "failed"
                        ? "border-[#FCA5A5]"
                        : dragActive
                          ? "border-[color:var(--brand-primary)] bg-[color:color-mix(in_srgb,var(--brand-primary)_6%,white)]"
                          : "border-[color:var(--brand-primary)]"
                    }`}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                  >
                    {resumeFile ? (
                      <div className="flex items-center justify-between gap-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-[#E2E8F0] bg-white">
                            <BrandedSvgIcon
                              src="/icons/pdf-icon.svg"
                              className="h-5 w-5"
                              color={primaryColor}
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-[#334155]">
                              {resumeFile.name}
                            </p>
                            <div className="flex items-center gap-2">
                              <p className="text-xs text-[#64748B]">
                                {formatBytes(resumeFile.size)}
                              </p>
                              <ParseStatusBadge state={parseState} />
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="rounded-md p-1 transition hover:bg-[color:var(--brand-primary)]/10"
                          aria-label="Remove uploaded resume"
                          onClick={() => validateAndSetFile(null)}
                          disabled={uploading || parseState === "parsing"}
                        >
                          <BrandedSvgIcon
                            src="/icons/delete-icon.svg"
                            className="h-6 w-6"
                            color={primaryColor}
                          />
                        </button>
                      </div>
                    ) : (
                      <label
                        htmlFor="add-candidate-resume-file"
                        className="flex cursor-pointer flex-col items-center justify-center py-4 text-center"
                      >
                        <BrandedUploadIcon primaryHex={primaryColor} className="h-9 w-9" />
                        <p className="mt-4 text-center text-sm font-medium leading-5 text-[#334155] sm:text-base sm:leading-6">
                          Drag your file(s) to start uploading
                        </p>
                        <div className="my-4 flex w-full max-w-[320px] items-center gap-3">
                          <div className="h-px flex-1 bg-[#CBD5E1]" aria-hidden />
                          <span className="text-sm font-medium leading-5 text-[#64748B]">OR</span>
                          <div className="h-px flex-1 bg-[#CBD5E1]" aria-hidden />
                        </div>
                        <span
                          className="inline-flex h-8 w-fit items-center justify-center rounded-lg border bg-white px-3 text-sm font-medium leading-5 transition hover:bg-[#F8FAFC]"
                          style={{ borderColor: primaryColor, color: primaryColor }}
                        >
                          Browse file
                        </span>
                        <p className="mt-4 text-xs leading-4 text-[#6B7280]">
                          One PDF or DOCX resume, up to 5 MB
                        </p>
                      </label>
                    )}
                    <input
                      ref={fileInputRef}
                      id="add-candidate-resume-file"
                      aria-label="Upload a single resume"
                      type="file"
                      accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                      className="sr-only"
                      disabled={uploading || bulkImportBusy}
                      onChange={(event) => {
                        selectResumeFiles(event.target.files);
                      }}
                    />
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <label className={FIELD_LABEL_CLASS} htmlFor="add-candidate-resume-title">
                        Resume Title
                      </label>
                      <input
                        id="add-candidate-resume-title"
                        className={`${FIELD_INPUT_CLASS} h-10`}
                        placeholder="Resume title"
                        value={resumeTitle}
                        onChange={(event) => setResumeTitle(event.target.value)}
                        disabled={uploading || bulkImportBusy}
                      />
                    </div>
                    <div>
                      <label className={FIELD_LABEL_CLASS} htmlFor="add-candidate-resume-text">
                        Resume
                      </label>
                      <textarea
                        id="add-candidate-resume-text"
                        className={`${FIELD_INPUT_CLASS} min-h-[220px] resize-y`}
                        placeholder="Paste resume text here..."
                        value={resumeText}
                        onChange={(event) => {
                          setResumeText(event.target.value);
                          setPasteError(null);
                          if (parseState !== "idle") resetParse();
                        }}
                        disabled={uploading || bulkImportBusy}
                      />
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={handleParsePastedResume}
                        disabled={uploading || parseState === "parsing" || !resumeText.trim()}
                        className="inline-flex h-9 items-center justify-center rounded-lg border bg-white px-4 text-sm font-medium transition hover:bg-[#F8FAFC] disabled:opacity-60"
                        style={{ borderColor: primaryColor, color: primaryColor }}
                      >
                        {parseState === "parsing" ? "Parsing…" : "Parse resume text"}
                      </button>
                      <ParseStatusBadge state={parseState} />
                    </div>
                  </div>
                )}

                {parseState === "parsing" ? (
                  <p className="mt-3 flex items-center gap-2 text-xs text-[#64748B]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    Parsing resume to read the candidate details…
                  </p>
                ) : null}

                {parseState === "failed" && parseError ? (
                  <p className="mt-3 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]">
                    {parseError} Fill in any missing details below to continue.
                  </p>
                ) : null}

                {fileError ? <p className="mt-2 text-xs text-[#B91C1C]">{fileError}</p> : null}
                {pasteError ? <p className="mt-2 text-xs text-[#B91C1C]">{pasteError}</p> : null}
              </div>

              {showIdentityFields ? (
                <div className="mt-5 border-t border-[#E5E7EB] pt-5">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-[#334155]">Candidate details</p>
                    {parsePreview?.jobRole ? (
                      <p className="truncate text-xs text-[#64748B]">{parsePreview.jobRole}</p>
                    ) : null}
                  </div>
                  {parsePreview?.location ? <p className="mb-3 text-xs text-[#64748B]">Candidate location from resume: {parsePreview.location}</p> : null}
                  {parsePreview && (parsePreview.address1 || parsePreview.address2 || parsePreview.zip) ? (
                    <p className="mb-3 text-xs text-[#64748B]">Candidate street/postal address from resume: {[parsePreview.address1, parsePreview.address2, parsePreview.zip].filter(Boolean).join(", ")}</p>
                  ) : null}
                  {parsePreview && (parsePreview.summary || parsePreview.skills?.length || parsePreview.experience?.length || parsePreview.education?.length) ? (
                    <details className="mb-4 rounded-lg border border-[#E5E7EB] p-3 text-xs text-[#334155]">
                      <summary className="cursor-pointer font-medium">Parsed resume details</summary>
                      {parsePreview.summary ? <p className="mt-2 whitespace-pre-wrap">{parsePreview.summary}</p> : null}
                      {parsePreview.skills?.length ? <p className="mt-2"><strong>Skills:</strong> {parsePreview.skills.join(", ")}</p> : null}
                      {parsePreview.experience?.length ? <div className="mt-2"><strong>Experience</strong><ul className="mt-1 space-y-2">{parsePreview.experience.map((item, index) => <li key={index}><p>{[item.position, item.company, item.start_date, item.end_date].filter(Boolean).join(" · ")}</p>{item.description ? <p className="whitespace-pre-wrap">{item.description}</p> : null}</li>)}</ul></div> : null}
                      {parsePreview.education?.length ? <div className="mt-2"><strong>Education</strong><ul>{parsePreview.education.map((item, index) => <li key={index}>{[item.degree, item.field, item.institution, item.end_date].filter(Boolean).join(" · ")}</li>)}</ul></div> : null}
                    </details>
                  ) : null}
                  {nameNeedsReview && nameReview ? (
                    <div
                      role="alert"
                      className="mb-4 rounded-lg border border-[#FCD34D] bg-[#FFFBEB] px-3 py-2.5 text-xs text-[#92400E]"
                    >
                      <p className="font-medium">{nameReview.message}</p>
                      <p className="mt-1 break-all">
                        Extracted from resume: <span className="font-mono">{nameReview.rawExtract}</span>
                      </p>
                      <button
                        type="button"
                        className="mt-2 font-medium text-[#92400E] underline underline-offset-2 disabled:opacity-50"
                        onClick={() => {
                          setFirstName("");
                          setLastName("");
                        }}
                        disabled={uploading || bulkImportBusy}
                      >
                        Clear extracted names
                      </button>
                    </div>
                  ) : null}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className={FIELD_LABEL_CLASS} htmlFor="add-candidate-first-name">
                        First name <span className="text-[#B91C1C]">*</span>
                      </label>
                      <input
                        id="add-candidate-first-name"
                        className={`${FIELD_INPUT_CLASS} h-10 ${firstNameError ? "border-[#F87171]" : ""}`}
                        placeholder="First name"
                        value={firstName}
                        onChange={(event) => setFirstName(event.target.value)}
                        disabled={uploading || bulkImportBusy}
                        autoComplete="given-name"
                        aria-invalid={Boolean(firstNameError)}
                        aria-describedby={firstNameError ? "add-candidate-first-name-error" : undefined}
                      />
                      {firstNameError ? (
                        <p id="add-candidate-first-name-error" className="mt-1 text-xs text-[#B91C1C]">
                          {firstNameError}
                        </p>
                      ) : null}
                    </div>
                    <div>
                      <label className={FIELD_LABEL_CLASS} htmlFor="add-candidate-last-name">
                        Last name <span className="text-[#B91C1C]">*</span>
                      </label>
                      <input
                        id="add-candidate-last-name"
                        className={`${FIELD_INPUT_CLASS} h-10 ${lastNameError ? "border-[#F87171]" : ""}`}
                        placeholder="Last name"
                        value={lastName}
                        onChange={(event) => setLastName(event.target.value)}
                        disabled={uploading || bulkImportBusy}
                        autoComplete="family-name"
                        aria-invalid={Boolean(lastNameError)}
                        aria-describedby={lastNameError ? "add-candidate-last-name-error" : undefined}
                      />
                      {lastNameError ? (
                        <p id="add-candidate-last-name-error" className="mt-1 text-xs text-[#B91C1C]">
                          {lastNameError}
                        </p>
                      ) : null}
                    </div>
                    <div>
                      <label className={FIELD_LABEL_CLASS} htmlFor="add-candidate-email">
                        Email
                      </label>
                      <input
                        id="add-candidate-email"
                        className={`${FIELD_INPUT_CLASS} h-10`}
                        placeholder="Email"
                        type="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        disabled={uploading || bulkImportBusy}
                        autoComplete="email"
                      />
                    </div>
                    <div>
                      <label className={FIELD_LABEL_CLASS} htmlFor="add-candidate-phone">
                        Phone
                      </label>
                      <input
                        id="add-candidate-phone"
                        className={`${FIELD_INPUT_CLASS} h-10`}
                        placeholder="Phone"
                        type="tel"
                        value={phone}
                        onChange={(event) => setPhone(event.target.value)}
                        disabled={uploading || bulkImportBusy}
                        autoComplete="tel"
                        aria-invalid={Boolean(phone && validateAddCandidateField("phone", { phone }))}
                      />
                      {phone && validateAddCandidateField("phone", { phone }) ? <p role="alert" className="mt-1 text-xs text-red-600">{validateAddCandidateField("phone", { phone })}</p> : null}
                    </div>
                    <div className="sm:col-span-2">
                      <p className="text-sm font-medium text-[#0F172A]">
                        Where will they work this assignment?
                      </p>
                      <p className="mt-1 text-xs text-[#64748B]">
                        Prefilled from the job location — confirm the job site, not the address on
                        the resume. The candidate's home address is shown separately above.
                        {jobLocationLoading ? " Loading job location…" : null}
                      </p>
                      {jobLocationError ? <p role="alert" className="mt-1 text-xs text-amber-700">{jobLocationError}</p> : null}
                    </div>
                    <div>
                      <SearchableSelectField
                        label="Work state"
                        required
                        compact
                        dropdownPlacement="up"
                        loading={locationLoading || jobLocationLoading}
                        disabled={uploading || locationLoading}
                        value={displayStateValue}
                        onChange={(value) => {
                          setWorkState(value);
                          setWorkCity("");
                          setWorkPostalCode("");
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
                      />
                    </div>
                    <div>
                      <SearchableSelectField
                        label="Work city"
                        required
                        compact
                        allowCustom
                        dropdownPlacement="up"
                        loading={citiesLoading || jobLocationLoading}
                        disabled={uploading || !displayStateValue || stateOptionsUnavailable}
                        value={workCity}
                        onChange={setWorkCity}
                        placeholder={
                          !displayStateValue
                            ? "Select state first"
                            : citiesLoading
                              ? "Loading…"
                              : "Search city"
                        }
                        searchPlaceholder="Type to search cities"
                        options={effectiveCityOptions}
                        emptyMessage="No cities found. Try another search."
                      />
                    </div>
                    {workLocationPreview.message ? (
                      <p
                        ref={workLocationAlertRef}
                        className="sm:col-span-2 text-sm text-[#B91C1C]"
                        role="alert"
                      >
                        {workLocationPreview.message}
                      </p>
                    ) : null}
                    <label className="sm:col-span-2 flex cursor-pointer items-center gap-2.5 text-sm text-[#334155]">
                      <span className="relative inline-flex h-5 w-5 shrink-0">
                        <input
                          type="checkbox"
                          checked={relocateToJobSite}
                          onChange={(event) => setRelocateToJobSite(event.target.checked)}
                          disabled={uploading || bulkImportBusy}
                          className="peer h-5 w-5 shrink-0 cursor-pointer appearance-none rounded-[5px] border border-[#CBD5E1] bg-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:color-mix(in_srgb,var(--brand-secondary)_28%,transparent)] disabled:cursor-not-allowed disabled:opacity-50"
                          style={
                            relocateToJobSite
                              ? {
                                  backgroundColor: secondaryColor,
                                  borderColor: secondaryColor,
                                }
                              : undefined
                          }
                        />
                        <Check
                          className="pointer-events-none absolute inset-0 m-auto hidden h-3.5 w-3.5 text-white peer-checked:block"
                          strokeWidth={3}
                          aria-hidden
                        />
                      </span>
                      They will relocate to the job site
                    </label>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-end gap-3 border-t border-[#E5E7EB] px-6 py-4">
              {!hasResumeSource ? <p className="w-full text-sm text-[#475569]">A résumé file or full résumé text is required before adding a candidate. Manual details supplement the résumé.</p> : null}
              {uploadBlockedReason && !uploading ? <p id="candidate-upload-blocked" role="status" className="w-full text-sm text-[#B91C1C]">{uploadBlockedReason}</p> : null}
              <button
                type="button"
                onClick={handleClose}
                disabled={uploading || bulkImportBusy}
                className="inline-flex h-10 min-w-[100px] items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-5 text-sm font-medium text-[#334155] transition hover:bg-[#F8FAFC] disabled:opacity-60"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => void handleUpload()}
                disabled={!canUpload}
                title={uploadBlockedReason || undefined}
                aria-describedby={uploadBlockedReason && !uploading ? "candidate-upload-blocked" : undefined}
                className="inline-flex h-10 min-w-[100px] items-center justify-center rounded-lg px-5 text-sm font-medium text-white transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
                style={{ backgroundColor: primaryColor, borderColor: primaryColor }}
              >
                {uploading ? "Uploading…" : "Upload"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ImportCandidatesModal
        open={importOpen}
        jobId={effectiveJobId}
        onClose={() => setImportOpen(false)}
        onImported={() => {
          setImportOpen(false);
          resetForm();
          onClose();
          onSuccess?.();
        }}
      />

      {uploading ? (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/30 backdrop-blur-[1px]">
          <div className="rounded-xl border border-[#E5E7EB] bg-white px-5 py-4 text-sm font-medium text-[#334155] shadow-lg">
            Adding candidate…
          </div>
        </div>
      ) : null}

      <SuccessModal
        open={successOpen}
        onClose={handleSuccessDismiss}
        title="Success!"
        message={
          successCandidateName
            ? `${successCandidateName} was added successfully.`
            : "Candidate was added successfully."
        }
        size="large"
        actionLabel="Add another"
        onAction={handleAddAnother}
      />

      <ErrorModal
        open={errorOpen}
        onClose={() => {
          setErrorOpen(false);
          setErrorMessage("");
        }}
        title="Could not add candidate"
        message={errorMessage || "Failed to add candidate. Please try again."}
      />
    </>
  );
}
