"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAnonKey, getSupabaseUrl } from "@/lib/supabase-env";

const STORAGE_KEY = "brasshr-invitation-auth";
let client: SupabaseClient | null = null;

/** Invitation credentials survive a reload in this tab, without touching staff cookies. */
export function getInvitationAuthClient(): SupabaseClient {
  if (client) return client;
  const url = getSupabaseUrl();
  const key = getSupabaseAnonKey();
  if (!url || !key) throw new Error("Supabase is not configured.");

  // auth-js broadcasts by storageKey even when storage is sessionStorage. Give
  // each document its own channel, including duplicated tabs, while mapping SDK
  // storage keys to a stable tab-local prefix so reloads can resume setup.
  const storageKey = `${STORAGE_KEY}-${crypto.randomUUID()}`;
  const tabKey = (name: string) => name.replace(storageKey, STORAGE_KEY);
  client = createClient(url, key, {
    auth: {
      storageKey,
      storage: {
        getItem: (name) => window.sessionStorage.getItem(tabKey(name)),
        setItem: (name, value) => window.sessionStorage.setItem(tabKey(name), value),
        removeItem: (name) => window.sessionStorage.removeItem(tabKey(name)),
      },
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      flowType: "pkce",
    },
  });
  return client;
}
