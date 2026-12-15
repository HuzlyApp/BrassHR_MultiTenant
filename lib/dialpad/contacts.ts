import "server-only";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { toE164 } from "./phone";
import type { DialpadEvent } from "./events";

export type DialpadPerson = { id: string; name: string; email: string | null; phone: string | null; type: string };

function storage() {
  const sb = createServiceRoleClient();
  if (!sb) throw new Error("Dialpad storage unavailable");
  return sb;
}

export async function searchDialpadPeople(tenantId: string, search: string): Promise<DialpadPerson[]> {
  const safe = search.replace(/[^\p{L}\p{N}@.+ -]/gu, "").trim().slice(0, 100);
  if (safe.length < 2) return [];
  let query = storage().from("worker")
    .select("id,first_name,last_name,email,phone,converted_worker_type")
    .eq("tenant_id", tenantId);
  for (const term of safe.split(/\s+/).slice(0, 5)) {
    query = query.or(["first_name", "last_name", "email", "phone"].map((field) => `${field}.ilike."%${term}%"`).join(","));
  }
  const { data, error } = await query.order("first_name").limit(20);
  if (error) throw new Error("Could not search applicants and workers");
  return (data ?? []).map((row) => ({ id: row.id, name: [row.first_name, row.last_name].filter(Boolean).join(" ") || row.email || "Unnamed person", email: row.email, phone: row.phone, type: row.converted_worker_type ? "Worker" : "Applicant" }));
}

export async function linkDialpadPerson(tenantId: string, personId: string) {
  const sb = storage();
  const { data: person, error } = await sb.from("worker").select("id,phone")
    .eq("tenant_id", tenantId).eq("id", personId).maybeSingle();
  if (error || !person) throw new Error("Applicant or worker not found in this company");
  const phone = toE164(person.phone ?? "");
  if (!phone) throw new Error("Update this person's phone number before linking Dialpad activity");
  // A shared number must not silently move another person's conversation history.
  const { error: writeError } = await sb.from("dialpad_contact_links").upsert(
    { tenant_id: tenantId, phone, person_id: person.id },
    { onConflict: "tenant_id,phone", ignoreDuplicates: true },
  );
  if (writeError) throw new Error("Could not save Dialpad contact link");
  const { data: link, error: readError } = await sb.from("dialpad_contact_links").select("person_id")
    .eq("tenant_id", tenantId).eq("phone", phone).single();
  if (readError || link?.person_id !== person.id) throw new Error("This phone number is already linked to another person");
  return phone;
}

export function eventPhones(event: DialpadEvent): string[] {
  const p = event.payload;
  const contact = p.contact as { phone?: unknown } | undefined;
  const values = event.kind === "sms"
    ? p.direction === "inbound" ? [p.from_number] : Array.isArray(p.to_number) ? p.to_number : [p.to_number]
    : [p.external_number, contact?.phone, (p.brasshr_call as { externalNumber?: unknown } | undefined)?.externalNumber];
  return values.flatMap((value) => typeof value === "string" && toE164(value) ? [toE164(value)!] : []);
}

export async function attachDialpadPeople(tenantId: string, events: DialpadEvent[]): Promise<DialpadEvent[]> {
  const phones = [...new Set(events.flatMap(eventPhones))];
  if (!phones.length) return events;
  const { data, error } = await storage().from("dialpad_contact_links").select("phone,person_id")
    .eq("tenant_id", tenantId).in("phone", phones);
  if (error) throw new Error("Could not load Dialpad contact links");
  const links = new Map((data ?? []).map((row) => [row.phone, row.person_id as string]));
  const conversations = new Map<string, Set<string>>();
  for (const event of events) {
    const people = [...new Set(eventPhones(event).flatMap((phone) => links.get(phone) ? [links.get(phone)!] : []))];
    const key = `${event.kind === "sms" ? "sms" : "call"}:${event.external_id}`;
    const linked = conversations.get(key) ?? new Set<string>();
    people.forEach((id) => linked.add(id));
    conversations.set(key, linked);
  }
  return events.map((event) => ({ ...event, person_ids: [...(conversations.get(`${event.kind === "sms" ? "sms" : "call"}:${event.external_id}`) ?? [])] }));
}
