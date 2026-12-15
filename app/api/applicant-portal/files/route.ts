import { NextRequest, NextResponse } from "next/server";
import { requireApprovedApplicant } from "@/lib/applicant-portal/request";
import { resolveStorageFile } from "@/lib/supabase/resolve-storage-accessible-url";
import { isApplicationDocumentAccessLocked } from "@/lib/onboarding/application-document-access";
import { privateFileHeaders } from "@/lib/applicant-portal/private-file-headers";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApprovedApplicant(req);
    if (auth instanceof NextResponse) return auth;

    const source = req.nextUrl.searchParams.get("source")?.trim() ?? "";
    const id = req.nextUrl.searchParams.get("id")?.trim() ?? "";
    if (!id) return NextResponse.json({ error: "Missing document id." }, { status: 400 });

    const { data: latestApplication, error: latestApplicationError } = await auth.supabase
      .from("job_applications")
      .select("id")
      .eq("worker_id", auth.applicant.id)
      .eq("tenant_id", auth.applicant.tenant_id)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (latestApplicationError) throw latestApplicationError;
    const documentsLocked =
      source !== "portal" &&
      (await isApplicationDocumentAccessLocked(auth.supabase, {
        tenantId: auth.applicant.tenant_id,
        applicationId: latestApplication?.id ? String(latestApplication.id) : null,
      }));
    if (documentsLocked) {
      return NextResponse.json(
        { error: "Documents are not available for archived or closed applications." },
        { status: 403 }
      );
    }

    let storagePath: string | null = null;
    let downloadFileName: string | null = null;

    if (source === "credential") {
      const { data, error } = await auth.supabase
        .from("worker_credentials")
        .select("storage_path, document_url, original_file_name")
        .eq("id", id)
        .eq("worker_id", auth.applicant.id)
        .eq("tenant_id", auth.applicant.tenant_id)
        .maybeSingle();
      if (error) throw error;
      storagePath =
        (data?.storage_path as string | null)?.trim() ||
        (data?.document_url as string | null)?.trim() ||
        null;
      downloadFileName = (data?.original_file_name as string | null)?.trim() || null;
    } else if (source === "license") {
      const { data, error } = await auth.supabase
        .from("worker_license_records")
        .select("storage_path, file_url")
        .eq("id", id)
        .eq("worker_id", auth.applicant.id)
        .eq("tenant_id", auth.applicant.tenant_id)
        .maybeSingle();
      if (error) throw error;
      storagePath =
        (data?.storage_path as string | null)?.trim() ||
        (data?.file_url as string | null)?.trim() ||
        null;
    } else if (source === "portal") {
      const { data, error } = await auth.supabase
        .from("worker_portal_documents")
        .select("storage_path, file_url, original_file_name")
        .eq("id", id)
        .eq("worker_id", auth.applicant.id)
        .eq("tenant_id", auth.applicant.tenant_id)
        .maybeSingle();
      if (error) throw error;
      storagePath =
        (data?.storage_path as string | null)?.trim() ||
        (data?.file_url as string | null)?.trim() ||
        null;
      downloadFileName = (data?.original_file_name as string | null)?.trim() || null;
    } else if (source === "required") {
      const { data, error } = await auth.supabase
        .from("worker_submitted_documents")
        .select("file_url, original_file_name")
        .eq("id", id)
        .eq("worker_id", auth.applicant.id)
        .eq("tenant_id", auth.applicant.tenant_id)
        .maybeSingle();
      if (error) throw error;
      storagePath = (data?.file_url as string | null)?.trim() || null;
      downloadFileName = (data?.original_file_name as string | null)?.trim() || null;
    } else {
      return NextResponse.json({ error: "Invalid document source." }, { status: 400 });
    }

    if (!storagePath) {
      return NextResponse.json({ error: "Document file not found." }, { status: 404 });
    }

    // Resolve + stream the file server-side instead of handing the browser a storage signed
    // URL: a signed URL keeps working (until it expires) even after the caller signs out,
    // while this route re-checks the applicant's session on every request.
    const resolved = await resolveStorageFile(auth.supabase, storagePath, {
      downloadFileName,
    });

    if (!resolved) {
      return NextResponse.json({ error: "Could not load file." }, { status: 404 });
    }

    if (resolved.kind === "external") {
      // Legacy data that is not a managed storage object (e.g. a pre-existing public URL).
      // Proxy it too so the response still requires a valid applicant session to reach.
      const absoluteUrl = new URL(resolved.url, req.nextUrl.origin).toString();
      const upstream = await fetch(absoluteUrl);
      if (!upstream.ok || !upstream.body) {
        return NextResponse.json({ error: "Could not load file." }, { status: 502 });
      }
      return new NextResponse(upstream.body, {
        headers: {
          ...privateFileHeaders(downloadFileName || "document", upstream.headers.get("content-type")),
        },
      });
    }

    return new NextResponse(resolved.blob, {
      headers: {
        ...privateFileHeaders(resolved.fileName, resolved.contentType),
      },
    });
  } catch (err) {
    console.error("[applicant-portal/files:get]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not load file" },
      { status: 500 }
    );
  }
}
