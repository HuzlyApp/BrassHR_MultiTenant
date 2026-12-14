"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isPortalRole, parseAppRole } from "@/lib/auth/app-role";
import { supabaseBrowser as staffSupabaseBrowser } from "@/lib/supabase-browser";
import { getSupabaseAnonKey, getSupabaseUrl } from "@/lib/supabase-env";

/** Separate from recruiter/admin `staffSupabaseBrowser` so applicant preview never replaces staff login. */
const APPLICANT_AUTH_STORAGE_KEY = "brasshr-applicant-auth";
/** Isolated authenticated candidate/worker portal storage so portal logins never overwrite staff cookies. */
const PORTAL_AUTH_STORAGE_KEY = "brasshr-portal-auth";

let applicantClient: SupabaseClient | undefined;
let portalClient: SupabaseClient | undefined;
let dedicatedPortalAuthClient: SupabaseClient | undefined;

function hasPortalRoleUser(user: { is_anonymous?: boolean; app_metadata?: Record<string, unknown> } | null | undefined): boolean {
  if (!user || user.is_anonymous) return false;
  return isPortalRole(parseAppRole(user.app_metadata?.role));
}

/** Use a verified candidate/worker login without replacing a staff session. */
export function setAuthenticatedApplicantClient(client: SupabaseClient) {
  if (portalClient === client) return;
  portalClient = client;
  client.auth.onAuthStateChange((_event, session) => {
    if (!session || !hasPortalRoleUser(session.user)) portalClient = undefined;
  });
}

/** Dedicated isolated auth client for candidate/worker portal sign-in (localStorage-backed, never touches staff cookies). */
export function getPortalAuthClient(): SupabaseClient {
  if (!dedicatedPortalAuthClient) {
    const url = getSupabaseUrl();
    const key = getSupabaseAnonKey();
    if (!url || !key) {
      return staffSupabaseBrowser;
    }
    dedicatedPortalAuthClient = createClient(url, key, {
      auth: {
        storageKey: PORTAL_AUTH_STORAGE_KEY,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
    setAuthenticatedApplicantClient(dedicatedPortalAuthClient);
  }
  return dedicatedPortalAuthClient;
}

/** Resolve which auth client currently holds a candidate/worker portal session (preferring isolated portal storage). */
export async function getActivePortalAuthClient(): Promise<SupabaseClient> {
  const isolated = getPortalAuthClient();
  try {
    const { data } = await isolated.auth.getSession();
    if (data.session?.access_token && hasPortalRoleUser(data.session.user)) {
      return isolated;
    }
  } catch {
    /* check fallback */
  }
  if (isolated !== staffSupabaseBrowser) {
    try {
      const { data } = await staffSupabaseBrowser.auth.getSession();
      if (data.session?.access_token && hasPortalRoleUser(data.session.user)) {
        return staffSupabaseBrowser;
      }
    } catch {
      /* ignore */
    }
  }
  return isolated;
}

/** Read and optionally refresh the active candidate/worker access token without reading staff admin tokens. */
export async function getPortalAuthAccessToken(options?: {
  refreshIfExpiring?: boolean;
}): Promise<string | null> {
  try {
    const client = await getActivePortalAuthClient();
    const { data: sessionData } = await client.auth.getSession();
    if (sessionData.session?.user && !hasPortalRoleUser(sessionData.session.user) && client === staffSupabaseBrowser) {
      return null;
    }
    let token = sessionData.session?.access_token ?? null;
    const expiresAtMs = (sessionData.session?.expires_at ?? 0) * 1000;
    if (
      options?.refreshIfExpiring &&
      (!token || (expiresAtMs > 0 && expiresAtMs - Date.now() < 60_000))
    ) {
      const { data: refreshedData } = await client.auth.refreshSession();
      token = refreshedData.session?.access_token ?? token;
    }
    return token;
  } catch {
    return null;
  }
}

/** Sign out only the portal session; never clear an active staff/admin session in the shared cookie jar. */
export async function signOutPortalAuth(): Promise<void> {
  const isolated = getPortalAuthClient();
  if (isolated === staffSupabaseBrowser) {
    await staffSupabaseBrowser.auth.signOut();
    return;
  }
  try {
    await isolated.auth.signOut({ scope: "local" });
  } catch {
    /* ignore */
  }
  try {
    const { data } = await staffSupabaseBrowser.auth.getSession();
    if (hasPortalRoleUser(data.session?.user)) {
      await staffSupabaseBrowser.auth.signOut({ scope: "local" });
    }
  } catch {
    /* ignore */
  }
}

export function getApplicantSupabaseClient(): SupabaseClient {
  if (portalClient) return portalClient;
  if (!applicantClient) {
    const url = getSupabaseUrl();
    const key = getSupabaseAnonKey();
    if (!url || !key) {
      throw new Error(
        "Missing Supabase URL or anon key (NEXT_PUBLIC_* or EXPO_PUBLIC_* in .env.local)"
      );
    }
    applicantClient = createClient(url, key, {
      auth: {
        // Isolated from staff `staffSupabaseBrowser` via storageKey. Must persist so a
        // refresh does not mint a new anonymous user that 409s against brass_applicant_access.
        storageKey: APPLICANT_AUTH_STORAGE_KEY,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
    applicantClient.auth.onAuthStateChange((event, session) => {
      if (event === "TOKEN_REFRESHED" && session?.access_token && typeof window !== "undefined") {
        void fetch("/api/onboarding/session", {
          method: "POST", headers: { Authorization: `Bearer ${session.access_token}` },
        }).catch(() => undefined);
      }
    });
  }
  return applicantClient;
}

/** Lazy equivalent of the staff browser client, using the applicant's isolated session. */
export const supabaseBrowser = new Proxy({} as SupabaseClient, {
  get(_target, property) {
    const client = getApplicantSupabaseClient();
    const value = Reflect.get(client, property);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
