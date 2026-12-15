"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Edge, Node } from "@xyflow/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams, usePathname, useRouter } from "next/navigation";
import { isUuid } from "@/lib/validation/uuid";
import toast from "react-hot-toast";

import BuilderWorkflowHeaderSlots from "@/app/admin_recruiter/components/BuilderWorkflowHeaderSlots";
import { useOptionalWorkflowDashboardHeader } from "@/app/admin_recruiter/components/WorkflowDashboardHeaderContext";
import SuccessModal from "@/app/components/SuccessModal";
import { BlankSheetConfirmModal } from "@/app/components/workflow-builder/BlankSheetConfirmModal";
import { WorkflowBuilder } from "@/app/components/workflow-builder";
import type { StepCategory } from "@/app/components/workflow-builder";
import type { WorkflowNodeData, WorkflowState } from "@/app/components/workflow-builder";
import {
  hydrateWorkflowStepLibrary,
} from "@/app/components/onboarding/workflow-step-library";
import type { WorkflowStepLibraryCategory } from "@/lib/onboarding/workflow-step-library-data";
import {
  hydrateCanvasFromBuilderDraft,
  hydrateCanvasFromFlowDraft,
  hydratePublishedCanvas,
  selectBuilderCanvas,
} from "@/lib/onboarding/select-builder-canvas";
import type { TenantOnboardingConfig } from "@/lib/onboarding/types";
import { safeFetchJson } from "@/lib/api/safe-fetch-json";
import { applyApplicantConfigFilters } from "@/lib/onboarding/filter-applicant-steps";
import { configFromWorkflowDraft } from "@/lib/onboarding/config-from-builder-draft";
import { isValidFlowNameInput, normalizeFlowNameKey } from "@/lib/onboarding/validate-flow-name";
import { FLOWS_QUERY_KEY } from "@/lib/onboarding/hooks/use-onboarding-flows";
import { TEMPLATES_QUERY_KEY } from "@/lib/onboarding/hooks/use-onboarding-templates";
import { resolveWorkflowPersistTarget } from "@/lib/onboarding/workflow-template-persist";
import { isSerializableWorkflowState } from "@/lib/onboarding/workflow-builder-serialization";
import {
  clearPendingWorkflowPaste,
  readPendingWorkflowPasteTemplateId,
} from "@/lib/onboarding/workflow-template-pending-paste";
import { writeOnboardingPreview } from "@/lib/onboarding/onboarding-preview-storage";
import { buildWorkflowTestUrl } from "@/lib/onboarding/workflow-test-session";
import {
  builderDraftHasPublishableSteps,
  EMPTY_WORKFLOW_PUBLISH_ERROR,
  PUBLISH_SUCCESS_MESSAGE,
} from "@/lib/onboarding/prepare-published-step-drafts";
import { serializeWorkflowState } from "@/lib/onboarding/workflow-builder-serialization";
import { staffAuthHeaders, staffFetchInit } from "@/lib/staff-auth-headers";
import {
  OnboardingBuilderErrorPanel,
  OnboardingBuilderSaveErrorBanner,
} from "@/app/components/onboarding/OnboardingBuilderErrorPanel";

type BuilderPayload = {
  config?: TenantOnboardingConfig;
  tenantId?: string;
  tenantName?: string | null;
  flowName?: string;
  publishStatus?: "draft" | "published";
  builderDraft?: unknown;
  builderUpdatedAt?: string | null;
  tenantSlug?: string | null;
  error?: string;
  detail?: string;
  code?: string;
};

type BuilderQueryData = {
  payload: BuilderPayload;
  stepLibrary: StepCategory[];
  initialNodes: Node<WorkflowNodeData>[];
  initialEdges: Edge[];
};

type WorkflowTemplateListItem = {
  id: string;
  name: string;
  folder: "presets" | "saved-templates";
  isPreset: boolean;
  status?: "draft" | "published" | "unpublished";
  employmentType?: "W2" | "1099" | "RNR" | null;
  flowName: string | null;
  updatedAt: string;
};

type EditingTemplate = {
  id: string;
  name: string;
  folder: "presets" | "saved-templates";
  isReadOnly: boolean;
  isViewOnly?: boolean;
  status?: "draft" | "published" | "unpublished";
  employmentType?: "W2" | "1099" | "RNR" | null;
  updatedAt: string | null;
};

type SuccessModalState = {
  open: boolean;
  title: string;
  message: string;
  actionHref?: string;
  actionLabel?: string;
};

const BUILDER_STALE_TIME_MS = 5 * 60 * 1000;
const BUILDER_GC_TIME_MS = 10 * 60 * 1000;
const BUILDER_QUERY_KEY = ["onboarding-builder", "effective-tenant"] as const;

function logBuilderDiagnostic(message: string, details?: Record<string, unknown>) {
  if (process.env.NODE_ENV !== "production") {
    console.info(`[OnboardingBuilder] ${message}`, details ?? {});
  }
}

async function loadBuilderData(): Promise<BuilderQueryData> {
  const headers = await staffAuthHeaders();
  const fetchOptions: RequestInit = { headers, credentials: "include" };
  const [libraryRes, res] = await Promise.all([
    safeFetchJson<{ categories?: WorkflowStepLibraryCategory[]; error?: string }>(
      "/api/admin/onboarding-builder/steps-library",
      fetchOptions
    ),
    safeFetchJson<BuilderPayload>("/api/admin/onboarding-builder", fetchOptions),
  ]);

  if (!libraryRes.ok || !libraryRes.data.categories?.length) {
    throw new Error(
      (!libraryRes.ok ? libraryRes.error : null) ??
        libraryRes.data?.error ??
        "Step library is not configured. Add steps in Supabase onboarding_step_library."
    );
  }

  const stepLibrary = hydrateWorkflowStepLibrary(libraryRes.data.categories);

  if (!res.ok) {
    throw new Error(
      res.data?.detail ?? res.data?.error ?? res.error ?? "Could not load onboarding builder"
    );
  }

  const payload = res.data;

  const config = payload.config;
  if (!config || !payload.tenantId) {
    throw new Error("Onboarding configuration is missing for this tenant.");
  }

  const canvas = selectBuilderCanvas(payload, stepLibrary);
  logBuilderDiagnostic("hydrated builder canvas", {
    source: canvas.source,
    publishStatus: payload.publishStatus,
    nodeCount: canvas.nodes.length,
  });

  return {
    payload,
    stepLibrary,
    initialNodes: canvas.nodes,
    initialEdges: canvas.edges,
  };
}

export type TenantOnboardingWorkflowBuilderProps = {
  /** Settings uses a compact card; dashboard fills the workspace below sub-nav. */
  variant?: "settings" | "dashboard";
};

export default function TenantOnboardingWorkflowBuilder({
  variant = "dashboard",
}: TenantOnboardingWorkflowBuilderProps = {}) {
  const isDashboard = variant === "dashboard";
  const workflowHeader = useOptionalWorkflowDashboardHeader();
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const searchParams = useSearchParams();
  const templateIdFromUrl = searchParams.get("template")?.trim() || null;
  const flowIdFromUrl = searchParams.get("flow")?.trim() || null;
  const templateViewOnly = searchParams.get("view") === "1";
  const flowViewOnly = templateViewOnly && Boolean(flowIdFromUrl) && !templateIdFromUrl;
  const queryClient = useQueryClient();
  const prevPathnameRef = useRef<string | null>(null);
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveGenerationRef = useRef(0);
  const flowLoadGenerationRef = useRef(0);
  const suppressFlowHydrateRef = useRef(false);
  const prevStepCountRef = useRef(0);
  const skipNextChange = useRef(true);
  const dataRef = useRef<BuilderQueryData | undefined>(undefined);
  const stepLibraryRef = useRef<StepCategory[]>([]);
  const latestStateRef = useRef<WorkflowState>({ nodes: [], edges: [] });
  /** Always-current optimistic-lock token — updated even when a superseded autosave finishes. */
  const editingFlowUpdatedAtRef = useRef<string | null>(null);
  /** Serialize flow persists so overlapping autosaves cannot share one expectedUpdatedAt. */
  const persistQueueRef = useRef<Promise<void>>(Promise.resolve());
  const lastPersistOptionsRef = useRef<{ publish?: boolean; template?: boolean; silent?: boolean }>(
    {}
  );
  const prevTemplateIdRef = useRef<string | null>(null);
  const initializedTenantRef = useRef<string | null>(null);
  const lastAppliedPublishedVersionRef = useRef<number | null>(null);
  const flowTitleRef = useRef("");
  const savedFlowTitleRef = useRef("");
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [savingPublish, setSavingPublish] = useState(false);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [tenantSlug, setTenantSlug] = useState<string | null>(null);
  const [tenantName, setTenantName] = useState<string>("");
  const [flowTitle, setFlowTitle] = useState("");
  const [publishStatus, setPublishStatus] = useState<"draft" | "published">("published");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [clockNow, setClockNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const [stepLibrary, setStepLibrary] = useState<StepCategory[]>([]);
  const [initialNodes, setInitialNodes] = useState<Node<WorkflowNodeData>[]>([]);
  const [initialEdges, setInitialEdges] = useState<Edge[]>([]);
  const [activeFlowKey, setActiveFlowKey] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [dismissedLoadError, setDismissedLoadError] = useState<string | null>(null);
  const [templateLists, setTemplateLists] = useState<{
    presets: WorkflowTemplateListItem[];
    savedTemplates: WorkflowTemplateListItem[];
  }>({ presets: [], savedTemplates: [] });
  const [editingTemplate, setEditingTemplate] = useState<EditingTemplate | null>(null);
  const [editingFlow, setEditingFlow] = useState<{
    id: string;
    published?: boolean;
    updatedAt: string | null;
    employmentType?: "W2" | "1099" | "RNR" | null;
  } | null>(
    null
  );
  const [flowLoadError, setFlowLoadError] = useState<string | null>(null);
  const [flowProfessionName, setFlowProfessionName] = useState<string | null>(null);
  const [flowEmploymentType, setFlowEmploymentType] = useState<string | null>(null);
  const [templateUpdatedAt, setTemplateUpdatedAt] = useState<string | null>(null);
  const [pastingWorkflow, setPastingWorkflow] = useState(false);
  const [deletingWorkflow, setDeletingWorkflow] = useState(false);
  const [blankSheetConfirmOpen, setBlankSheetConfirmOpen] = useState(false);
  const [deleteWorkflowConfirmOpen, setDeleteWorkflowConfirmOpen] = useState(false);
  const [successModal, setSuccessModal] = useState<SuccessModalState>({
    open: false,
    title: "Success!",
    message: "",
  });

  const {
    data,
    error: queryError,
    isFetching,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: BUILDER_QUERY_KEY,
    queryFn: async () => {
      logBuilderDiagnostic("fetching builder data", { queryKey: BUILDER_QUERY_KEY });
      return loadBuilderData();
    },
    staleTime: BUILDER_STALE_TIME_MS,
    gcTime: BUILDER_GC_TIME_MS,
    refetchInterval: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  useEffect(() => {
    if (!data) return;

    const payload = data.payload;
    const nextTenantId = payload.tenantId ?? null;
    const waitingForFreshFetch = isFetching && initializedTenantRef.current === null;

    logBuilderDiagnostic("applying fetched builder data", {
      tenantId: nextTenantId,
      flowName: payload.flowName,
      configVersion: payload.config?.version,
      publishStatus: payload.publishStatus,
      isBackgroundRefresh: !isLoading,
      isFetching,
      templateIdFromUrl,
    });

    setTenantId(nextTenantId);
    setTenantSlug(payload.tenantSlug?.trim() || null);
    setTenantName(payload.tenantName?.trim() || "Your organization");
    setStepLibrary(data.stepLibrary);

    if (templateIdFromUrl || flowIdFromUrl) {
      return;
    }

    setEditingTemplate(null);
    setTemplateUpdatedAt(null);

    const nextFlowName = payload.flowName?.trim() ?? "";
    const tenantFlowKey = `${nextTenantId ?? "none"}:tenant-flow`;
    const cameFromTemplate = activeFlowKey?.includes(":template:") ?? false;
    const tenantChanged = initializedTenantRef.current !== nextTenantId;
    const isFirstTenantLoad = activeFlowKey == null;
    const shouldApplyFlowName = cameFromTemplate || tenantChanged || isFirstTenantLoad;

    if (shouldApplyFlowName) {
      setFlowTitle(nextFlowName);
      flowTitleRef.current = nextFlowName;
      savedFlowTitleRef.current = nextFlowName;
    }

    if (waitingForFreshFetch) return;

    const publishedVersion = payload.config?.version ?? 0;
    const publishedRevisionChanged =
      publishedVersion !== lastAppliedPublishedVersionRef.current;
    const shouldApplyCanvas =
      cameFromTemplate ||
      tenantChanged ||
      isFirstTenantLoad ||
      publishedRevisionChanged;

    if (shouldApplyCanvas) {
      setInitialNodes(data.initialNodes);
      setInitialEdges(data.initialEdges);
      prevStepCountRef.current = data.initialNodes.filter((n) => n.type === "step").length;
      setActiveFlowKey(`${tenantFlowKey}:v${publishedVersion}`);
      initializedTenantRef.current = nextTenantId;
      lastAppliedPublishedVersionRef.current = publishedVersion;
      skipNextChange.current = true;
      setPublishStatus(payload.publishStatus ?? "published");
      setUpdatedAt(payload.builderUpdatedAt ?? null);
    }
  }, [activeFlowKey, data, flowIdFromUrl, isFetching, isLoading, templateIdFromUrl]);

  useEffect(() => {
    const prevTemplateId = prevTemplateIdRef.current;
    prevTemplateIdRef.current = templateIdFromUrl;
    if (prevTemplateId && !templateIdFromUrl) {
      setEditingTemplate(null);
      setTemplateUpdatedAt(null);
      setActiveFlowKey(null);
      initializedTenantRef.current = null;
      lastAppliedPublishedVersionRef.current = null;
      void refetch();
    }
  }, [templateIdFromUrl, refetch]);

  useLayoutEffect(() => {
    dataRef.current = data;
    stepLibraryRef.current = stepLibrary;
  }, [data, stepLibrary]);

  useEffect(() => {
    if (!flowIdFromUrl) {
      editingFlowUpdatedAtRef.current = null;
      setEditingFlow(null);
      setFlowProfessionName(null);
      setFlowEmploymentType(null);
      setFlowLoadError(null);
      return;
    }
    if (!isUuid(flowIdFromUrl)) {
      setEditingFlow(null);
      setFlowLoadError("Flow not found");
      return;
    }
    if (!tenantId) return;
    editingFlowUpdatedAtRef.current = null;
    setEditingFlow(null);
    setFlowLoadError(null);
    let cancelled = false;
    const loadGeneration = ++flowLoadGenerationRef.current;

    async function loadFlow() {
      try {
        setFlowLoadError(null);
        const res = await fetch(
          `/api/admin/onboarding-flows/${flowIdFromUrl}${flowViewOnly ? "" : "?includePendingDraft=true"}`,
          await staffFetchInit()
        );
        const payload = (await res.json()) as {
          flow?: {
            id: string;
            name: string;
            status: "draft" | "published" | "unpublished";
            builderDraft: unknown;
            hasPendingDraft?: boolean;
            updatedAt: string;
            professionName?: string | null;
            employmentType?: string | null;
          };
          error?: string;
        };
        if (!res.ok || !payload.flow) {
          throw new Error(payload.error || "Workflow not found");
        }
        if (
          cancelled ||
          loadGeneration !== flowLoadGenerationRef.current ||
          suppressFlowHydrateRef.current
        ) {
          return;
        }

        const flow = payload.flow;
        const builderPayload = dataRef.current?.payload;
        const { nodes, edges } = hydrateCanvasFromFlowDraft(
          flow.builderDraft,
          {
            config: builderPayload?.config,
            publishStatus: builderPayload?.publishStatus,
            builderDraft: builderPayload?.builderDraft,
          },
          stepLibraryRef.current
        );

        editingFlowUpdatedAtRef.current = flow.updatedAt;
        setEditingFlow({
          id: flow.id,
          published: flow.status === "published",
          updatedAt: flow.updatedAt,
          employmentType:
            flow.employmentType === "W2" ||
            flow.employmentType === "1099" ||
            flow.employmentType === "RNR"
              ? flow.employmentType
              : null,
        });
        setEditingTemplate(null);
        setTemplateUpdatedAt(null);
        setFlowProfessionName(flow.professionName?.trim() || null);
        setFlowEmploymentType(flow.employmentType?.trim() || null);
        setInitialNodes(nodes);
        setInitialEdges(edges);
        prevStepCountRef.current = nodes.filter((n) => n.type === "step").length;
        setFlowTitle(flow.name);
        flowTitleRef.current = flow.name;
        savedFlowTitleRef.current = flow.name;
        setPublishStatus(flow.status === "published" && (flowViewOnly || !flow.hasPendingDraft) ? "published" : "draft");
        setUpdatedAt(flow.updatedAt);
        setActiveFlowKey(`${tenantId}:flow:${flow.id}:${flowViewOnly ? "published" : "draft"}`);
        skipNextChange.current = true;
      } catch (e) {
        if (!cancelled && loadGeneration === flowLoadGenerationRef.current) {
          const msg = e instanceof Error ? e.message : "Workflow not found";
          setFlowLoadError(msg);
          toast.error(msg);
        }
      }
    }

    void loadFlow();
    return () => {
      cancelled = true;
    };
  }, [flowIdFromUrl, flowViewOnly, tenantId]);

  // BUG-466: entering View must invalidate in-flight editor autosaves so draft canvas can't overwrite published View.
  useEffect(() => {
    if (!flowViewOnly) return;
    saveGenerationRef.current += 1;
  }, [flowViewOnly, flowIdFromUrl]);

  useEffect(() => {
    const prev = prevPathnameRef.current;
    prevPathnameRef.current = pathname;
    const onBuilder = pathname.includes("/onboarding-builder");
    const wasOnBuilder = prev?.includes("/onboarding-builder") ?? false;
    if (onBuilder && !wasOnBuilder && !templateIdFromUrl && !flowIdFromUrl) {
      setEditingTemplate(null);
      editingFlowUpdatedAtRef.current = null;
      setEditingFlow(null);
      setTemplateUpdatedAt(null);
      setActiveFlowKey(null);
      initializedTenantRef.current = null;
      lastAppliedPublishedVersionRef.current = null;
      void queryClient.invalidateQueries({ queryKey: BUILDER_QUERY_KEY });
    }
  }, [pathname, templateIdFromUrl, flowIdFromUrl, queryClient]);

  useEffect(() => {
    return () => {
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    };
  }, []);

  const loadTemplateLists = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/workflow-templates", await staffFetchInit());
      const payload = (await res.json()) as {
        presets?: WorkflowTemplateListItem[];
        savedTemplates?: WorkflowTemplateListItem[];
        error?: string;
      };
      if (!res.ok) throw new Error(payload.error || "Failed to load templates");
      setTemplateLists({
        presets: payload.presets ?? [],
        savedTemplates: payload.savedTemplates ?? [],
      });
    } catch (e) {
      logBuilderDiagnostic("template list load failed", {
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  }, []);

  useEffect(() => {
    void loadTemplateLists();
  }, [loadTemplateLists]);

  useEffect(() => {
    if (!templateIdFromUrl || !tenantId) return;
    let cancelled = false;

    async function loadTemplate() {
      try {
        const res = await fetch(
          `/api/admin/workflow-templates/${templateIdFromUrl}`,
          await staffFetchInit()
        );
        const payload = (await res.json()) as {
          template?: {
            id: string;
            name: string;
            folder: "presets" | "saved-templates";
            isReadOnly?: boolean;
            status?: "draft" | "published" | "unpublished";
            employmentType?: "W2" | "1099" | "RNR" | null;
            flowName: string | null;
            builderDraft: unknown;
            updatedAt?: string;
          };
          error?: string;
        };
        if (!res.ok) throw new Error(payload.error || "Failed to load template");
        if (cancelled || !payload.template) return;

        const template = payload.template;
        const { nodes, edges } = hydrateCanvasFromBuilderDraft(
          isSerializableWorkflowState(template.builderDraft)
            ? template.builderDraft
            : { nodes: [], edges: [] },
          stepLibrary
        );
        const displayTitle =
          template.flowName?.trim() || template.name.replace(/\.tpl$/i, "");

        setEditingTemplate({
          id: template.id,
          name: template.name,
          folder: template.folder,
          isReadOnly: template.isReadOnly === true,
          isViewOnly: templateViewOnly,
          status: template.status,
          employmentType: template.employmentType ?? null,
          updatedAt: template.updatedAt ?? null,
        });
        editingFlowUpdatedAtRef.current = null;
        setEditingFlow(null);
        setFlowProfessionName(null);
        setFlowEmploymentType(null);
        setTemplateUpdatedAt(template.updatedAt ?? null);
        setInitialNodes(nodes);
        setInitialEdges(edges);
        setFlowTitle(displayTitle);
        flowTitleRef.current = displayTitle;
        savedFlowTitleRef.current = displayTitle;
        setPublishStatus(
          template.isReadOnly === true
            ? "draft"
            : template.status === "published"
              ? "published"
              : "draft"
        );
        setActiveFlowKey(`${tenantId}:template:${templateIdFromUrl}:${template.updatedAt ?? "new"}`);
        skipNextChange.current = true;
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Failed to load template");
      }
    }

    void loadTemplate();
    return () => {
      cancelled = true;
    };
  }, [templateIdFromUrl, tenantId, stepLibrary, templateViewOnly]);

  const persistTemplateUpdate = useCallback(
    async (
      state: WorkflowState,
      options: { template?: boolean; silent?: boolean; publish?: boolean },
      templateId: string
    ) => {
      const builderDraft = serializeWorkflowState(state.nodes, state.edges);
      const res = await fetch(`/api/admin/workflow-templates/${templateId}`, {
        ...(await staffFetchInit({
          "Content-Type": "application/json",
        })),
        method: "PATCH",
        body: JSON.stringify({
          name: flowTitleRef.current,
          flowName: flowTitleRef.current,
          builderDraft,
          ...(options.publish ? { publish: true } : { status: "draft" }),
        }),
      });
      const payload = (await res.json()) as {
        template?: WorkflowTemplateListItem;
        appliedFlowId?: string | null;
        error?: string;
      };
      if (!res.ok) throw new Error(payload.error || "Failed to save template");

      const saved = payload.template;
      if (!saved?.id) throw new Error("Template was not updated");
      if (options.publish && saved.status !== "published") {
        throw new Error("Template was not published");
      }

      const displayTitle = saved.flowName?.trim() || saved.name.replace(/\.tpl$/i, "");
      flowTitleRef.current = displayTitle;
      savedFlowTitleRef.current = displayTitle;
      setFlowTitle(displayTitle);
      setEditingTemplate((prev) =>
        prev
          ? {
              ...prev,
              id: saved.id,
              name: saved.name,
              folder: "saved-templates",
              isReadOnly: false,
              status: saved.status,
              employmentType: saved.employmentType,
              updatedAt: saved.updatedAt,
            }
          : prev
      );
      setTemplateUpdatedAt(saved.updatedAt);
      setPublishStatus(saved.status === "published" ? "published" : "draft");
      void queryClient.invalidateQueries({ queryKey: TEMPLATES_QUERY_KEY });
      if (options.publish) {
        void queryClient.invalidateQueries({ queryKey: FLOWS_QUERY_KEY });
      }

      if (!options.silent) {
        void loadTemplateLists();
        if (options.publish) {
          setSuccessModal({
            open: true,
            title: "Success!",
            message: payload.appliedFlowId
              ? `"${displayTitle}" is published and will be used for new matching applications.`
              : `"${displayTitle}" is published.`,
            actionHref: "/admin_recruiter/dashboard/templates",
            actionLabel: "View templates",
          });
        } else if (options.template) {
          setSuccessModal({
            open: true,
            title: "Success!",
            message: `Template "${saved.name}" has been saved`,
            actionHref: "/admin_recruiter/dashboard/templates",
            actionLabel: "View templates",
          });
        } else {
          toast.success("Template saved");
        }
      }
    },
    [loadTemplateLists, queryClient]
  );

  const persistNewTemplate = useCallback(
    async (state: WorkflowState, options: { silent?: boolean; publish?: boolean }) => {
      const builderDraft = serializeWorkflowState(state.nodes, state.edges);
      const res = await fetch("/api/admin/workflow-templates", {
        ...(await staffFetchInit({
          "Content-Type": "application/json",
        })),
        method: "POST",
        body: JSON.stringify({
          name: flowTitleRef.current,
          folder: "saved-templates",
          flowName: flowTitleRef.current,
          builderDraft,
          publish: options.publish === true,
        }),
      });
      const payload = (await res.json()) as {
        template?: WorkflowTemplateListItem;
        appliedFlowId?: string | null;
        error?: string;
      };
      if (!res.ok) throw new Error(payload.error || "Failed to save template");

      const saved = payload.template;
      if (!saved?.id) throw new Error("Template was not created");
      if (options.publish && saved.status !== "published") {
        throw new Error("Template was not published");
      }

      const displayTitle = saved.flowName?.trim() || saved.name.replace(/\.tpl$/i, "");
      flowTitleRef.current = displayTitle;
      savedFlowTitleRef.current = displayTitle;
      setFlowTitle(displayTitle);
      setEditingTemplate({
        id: saved.id,
        name: saved.name,
        folder: "saved-templates",
        isReadOnly: false,
        status: saved.status,
        employmentType: saved.employmentType,
        updatedAt: saved.updatedAt,
      });
      setTemplateUpdatedAt(saved.updatedAt);
      setPublishStatus(saved.status === "published" ? "published" : "draft");
      setActiveFlowKey(`${tenantId ?? "none"}:template:${saved.id}:${saved.updatedAt}`);
      skipNextChange.current = true;

      const params = new URLSearchParams(searchParams.toString());
      params.set("template", saved.id);
      params.delete("view");
      router.replace(`${pathname}?${params.toString()}`);

      void queryClient.invalidateQueries({ queryKey: TEMPLATES_QUERY_KEY });
      if (options.publish) {
        void queryClient.invalidateQueries({ queryKey: FLOWS_QUERY_KEY });
      }

      if (!options.silent) {
        void loadTemplateLists();
        if (options.publish) {
          setSuccessModal({
            open: true,
            title: "Success!",
            message: payload.appliedFlowId
              ? `"${displayTitle}" is published and will be used for new matching applications.`
              : `"${displayTitle}" is published.`,
            actionHref: "/admin_recruiter/dashboard/templates",
            actionLabel: "View templates",
          });
        } else {
          setSuccessModal({
            open: true,
            title: "Success!",
            message: `Template "${saved.name}" has been saved`,
            actionHref: "/admin_recruiter/dashboard/templates",
            actionLabel: "View templates",
          });
        }
      }
    },
    [loadTemplateLists, pathname, queryClient, router, searchParams, tenantId]
  );

  const persist = useCallback(
    async (
      state: WorkflowState,
      options: {
        publish?: boolean;
        template?: boolean;
        silent?: boolean;
        flowName?: string;
        saveGeneration?: number;
      }
    ): Promise<boolean> => {
      if (editingTemplate?.isViewOnly || flowViewOnly) return false;
      if (options.publish) {
        // Publish owns the latest canvas; an older debounce must not create a draft after it.
        if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
        autosaveTimer.current = null;
        ++saveGenerationRef.current;
      }

      const runPersist = async (): Promise<boolean> => {
        const saveGeneration = options.saveGeneration;
        if (saveGeneration != null && saveGeneration !== saveGenerationRef.current) return true;
        const generationAtStart = saveGenerationRef.current;
        const effectiveFlowName = (options.flowName ?? flowTitleRef.current).trim();
        if (!options.silent) {
          if (options.template) setSavingTemplate(true);
          else if (options.publish) setSavingPublish(true);
        }
        setLocalError(null);
        lastPersistOptionsRef.current = options;
        try {
          const persistTarget = resolveWorkflowPersistTarget({
            viewOnly: editingTemplate?.isViewOnly || flowViewOnly,
            editingTemplate: editingTemplate
              ? { id: editingTemplate.id, isReadOnly: editingTemplate.isReadOnly }
              : null,
            flowId: flowIdFromUrl,
            options,
          });

          if (persistTarget.action === "noop") return true;

          if (
            persistTarget.action === "fork-preset" ||
            persistTarget.action === "create-saved-template"
          ) {
            await persistNewTemplate(state, {
              silent: options.silent,
              publish: persistTarget.publish,
            });
            return true;
          }

          if (persistTarget.action === "update-template") {
            await persistTemplateUpdate(
              state,
              {
                template: options.template,
                silent: options.silent,
                publish: persistTarget.publish,
              },
              persistTarget.templateId
            );
            return true;
          }

          const builderDraft = serializeWorkflowState(state.nodes, state.edges);
          if (options.publish === true && !builderDraftHasPublishableSteps(builderDraft)) {
            throw new Error(EMPTY_WORKFLOW_PUBLISH_ERROR);
          }

          const activeFlowId =
            persistTarget.action === "update-flow" ? persistTarget.flowId : null;
          if (activeFlowId) {
            const patchBody: Record<string, unknown> = {
              // BUG-466: read revision from a ref so queued/overlapping autosaves never reuse a stale token.
              expectedUpdatedAt: editingFlowUpdatedAtRef.current,
              name: effectiveFlowName,
              builderDraft,
              saveTemplate: options.template === true,
              templateName: flowTitleRef.current,
            };
            // BUG-377: persist employment type (W2 / 1099 / RNR) with flow saves.
            if (
              flowEmploymentType === "W2" ||
              flowEmploymentType === "1099" ||
              flowEmploymentType === "RNR"
            ) {
              patchBody.employmentType = flowEmploymentType;
            }
            if (options.publish === true) {
              patchBody.publish = true;
            }

            const res = await fetch(`/api/admin/onboarding-flows/${activeFlowId}`, {
              ...(await staffFetchInit({
                "Content-Type": "application/json",
              })),
              method: "PATCH",
              body: JSON.stringify(patchBody),
            });
            const payload = (await res.json()) as {
              flow?: {
                id: string;
                name: string;
                status: string;
                updatedAt: string;
                hasPendingDraft?: boolean;
              };
              error?: string;
            };
            if (!res.ok) throw new Error(payload.error || "Save failed");

            const saved = payload.flow;
            const savedAt = saved?.updatedAt ?? new Date().toISOString();
            // Always advance the lock token — even for superseded generations — so the next
            // queued save / Publish does not trip a false "changed in another tab" conflict.
            editingFlowUpdatedAtRef.current = savedAt;
            if (saved) {
              setEditingFlow((current) =>
                current && current.id === saved.id
                  ? { ...current, updatedAt: savedAt, published: saved.status === "published" }
                  : { id: saved.id, updatedAt: savedAt, published: saved.status === "published" }
              );
            }

            // Ignore stale flow autosaves that finished after Blank sheet / a newer edit.
            if (saveGeneration != null && saveGeneration !== saveGenerationRef.current) {
              return true;
            }

            const savedName = saved?.name?.trim() || effectiveFlowName;
            flowTitleRef.current = savedName;
            savedFlowTitleRef.current = savedName;
            setFlowTitle(savedName);
            setUpdatedAt(savedAt);
            if (saved) {
              setPublishStatus(
                saved.status === "published" && !saved.hasPendingDraft ? "published" : "draft"
              );
            }

            const library = data?.stepLibrary ?? stepLibrary;
            const savedCanvas = hydrateCanvasFromBuilderDraft(builderDraft, library, {
              allowEmpty: true,
              enforceResumeFirst: false,
            });
            setInitialNodes(savedCanvas.nodes);
            setInitialEdges(savedCanvas.edges);
            prevStepCountRef.current = savedCanvas.nodes.filter((n) => n.type === "step").length;
            skipNextChange.current = true;

            if (!options.silent) {
              if (options.template) {
                void loadTemplateLists();
                setSuccessModal({
                  open: true,
                  title: "Success!",
                  message: `Template "${flowTitleRef.current}" has been saved`,
                  actionHref: "/admin_recruiter/dashboard/templates",
                  actionLabel: "View templates",
                });
              } else if (options.publish) {
                setSuccessModal({
                  open: true,
                  title: "Success!",
                  message: PUBLISH_SUCCESS_MESSAGE,
                });
                void queryClient.invalidateQueries({ queryKey: BUILDER_QUERY_KEY });
                void queryClient.invalidateQueries({ queryKey: FLOWS_QUERY_KEY });
              } else {
                toast.success("Draft saved");
              }
            }
            return true;
          }

          const endpoint = options.publish
            ? "/api/admin/onboarding-builder/publish"
            : "/api/admin/onboarding-builder/save";
          const res = await fetch(endpoint, {
            ...(await staffFetchInit({
              "Content-Type": "application/json",
            })),
            method: "POST",
            body: JSON.stringify({
              builderDraft,
              flowName: effectiveFlowName,
              publish: options.publish === true,
            }),
          });
          const payload = (await res.json()) as BuilderPayload;
          if (!res.ok) {
            throw new Error(payload.detail ?? payload.error ?? "Save failed");
          }

          if (saveGeneration != null && saveGeneration !== saveGenerationRef.current) {
            return true;
          }

          const savedAt = payload.builderUpdatedAt ?? null;

          const savedName = payload.flowName?.trim() || effectiveFlowName;
          flowTitleRef.current = savedName;
          savedFlowTitleRef.current = savedName;
          setFlowTitle(savedName);

          const serializedDraft = builderDraft;
          const library = data?.stepLibrary ?? stepLibrary;
          const publishedCanvas = hydratePublishedCanvas(
            {
              ...data?.payload,
              config: payload.config ?? data?.payload.config,
              publishStatus: "published",
            },
            library
          );
          const draftCanvas = hydrateCanvasFromBuilderDraft(serializedDraft, library);

          if (options.publish) {
            setPublishStatus("published");
            setUpdatedAt(savedAt);
            const publishedVersion = payload.config?.version ?? 0;
            setInitialNodes(publishedCanvas.nodes);
            setInitialEdges(publishedCanvas.edges);
            setActiveFlowKey(`${tenantId ?? "none"}:tenant-flow:v${publishedVersion}`);
            lastAppliedPublishedVersionRef.current = publishedVersion;
            skipNextChange.current = true;
          } else if (payload.publishStatus) {
            setPublishStatus(payload.publishStatus);
            if (payload.builderUpdatedAt !== undefined) {
              setUpdatedAt(payload.builderUpdatedAt ?? null);
            }
            setInitialNodes(draftCanvas.nodes);
            setInitialEdges(draftCanvas.edges);
            skipNextChange.current = true;
          }

          queryClient.setQueryData<BuilderQueryData>(BUILDER_QUERY_KEY, (current) =>
            current
              ? {
                  ...current,
                  initialNodes: options.publish ? publishedCanvas.nodes : draftCanvas.nodes,
                  initialEdges: options.publish ? publishedCanvas.edges : draftCanvas.edges,
                  payload: {
                    ...current.payload,
                    config: payload.config ?? current.payload.config,
                    flowName: savedName,
                    publishStatus: payload.publishStatus ?? current.payload.publishStatus,
                    builderDraft: serializedDraft,
                    builderUpdatedAt: savedAt,
                  },
                }
              : current
          );

          if (!options.silent) {
            if (options.publish) {
              setSuccessModal({
                open: true,
                title: "Success!",
                message: PUBLISH_SUCCESS_MESSAGE,
              });
              void queryClient.invalidateQueries({ queryKey: BUILDER_QUERY_KEY });
            } else {
              toast.success("Draft saved");
            }
          }
          return true;
        } catch (e) {
          const message = e instanceof Error ? e.message : "Save failed";
          if (generationAtStart === saveGenerationRef.current) {
            setLocalError(message);
            if (!options.silent) toast.error(message);
          }
          return false;
        } finally {
          if (!options.silent) {
            if (options.template) setSavingTemplate(false);
            else if (options.publish) setSavingPublish(false);
          }
        }
      };

      const queued = persistQueueRef.current.then(runPersist, runPersist);
      persistQueueRef.current = queued.then(
        () => undefined,
        () => undefined
      );
      return queued;
    },
    [editingTemplate, flowEmploymentType, flowIdFromUrl, flowViewOnly, loadTemplateLists, persistNewTemplate, persistTemplateUpdate, queryClient, data, stepLibrary, tenantId]
  );

  const handlePreview = useCallback(
    (state: WorkflowState) => {
      const publishedConfig = data?.payload.config;
      if (!publishedConfig || !tenantId) {
        toast.error("Load the workflow before testing.");
        return;
      }
      const builderDraft = serializeWorkflowState(state.nodes, state.edges);
      const previewBase = configFromWorkflowDraft(publishedConfig, builderDraft);
      if (!previewBase) {
        toast.error("This workflow could not be loaded for testing.");
        return;
      }
      const config = applyApplicantConfigFilters(previewBase);
      if (!config.steps.length) {
        toast.error("This workflow has no applicant-visible steps to test.");
        return;
      }
      writeOnboardingPreview({
        tenantId,
        tenantSlug,
        config,
      });
      // Test workflow is draft/workflow-scoped — never open a live job application URL.
      const url = buildWorkflowTestUrl(config, tenantSlug);
      window.open(url, "_blank", "noopener,noreferrer");
      toast.success("Preview workflow opened in a new tab");
    },
    [data?.payload.config, tenantId, tenantSlug]
  );

  const handlePasteWorkflow = useCallback(async () => {
    setPastingWorkflow(true);
    try {
      // Paste only applies an explicitly copied template (Templates → Copy to workflow).
      // It does NOT read the OS clipboard; without a pending copy, refuse to paste the
      // leftover tenant builder_draft (often a prior W2 industry preset).
      const pendingTemplateId = readPendingWorkflowPasteTemplateId();
      if (!pendingTemplateId) {
        toast.error("No copied workflow found. Copy a template from Templates first.");
        return;
      }

      const result = await refetch();
      const queryData = result.data;
      if (!queryData) throw new Error("Could not load workflow");

      const draft = queryData.payload.builderDraft;
      if (!isSerializableWorkflowState(draft) || draft.nodes.length === 0) {
        toast.error("No copied workflow found. Copy a template from Templates first.");
        clearPendingWorkflowPaste();
        return;
      }

      const { nodes, edges } = hydrateCanvasFromBuilderDraft(draft, queryData.stepLibrary, {
        allowEmpty: true,
        enforceResumeFirst: false,
      });
      if (!nodes.length) {
        toast.error("No copied workflow found. Copy a template from Templates first.");
        clearPendingWorkflowPaste();
        return;
      }

      const updatedAt = queryData.payload.builderUpdatedAt ?? String(Date.now());
      const pastedName =
        queryData.payload.flowName?.trim() ||
        draft.nodes.find((n) => typeof n.label === "string" && n.label.trim())?.label ||
        "Copied template";
      setEditingTemplate(null);
      setTemplateUpdatedAt(null);
      setInitialNodes(nodes);
      setInitialEdges(edges);
      prevStepCountRef.current = nodes.filter((n) => n.type === "step").length;
      latestStateRef.current = { nodes, edges };
      setPublishStatus("draft");
      setUpdatedAt(updatedAt);
      setActiveFlowKey(
        `${tenantId ?? "none"}:${flowIdFromUrl ? `flow:${flowIdFromUrl}:` : ""}paste:${Date.now()}`
      );
      skipNextChange.current = true;
      clearPendingWorkflowPaste();

      if (flowIdFromUrl) {
        const generation = ++saveGenerationRef.current;
        void persist({ nodes, edges }, { silent: true, saveGeneration: generation });
      }

      toast.success(`Pasted “${pastedName}” onto canvas`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Paste failed");
    } finally {
      setPastingWorkflow(false);
    }
  }, [flowIdFromUrl, persist, refetch, tenantId]);

  const handleDraftChange = useCallback(
    (state: WorkflowState) => {
      latestStateRef.current = state;
      if (editingTemplate?.isViewOnly || flowViewOnly) return;
      setLocalError(null);
      if (skipNextChange.current) {
        skipNextChange.current = false;
        return;
      }
      setPublishStatus("draft");

      const stepCount = state.nodes.filter((n) => n.type === "step").length;
      const isDeletion = stepCount < prevStepCountRef.current;
      prevStepCountRef.current = stepCount;

      const generation = ++saveGenerationRef.current;
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current);

      const runPersist = () => {
        void persist(state, { silent: true, saveGeneration: generation });
      };

      if (isDeletion) {
        runPersist();
        return;
      }

      autosaveTimer.current = setTimeout(runPersist, 900);
    },
    [editingTemplate?.isViewOnly, flowViewOnly, persist]
  );

  /** BUG-466: Save Step must flush immediately so customized titles land in pending_builder_draft. */
  const handleSaveStep = useCallback(
    async (state: WorkflowState): Promise<boolean> => {
      latestStateRef.current = state;
      if (editingTemplate?.isViewOnly || flowViewOnly) return false;
      setLocalError(null);
      setPublishStatus("draft");
      if (autosaveTimer.current) {
        clearTimeout(autosaveTimer.current);
        autosaveTimer.current = null;
      }
      const generation = ++saveGenerationRef.current;
      return persist(state, { silent: true, saveGeneration: generation });
    },
    [editingTemplate?.isViewOnly, flowViewOnly, persist]
  );

  const handleRequestDeleteWorkflow = useCallback(() => {
    if (!flowIdFromUrl || editingTemplate?.isViewOnly || flowViewOnly || deletingWorkflow) return;
    setDeleteWorkflowConfirmOpen(true);
  }, [deletingWorkflow, editingTemplate?.isViewOnly, flowViewOnly, flowIdFromUrl]);

  const handleCancelDeleteWorkflow = useCallback(() => {
    if (deletingWorkflow) return;
    setDeleteWorkflowConfirmOpen(false);
  }, [deletingWorkflow]);

  const handleConfirmDeleteWorkflow = useCallback(async () => {
    if (!flowIdFromUrl || editingTemplate?.isViewOnly || flowViewOnly || deletingWorkflow) return;
    const name = flowTitleRef.current.trim() || "this workflow";

    setDeletingWorkflow(true);
    try {
      const res = await fetch(`/api/admin/onboarding-flows/${flowIdFromUrl}`, {
        ...(await staffFetchInit()),
        method: "DELETE",
        cache: "no-store",
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(payload.error || "Failed to delete workflow");
      setDeleteWorkflowConfirmOpen(false);
      toast.success(`Deleted ${name}`);
      void queryClient.invalidateQueries({ queryKey: FLOWS_QUERY_KEY });
      const flowsPath = pathname.includes("/onboarding-builder")
        ? pathname.replace("/onboarding-builder", "/onboarding-flows")
        : "/admin_recruiter/dashboard/onboarding-flows";
      router.push(flowsPath);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to delete workflow");
      setDeletingWorkflow(false);
    }
  }, [
    deletingWorkflow,
    editingTemplate?.isViewOnly,
    flowViewOnly,
    flowIdFromUrl,
    pathname,
    queryClient,
    router,
  ]);

  const blankSheetConfirmMessage = flowIdFromUrl
    ? "Are you sure you want to clear every step and start from a blank canvas? The empty workflow will be saved."
    : "Are you sure you want to clear all steps from the canvas? This stays as draft only and is not saved yet.";

  const handleResetCanvas = useCallback(() => {
    if (editingTemplate?.isViewOnly || flowViewOnly) return;
    setBlankSheetConfirmOpen(true);
  }, [editingTemplate?.isViewOnly, flowViewOnly]);

  const handleCancelBlankSheet = useCallback(() => {
    setBlankSheetConfirmOpen(false);
  }, []);

  const handleConfirmBlankSheet = useCallback(() => {
    if (editingTemplate?.isViewOnly || flowViewOnly) return;
    setBlankSheetConfirmOpen(false);

    if (autosaveTimer.current) {
      clearTimeout(autosaveTimer.current);
      autosaveTimer.current = null;
    }

    clearPendingWorkflowPaste();
    // Invalidate in-flight autosaves and flow reloads so they cannot restore cleared steps.
    const generation = ++saveGenerationRef.current;
    flowLoadGenerationRef.current += 1;
    suppressFlowHydrateRef.current = true;
    skipNextChange.current = true;
    prevStepCountRef.current = 0;
    latestStateRef.current = { nodes: [], edges: [] };
    setInitialNodes([]);
    setInitialEdges([]);
    setPublishStatus("draft");
    setActiveFlowKey(
      `${tenantId ?? "none"}:${flowIdFromUrl ? `flow:${flowIdFromUrl}:` : ""}blank:${Date.now()}`
    );
    if (flowIdFromUrl) {
      void (async () => {
        try {
          await persist({ nodes: [], edges: [] }, { silent: true, saveGeneration: generation });
          toast.success("Blank canvas saved. Add steps from the library.");
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Could not save blank canvas");
        } finally {
          suppressFlowHydrateRef.current = false;
        }
      })();
    } else {
      suppressFlowHydrateRef.current = false;
      toast.success("Canvas cleared — draft only, not saved");
    }
  }, [editingTemplate?.isViewOnly, flowViewOnly, flowIdFromUrl, persist, tenantId]);

  const handleFlowTitleChange = useCallback(
    async (nextTitle: string) => {
      if (editingTemplate?.isViewOnly || flowViewOnly) return;
      const trimmed = nextTitle.trim();
      const validation = isValidFlowNameInput(trimmed);
      if (validation) {
        toast.error(validation);
        const revert = savedFlowTitleRef.current;
        flowTitleRef.current = revert;
        setFlowTitle(revert);
        return;
      }

      const duplicate = templateLists.savedTemplates.some((item) => {
        const existing = normalizeFlowNameKey(item.flowName ?? item.name.replace(/\.tpl$/i, ""));
        return existing === normalizeFlowNameKey(trimmed) &&
          normalizeFlowNameKey(trimmed) !== normalizeFlowNameKey(savedFlowTitleRef.current);
      });
      if (duplicate) {
        toast.error(`A workflow named "${trimmed}" already exists. Please choose another name.`);
        const revert = savedFlowTitleRef.current;
        flowTitleRef.current = revert;
        setFlowTitle(revert);
        return;
      }

      flowTitleRef.current = trimmed;
      setFlowTitle(trimmed);
      setPublishStatus("draft");

      try {
        await persist(latestStateRef.current, { silent: true, flowName: trimmed });
      } catch {
        const revert = savedFlowTitleRef.current;
        flowTitleRef.current = revert;
        setFlowTitle(revert);
      }
    },
    [editingTemplate?.isViewOnly, flowViewOnly, persist, templateLists.savedTemplates]
  );

  const toolbarData = useMemo(
    () => ({
      templates: [
        ...templateLists.presets.map((item) => ({
          id: item.id,
          name: item.name,
          status: "Preset",
        })),
        ...templateLists.savedTemplates.map((item) => ({
          id: item.id,
          name: item.name,
          status: "Saved",
        })),
      ],
      myFlows: [
        {
          id: tenantId ?? "active-flow",
          name: flowTitle,
          status: publishStatus,
        },
      ],
      library: stepLibrary.map((category) => ({
        id: category.id,
        label: category.label,
        count: category.steps.length,
      })),
      settings: [
        { label: "Tenant", value: tenantName || "Unknown tenant" },
        { label: "Tenant slug", value: tenantSlug ?? "Not set" },
        { label: "Status", value: publishStatus },
        { label: "Last saved", value: updatedAt ? new Date(updatedAt).toLocaleString("en-US", { timeZone: "America/New_York" }) : "Not saved yet" },
      ],
    }),
    [flowTitle, publishStatus, stepLibrary, templateLists, tenantId, tenantName, tenantSlug, updatedAt]
  );

  const loadError =
    queryError instanceof Error ? queryError.message : queryError ? String(queryError) : null;
  const saveError = localError;

  useEffect(() => {
    setDismissedLoadError(null);
  }, [loadError]);
  const isTemplateLoading = Boolean(templateIdFromUrl && tenantId && !editingTemplate);
  const isFlowCanvasPending = Boolean(
    flowIdFromUrl && tenantId && !flowLoadError && (!editingFlow || editingFlow.id !== flowIdFromUrl)
  );
  const isBuilderReady = activeFlowKey != null && !flowLoadError;
  const isBuilderLoading =
    !isBuilderReady && !flowLoadError && (isLoading || isFetching || isTemplateLoading || isFlowCanvasPending);

  const lastUpdated = useMemo(() => {
    const timestamp = editingTemplate ? templateUpdatedAt : updatedAt;
    if (!timestamp) return undefined;
    const minutesAgo = Math.max(
      0,
      Math.floor((clockNow - new Date(timestamp).getTime()) / 60000)
    );
    return { author: tenantName || "You", minutesAgo };
  }, [editingTemplate, templateUpdatedAt, tenantName, updatedAt, clockNow]);

  const statusSuffix = [
    editingFlow?.published && publishStatus === "draft" ? "Published workflow · Unpublished changes" : null,
    savingTemplate ? "saving template…" : null,
    savingPublish ? "publishing…" : null,
    isFetching && !isLoading ? "refreshing…" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const flowMetaLabel = useMemo(() => {
    if (editingFlow || flowIdFromUrl) {
      // Header criteria chip: "W2, IT Support" (employment + profession from create).
      return [flowEmploymentType, flowProfessionName].filter(Boolean).join(", ") || undefined;
    }
    return editingTemplate?.employmentType || undefined;
  }, [
    editingFlow,
    editingTemplate?.employmentType,
    flowEmploymentType,
    flowIdFromUrl,
    flowProfessionName,
  ]);

  const dashboardShellClass = "flex h-full min-h-0 flex-1 flex-col overflow-hidden";
  const isDraft = publishStatus === "draft";

  const setUndoControlsRef = useRef(workflowHeader?.setUndoControls);
  useEffect(() => { setUndoControlsRef.current = workflowHeader?.setUndoControls; }, [workflowHeader?.setUndoControls]);

  const registerUndoControls = useCallback(
    (
      controls: {
        canUndo: boolean;
        undo: () => void;
        canRedo: boolean;
        redo: () => void;
      } | null
    ) => {
      if (isDashboard) setUndoControlsRef.current?.(controls);
    },
    [isDashboard]
  );

  const handleSaveTemplateFromHeader = useCallback(() => {
    void persist(latestStateRef.current, { template: true });
  }, [persist]);

  const handlePublishFromHeader = useCallback(() => {
    void persist(latestStateRef.current, { publish: true });
  }, [persist]);

  const handlePreviewFromHeader = useCallback(() => {
    handlePreview(latestStateRef.current);
  }, [handlePreview]);

  const loadingState = (
    <div role="status" aria-label="Loading onboarding builder" className="min-h-[360px] w-full flex-1 space-y-6 p-4 sm:p-6">
      <span className="text-sm text-slate-600">Loading onboarding builder…</span>
      <div className="mx-auto flex max-w-sm animate-pulse flex-col items-center gap-4" aria-hidden="true">
        <div className="h-20 w-full rounded-xl bg-slate-200" />
        <div className="h-8 w-1 bg-slate-200" />
        <div className="h-20 w-full rounded-xl bg-slate-200" />
        <div className="h-8 w-1 bg-slate-200" />
        <div className="h-20 w-full rounded-xl bg-slate-200" />
      </div>
    </div>
  );

  const handleRetryLoad = useCallback(() => {
    void refetch();
  }, [refetch]);

  const handleRetrySave = useCallback(() => {
    setLocalError(null);
    void (async () => {
      // After a false/real revision conflict, refresh the lock token before retrying.
      if (flowIdFromUrl) {
        try {
          const res = await fetch(
            `/api/admin/onboarding-flows/${flowIdFromUrl}?includePendingDraft=true`,
            await staffFetchInit()
          );
          const payload = (await res.json()) as { flow?: { id: string; updatedAt: string } };
          if (res.ok && payload.flow?.updatedAt) {
            editingFlowUpdatedAtRef.current = payload.flow.updatedAt;
            setEditingFlow((current) =>
              current && current.id === payload.flow!.id
                ? { ...current, updatedAt: payload.flow!.updatedAt }
                : current
            );
          }
        } catch {
          // Fall through and retry with the token we already have.
        }
      }
      await persist(latestStateRef.current, lastPersistOptionsRef.current);
    })();
  }, [flowIdFromUrl, persist]);

  const loadErrorPanel = loadError ? (
    <OnboardingBuilderErrorPanel message={loadError} onRetry={handleRetryLoad} />
  ) : null;

  const isViewOnly = editingTemplate?.isViewOnly === true || flowViewOnly || Boolean(flowLoadError);

  // Keep Paste visible while editing; click still requires Templates → Copy to workflow
  // (pending session flag) so leftover tenant drafts are not pasted as a fake clipboard.
  const canPasteWorkflow = useMemo(() => {
    if (editingTemplate || isViewOnly) return false;
    return true;
  }, [editingTemplate, isViewOnly]);

  const flowMissing = Boolean(flowLoadError) || Boolean(flowIdFromUrl && !isUuid(flowIdFromUrl));
  const dashboardHeaderSlots =
    isDashboard && workflowHeader && !flowMissing && (!flowIdFromUrl || editingFlow) ? (
      <BuilderWorkflowHeaderSlots
        title={flowTitle}
        editableTitle={!isViewOnly}
        onTitleChange={handleFlowTitleChange}
        isDraft={isDraft}
        isEditingTemplate={Boolean(editingTemplate)}
        templateReadOnly={editingTemplate?.isReadOnly || isViewOnly}
        viewOnly={isViewOnly}
        savingTemplate={savingTemplate}
        savingPublish={savingPublish}
        statusSuffix={statusSuffix || undefined}
        metaLabel={flowMetaLabel}
        employmentType={
          flowEmploymentType === "W2" ||
          flowEmploymentType === "1099" ||
          flowEmploymentType === "RNR"
            ? flowEmploymentType
            : null
        }
        onEmploymentTypeChange={
          editingFlow && !isViewOnly
            ? (value) => {
                setFlowEmploymentType(value);
                void (async () => {
                  if (!editingFlow?.id || !editingFlowUpdatedAtRef.current) return;
                  const res = await fetch(`/api/admin/onboarding-flows/${editingFlow.id}`, {
                    ...(await staffFetchInit({ "Content-Type": "application/json" })),
                    method: "PATCH",
                    body: JSON.stringify({
                      expectedUpdatedAt: editingFlowUpdatedAtRef.current,
                      employmentType: value,
                    }),
                  });
                  const payload = (await res.json().catch(() => ({}))) as {
                    flow?: { updatedAt?: string; employmentType?: string | null };
                    error?: string;
                  };
                  if (!res.ok) {
                    toast.error(payload.error || "Could not update employment type");
                    return;
                  }
                  if (payload.flow?.updatedAt) {
                    editingFlowUpdatedAtRef.current = payload.flow.updatedAt;
                    setEditingFlow((current) =>
                      current
                        ? {
                            ...current,
                            updatedAt: payload.flow!.updatedAt!,
                            employmentType:
                              (payload.flow?.employmentType as "W2" | "1099" | "RNR" | null) ??
                              value,
                          }
                        : current
                    );
                  }
                  toast.success(`Employment type set to ${value}`);
                })();
              }
            : undefined
        }
        onSaveTemplate={handleSaveTemplateFromHeader}
        onPreview={handlePreviewFromHeader}
        onPublish={handlePublishFromHeader}
      />
    ) : null;

  const wrapDashboard = (content: ReactNode) =>
    isDashboard ? (
      <div className={dashboardShellClass}>
        {dashboardHeaderSlots}
        {content}
      </div>
    ) : (
      content
    );

  if (flowMissing) {
    return wrapDashboard(
      <div className="flex h-full min-h-[400px] flex-col items-center justify-center p-8 text-center">
        <div className="max-w-md rounded-2xl border border-red-200 bg-red-50 p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-red-900">Workflow Not Found</h2>
          <p className="mt-2 text-sm text-red-700">{flowLoadError || "Flow not found"}</p>
          <div className="mt-4 flex justify-center gap-3">
            <button
              type="button"
              onClick={() => router.push("/admin_recruiter/dashboard/workflows")}
              className="rounded-lg bg-[#012352] px-4 py-2 text-sm font-medium text-white hover:bg-[#023374]"
            >
              Back to Workflows
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (isBuilderLoading) {
    return wrapDashboard(loadingState);
  }

  if (loadErrorPanel && !isBuilderReady) {
    return wrapDashboard(loadErrorPanel);
  }

  const builderContent = (
    <div className={isDashboard ? "flex h-full min-h-0 flex-col overflow-hidden" : "space-y-3"}>
      {saveError ? (
        <OnboardingBuilderSaveErrorBanner
          message={saveError}
          onRetry={handleRetrySave}
          onDismiss={() => setLocalError(null)}
        />
      ) : null}

      {isViewOnly ? (
        <div
          className="mx-4 mt-2 rounded-lg border border-sky-200 bg-sky-50 px-4 py-2 text-sm font-medium text-sky-950"
          role="status"
        >
          View only — you cannot change this workflow
        </div>
      ) : null}

      {loadError && isBuilderReady && loadError !== dismissedLoadError ? (
        <OnboardingBuilderSaveErrorBanner
          message={loadError}
          onRetry={handleRetryLoad}
          onDismiss={() => setDismissedLoadError(loadError)}
        />
      ) : null}
      {!isDashboard && editingTemplate ? (
        <div
          className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-950"
          role="status"
        >
          <p className="font-semibold">
            {editingTemplate.isViewOnly
              ? "View only — you cannot change this template"
              : editingTemplate.isReadOnly
                ? "Editing a system preset — Save as Template or Publish creates your own copy. The preset itself is not changed."
                : publishStatus === "published"
                  ? "Editing a saved template — this version is published. Edits save as a draft until you publish again."
                  : "Editing a saved template — changes update this template"}
          </p>
        </div>
      ) : null}
      {!isDashboard && isDraft && !editingTemplate ? (
        <div
          className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
          role="status"
        >
          <p className="font-semibold">Draft changes are not live until published</p>
          <p className="mt-1 text-amber-900/90">
            Autosave keeps your workflow canvas as a draft. Applicants and recruiters still see the
            last published flow until you click <strong>Publish Workflow</strong>. Use Preview to test
            the draft in a new tab.
          </p>
        </div>
      ) : null}

      {!isDashboard ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
          <span>
            Configuring: <strong className="text-slate-900">{tenantName}</strong>
            {tenantId ? (
              <span className="ml-2 font-mono text-xs text-slate-400">{tenantId.slice(0, 8)}…</span>
            ) : null}
          </span>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium capitalize text-slate-700">
            {publishStatus}
            {statusSuffix ? ` · ${statusSuffix}` : ""}
          </span>
        </div>
      ) : null}

      <div className={`relative ${isDashboard ? "min-h-0 flex-1" : ""}`}>
        {isFlowCanvasPending ? (
          <div
            className={`pointer-events-none absolute inset-0 z-10 flex flex-col gap-3 bg-[#ECF1F9]/90 p-6 ${
              isDashboard ? "" : "min-h-[360px]"
            }`}
            aria-hidden
          >
            <div className="h-8 w-48 animate-pulse rounded-lg bg-slate-200/80" />
            <div className="flex flex-1 gap-4">
              <div className="h-full w-52 animate-pulse rounded-xl bg-slate-200/70" />
              <div className="flex flex-1 flex-col gap-3">
                <div className="h-24 w-64 animate-pulse rounded-xl bg-white/80 shadow-sm" />
                <div className="h-24 w-72 animate-pulse rounded-xl bg-white/80 shadow-sm" />
                <div className="h-24 w-56 animate-pulse rounded-xl bg-white/80 shadow-sm" />
              </div>
            </div>
          </div>
        ) : null}
        <WorkflowBuilder
          embedded={!isDashboard}
          fillParent={isDashboard}
          hideTopChrome={isDashboard}
          hideCanvasHeader={isDashboard}
          registerUndoControls={isDashboard ? registerUndoControls : undefined}
          resetKey={activeFlowKey ?? undefined}
          title={flowTitle}
          subtitle={isDashboard ? undefined : "Applicant onboarding flow"}
          productName="Onboarding Builder"
          brandName={tenantName}
          stepLibrary={stepLibrary}
          initialNodes={initialNodes}
          initialEdges={initialEdges}
          lastUpdated={lastUpdated}
          publishStatusLabel={publishStatus === "published" ? "Published" : editingFlow?.published ? "Published · Unpublished changes" : "Draft"}
          toolbarData={toolbarData}
          editableTitle={!isViewOnly}
          titleCentered={isDashboard}
          onTitleChange={isViewOnly ? undefined : handleFlowTitleChange}
          onChange={handleDraftChange}
          onSaveStep={isViewOnly ? undefined : handleSaveStep}
          readOnly={isViewOnly}
          canPasteWorkflow={canPasteWorkflow}
          pastingWorkflow={pastingWorkflow}
          onPasteWorkflow={() => void handlePasteWorkflow()}
          onResetCanvas={!isViewOnly && !editingTemplate ? handleResetCanvas : undefined}
          onDeleteWorkflow={
            !isViewOnly && !editingTemplate && flowIdFromUrl
              ? handleRequestDeleteWorkflow
              : undefined
          }
          deletingWorkflow={deletingWorkflow}
          savingTemplate={savingTemplate}
          savingPublish={savingPublish}
          onSaveAsTemplate={(state) => void persist(state, { template: true })}
          onPreview={handlePreview}
          onPublish={(state) => void persist(state, { publish: true })}
          publishLabel={editingTemplate ? "Publish" : editingFlow?.published ? "Publish Changes" : "Publish Workflow"}
        />
      </div>

      <BlankSheetConfirmModal
        open={blankSheetConfirmOpen}
        title="Clear canvas?"
        message={blankSheetConfirmMessage}
        onNo={handleCancelBlankSheet}
        onYes={handleConfirmBlankSheet}
      />

      <BlankSheetConfirmModal
        open={deleteWorkflowConfirmOpen}
        title="Delete workflow?"
        message={`Are you sure you want to delete "${flowTitle.trim() || "this workflow"}"? This cannot be undone.`}
        busy={deletingWorkflow}
        destructive
        onNo={handleCancelDeleteWorkflow}
        onYes={() => void handleConfirmDeleteWorkflow()}
      />

      <SuccessModal
        open={successModal.open}
        onClose={() => setSuccessModal((prev) => ({ ...prev, open: false }))}
        title={successModal.title}
        message={successModal.message}
        actionHref={successModal.actionHref}
        actionLabel={successModal.actionLabel}
      />
    </div>
  );

  return wrapDashboard(builderContent);
}
