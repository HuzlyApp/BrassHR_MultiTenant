import { NextResponse } from "next/server";
import { getCachedStaffApiSession } from "@/lib/auth/cached-staff-auth";
import { requireUserManagement } from "@/lib/auth/user-management";
import { resolveStaffTenantId } from "@/lib/jobs/tenant";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { loadRoleListData } from "@/lib/admin/load-role-list-data";
import type { RoleRow } from "../RolePermissionsPanel";
import { notFound, redirect } from "next/navigation";
import SettingsSectionClient from "@/app/admin_recruiter/settings/SettingsSectionClient";
import {
  SETTINGS_SECTION_SLUGS,
  isSettingsSectionSlug,
  type SettingsSectionSlug,
} from "@/app/admin_recruiter/settings/settings-nav";

type PageProps = {
  params: Promise<{ section: string }>;
};

export function generateStaticParams() {
  return SETTINGS_SECTION_SLUGS.map((section) => ({ section }));
}

export default async function SettingsSectionPage({ params }: PageProps) {
  const { section } = await params;
  if (section === "professions") {
    redirect("/admin_recruiter/settings/profession");
  }
  if (section === "company") {
    redirect("/admin_recruiter/settings/branding");
  }
  if (section === "reports" || section === "report") {
    redirect("/admin_recruiter/reports");
  }
  if (section === "help" || section === "help-support") {
    redirect("/admin_recruiter/help-support");
  }
  if (section === "notifications") {
    redirect("/admin_recruiter/account/notifications");
  }
  if (section === "call") {
    redirect("/admin_recruiter/account/call");
  }
  if (section === "template-builder") {
    redirect("/admin_recruiter/template-builder");
  }
  if (section === "email-templates") {
    redirect("/admin_recruiter/email-templates");
  }
  if (section === "legal-documents") {
    redirect("/admin_recruiter/legal-documents");
  }
  if (section === "security") {
    redirect("/admin_recruiter/account/account-security");
  }
  if (section === "admin-console") {
    redirect("/admin_recruiter/settings/user-management");
  }
  if (section === "profile") {
    redirect("/admin_recruiter/account/personal");
  }
  if (section === "account") {
    redirect("/admin_recruiter/account/account-security");
  }
  if (section === "automation") {
    redirect("/admin_recruiter/dashboard/onboarding-flows");
  }
  if (section === "credtypes") {
    redirect("/admin_recruiter/settings/credential-types");
  }
  if (section === "srules") {
    redirect("/admin_recruiter/settings/scheduling-rules");
  }
  if (!isSettingsSectionSlug(section)) {
    notFound();
  }
  let initialRoles: RoleRow[] | null = null;
  if (section === "roles") {
    try {
      const auth = await getCachedStaffApiSession();
      if (!(auth instanceof NextResponse) && !(await requireUserManagement(auth, "view"))) {
        const db = createServiceRoleClient();
        const tenantId = db ? await resolveStaffTenantId(db, auth) : null;
        if (db && tenantId) initialRoles = (await loadRoleListData(db, tenantId)).roles;
      }
    } catch (error) {
      console.warn("[roles] initial list unavailable", error);
    }
  }
  return <SettingsSectionClient section={section as SettingsSectionSlug} initialRoles={initialRoles} />;
}
