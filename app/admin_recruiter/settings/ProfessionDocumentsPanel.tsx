"use client";

import { withScreenCache, useScreenState, useScreenLoading, useScreenFetch, useScreenRefresh } from "@/lib/caching/screen-cache";

import {
  Children,
  isValidElement,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Briefcase,
  Check,
  ChevronDown,
  ChevronUp,
  FileText,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import AssessmentSettingsPanel from "@/app/admin_recruiter/settings/AssessmentSettingsPanel";
import AddIndustryModal, {
  IndustryIconBadge,
  type AddIndustryFormValue,
} from "@/app/admin_recruiter/settings/AddIndustryModal";
import AddCustomProfessionModal, {
  type AddCustomProfessionFormValue,
  type AssessmentOption,
} from "@/app/admin_recruiter/settings/AddCustomProfessionModal";
import SettingsSelect from "@/app/admin_recruiter/settings/SettingsSelect";
import { activeUserFacingIndustries } from "@/lib/ai-catalog/industry-catalog";
import { assessmentOptionsFromCatalog } from "@/app/admin_recruiter/settings/assessment-options-from-catalog";
import { normalizeSkillAssessmentCatalog } from "@/lib/skill-assessment/catalog";
import type { SkillAssessmentCatalog } from "@/lib/skill-assessment/types";
import {
  SETTINGS_PROFESSION_DOCUMENT_KINDS,
  professionDocumentKindLabel,
  type ProfessionDocumentKind,
} from "@/lib/professions/profession-documents";

type IndustryMeta = {
  description: string;
  iconId: string | null;
};

const PROFESSION_QUERY_KEY = "profession";
const PROFESSION_LIST_HREF = "/admin_recruiter/settings/profession";

export function professionDetailHref(professionId: string): string {
  return `${PROFESSION_LIST_HREF}/${encodeURIComponent(professionId)}`;
}

type ProfessionDocumentsPanelProps = {
  /** When set, render the dedicated profession detail page (docs + assessment). */
  detailProfessionId?: string | null;
};

type DocumentKind = ProfessionDocumentKind;

type DocumentDraft = {
  id: string;
  name: string;
  documentKind: DocumentKind;
  isRequired: boolean;
  hasExpiration: boolean;
  sortOrder: number;
};

type ResponsiblePartyType = "worker" | "internal_user" | "external_user" | "email_alias";

type ResponsiblePartyConfig = {
  type: ResponsiblePartyType | null;
  userId: string | null;
  workerId: string | null;
  emailAlias: string | null;
};

type ResponsiblePartyOptions = {
  internalUsers: Array<{ id: string; name: string; email: string }>;
  externalUsers: Array<{ id: string; name: string; email: string; firmName: string | null }>;
  workers: Array<{ id: string; name: string; email: string | null }>;
};

const EMPTY_RESPONSIBLE_PARTY: ResponsiblePartyConfig = {
  type: null,
  userId: null,
  workerId: null,
  emailAlias: null,
};

const EMPTY_RESPONSIBLE_OPTIONS: ResponsiblePartyOptions = {
  internalUsers: [],
  externalUsers: [],
  workers: [],
};

type ProfessionRow = {
  id: string;
  name: string;
  catalogKey: string | null;
  industryKey: string | null;
  responsibleParty?: ResponsiblePartyConfig;
  documents: DocumentDraft[];
};

type CatalogProfessionOption = {
  key: string;
  name: string;
  industryKey: string;
  industryLabel: string | null;
};

type IndustryOption = {
  key: string;
  label: string;
  description?: string | null;
  iconId?: string | null;
};

type CatalogPayload = {
  canManage: boolean;
  industryKey: string | null;
  industryLabel: string | null;
  industries?: IndustryOption[];
  professions: ProfessionRow[];
  availableProfessions?: CatalogProfessionOption[];
  responsiblePartyOptions?: ResponsiblePartyOptions;
  error?: string;
};

const fieldClassName =
  "h-9 w-full cursor-pointer appearance-none rounded-lg border border-[#E5E7EB] bg-white pl-3 pr-8 text-sm text-[#0F172A] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[color:color-mix(in_srgb,var(--brand-secondary)_35%,transparent)] disabled:cursor-not-allowed disabled:bg-[#F8FAFC]";

const inputClassName =
  "h-9 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm text-[#0F172A] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[color:color-mix(in_srgb,var(--brand-secondary)_35%,transparent)] disabled:bg-[#F8FAFC]";

function industryPrefix(label: string | null | undefined): string {
  const parts = (label ?? "PR").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0] ?? "P"}${parts[1][0] ?? "R"}`.toUpperCase();
  return (parts[0] ?? "PR").slice(0, 2).toUpperCase();
}

function professionCode(
  profession: ProfessionRow,
  index: number,
  industryLabel: string | null
): string {
  if (profession.catalogKey) {
    return profession.catalogKey.replace(/_/g, "-").toUpperCase();
  }
  return `${industryPrefix(industryLabel)}-${String(index + 1).padStart(3, "0")}`;
}

const INDUSTRY_TAGLINES: Record<string, string> = {
  healthcare: "Simplify healthcare recruitment and staff placement.",
  home_care: "Staff home care and home health roles with the right credentials.",
  allied_health: "Place allied health professionals with clear role requirements.",
  senior_care: "Hire for senior care and assisted living with confidence.",
  hospitality: "Fill hospitality and food service roles faster.",
  retail: "Staff retail and convenience store positions consistently.",
  technology: "Hire and place technology talent with confidence.",
  trades: "Source construction and trades professionals for every job site.",
  cleaning: "Organize cleaning and janitorial hiring requirements.",
  childcare: "Support education and childcare staffing workflows.",
  nonprofit: "Manage nonprofit and community organization roles.",
  warehouse: "Staff warehouse, manufacturing, and distribution teams.",
  transportation: "Hire transportation and logistics talent at scale.",
  professional: "Organize professional services roles and credentials.",
  beauty: "Staff beauty, salon, and spa positions.",
  fitness: "Hire for fitness, wellness, and gym roles.",
  other: "Organize custom industries and their positions.",
};

function industryTagline(key: string, label: string): string {
  return INDUSTRY_TAGLINES[key] ?? `Organize ${label} roles and manage their positions.`;
}

function industryDescription(key: string, label: string): string {
  return (
    INDUSTRY_TAGLINES[key] ??
    `Manage ${label} professions, linked assessments, and required documents for your hiring workflows.`
  );
}

function readSelectOptions(children: ReactNode): Array<{ value: string; label: string }> {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement<{ value?: string | number; children?: ReactNode }>(child)) return [];
    const label = child.props.children;
    return [
      {
        value: child.props.value == null ? "" : String(child.props.value),
        label: typeof label === "string" || typeof label === "number" ? String(label) : "",
      },
    ];
  });
}

function SelectField({
  label,
  className,
  children,
  value,
  disabled,
  onChange,
  dropUp = false,
}: {
  label: string;
  className?: string;
  children: ReactNode;
  value?: string;
  disabled?: boolean;
  onChange?: (event: { target: { value: string } }) => void;
  /** Open the menu above the field (avoids clipping at accordion bottoms). */
  dropUp?: boolean;
}) {
  const options = readSelectOptions(children);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const currentValue = value ?? "";
  const display = options.find((option) => option.value === currentValue)?.label ?? "";

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`relative ${className ?? ""}`}>
      <button
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        className={`${fieldClassName} flex items-center text-left`}
      >
        <span className="truncate">{display}</span>
      </button>
      <ChevronDown
        className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
        aria-hidden
      />
      {open ? (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          className={`absolute z-50 max-h-60 w-full overflow-auto rounded-lg border border-[#E5E7EB] bg-white py-1 shadow-lg ${
            dropUp ? "bottom-[calc(100%+4px)]" : "mt-1 top-full"
          }`}
        >
          {options.map((option) => {
            const selected = option.value === currentValue;
            return (
              <li key={option.value || "__empty"} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onChange?.({ target: { value: option.value } });
                    setOpen(false);
                  }}
                  className={`flex w-full cursor-pointer px-3 py-2 text-left text-sm hover:bg-[#EFF6FF] ${
                    selected ? "bg-[#DBEAFE] font-medium text-[#0F172A]" : "text-[#0F172A]"
                  }`}
                >
                  {option.label}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function RequiredCheckbox({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <span className="relative inline-flex h-4 w-4 shrink-0">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="peer h-4 w-4 cursor-pointer appearance-none rounded-[5px] border border-[#CBD5E1] bg-white checked:border-[color:var(--brand-secondary)] checked:bg-[color:var(--brand-secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:color-mix(in_srgb,var(--brand-secondary)_35%,transparent)] disabled:cursor-not-allowed disabled:opacity-50"
      />
      <Check
        className="pointer-events-none absolute inset-0 m-auto hidden h-3 w-3 text-white peer-checked:block"
        strokeWidth={3}
        aria-hidden
      />
    </span>
  );
}

function ConfirmDialog({
  title,
  message,
  confirmLabel,
  confirming,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  confirming?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="profession-delete-title"
        className="w-full max-w-md rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-xl"
      >
        <h3 id="profession-delete-title" className="text-base font-semibold text-[#0F172A]">
          {title}
        </h3>
        <p className="mt-2 text-sm leading-6 text-[#64748B]">{message}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={confirming}
            className="rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-sm font-medium text-[#012352] hover:bg-[#F8FAFC] disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={confirming}
            className="rounded-lg bg-[#B91C1C] px-4 py-2 text-sm font-medium text-white hover:bg-[#991B1B] disabled:opacity-60"
          >
            {confirming ? "Removingâ€¦" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function EditProfessionDialog({
  name,
  saving,
  onNameChange,
  onSave,
  onCancel,
}: {
  name: string;
  saving?: boolean;
  onNameChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="profession-edit-title"
        className="w-full max-w-md rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-xl"
      >
        <h3 id="profession-edit-title" className="text-base font-semibold text-[#0F172A]">
          Edit profession
        </h3>
        <p className="mt-2 text-sm leading-6 text-[#64748B]">
          Update the display name for this profession in your organization.
        </p>
        <label className="mt-4 block">
          <span className="sr-only">Profession name</span>
          <input
            value={name}
            onChange={(event) => onNameChange(event.target.value)}
            maxLength={80}
            aria-describedby="profession-name-limit"
            autoFocus
            aria-label="Profession name"
            className={inputClassName}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                onSave();
              }
            }}
          />
        </label>
        <p id="profession-name-limit" className="mt-1 text-xs text-[#94A3B8]">{name.length}/80 characters</p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-sm font-medium text-[#012352] hover:bg-[#F8FAFC] disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={saving || name.trim().length === 0}
            className="rounded-lg bg-[color:var(--brand-primary)] px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            {saving ? "Savingâ€¦" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

function newDocument(): DocumentDraft {
  return {
    id: `new-${crypto.randomUUID()}`,
    name: "",
    documentKind: "certificate",
    isRequired: true,
    hasExpiration: true,
    sortOrder: 0,
  };
}

function settingsDocumentKind(
  kind: DocumentKind
): (typeof SETTINGS_PROFESSION_DOCUMENT_KINDS)[number] {
  return kind === "license" ? "license" : "certificate";
}

function normalizeProfession(row: ProfessionRow): ProfessionRow {
  return {
    ...row,
    catalogKey: row.catalogKey ?? null,
    industryKey: row.industryKey ?? null,
    responsibleParty: row.responsibleParty ?? EMPTY_RESPONSIBLE_PARTY,
    documents: row.documents.map((doc) => ({
      ...doc,
      // Settings UI only supports Certificate / License (hide Other / Vaccination).
      documentKind: settingsDocumentKind(doc.documentKind),
      hasExpiration: doc.hasExpiration === true,
    })),
  };
}

  function ProfessionDocumentsPanel({
  detailProfessionId = null,
}: ProfessionDocumentsPanelProps) {
  const screenFetch = useScreenFetch();
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryProfessionId = searchParams.get(PROFESSION_QUERY_KEY)?.trim() || null;
  const requestedProfessionId = detailProfessionId?.trim() || null;
  const isDetailView = Boolean(requestedProfessionId);

  const [loading, setLoading] = useScreenLoading(true, "ProfessionDocumentsPanel.professions");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [canManage, setCanManage] = useScreenState("ProfessionDocumentsPanel.canManage", false, true);
  const [industryKey, setIndustryKey] = useScreenState<string | null>("ProfessionDocumentsPanel.industryKey", null, true);
  const [industryLabel, setIndustryLabel] = useScreenState<string | null>("ProfessionDocumentsPanel.industryLabel", null, true);
  const [industries, setIndustries] = useScreenState<IndustryOption[]>("ProfessionDocumentsPanel.industries", [], true);
  const [professions, setProfessions] = useScreenState<ProfessionRow[]>("ProfessionDocumentsPanel.professions", [], true);
  const [drafts, setDrafts] = useState<Record<string, DocumentDraft[]>>({});
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [expandedByIndustry, setExpandedByIndustry] = useScreenState<Record<string, boolean>>("ProfessionDocumentsPanel.expandedByIndustry", {});
  const [searchQuery, setSearchQuery] = useScreenState("ProfessionDocumentsPanel.searchQuery", "");
  const [selectedIndustryKey, setSelectedIndustryKey] = useScreenState<string | null>("ProfessionDocumentsPanel.selectedIndustryKey", null);
  const [industryFilterKey, setIndustryFilterKey] = useScreenState<string>("ProfessionDocumentsPanel.industryFilterKey", "all");
  const [professionFilterId, setProfessionFilterId] = useScreenState<string>("ProfessionDocumentsPanel.professionFilterId", "all");
  const [filterMenuTab, setFilterMenuTab] = useState<"industry" | "profession">("industry");
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement>(null);
  const [addIndustryOpen, setAddIndustryOpen] = useState(false);
  const [editIndustryKey, setEditIndustryKey] = useState<string | null>(null);
  const [creatingIndustry, setCreatingIndustry] = useState(false);
  const [industryMetaByKey, setIndustryMetaByKey] = useScreenState<Record<string, IndustryMeta>>("ProfessionDocumentsPanel.industryMetaByKey", {}, true);
  const [assessmentLabelByProfession, setAssessmentLabelByProfession] = useScreenState<
    Record<string, string>
  >("ProfessionDocumentsPanel.assessmentLabelByProfession", {}, true);
  const [assessmentOptions, setAssessmentOptions] = useScreenState<AssessmentOption[]>("ProfessionDocumentsPanel.assessmentOptions", [], true);
  const [assessmentDraft, setAssessmentDraft] = useState<SkillAssessmentCatalog | null>(null);
  const [customProfessionIndustryKey, setCustomProfessionIndustryKey] = useState<string | null>(
    null
  );
  const [customProfessionPendingForIndustryCreate, setCustomProfessionPendingForIndustryCreate] =
    useState(false);
  const [extraCustomNamesForIndustryCreate, setExtraCustomNamesForIndustryCreate] = useState<
    string[]
  >([]);
  const [pendingCustomAssessmentByName, setPendingCustomAssessmentByName] = useState<
    Record<string, string[]>
  >({});
  const [pendingDeleteProfession, setPendingDeleteProfession] = useState<ProfessionRow | null>(null);

  const [availableProfessions, setAvailableProfessions] = useScreenState<CatalogProfessionOption[]>("ProfessionDocumentsPanel.availableProfessions", [], true);
  const [selectedCatalogKeyByIndustry, setSelectedCatalogKeyByIndustry] = useState<
    Record<string, string>
  >({});
  const [customNameByIndustry, setCustomNameByIndustry] = useState<Record<string, string>>({});
  const [addingProfession, setAddingProfession] = useState(false);
  const [addingIndustryKey, setAddingIndustryKey] = useState<string | null>(null);
  const [removingProfession, setRemovingProfession] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [editingProfessionId, setEditingProfessionId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [savingProfessionName, setSavingProfessionName] = useState(false);
  const [responsibleOptions, setResponsibleOptions] =
    useScreenState<ResponsiblePartyOptions>("ProfessionDocumentsPanel.responsibleOptions", EMPTY_RESPONSIBLE_OPTIONS, true);
  const [responsibleDraft, setResponsibleDraft] =
    useState<ResponsiblePartyConfig>(EMPTY_RESPONSIBLE_PARTY);
  const [savingResponsible, setSavingResponsible] = useState(false);
  const [rowMenuId, setRowMenuId] = useState<string | null>(null);
  const [rowMenuStyle, setRowMenuStyle] = useState<CSSProperties>({ visibility: "hidden" });
  const [industryMenuKey, setIndustryMenuKey] = useState<string | null>(null);
  const [industryMenuStyle, setIndustryMenuStyle] = useState<CSSProperties>({
    visibility: "hidden",
  });
  const rowMenuRef = useRef<HTMLDivElement>(null);
  const rowMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const industryMenuRef = useRef<HTMLDivElement>(null);
  const industryMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const documentsPanelRef = useRef<HTMLDivElement>(null);
  const previousSelectedIdRef = useRef<string | null>(null);

  /** Legacy `?profession=` links on the list page → dedicated detail route. */
  useEffect(() => {
    if (isDetailView || !queryProfessionId) return;
    router.replace(professionDetailHref(queryProfessionId));
  }, [isDetailView, queryProfessionId, router]);

  const applyPayload = useCallback((payload: CatalogPayload) => {
    const rows = (payload.professions ?? []).map(normalizeProfession);
    const nextDrafts: Record<string, DocumentDraft[]> = {};
    const nextSaved: Record<string, string> = {};
    for (const profession of rows) {
      nextDrafts[profession.id] = profession.documents;
      nextSaved[profession.id] = JSON.stringify(profession.documents);
    }
    const nextIndustries: IndustryOption[] =
      payload.industries && payload.industries.length > 0
        ? payload.industries
        : payload.industryKey
          ? [
              {
                key: payload.industryKey,
                label: payload.industryLabel ?? payload.industryKey,
              },
            ]
          : [];
    setCanManage(payload.canManage);
    setIndustryKey(payload.industryKey);
    setIndustryLabel(payload.industryLabel);
    setIndustries(nextIndustries);
    setIndustryMetaByKey(Object.fromEntries(nextIndustries.map(industry => [industry.key, { description: industry.description ?? "", iconId: industry.iconId ?? null }])));
    setExpandedByIndustry((current) => {
      const next: Record<string, boolean> = {};
      for (const industry of nextIndustries) {
        next[industry.key] = current[industry.key] ?? false;
      }
      return next;
    });
    setSelectedIndustryKey((current) => {
      if (current && nextIndustries.some((row) => row.key === current)) return current;
      return nextIndustries[0]?.key ?? null;
    });
    setAvailableProfessions(payload.availableProfessions ?? []);
    if (payload.responsiblePartyOptions) {
      setResponsibleOptions(payload.responsiblePartyOptions);
    }
    setSelectedCatalogKeyByIndustry((current) => {
      const next: Record<string, string> = {};
      for (const industry of nextIndustries) {
        const value = current[industry.key] ?? "";
        next[industry.key] = (payload.availableProfessions ?? []).some(
          (option) => option.key === value && option.industryKey === industry.key
        )
          ? value
          : "";
      }
      return next;
    });
    setProfessions(rows);
    setDrafts(nextDrafts);
    setSaved(nextSaved);
  },[setAvailableProfessions, setCanManage, setExpandedByIndustry, setIndustries, setIndustryKey, setIndustryLabel, setIndustryMetaByKey, setProfessions, setResponsibleOptions, setSelectedIndustryKey]);

  const loadRequestRef = useRef(0);

  const load = useCallback(async (options?: { silent?: boolean }) => {
    const requestId = ++loadRequestRef.current;
    if (!options?.silent) setLoading(true);
    setError(null);
    try {
      const response = await screenFetch("/api/admin/profession-documents", { cache: "no-store" });
      const payload = (await response.json()) as CatalogPayload;
      if (!response.ok) throw new Error(payload.error || "Could not load documents");
      if (requestId !== loadRequestRef.current) return;
      applyPayload(payload);
    } catch (err) {
      if (requestId !== loadRequestRef.current) return;
      setError(err instanceof Error ? err.message : "Could not load documents");
    } finally {
      if (requestId === loadRequestRef.current && !options?.silent) setLoading(false);
    }
  },[applyPayload, screenFetch, setLoading]);

  const rememberCreatedProfession = useCallback(
    (
      created: {
        id?: string;
        name?: string;
        catalog_key?: string | null;
        catalogKey?: string | null;
        industry_key?: string | null;
        industryKey?: string | null;
      },
      fallback: { name: string; industryKey: string; catalogKey?: string | null }
    ) => {
      const id = created.id?.trim();
      if (!id) return;
      const row = normalizeProfession({
        id,
        name: created.name?.trim() || fallback.name,
        catalogKey: created.catalogKey ?? created.catalog_key ?? fallback.catalogKey ?? null,
        industryKey: created.industryKey ?? created.industry_key ?? fallback.industryKey,
        documents: [],
      });
      setProfessions((current) =>
        current.some((item) => item.id === row.id)
          ? current
          : [...current, row].sort((a, b) => a.name.localeCompare(b.name))
      );
      setDrafts((current) => (current[row.id] ? current : { ...current, [row.id]: [] }));
      setSaved((current) => (current[row.id] ? current : { ...current, [row.id]: "[]" }));
      if (row.catalogKey) {
        setAvailableProfessions((current) =>
          current.filter((option) => option.key !== row.catalogKey)
        );
      }
      setExpandedByIndustry((current) => ({ ...current, [fallback.industryKey]: true }));
    },
   [setAvailableProfessions, setExpandedByIndustry, setProfessions]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const loadAssessmentOptions = useCallback(async () => {
    try {
      const response = await screenFetch("/api/admin/assessment-settings", { cache: "no-store" });
      const payload = (await response.json().catch(() => ({}))) as {
        settings?: { draft?: unknown };
      };
      if (!response.ok) return;
      const draft = normalizeSkillAssessmentCatalog(payload.settings?.draft);
      const { options, labelsByProfession } = assessmentOptionsFromCatalog(draft);
      setAssessmentDraft(draft);
      setAssessmentLabelByProfession(labelsByProfession);
      setAssessmentOptions(options);
    } catch {
      /* linked assessment column stays empty when unavailable */
    }
  },[screenFetch, setAssessmentLabelByProfession, setAssessmentOptions]);
  useScreenRefresh(loadAssessmentOptions);

  useEffect(() => {
    void loadAssessmentOptions();
  }, [loadAssessmentOptions]);

  useLayoutEffect(() => {
    if (!rowMenuId || !rowMenuTriggerRef.current) {
      setRowMenuStyle({ visibility: "hidden" });
      return;
    }
    const update = () => {
      const trigger = rowMenuTriggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const menuWidth = 148;
      const menuHeight = 96;
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      const openUp = spaceBelow < menuHeight && rect.top > spaceBelow;
      const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
      setRowMenuStyle({
        position: "fixed",
        left,
        width: menuWidth,
        zIndex: 300,
        visibility: "visible",
        ...(openUp
          ? { bottom: window.innerHeight - rect.top + 4, top: "auto" }
          : { top: rect.bottom + 4, bottom: "auto" }),
      });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [rowMenuId]);

  useLayoutEffect(() => {
    if (!industryMenuKey || !industryMenuTriggerRef.current) {
      setIndustryMenuStyle({ visibility: "hidden" });
      return;
    }
    const update = () => {
      const trigger = industryMenuTriggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const menuWidth = 168;
      const menuHeight = 96;
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      const openUp = spaceBelow < menuHeight && rect.top > spaceBelow;
      const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
      setIndustryMenuStyle({
        position: "fixed",
        left,
        width: menuWidth,
        zIndex: 300,
        visibility: "visible",
        ...(openUp
          ? { bottom: window.innerHeight - rect.top + 4, top: "auto" }
          : { top: rect.bottom + 4, bottom: "auto" }),
      });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [industryMenuKey]);

  useEffect(() => {
    if (!rowMenuId && !industryMenuKey) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        rowMenuId &&
        !rowMenuRef.current?.contains(target) &&
        !rowMenuTriggerRef.current?.contains(target)
      ) {
        setRowMenuId(null);
      }
      if (
        industryMenuKey &&
        !industryMenuRef.current?.contains(target) &&
        !industryMenuTriggerRef.current?.contains(target)
      ) {
        setIndustryMenuKey(null);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [rowMenuId, industryMenuKey]);

  useEffect(() => {
    if (!filterMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (filterMenuRef.current && !filterMenuRef.current.contains(event.target as Node)) {
        setFilterMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFilterMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [filterMenuOpen]);

  const selectedId =
    requestedProfessionId && professions.some((profession) => profession.id === requestedProfessionId)
      ? requestedProfessionId
      : null;
  const selected = professions.find((profession) => profession.id === selectedId) ?? null;
  const documents = selectedId ? drafts[selectedId] ?? [] : [];
  const dirty = useMemo(() => {
    if (!selectedId) return false;
    return JSON.stringify(drafts[selectedId] ?? []) !== (saved[selectedId] ?? "[]");
  }, [drafts, saved, selectedId]);

  useEffect(() => {
    if (!loading && isDetailView && professions.length > 0 && !selectedId) {
      router.replace(PROFESSION_LIST_HREF);
    }
  }, [loading, isDetailView, professions.length, selectedId, router]);

  function openEditProfession(profession: ProfessionRow) {
    setEditingProfessionId(profession.id);
    setEditName(profession.name);
    setConfirmRemove(false);
    setRowMenuId(null);
  }

  useEffect(() => {
    if (!selectedId || previousSelectedIdRef.current === selectedId) return;
    previousSelectedIdRef.current = selectedId;
    setConfirmRemove(false);
    setEditingProfessionId(null);
    setRowMenuId(null);
    const selectedIndustry = professions.find((row) => row.id === selectedId)?.industryKey;
    if (selectedIndustry) {
      setExpandedByIndustry((current) => ({ ...current, [selectedIndustry]: false }));
    }
    requestAnimationFrame(() => {
      documentsPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  },[selectedId, professions, setExpandedByIndustry]);

  const professionsByIndustry = useMemo(() => {
    const groups: Record<string, ProfessionRow[]> = {};
    for (const industry of industries) {
      groups[industry.key] = [];
    }
    for (const profession of professions) {
      const key = profession.industryKey || industryKey || "other";
      if (!groups[key]) groups[key] = [];
      groups[key].push(profession);
    }
    return groups;
  }, [professions, industries, industryKey]);

  const filteredProfessionsByIndustry = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const groups: Record<string, ProfessionRow[]> = {};
    for (const [key, rows] of Object.entries(professionsByIndustry)) {
      groups[key] = rows.filter((profession) => {
        if (professionFilterId !== "all" && profession.id !== professionFilterId) return false;
        if (!query) return true;
        const index = professions.findIndex((row) => row.id === profession.id);
        const industry = industries.find((row) => row.key === key);
        const code = professionCode(profession, index, industry?.label ?? null).toLowerCase();
        return (
          profession.name.toLowerCase().includes(query) ||
          code.includes(query) ||
          (industry?.label ?? "").toLowerCase().includes(query)
        );
      });
    }
    return groups;
  }, [
    professionsByIndustry,
    searchQuery,
    professions,
    industries,
    professionFilterId,
  ]);

  const visibleIndustries = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return industries.filter((industry) => {
      if (industryFilterKey !== "all" && industry.key !== industryFilterKey) return false;
      if (professionFilterId !== "all") {
        const match = professions.find((row) => row.id === professionFilterId);
        if (!match || (match.industryKey || "other") !== industry.key) return false;
      }
      if (!query) return true;
      if (industry.label.toLowerCase().includes(query) || industry.key.toLowerCase().includes(query)) {
        return true;
      }
      return (filteredProfessionsByIndustry[industry.key] ?? []).length > 0;
    });
  }, [
    industries,
    industryFilterKey,
    professionFilterId,
    professions,
    searchQuery,
    filteredProfessionsByIndustry,
  ]);

  const professionFilterOptions = useMemo(() => {
    return [...professions].sort((a, b) => a.name.localeCompare(b.name));
  }, [professions]);

  const filtersActive =
    industryFilterKey !== "all" || professionFilterId !== "all" || Boolean(searchQuery.trim());

  const addableIndustries = useMemo(() => {
    const selected = new Set(industries.map((row) => row.key));
    return activeUserFacingIndustries()
      .filter((entry) => !selected.has(entry.key))
      .map((entry) => ({
        key: entry.key,
        label: entry.label,
      }));
  }, [industries]);

  const selectedIndustry =
    industries.find((row) => row.key === selectedIndustryKey) ?? industries[0] ?? null;
  const selectedIndustryProfessions = selectedIndustry
    ? professionsByIndustry[selectedIndustry.key] ?? []
    : [];

  async function addIndustry(industryToAdd: string, options?: { silentToast?: boolean; metadata?: AddIndustryFormValue }) {
    if (!canManage || addingIndustryKey) return false;
    setAddingIndustryKey(industryToAdd);
    try {
      const response = await screenFetch("/api/admin/tenant-industries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ industryKey: industryToAdd, ...(options?.metadata ? { description: options.metadata.description, iconId: options.metadata.iconId } : {}) }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        alreadyAdded?: boolean;
        industryLabel?: string | null;
      };
      if (!response.ok) throw new Error(payload.error || "Could not add industry");
      if (!options?.silentToast) {
        toast.success(
          payload.alreadyAdded
            ? `${payload.industryLabel ?? "Industry"} is already added`
            : `${payload.industryLabel ?? "Industry"} added`
        );
      }
      setSearchQuery("");
      await load({ silent: true });
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add industry");
      return false;
    } finally {
      setAddingIndustryKey(null);
    }
  }

  async function createProfessionQuiet(body: {
    name?: string;
    catalogKey?: string;
    industryKey: string;
  }) {
    const response = await screenFetch("/api/admin/professions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) throw new Error(payload.error || "Could not add profession");
  }

  async function createIndustryFromModal(value: AddIndustryFormValue) {
    if (!canManage || creatingIndustry) return;
    setCreatingIndustry(true);
    try {
      const ok = await addIndustry(value.industryKey, { silentToast: true, metadata: value });
      if (!ok) return;

      setIndustryMetaByKey((current) => ({
        ...current,
        [value.industryKey]: {
          description: value.description,
          iconId: value.iconId,
        },
      }));

      for (const catalogKey of value.catalogKeys) {
        await createProfessionQuiet({
          catalogKey,
          industryKey: value.industryKey,
        });
      }
      for (const name of value.customNames) {
        const response = await screenFetch("/api/admin/professions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, industryKey: value.industryKey }),
        });
        const payload = (await response.json()) as { error?: string; profession?: { id?: string } };
        if (!response.ok) throw new Error(payload.error || "Could not add profession");
        const createdId = payload.profession?.id?.trim() || null;
        const assessmentIds = pendingCustomAssessmentByName[name] ?? [];
        if (createdId && assessmentIds.length) {
          for (const assessmentId of assessmentIds) {
            await linkAssessmentToProfession(createdId, assessmentId);
          }
        }
      }

      await load({ silent: true });
      setAddIndustryOpen(false);
      setExtraCustomNamesForIndustryCreate([]);
      setPendingCustomAssessmentByName({});
      selectIndustry(value.industryKey, { expand: true });
      toast.success(
        value.catalogKeys.length || value.customNames.length
          ? "Industry created with professions"
          : "Industry created"
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create industry");
      await load({ silent: true });
    } finally {
      setCreatingIndustry(false);
    }
  }

  function openEditIndustry(industryKeyToEdit: string) {
    setAddIndustryOpen(false);
    setEditIndustryKey(industryKeyToEdit);
    selectIndustry(industryKeyToEdit);
  }

  async function deleteIndustry(key: string, label: string) {
    if (!canManage || !window.confirm(`Delete industry “${label}”? Its professions must be removed first.`)) return;
    try {
      const response = await screenFetch(`/api/admin/tenant-industries?industryKey=${encodeURIComponent(key)}`, { method: "DELETE" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not delete industry");
      await load({ silent: true });
      toast.success("Industry deleted");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not delete industry"); }
  }

  async function saveIndustryFromModal(value: AddIndustryFormValue) {
    if (!canManage || creatingIndustry || !editIndustryKey) return;
    setCreatingIndustry(true);
    try {
      const existingKeys = new Set(
        (professionsByIndustry[value.industryKey] ?? [])
          .map((row) => row.catalogKey)
          .filter((key): key is string => Boolean(key))
      );
      const toAdd = value.catalogKeys.filter((key) => !existingKeys.has(key));

      const response = await screenFetch("/api/admin/tenant-industries", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ industryKey: value.industryKey, description: value.description, iconId: value.iconId }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not update industry");

      setIndustryMetaByKey((current) => ({
        ...current,
        [value.industryKey]: {
          description: value.description,
          iconId: value.iconId,
        },
      }));

      for (const catalogKey of toAdd) {
        await createProfessionQuiet({
          catalogKey,
          industryKey: value.industryKey,
        });
      }

      await load({ silent: true });
      setEditIndustryKey(null);
      selectIndustry(value.industryKey, { expand: true });
      toast.success(toAdd.length ? "Industry updated with new professions" : "Industry updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update industry");
      await load({ silent: true });
    } finally {
      setCreatingIndustry(false);
    }
  }

  const editIndustry = editIndustryKey
    ? industries.find((row) => row.key === editIndustryKey) ?? null
    : null;
  const editIndustryLockedCatalogKeys = useMemo(
    () =>
      editIndustryKey
        ? (professionsByIndustry[editIndustryKey] ?? [])
            .map((row) => row.catalogKey)
            .filter((key): key is string => Boolean(key))
        : [],
    [editIndustryKey, professionsByIndustry]
  );
  const editIndustryProfessionOptions = useMemo(() => {
    if (!editIndustryKey) return [];
    const available = availableProfessions.filter(
      (option) => option.industryKey === editIndustryKey
    );
    const existing = (professionsByIndustry[editIndustryKey] ?? [])
      .filter((row) => row.catalogKey)
      .map((row) => ({
        key: row.catalogKey as string,
        name: row.name,
        industryKey: editIndustryKey,
      }));
    const byKey = new Map<string, { key: string; name: string; industryKey: string }>();
    for (const option of [...existing, ...available]) {
      byKey.set(option.key, option);
    }
    return Array.from(byKey.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [editIndustryKey, availableProfessions, professionsByIndustry]);
  const editIndustryInitialValue = useMemo(() => {
    if (!editIndustry) return null;
    return {
      industryKey: editIndustry.key,
      description:
        industryMetaByKey[editIndustry.key]?.description ||
        industryDescription(editIndustry.key, editIndustry.label).slice(0, 100),
      iconId: industryMetaByKey[editIndustry.key]?.iconId ?? "code",
      catalogKeys: editIndustryLockedCatalogKeys,
      customNames: [] as string[],
    };
  }, [editIndustry, industryMetaByKey, editIndustryLockedCatalogKeys]);

  function updateDocument(id: string, patch: Partial<DocumentDraft>) {
    if (!selectedId || !canManage) return;
    setDrafts((current) => ({
      ...current,
      [selectedId]: (current[selectedId] ?? []).map((doc) => (doc.id === id ? { ...doc, ...patch } : doc)),
    }));
  }

  function discardDirtyDraft() {
    if (!selectedId || !dirty) return;
    const snapshot = saved[selectedId];
    setDrafts((current) => ({
      ...current,
      [selectedId]: snapshot ? (JSON.parse(snapshot) as DocumentDraft[]) : [],
    }));
  }

  function openProfessionDocs(professionId: string) {
    if (professionId === selectedId) {
      setConfirmRemove(false);
      setRowMenuId(null);
      return;
    }
    if (dirty && !window.confirm("Discard unsaved document changes for this profession?")) return;
    discardDirtyDraft();
    setConfirmRemove(false);
    setRowMenuId(null);
    router.push(professionDetailHref(professionId));
  }

  async function createProfession(body: {
    name?: string;
    catalogKey?: string;
    industryKey: string;
  }) {
    if (!canManage || addingProfession) return;
    if (dirty && !window.confirm("Discard unsaved document changes for this profession?")) return;
    setAddingProfession(true);
    try {
      const response = await screenFetch("/api/admin/professions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json()) as {
        error?: string;
        profession?: {
          id?: string;
          name?: string;
          catalog_key?: string | null;
          catalogKey?: string | null;
          industry_key?: string | null;
          industryKey?: string | null;
        };
      };
      if (!response.ok) throw new Error(payload.error || "Could not add profession");
      setCustomNameByIndustry((current) => ({ ...current, [body.industryKey]: "" }));
      setSelectedCatalogKeyByIndustry((current) => ({ ...current, [body.industryKey]: "" }));
      setConfirmRemove(false);
      toast.success("Profession added");
      await load({ silent: true });
      if (payload.profession) {
        rememberCreatedProfession(payload.profession, {
          name: body.name?.trim() || body.catalogKey || "Profession",
          industryKey: body.industryKey,
          catalogKey: body.catalogKey ?? null,
        });
      }
      setExpandedByIndustry((current) => ({ ...current, [body.industryKey]: true }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add profession");
    } finally {
      setAddingProfession(false);
    }
  }

  async function addCatalogProfession(forIndustryKey: string) {
    const catalogKey = (selectedCatalogKeyByIndustry[forIndustryKey] ?? "").trim();
    if (!catalogKey) return;
    await createProfession({ catalogKey, industryKey: forIndustryKey });
  }

  async function linkAssessmentToProfession(
    professionId: string,
    assessmentId: string,
    catalogOverride?: SkillAssessmentCatalog
  ): Promise<SkillAssessmentCatalog | null> {
    const catalog = catalogOverride ?? assessmentDraft;
    if (!catalog) return null;
    const source = catalog.categories.find((category) => category.id === assessmentId);
    if (!source) return catalog;
    const alreadyLinked = catalog.categories.some(
      (category) =>
        category.professionId === professionId &&
        category.name.trim().toLowerCase() === source.name.trim().toLowerCase()
    );
    if (alreadyLinked) return catalog;

    const nextCatalog: SkillAssessmentCatalog = {
      ...catalog,
      categories: [
        ...catalog.categories,
        {
          ...source,
          id: crypto.randomUUID(),
          professionId,
          sortOrder: catalog.categories.length + 1,
          questions: source.questions.map((question) => ({
            ...question,
            id: crypto.randomUUID(),
            options: question.options.map((option) => ({ ...option })),
          })),
        },
      ],
    };
    const response = await screenFetch("/api/admin/assessment-settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ catalog: nextCatalog }),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      error?: string;
      settings?: { draft?: unknown };
    };
    if (!response.ok) throw new Error(payload.error || "Could not link assessment");
    const draft = normalizeSkillAssessmentCatalog(payload.settings?.draft ?? nextCatalog);
    setAssessmentDraft(draft);
    setAssessmentLabelByProfession((current) => ({
      ...current,
      [professionId]: source.name,
    }));
    return draft;
  }

  async function linkAssessmentsToProfession(professionId: string, assessmentIds: string[]) {
    let catalog = assessmentDraft;
    for (const assessmentId of assessmentIds) {
      catalog = (await linkAssessmentToProfession(professionId, assessmentId, catalog ?? undefined)) ?? catalog;
    }
  }

  async function createCustomProfessionFromModal(value: AddCustomProfessionFormValue) {
    if (!canManage || !customProfessionIndustryKey || addingProfession) return;

    if (customProfessionPendingForIndustryCreate) {
      setExtraCustomNamesForIndustryCreate((current) =>
        current.some((name) => name.toLowerCase() === value.name.toLowerCase())
          ? current
          : [...current, value.name]
      );
      setPendingCustomAssessmentByName((current) => ({
        ...current,
        [value.name]: value.assessmentIds,
      }));
      setCustomProfessionIndustryKey(null);
      setCustomProfessionPendingForIndustryCreate(false);
      toast.success("Custom profession added to industry draft");
      return;
    }

    const industryKeyForCreate = customProfessionIndustryKey;
    setAddingProfession(true);
    try {
      const response = await screenFetch("/api/admin/professions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: value.name,
          industryKey: industryKeyForCreate,
        }),
      });
      const payload = (await response.json()) as {
        error?: string;
        profession?: {
          id?: string;
          name?: string;
          catalog_key?: string | null;
          industry_key?: string | null;
        };
      };
      if (!response.ok) throw new Error(payload.error || "Could not add profession");
      const createdId = payload.profession?.id?.trim() || null;
      if (createdId && value.assessmentIds.length) {
        await linkAssessmentsToProfession(createdId, value.assessmentIds);
      }
      setCustomProfessionIndustryKey(null);
      toast.success("Profession added");
      await load({ silent: true });
      if (payload.profession) {
        rememberCreatedProfession(payload.profession, {
          name: value.name,
          industryKey: industryKeyForCreate,
        });
      }
      setExpandedByIndustry((current) => ({
        ...current,
        [industryKeyForCreate]: true,
      }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add profession");
    } finally {
      setAddingProfession(false);
    }
  }

  function openCustomProfessionModal(industryKeyToUse: string, options?: { pending?: boolean }) {
    setCustomProfessionPendingForIndustryCreate(Boolean(options?.pending));
    setCustomProfessionIndustryKey(industryKeyToUse);
    void loadAssessmentOptions();
  }

  async function saveProfessionName() {
    if (!canManage || !editingProfessionId || savingProfessionName) return;
    const name = editName.trim();
    if (!name) return;
    setSavingProfessionName(true);
    try {
      const response = await screenFetch(`/api/admin/professions/${editingProfessionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(payload.error || "Could not update profession");
      setEditingProfessionId(null);
      setEditName("");
      toast.success("Profession updated");
      await load({ silent: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update profession");
    } finally {
      setSavingProfessionName(false);
    }
  }

  async function removeProfession(target?: ProfessionRow | null) {
    const profession = target ?? pendingDeleteProfession ?? selected;
    if (!profession || !canManage || removingProfession) return;
    setRemovingProfession(true);
    try {
      const response = await screenFetch(`/api/admin/professions/${profession.id}`, { method: "DELETE" });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(payload.error || "Could not delete profession");
      setConfirmRemove(false);
      setPendingDeleteProfession(null);
      setEditingProfessionId(null);
      setRowMenuId(null);
      toast.success("Profession removed");
      await load({ silent: true });
      if (profession.industryKey) {
        setExpandedByIndustry((current) => ({ ...current, [profession.industryKey!]: true }));
      }
      if (isDetailView) router.replace(PROFESSION_LIST_HREF);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete profession");
    } finally {
      setRemovingProfession(false);
    }
  }

  function selectIndustry(key: string, options?: { expand?: boolean }) {
    setSelectedIndustryKey(key);
    if (options?.expand) {
      setExpandedByIndustry((current) => ({ ...current, [key]: true }));
    }
  }

  function applyIndustryFilter(nextKey: string) {
    setIndustryFilterKey(nextKey || "all");
    setProfessionFilterId("all");
    setFilterMenuOpen(false);
  }

  function applyProfessionFilter(professionId: string) {
    if (professionId === "all") {
      setProfessionFilterId("all");
      setFilterMenuOpen(false);
      return;
    }
    const match = professions.find((row) => row.id === professionId);
    if (!match) return;
    const industryKeyForProfession = match.industryKey || "other";
    setProfessionFilterId(professionId);
    setIndustryFilterKey(industryKeyForProfession);
    selectIndustry(industryKeyForProfession, { expand: true });
    setFilterMenuOpen(false);
  }

  function clearAllFilters() {
    setIndustryFilterKey("all");
    setProfessionFilterId("all");
    setSearchQuery("");
    setFilterMenuOpen(false);
  }

  useEffect(() => {
    if (industryFilterKey === "all") return;
    setSelectedIndustryKey(industryFilterKey);
    setExpandedByIndustry((current) => ({ ...current, [industryFilterKey]: true }));
  },[industryFilterKey, setExpandedByIndustry, setSelectedIndustryKey]);

  useEffect(() => {
    if (professionFilterId === "all") return;
    const match = professions.find((row) => row.id === professionFilterId);
    if (!match) {
      setProfessionFilterId("all");
      return;
    }
    const industryKeyForProfession = match.industryKey || "other";
    if (industryFilterKey !== industryKeyForProfession) {
      setIndustryFilterKey(industryKeyForProfession);
    }
    setSelectedIndustryKey(industryKeyForProfession);
    setExpandedByIndustry((current) => ({ ...current, [industryKeyForProfession]: true }));
  },[professionFilterId, professions, industryFilterKey, setSelectedIndustryKey, setExpandedByIndustry, setProfessionFilterId, setIndustryFilterKey]);

  const selectedDetailProfession = isDetailView
    ? professions.find((row) => row.id === requestedProfessionId) ?? null
    : null;

  useEffect(() => {
    setResponsibleDraft(selectedDetailProfession?.responsibleParty ?? EMPTY_RESPONSIBLE_PARTY);
  }, [selectedDetailProfession]);

  async function saveResponsibleParty() {
    if (!selectedDetailProfession || !canManage || savingResponsible) return;
    setSavingResponsible(true);
    try {
      const response = await screenFetch(
        `/api/admin/professions/${encodeURIComponent(selectedDetailProfession.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ responsibleParty: responsibleDraft }),
        }
      );
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        profession?: { responsibleParty?: ResponsiblePartyConfig };
      };
      if (!response.ok) {
        throw new Error(payload.error || "Could not update responsible party");
      }
      const nextConfig = payload.profession?.responsibleParty ?? responsibleDraft;
      setProfessions((current) =>
        current.map((row) =>
          row.id === selectedDetailProfession.id
            ? { ...row, responsibleParty: nextConfig }
            : row
        )
      );
      toast.success("Responsible party updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update responsible party");
    } finally {
      setSavingResponsible(false);
    }
  }

  async function save() {
    if (!selectedId || !canManage || saving) return;
    setSaving(true);
    try {
      const response = await screenFetch("/api/admin/profession-documents", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          professionId: selectedId,
          documents: documents.map((doc) => ({
            id: doc.id,
            name: doc.name,
            documentKind: doc.documentKind,
            isRequired: doc.isRequired,
            hasExpiration: doc.hasExpiration,
          })),
        }),
      });
      const payload = (await response.json()) as { error?: string; documents?: DocumentDraft[] };
      if (!response.ok) throw new Error(payload.error || "Could not save documents");
      const next = (payload.documents ?? []).map((doc) => ({
        ...doc,
        hasExpiration: doc.hasExpiration === true,
      }));
      setDrafts((current) => ({ ...current, [selectedId]: next }));
      setSaved((current) => ({ ...current, [selectedId]: JSON.stringify(next) }));
      setProfessions((current) =>
        current.map((row) => (row.id === selectedId ? { ...row, documents: next } : row))
      );
      toast.success("Upload documents saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save documents");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <section className="space-y-4">
        <div className="h-10 max-w-xl rounded-xl bg-[#E5E7EB] motion-safe:animate-pulse" />
        <div className="h-48 rounded-2xl bg-[#E5E7EB] motion-safe:animate-pulse" />
      </section>
    );
  }

  if (isDetailView) {
    return (
      <section className="space-y-5">
        {error ? (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        ) : null}
        {!error && !selected && !loading ? (
          <p className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-4 py-6 text-sm text-[#64748B]">
            Profession not found.{" "}
            <Link href={PROFESSION_LIST_HREF} className="font-medium text-[#012352] hover:underline">
              Back to all professions
            </Link>
          </p>
        ) : null}
        {selected ? (
          <div
            ref={documentsPanelRef}
            tabIndex={-1}
            className="scroll-mt-4 rounded-2xl border border-[#E5E7EB] bg-white shadow-sm shadow-slate-900/[0.03] outline-none"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#F1F5F9] px-4 py-4 sm:px-5">
              <div className="min-w-0 space-y-3">
                <Link
                  href={PROFESSION_LIST_HREF}
                  onClick={(event) => {
                    if (dirty && !window.confirm("Discard unsaved document changes for this profession?")) {
                      event.preventDefault();
                      return;
                    }
                    discardDirtyDraft();
                  }}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#012352] hover:underline"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden />
                  All professions
                </Link>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                    Documents
                  </p>
                  <h2 className="mt-0.5 truncate text-base font-semibold text-[#0F172A]">
                    {selected.name}
                  </h2>
                  <p className="text-sm text-[#64748B]">
                    Certificates, licenses, and other upload requirements
                  </p>
                </div>
                {professions.length > 1 ? (
                  <SelectField
                    label="Switch profession"
                    value={selected.id}
                    onChange={(event) => openProfessionDocs(event.target.value)}
                    className="sm:w-[280px]"
                  >
                    {professions.map((profession) => (
                      <option key={profession.id} value={profession.id}>
                        {profession.name}
                      </option>
                    ))}
                  </SelectField>
                ) : null}
              </div>
              {canManage ? (
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEditProfession(selected)}
                    aria-label={`Edit ${selected.name}`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-[#012352] hover:bg-[#F8FAFC]"
                  >
                    <Pencil className="h-4 w-4" aria-hidden />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRemove(true)}
                    aria-label={`Delete ${selected.name}`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-[#B91C1C] hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                    Delete
                  </button>
                </div>
              ) : null}
            </div>

            <div className="border-b border-[#F1F5F9] bg-[#F8FAFC]/70 px-4 py-3.5 sm:px-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-2">
                  <div>
                    <p className="text-xs font-semibold text-[#0F172A]">
                      Expiration &amp; Credential Responsible Party
                    </p>
                    <p className="text-xs text-[#64748B]">
                      Choose who receives credential expiration alerts (defaults to Compliance Admin if unset or inactive).
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Responsible party type"
                      disabled={!canManage || savingResponsible}
                      value={responsibleDraft.type ?? ""}
                      onChange={(event) => {
                        const raw = event.target.value;
                        if (!raw) {
                          setResponsibleDraft(EMPTY_RESPONSIBLE_PARTY);
                        } else {
                          setResponsibleDraft({
                            type: raw as ResponsiblePartyType,
                            userId: null,
                            workerId: null,
                            emailAlias: null,
                          });
                        }
                      }}
                      className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm text-[#0F172A] outline-none focus:border-[#012352] disabled:bg-[#F8FAFC]"
                    >
                      <option value="">Compliance Admin (Default fallback)</option>
                      <option value="worker">Assigned Worker / Employee</option>
                      <option value="internal_user">Internal User (HR / Compliance)</option>
                      <option value="external_user">External / Third-Party Contact</option>
                      <option value="email_alias">Email Alias (Email-only alerts)</option>
                    </select>

                    {responsibleDraft.type === "worker" ? (
                      <select
                        aria-label="Select responsible worker"
                        disabled={!canManage || savingResponsible}
                        value={responsibleDraft.workerId ?? ""}
                        onChange={(event) =>
                          setResponsibleDraft((cur) => ({ ...cur, workerId: event.target.value || null }))
                        }
                        className="h-9 min-w-[220px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm text-[#0F172A] outline-none focus:border-[#012352]"
                      >
                        <option value="">Select worker / employee…</option>
                        {responsibleOptions.workers.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}{w.email ? ` (${w.email})` : ""}
                          </option>
                        ))}
                      </select>
                    ) : null}

                    {responsibleDraft.type === "internal_user" ? (
                      <select
                        aria-label="Select responsible internal user"
                        disabled={!canManage || savingResponsible}
                        value={responsibleDraft.userId ?? ""}
                        onChange={(event) =>
                          setResponsibleDraft((cur) => ({ ...cur, userId: event.target.value || null }))
                        }
                        className="h-9 min-w-[220px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm text-[#0F172A] outline-none focus:border-[#012352]"
                      >
                        <option value="">Select internal user…</option>
                        {responsibleOptions.internalUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name} ({u.email})
                          </option>
                        ))}
                      </select>
                    ) : null}

                    {responsibleDraft.type === "external_user" ? (
                      <select
                        aria-label="Select responsible external user"
                        disabled={!canManage || savingResponsible}
                        value={responsibleDraft.userId ?? ""}
                        onChange={(event) =>
                          setResponsibleDraft((cur) => ({ ...cur, userId: event.target.value || null }))
                        }
                        className="h-9 min-w-[240px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm text-[#0F172A] outline-none focus:border-[#012352]"
                      >
                        <option value="">Select external partner…</option>
                        {responsibleOptions.externalUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}{u.firmName ? ` — ${u.firmName}` : ""} ({u.email})
                          </option>
                        ))}
                      </select>
                    ) : null}

                    {responsibleDraft.type === "email_alias" ? (
                      <input
                        type="email"
                        aria-label="Responsible email alias"
                        disabled={!canManage || savingResponsible}
                        value={responsibleDraft.emailAlias ?? ""}
                        onChange={(event) =>
                          setResponsibleDraft((cur) => ({ ...cur, emailAlias: event.target.value }))
                        }
                        placeholder="compliance-alerts@company.com"
                        className="h-9 min-w-[240px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#0F172A] outline-none focus:border-[#012352]"
                      />
                    ) : null}
                  </div>
                </div>
                {canManage ? (
                  <button
                    type="button"
                    disabled={savingResponsible}
                    onClick={() => void saveResponsibleParty()}
                    className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-3.5 text-xs font-semibold text-[#012352] hover:bg-[#F1F5F9] disabled:opacity-60"
                  >
                    {savingResponsible ? "Saving…" : "Save Routing"}
                  </button>
                ) : null}
              </div>
            </div>

            <div className="space-y-3 p-4 sm:p-5">
              {documents.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-8 text-center">
                  <div className="mx-auto mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-white text-[#94A3B8] shadow-sm">
                    <FileText className="h-4 w-4" aria-hidden />
                  </div>
                  <p className="text-sm text-[#64748B]">
                    No certificates or licenses for {selected.name} yet.
                  </p>
                </div>
              ) : (
                <ul className="space-y-2">
                  {documents.map((doc) => (
                    <li
                      key={doc.id}
                      className="grid gap-2 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3 sm:grid-cols-[minmax(0,1fr)_168px_auto_auto_auto] sm:items-center"
                    >
                      <label className="block">
                        <span className="sr-only">Document name</span>
                        <input
                          value={doc.name}
                          disabled={!canManage}
                          onChange={(event) => updateDocument(doc.id, { name: event.target.value })}
                          placeholder="Certificate or license name"
                          className={inputClassName}
                        />
                      </label>
                      <SelectField
                        label="Document type"
                        value={settingsDocumentKind(doc.documentKind)}
                        disabled={!canManage}
                        onChange={(event) =>
                          updateDocument(doc.id, {
                            documentKind: settingsDocumentKind(
                              event.target.value as DocumentKind
                            ),
                          })
                        }
                      >
                        {SETTINGS_PROFESSION_DOCUMENT_KINDS.map((kind) => (
                          <option key={kind} value={kind}>
                            {professionDocumentKindLabel(kind)}
                          </option>
                        ))}
                      </SelectField>
                      <label className="inline-flex items-center gap-2 text-sm text-[#0F172A]">
                        <RequiredCheckbox
                          checked={doc.isRequired}
                          disabled={!canManage}
                          onChange={(isRequired) => updateDocument(doc.id, { isRequired })}
                        />
                        {doc.isRequired ? "Required" : "Optional"}
                      </label>
                      <div className="inline-flex items-center gap-2 text-sm text-[#0F172A]">
                        <span className="text-[#64748B]">Expiry</span>
                        <SelectField
                          label={`${doc.name || "Document"} requires expiry date`}
                          value={doc.hasExpiration ? "yes" : "no"}
                          disabled={!canManage}
                          onChange={(event) =>
                            updateDocument(doc.id, { hasExpiration: event.target.value === "yes" })
                          }
                          className="w-[88px]"
                        >
                          <option value="yes">Yes</option>
                          <option value="no">No</option>
                        </SelectField>
                      </div>
                      <button
                        type="button"
                        disabled={!canManage}
                        onClick={() => {
                          if (!selectedId) return;
                          setDrafts((current) => ({
                            ...current,
                            [selectedId]: (current[selectedId] ?? []).filter((row) => row.id !== doc.id),
                          }));
                        }}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#64748B] hover:bg-white hover:text-[#B91C1C] disabled:opacity-40"
                        aria-label={`Remove ${doc.name || "document"}`}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F1F5F9] pt-4">
                <button
                  type="button"
                  disabled={!canManage}
                  onClick={() => {
                    if (!selectedId) return;
                    setDrafts((current) => ({
                      ...current,
                      [selectedId]: [...(current[selectedId] ?? []), newDocument()],
                    }));
                  }}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#012352] hover:underline disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" aria-hidden />
                  Add certificate or license
                </button>
                <button
                  type="button"
                  disabled={!canManage || !dirty || saving}
                  onClick={() => void save()}
                  className="inline-flex h-10 items-center justify-center rounded-lg bg-[color:var(--brand-primary)] px-5 text-sm font-medium text-white disabled:opacity-60"
                >
                  {saving ? "Savingâ€¦" : "Save documents"}
                </button>
              </div>
              {!canManage ? (
                <p className="text-xs text-[#64748B]">Only an administrator can change these documents.</p>
              ) : null}
            </div>

            <div id="assessment" className="scroll-mt-4 border-t border-[#F1F5F9] p-4 sm:p-5">
              <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 sm:p-5">
                <Suspense
                  fallback={
                    <p className="text-sm text-[#64748B]">Loading skill assessment…</p>
                  }
                >
                  <AssessmentSettingsPanel
                    embedded
                    professionId={selected.id}
                    professionName={selected.name}
                  />
                </Suspense>
              </div>
            </div>
          </div>
        ) : null}

        {confirmRemove && selected ? (
          <ConfirmDialog
            title={`Delete ${selected.name}?`}
            message="This removes the profession from your organization and deactivates its document requirements. You can add it again later. Onboarding flows that still use this profession must be updated first."
            confirmLabel="Remove"
            confirming={removingProfession}
            onCancel={() => setConfirmRemove(false)}
            onConfirm={() => void removeProfession()}
          />
        ) : null}

        {editingProfessionId ? (
          <EditProfessionDialog
            name={editName}
            saving={savingProfessionName}
            onNameChange={setEditName}
            onCancel={() => {
              setEditingProfessionId(null);
              setEditName("");
            }}
            onSave={() => void saveProfessionName()}
          />
        ) : null}
      </section>
    );
  }

  const selectedIndustryCodePrefix = selectedIndustry
    ? industryPrefix(selectedIndustry.label)
    : "PR";
  const selectedIndustrySampleCode = `${selectedIndustryCodePrefix}-${String(
    Math.max(selectedIndustryProfessions.length, 1)
  ).padStart(3, "0")}`;

  return (
    <section className="w-full min-w-0 max-w-full space-y-5 overflow-x-hidden max-[449px]:space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3 max-[449px]:gap-2">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold leading-6 tracking-tight text-[#0F172A] max-[449px]:text-base">
            Professions
          </h1>
          <p className="mt-1 text-sm leading-5 text-[#64748B] max-[449px]:text-xs">
            Organize job industry and manage their positions.
          </p>
        </div>
        {canManage ? (
          <button
            type="button"
            onClick={() => setAddIndustryOpen(true)}
            className="ml-auto inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[color:var(--brand-primary)] px-4 text-sm font-medium text-white hover:brightness-95 max-[449px]:h-9 max-[449px]:px-3 max-[449px]:text-xs"
          >
            <Plus className="h-4 w-4" aria-hidden />
            Add Industry
          </button>
        ) : null}
      </div>

      {error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      ) : null}

      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 max-w-full space-y-4 overflow-x-hidden max-[449px]:space-y-3">
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                aria-hidden
              />
              <input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search job categories and positions..."
                aria-label="Search job categories and positions"
                className="h-10 w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-white py-0 pl-9 pr-3 text-sm text-[#0F172A] outline-none transition-colors placeholder:text-[#94A3B8] focus-visible:border-[#012352] focus-visible:ring-2 focus-visible:ring-[color:color-mix(in_srgb,#012352_16%,transparent)] max-[449px]:h-9 max-[449px]:text-xs"
              />
            </div>
            <div className="flex w-full min-w-0 items-center gap-2 max-[449px]:gap-1.5 sm:w-auto">
              <SettingsSelect
                aria-label="Filter industries"
                value={industryFilterKey}
                onChange={(next) => applyIndustryFilter(next || "all")}
                className="min-w-0 flex-1 sm:w-[240px]"
                triggerClassName="rounded-xl border-[#E2E8F0] max-[449px]:h-9 max-[449px]:text-xs"
                options={[
                  { value: "all", label: "All Industry" },
                  ...industries.map((industry) => ({
                    value: industry.key,
                    label: industry.label,
                  })),
                ]}
              />
              <div className="relative shrink-0" ref={filterMenuRef}>
                <button
                  type="button"
                  aria-label="Open filters"
                  aria-expanded={filterMenuOpen}
                  aria-haspopup="menu"
                  title={filtersActive ? "Filters active — open to change or clear" : "Filter by industry or profession"}
                  onClick={() => setFilterMenuOpen((current) => !current)}
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border transition max-[449px]:h-9 max-[449px]:w-9 ${
                    filtersActive
                      ? "border-[color:var(--brand-primary)] bg-[color:color-mix(in_srgb,var(--brand-primary)_10%,white)] text-[color:var(--brand-primary)]"
                      : "border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]"
                  }`}
                >
                  <SlidersHorizontal className="h-4 w-4" aria-hidden />
                </button>
                {filterMenuOpen ? (
                  <div
                    role="menu"
                    aria-label="Profession filters"
                    className="absolute right-0 top-[calc(100%+4px)] z-50 w-[min(260px,calc(100vw-5.5rem))] overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-lg"
                  >
                    <div className="flex border-b border-[#F1F5F9] p-1">
                      <button
                        type="button"
                        onClick={() => setFilterMenuTab("industry")}
                        className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
                          filterMenuTab === "industry"
                            ? "bg-[color:color-mix(in_srgb,var(--brand-primary)_12%,white)] text-[color:var(--brand-primary)]"
                            : "text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
                        }`}
                      >
                        Industry
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilterMenuTab("profession")}
                        className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
                          filterMenuTab === "profession"
                            ? "bg-[color:color-mix(in_srgb,var(--brand-primary)_12%,white)] text-[color:var(--brand-primary)]"
                            : "text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
                        }`}
                      >
                        Profession
                      </button>
                    </div>

                    {filterMenuTab === "industry" ? (
                      <div className="py-1">
                        <p className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                          Filter by industry
                        </p>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => applyIndustryFilter("all")}
                          className={`flex w-full px-3 py-2 text-left text-sm transition hover:bg-[#F8FAFC] ${
                            industryFilterKey === "all" && professionFilterId === "all"
                              ? "font-medium text-[color:var(--brand-primary)]"
                              : "text-[#0F172A]"
                          }`}
                        >
                          All Industry
                        </button>
                        <div className="max-h-56 overflow-y-auto">
                          {industries.map((industry) => {
                            const active =
                              industryFilterKey === industry.key && professionFilterId === "all";
                            return (
                              <button
                                key={industry.key}
                                type="button"
                                role="menuitem"
                                onClick={() => applyIndustryFilter(industry.key)}
                                className={`flex w-full px-3 py-2 text-left text-sm transition hover:bg-[#F8FAFC] ${
                                  active
                                    ? "font-medium text-[color:var(--brand-primary)]"
                                    : "text-[#0F172A]"
                                }`}
                              >
                                {industry.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="py-1">
                        <p className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                          Filter by profession
                        </p>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => applyProfessionFilter("all")}
                          className={`flex w-full px-3 py-2 text-left text-sm transition hover:bg-[#F8FAFC] ${
                            professionFilterId === "all"
                              ? "font-medium text-[color:var(--brand-primary)]"
                              : "text-[#0F172A]"
                          }`}
                        >
                          All Professions
                        </button>
                        <div className="max-h-56 overflow-y-auto">
                          {professionFilterOptions.length === 0 ? (
                            <p className="px-3 py-2 text-sm text-[#94A3B8]">No professions yet</p>
                          ) : (
                            professionFilterOptions.map((profession) => {
                              const active = professionFilterId === profession.id;
                              const industryLabel =
                                industries.find(
                                  (row) => row.key === (profession.industryKey || "other")
                                )?.label ?? "Industry";
                              return (
                                <button
                                  key={profession.id}
                                  type="button"
                                  role="menuitem"
                                  onClick={() => applyProfessionFilter(profession.id)}
                                  className={`flex w-full flex-col px-3 py-2 text-left transition hover:bg-[#F8FAFC] ${
                                    active
                                      ? "bg-[color:color-mix(in_srgb,var(--brand-primary)_8%,white)]"
                                      : ""
                                  }`}
                                >
                                  <span
                                    className={`truncate text-sm ${
                                      active
                                        ? "font-medium text-[color:var(--brand-primary)]"
                                        : "text-[#0F172A]"
                                    }`}
                                  >
                                    {profession.name}
                                  </span>
                                  <span className="truncate text-[11px] text-[#94A3B8]">
                                    {industryLabel}
                                  </span>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}

                    {filtersActive ? (
                      <div className="border-t border-[#F1F5F9] py-1">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={clearAllFilters}
                          className="flex w-full px-3 py-2 text-left text-sm font-medium text-[#012352] hover:bg-[#F8FAFC]"
                        >
                          Clear filters
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          {visibleIndustries.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#E5E7EB] bg-white px-4 py-10 text-center">
              <p className="text-sm font-medium text-[#0F172A]">
                {industries.length === 0 ? "No industries yet" : "No matching industries"}
              </p>
              <p className="mt-1 text-sm text-[#64748B]">
                {industries.length === 0
                  ? "Add an industry to start organizing professions and documents."
                  : "Try a different search or industry filter."}
              </p>
              {canManage && industries.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setAddIndustryOpen(true)}
                  className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-[color:var(--brand-primary)] px-3 text-sm font-medium text-white"
                >
                  <Plus className="h-4 w-4" aria-hidden />
                  Add Industry
                </button>
              ) : null}
            </div>
          ) : (
            visibleIndustries.map((industry) => {
              const industryProfessions = filteredProfessionsByIndustry[industry.key] ?? [];
              const totalCount = (professionsByIndustry[industry.key] ?? []).length;
              const industryAvailable = availableProfessions.filter(
                (option) => option.industryKey === industry.key
              );
              const listExpanded = expandedByIndustry[industry.key] ?? false;
              const selectedCatalogKey = selectedCatalogKeyByIndustry[industry.key] ?? "";
              const isSelectedIndustry = selectedIndustry?.key === industry.key;
              const industryMeta = industryMetaByKey[industry.key];

              return (
                <div
                  key={industry.key}
                  className={`relative min-w-0 max-w-full rounded-2xl border bg-white shadow-sm shadow-slate-900/[0.03] ${
                    isSelectedIndustry ? "border-[#CBD5E1] z-[1]" : "border-[#E5E7EB]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1 px-3 py-3 max-[449px]:gap-0.5 max-[449px]:px-2 max-[449px]:py-2.5 sm:gap-2 sm:px-4">
                    <button
                      type="button"
                      onClick={() => {
                        selectIndustry(industry.key);
                        setExpandedByIndustry((current) => ({
                          ...current,
                          [industry.key]: !(current[industry.key] ?? false),
                        }));
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-1 py-1 text-left hover:bg-[#F8FAFC] max-[449px]:gap-1.5 max-[449px]:px-0"
                      aria-expanded={listExpanded}
                    >
                      {industryMeta?.iconId ? (
                        <IndustryIconBadge
                          iconId={industryMeta.iconId}
                          className="max-[449px]:h-8 max-[449px]:w-8 [&_svg]:max-[449px]:h-4 [&_svg]:max-[449px]:w-4"
                        />
                      ) : (
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EEF2FF] text-[#012352] max-[449px]:h-8 max-[449px]:w-8">
                          <Briefcase className="h-5 w-5 max-[449px]:h-4 max-[449px]:w-4" aria-hidden />
                        </span>
                      )}
                      <span className="min-w-0 flex-1 overflow-hidden">
                        <span className="block truncate text-sm font-semibold text-[#0F172A] max-[449px]:text-[0.7rem] max-[449px]:leading-4">
                          {industry.label}
                        </span>
                        <span className="block truncate text-xs text-[#64748B] max-[449px]:text-[0.65rem]">
                          {totalCount} {totalCount === 1 ? "position" : "positions"} available
                        </span>
                      </span>
                    </button>

                    <div className="flex shrink-0 items-center gap-0 max-[449px]:-mr-0.5">
                      <button
                        type="button"
                        aria-label={listExpanded ? `Collapse ${industry.label}` : `Expand ${industry.label}`}
                        onClick={() => {
                          selectIndustry(industry.key);
                          setExpandedByIndustry((current) => ({
                            ...current,
                            [industry.key]: !(current[industry.key] ?? false),
                          }));
                        }}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] max-[449px]:h-7 max-[449px]:w-7"
                      >
                        {listExpanded ? (
                          <ChevronUp className="h-4 w-4" aria-hidden />
                        ) : (
                          <ChevronDown className="h-4 w-4" aria-hidden />
                        )}
                      </button>

                      <div className="relative">
                        <button
                          type="button"
                          aria-label={`Industry actions for ${industry.label}`}
                          aria-expanded={industryMenuKey === industry.key}
                          aria-haspopup="menu"
                          onClick={(event) => {
                            industryMenuTriggerRef.current = event.currentTarget;
                            selectIndustry(industry.key);
                            setRowMenuId(null);
                            setIndustryMenuKey((current) =>
                              current === industry.key ? null : industry.key
                            );
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] max-[449px]:h-7 max-[449px]:w-7"
                        >
                          <MoreHorizontal className="h-4 w-4" aria-hidden />
                        </button>
                      </div>
                    </div>
                  </div>

                  {listExpanded ? (
                    <div className="overflow-visible rounded-b-2xl border-t border-[#F1F5F9]">
                      {industryProfessions.length === 0 ? (
                        <div className="px-4 py-10 text-center">
                          <p className="text-sm font-medium text-[#0F172A]">No professions yet</p>
                          <p className="mt-1 text-sm text-[#64748B]">
                            Add a position below to configure documents and assessments.
                          </p>
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="min-w-full text-left text-sm">
                            <thead className="bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                              <tr>
                                <th className="px-4 py-2.5 font-semibold">Code</th>
                                <th className="px-4 py-2.5 font-semibold">Professions</th>
                                <th className="px-4 py-2.5 font-semibold">Linked Assessment</th>
                                <th className="px-4 py-2.5 font-semibold">Documents</th>
                                <th className="px-4 py-2.5 font-semibold">Action</th>
                              </tr>
                            </thead>
                            <tbody>
                              {industryProfessions.map((profession, rowIndex) => {
                                const globalIndex = professions.findIndex(
                                  (row) => row.id === profession.id
                                );
                                const code = professionCode(
                                  profession,
                                  globalIndex >= 0 ? globalIndex : rowIndex,
                                  industry.label
                                );
                                const assessmentLabel =
                                  assessmentLabelByProfession[profession.id] ?? "—";
                                return (
                                  <tr
                                    key={profession.id}
                                    className="border-t border-[#F1F5F9] bg-white"
                                  >
                                    <td className="px-4 py-3 font-mono text-xs text-[#64748B]">
                                      {code}
                                    </td>
                                    <td className="px-4 py-3">
                                      <Link
                                        href={professionDetailHref(profession.id)}
                                        className="text-sm font-medium text-[color:var(--brand-primary)] hover:underline"
                                      >
                                        {profession.name}
                                      </Link>
                                    </td>
                                    <td className="px-4 py-3">
                                      {assessmentLabel !== "—" ? (
                                        <div className="min-w-0">
                                          <Link
                                            href={`${professionDetailHref(profession.id)}#assessment`}
                                            className="text-sm font-medium text-[#012352] hover:underline"
                                            title={assessmentLabel}
                                          >
                                            View Assessment
                                          </Link>
                                          <p className="mt-0.5 truncate text-xs text-[#64748B]" title={assessmentLabel}>
                                            {assessmentLabel}
                                          </p>
                                        </div>
                                      ) : (
                                        <span className="text-sm text-[#94A3B8]">—</span>
                                      )}
                                    </td>
                                    <td className="px-4 py-3">
                                      <Link
                                        href={professionDetailHref(profession.id)}
                                        className="text-sm font-medium text-[#012352] hover:underline"
                                      >
                                        View Docs
                                      </Link>
                                    </td>
                                    <td className="px-4 py-3">
                                      <div className="relative">
                                        {canManage ? (
                                          <button
                                            type="button"
                                            aria-label={`More actions for ${profession.name}`}
                                            aria-expanded={rowMenuId === profession.id}
                                            aria-haspopup="menu"
                                            onClick={(event) => {
                                              rowMenuTriggerRef.current = event.currentTarget;
                                              setIndustryMenuKey(null);
                                              setRowMenuId((current) =>
                                                current === profession.id ? null : profession.id
                                              );
                                            }}
                                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9]"
                                          >
                                            <MoreHorizontal className="h-4 w-4" aria-hidden />
                                          </button>
                                        ) : (
                                          <span className="text-xs text-[#94A3B8]">—</span>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {canManage ? (
                        <div className="relative z-10 space-y-3 overflow-visible rounded-b-2xl border-t border-[#F1F5F9] bg-[#FCFCFD] px-4 py-4">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                selectIndustry(industry.key);
                                openCustomProfessionModal(industry.key);
                              }}
                              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm font-medium text-[#012352] hover:bg-[#F8FAFC]"
                            >
                              <Plus className="h-4 w-4" aria-hidden />
                              Add Position
                            </button>
                          </div>

                          {industryAvailable.length > 0 ? (
                            <form
                              className="relative z-20 flex flex-col gap-2 overflow-visible sm:flex-row sm:items-center"
                              onSubmit={(event) => {
                                event.preventDefault();
                                void addCatalogProfession(industry.key);
                              }}
                            >
                              <SelectField
                                label={`Select catalog profession for ${industry.label}`}
                                value={selectedCatalogKey}
                                onChange={(event) =>
                                  setSelectedCatalogKeyByIndustry((current) => ({
                                    ...current,
                                    [industry.key]: event.target.value,
                                  }))
                                }
                                className="sm:w-[280px]"
                                dropUp
                              >
                                <option value="">Or choose from catalog</option>
                                {industryAvailable.map((option) => (
                                  <option key={option.key} value={option.key}>
                                    {option.name}
                                  </option>
                                ))}
                              </SelectField>
                              <button
                                type="submit"
                                disabled={addingProfession || selectedCatalogKey.length === 0}
                                className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-[#012352] bg-white px-3 text-sm font-medium text-[#012352] hover:bg-[#F8FAFC] disabled:opacity-50"
                              >
                                Add from catalog
                              </button>
                            </form>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>

        <aside className="min-w-0 space-y-3 xl:sticky xl:top-4 xl:self-start">
          {selectedIndustry ? (
            <div className="min-w-0 rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-sm shadow-slate-900/[0.03] max-[449px]:p-3 sm:p-5">
              <div className="flex min-w-0 items-start gap-3 max-[449px]:gap-2">
                {industryMetaByKey[selectedIndustry.key]?.iconId ? (
                  <IndustryIconBadge
                    iconId={industryMetaByKey[selectedIndustry.key]?.iconId}
                    className="max-[449px]:h-8 max-[449px]:w-8 [&_svg]:max-[449px]:h-4 [&_svg]:max-[449px]:w-4"
                  />
                ) : (
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#EEF2FF] text-[#012352] max-[449px]:h-8 max-[449px]:w-8">
                    <Briefcase className="h-5 w-5 max-[449px]:h-4 max-[449px]:w-4" aria-hidden />
                  </span>
                )}
                <div className="min-w-0 flex-1 overflow-hidden">
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-semibold text-[#0F172A] max-[449px]:text-[0.7rem] max-[449px]:leading-4">
                        {selectedIndustry.label}
                      </h2>
                      <p className="mt-0.5 text-xs leading-5 text-[#64748B]">
                        {industryMetaByKey[selectedIndustry.key]?.description ||
                          industryTagline(selectedIndustry.key, selectedIndustry.label)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditIndustry(selectedIndustry.key)}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-sm font-medium text-[#012352] hover:bg-[#F8FAFC]"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden />
                      Edit
                    </button>
                  </div>
                </div>
              </div>

              <div className="mt-5 space-y-4">
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-[#334155]">Profession Code</span>
                  <input
                    readOnly
                    value={selectedIndustrySampleCode}
                    className={`${inputClassName} bg-[#F8FAFC]`}
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-[#334155]">Description</span>
                  <textarea
                    readOnly
                    rows={4}
                    value={
                      industryMetaByKey[selectedIndustry.key]?.description ||
                      industryDescription(selectedIndustry.key, selectedIndustry.label)
                    }
                    className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2 text-sm leading-6 text-[#0F172A] outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-[#334155]">Total Positions</span>
                  <input
                    readOnly
                    value={String(selectedIndustryProfessions.length)}
                    className={`${inputClassName} bg-[#F8FAFC]`}
                  />
                </label>

                <div className="space-y-2">
                  <p className="text-sm font-medium text-[#334155]">Professions</p>
                  {selectedIndustryProfessions.length === 0 ? (
                    <p className="text-sm text-[#94A3B8]">No positions added yet.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {selectedIndustryProfessions.map((profession) => (
                        <Link
                          key={profession.id}
                          href={professionDetailHref(profession.id)}
                          className="inline-flex rounded-full bg-[#EEF2F6] px-3 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#E2E8F0]"
                        >
                          {profession.name}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-[#E5E7EB] bg-white px-4 py-8 text-center text-sm text-[#64748B]">
              Select an industry to view details.
            </div>
          )}
        </aside>
      </div>

      <AddIndustryModal
        open={addIndustryOpen}
        suppressed={Boolean(customProfessionIndustryKey)}
        mode="create"
        industries={addableIndustries}
        availableProfessions={availableProfessions}
        extraCustomNames={extraCustomNamesForIndustryCreate}
        creating={creatingIndustry || Boolean(addingIndustryKey)}
        onClose={() => {
          if (creatingIndustry || addingIndustryKey) return;
          setAddIndustryOpen(false);
          setExtraCustomNamesForIndustryCreate([]);
          setPendingCustomAssessmentByName({});
        }}
        onSubmit={(value) => void createIndustryFromModal(value)}
        onRequestCustomProfession={(industryKeyToUse) =>
          openCustomProfessionModal(industryKeyToUse, { pending: true })
        }
        onRemoveExtraCustomName={(name) => {
          setExtraCustomNamesForIndustryCreate((current) =>
            current.filter((item) => item !== name)
          );
          setPendingCustomAssessmentByName((current) => {
            const next = { ...current };
            delete next[name];
            return next;
          });
        }}
      />

      <AddIndustryModal
        open={Boolean(editIndustry)}
        mode="edit"
        industries={
          editIndustry
            ? [{ key: editIndustry.key, label: editIndustry.label }]
            : []
        }
        availableProfessions={editIndustryProfessionOptions}
        lockedCatalogKeys={editIndustryLockedCatalogKeys}
        initialValue={editIndustryInitialValue}
        creating={creatingIndustry}
        onClose={() => {
          if (creatingIndustry) return;
          setEditIndustryKey(null);
        }}
        onSubmit={(value) => void saveIndustryFromModal(value)}
      />

      <AddCustomProfessionModal
        open={Boolean(customProfessionIndustryKey)}
        industryLabel={
          industries.find((row) => row.key === customProfessionIndustryKey)?.label ||
          addableIndustries.find((row) => row.key === customProfessionIndustryKey)?.label ||
          "Industry"
        }
        assessments={assessmentOptions}
        creating={addingProfession}
        onClose={() => {
          if (addingProfession) return;
          setCustomProfessionIndustryKey(null);
          setCustomProfessionPendingForIndustryCreate(false);
        }}
        onCreate={(value) => void createCustomProfessionFromModal(value)}
      />

      {pendingDeleteProfession ? (
        <ConfirmDialog
          title={`Delete ${pendingDeleteProfession.name}?`}
          message="This removes the profession from your organization and deactivates its document requirements. You can add it again later. Onboarding flows that still use this profession must be updated first."
          confirmLabel="Remove"
          confirming={removingProfession}
          onCancel={() => setPendingDeleteProfession(null)}
          onConfirm={() => void removeProfession(pendingDeleteProfession)}
        />
      ) : null}

      {editingProfessionId ? (
        <EditProfessionDialog
          name={editName}
          saving={savingProfessionName}
          onNameChange={setEditName}
          onCancel={() => {
            setEditingProfessionId(null);
            setEditName("");
          }}
          onSave={() => void saveProfessionName()}
        />
      ) : null}

      {rowMenuId && typeof document !== "undefined"
        ? createPortal(
            (() => {
              const menuProfession = professions.find((row) => row.id === rowMenuId);
              if (!menuProfession) return null;
              return (
                <div
                  ref={rowMenuRef}
                  role="menu"
                  aria-label={`Actions for ${menuProfession.name}`}
                  style={rowMenuStyle}
                  className="rounded-lg border border-[#E5E7EB] bg-white py-1 shadow-lg"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => openEditProfession(menuProfession)}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden />
                    Edit
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setRowMenuId(null);
                      setPendingDeleteProfession(menuProfession);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[#B91C1C] hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    Delete
                  </button>
                </div>
              );
            })(),
            document.body
          )
        : null}

      {industryMenuKey && typeof document !== "undefined"
        ? createPortal(
            (() => {
              const menuIndustry =
                industries.find((row) => row.key === industryMenuKey) ??
                addableIndustries.find((row) => row.key === industryMenuKey);
              if (!menuIndustry) return null;
              return (
                <div
                  ref={industryMenuRef}
                  role="menu"
                  aria-label={`Actions for ${menuIndustry.label}`}
                  style={industryMenuStyle}
                  className="rounded-lg border border-[#E5E7EB] bg-white py-1 shadow-lg"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIndustryMenuKey(null);
                      selectIndustry(menuIndustry.key, { expand: true });
                      openCustomProfessionModal(menuIndustry.key);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden />
                    Add position
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIndustryMenuKey(null);
                      openEditIndustry(menuIndustry.key);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden />
                    Edit industry
                  </button>
                  <button type="button" role="menuitem" onClick={() => { setIndustryMenuKey(null); void deleteIndustry(menuIndustry.key, menuIndustry.label); }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50">
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />Delete industry
                  </button>
                </div>
              );
            })(),
            document.body
          )
        : null}
    </section>
  );
}


export default withScreenCache<NonNullable<Parameters<typeof ProfessionDocumentsPanel>[0]>>("settings", ProfessionDocumentsPanel, "ProfessionDocumentsPanel.professions");
