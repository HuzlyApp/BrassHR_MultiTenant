type DocumentLinkRow = {
  id: string;
  stepType: string | null;
  submittedDocumentId: string | null;
  legacyDocumentKey: string | null;
};

/** Route persisted document clicks through authorization and access auditing. */
export function documentAccessLink(
  workerId: string,
  row: DocumentLinkRow,
  file: { id: string; url: string | null },
  action: "view" | "download" = "download"
): string | null {
  if (!file.url) return null;
  if (file.url.startsWith("blob:")) return file.url;
  let source: string;
  let id: string;
  if (row.id === "resume" || row.stepType === "resume_upload") {
    source = "resume"; id = "resume";
  } else if (row.submittedDocumentId && (file.id === row.submittedDocumentId || !row.id.startsWith("profession-doc-"))) {
    source = "required"; id = row.submittedDocumentId;
  } else if (row.id.startsWith("profession-doc-") && !file.id.startsWith("legacy")) {
    source = "profession"; id = file.id;
  } else if (row.legacyDocumentKey) {
    source = "legacy"; id = row.legacyDocumentKey;
  } else {
    return null;
  }
  return `/api/admin/worker-account-files?${new URLSearchParams({ workerId, source, id, action, redirect: "true" })}`;
}

export function documentPreviewLink(url: string): string {
  if (!url.startsWith("/api/admin/worker-account-files?")) return url;
  const params = new URLSearchParams(url.split("?")[1]);
  params.set("action", "view");
  return `/api/admin/worker-account-files?${params}`;
}
