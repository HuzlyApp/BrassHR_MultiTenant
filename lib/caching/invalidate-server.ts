import "server-only";
import { invalidateTenantCache } from "@/lib/cache";

/** Pass only a server-resolved tenant after the database mutation succeeds. */
export async function invalidateDashboardCaches(
  tenantId: string,
): Promise<void> {
  await Promise.all([
    invalidateTenantCache("dashboard_overview_v2", tenantId),
    invalidateTenantCache("dashboard_analytics", tenantId),
  ]);
}
