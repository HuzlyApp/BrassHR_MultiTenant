import "server-only";

export type DialpadConfig = { apiKey: string; webhookSecret: string };

/** Each credential must belong exclusively to its mapped tenant's Dialpad company. */
export function dialpadConfig(tenantId: string): DialpadConfig | null {
  try {
    const configs = JSON.parse(process.env.BRASSHR_DIALPAD_TENANTS || "{}");
    const entry = configs[tenantId.toLowerCase()];
    if (typeof entry?.apiKey !== "string" || !entry.apiKey.trim()) return null;
    return {
      apiKey: entry.apiKey.trim(),
      webhookSecret: typeof entry.webhookSecret === "string" ? entry.webhookSecret.trim() : "",
    };
  } catch {
    return null;
  }
}
