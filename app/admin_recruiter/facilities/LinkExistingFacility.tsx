"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState, type FormEvent } from "react";
import type { FacilityManagementItem } from "@/lib/facilities/types";

export default function LinkExistingFacility({ initialClientId = "", onLinked }: {
  initialClientId?: string; onLinked: (facilityId: string) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [clients, setClients] = useState<{ id: string; name: string }[]>([]);
  const [facilities, setFacilities] = useState<FacilityManagementItem[]>([]);
  const [clientId, setClientId] = useState(initialClientId);
  const [facilityId, setFacilityId] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setClientId(initialClientId); setFacilityId(""); setConfirmed(false); setError(""); setLoading(true);
    void (async () => {
      try {
        const response = await fetch("/api/admin/facilities", { cache: "no-store", signal: controller.signal });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Could not load existing facilities");
        if (!controller.signal.aborted) { setClients(payload.clients ?? []); setFacilities(payload.facilities ?? []); }
      } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Could not load existing facilities"); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [open, initialClientId]);
  const facility = facilities.find(f => f.id === facilityId);
  const previousClient = clients.find(c => c.id === facility?.clientId);
  const moving = Boolean(facility?.clientId && facility.clientId !== clientId);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!facility || !clientId || busy || (moving && !confirmed)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/admin/facilities/${encodeURIComponent(facility.id)}/client`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId, previousClientId: facility.clientId || null }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not link facility");
      await onLinked(facility.id); setOpen(false);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not link facility"); }
    finally { setBusy(false); }
  }
  return <Dialog.Root open={open} onOpenChange={next => { if (!busy) setOpen(next); }}>
    <Dialog.Trigger asChild><button type="button" className="rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-semibold text-[#0F172A]">Link existing facility</button></Dialog.Trigger>
    <Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/40" />
      <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl bg-white p-5 shadow-xl">
        <Dialog.Title className="text-lg font-semibold text-[#111827]">Link existing facility</Dialog.Title>
        <Dialog.Description className="mt-1 text-sm text-[#64748B]">Choose a facility already in BrassHR and link it to this client.</Dialog.Description>
        <form onSubmit={submit} className="mt-4 space-y-4">
          <label className="block text-sm">Client<select required disabled={loading || busy || Boolean(initialClientId)} value={clientId} onChange={e => { setClientId(e.target.value); setFacilityId(""); setConfirmed(false); }} className="mt-1 block w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2"><option value="">Choose a client</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label className="block text-sm">Existing facility<select required disabled={!clientId || loading || busy} value={facilityId} onChange={e => { setFacilityId(e.target.value); setConfirmed(false); }} className="mt-1 block w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2"><option value="">{loading ? "Loading…" : "Choose an existing facility"}</option>{facilities.filter(f => f.clientId !== clientId).map(f => <option key={f.id} value={f.id}>{f.name} · {f.address || "No address"}</option>)}</select></label>
          {moving && <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><p>This facility currently belongs to {previousClient?.name || "another client"}. Moving it keeps its people assignments and removes existing Facility Manager and Client login access to this facility. Access must be assigned again.</p><label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} className="mt-1" />Move this facility and revoke previous access</label></div>}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex justify-end gap-2"><Dialog.Close asChild><button type="button" disabled={busy} className="rounded-lg border px-4 py-2 text-sm">Cancel</button></Dialog.Close><button type="submit" disabled={loading || busy || !facility || !clientId || (moving && !confirmed)} className="rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Linking…" : "Link facility"}</button></div>
        </form>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
