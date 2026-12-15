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
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [linkedIds, setLinkedIds] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setClientId(initialClientId); setSelectedIds([]); setLinkedIds([]); setConfirmed(false); setError(""); setLoading(true);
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
  const available = facilities.filter(f => f.clientId !== clientId);
  const selected = available.filter(f => selectedIds.includes(f.id));
  const moving = selected.filter(f => Boolean(f.clientId));
  const allSelected = available.length > 0 && selected.length === available.length;

  async function finish(ids: string[]) {
    if (ids.length) await onLinked(ids[ids.length - 1]);
    setOpen(false);
  }
  async function close() {
    if (busy) return;
    setBusy(true);
    try { await finish(linkedIds); }
    catch { setError("Facilities were linked, but the list could not refresh. Try closing again."); }
    finally { setBusy(false); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!selected.length || !clientId || busy || (moving.length > 0 && !confirmed)) return;
    setBusy(true); setError("");
    try {
      const results = await Promise.allSettled(selected.map(async facility => {
        const response = await fetch(`/api/admin/facilities/${encodeURIComponent(facility.id)}/client`, {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientId, previousClientId: facility.clientId || null }),
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Could not link facility");
      }));
      const succeeded = selected.filter((_, index) => results[index].status === "fulfilled").map(f => f.id);
      const failed = selected.filter((_, index) => results[index].status === "rejected");
      const completed = [...linkedIds, ...succeeded];
      setLinkedIds(completed);
      setFacilities(current => current.map(f => succeeded.includes(f.id) ? { ...f, clientId } : f));
      setSelectedIds(failed.map(f => f.id));
      setConfirmed(false);
      if (!failed.length) await finish(completed);
      else setError(`${succeeded.length} linked; ${failed.length} could not be linked. Retry the remaining selections. ` + results.flatMap((result, index) => result.status === "rejected" ? [`${selected[index].name}: ${result.reason instanceof Error ? result.reason.message : "Request failed"}`] : []).join("; "));
    } catch { setError("Facilities were linked, but the list could not refresh. Close this dialog to refresh it."); }
    finally { setBusy(false); }
  }
  return <Dialog.Root open={open} onOpenChange={next => { if (!busy) { if (next) setOpen(true); else void close(); } }}>
    <Dialog.Trigger asChild><button type="button" className="rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-semibold text-[#0F172A]">Link existing facilities</button></Dialog.Trigger>
    <Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/40" />
      <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl bg-white p-5 shadow-xl">
        <Dialog.Title className="text-lg font-semibold text-[#111827]">Link existing facilities</Dialog.Title>
        <Dialog.Description className="mt-1 text-sm text-[#64748B]">Select existing facilities to link to this client.</Dialog.Description>
        <form onSubmit={submit} className="mt-4 space-y-4">
          <label className="block text-sm">Client<select required disabled={loading || busy || Boolean(initialClientId)} value={clientId} onChange={e => { setClientId(e.target.value); setSelectedIds([]); setConfirmed(false); }} className="mt-1 block w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2"><option value="">Choose a client</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <fieldset disabled={!clientId || loading || busy} className="space-y-2 text-sm">
            <legend className="mb-2 font-medium">Existing facilities · {selected.length} selected</legend>
            {loading ? <p role="status">Loading facilities…</p> : available.length ? <>
              <label className="flex items-center gap-2"><input type="checkbox" checked={allSelected} onChange={e => { setSelectedIds(e.target.checked ? available.map(f => f.id) : []); setConfirmed(false); }} />Select all available facilities</label>
              <div className="max-h-64 space-y-2 overflow-y-auto rounded-lg border border-[#CBD5E1] p-3">
                {available.map(f => <label key={f.id} className="flex items-start gap-2">
                  <input type="checkbox" className="mt-1" checked={selectedIds.includes(f.id)} onChange={e => { setSelectedIds(current => e.target.checked ? [...current, f.id] : current.filter(id => id !== f.id)); setConfirmed(false); }} />
                  <span><span className="block font-medium">{f.name}</span><span className="block text-xs text-[#64748B]">{f.address || "No address"}{f.clientId ? ` · ${clients.find(c => c.id === f.clientId)?.name || "Another client"}` : ""}</span></span>
                </label>)}
              </div>
            </> : <p className="text-[#64748B]">No existing facilities available to link.</p>}
          </fieldset>
          {moving.length > 0 && <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><p>{moving.length} selected {moving.length === 1 ? "facility belongs" : "facilities belong"} to another client. Moving them keeps their people assignments and removes existing Facility Manager and Client login access to those facilities. Access must be assigned again.</p><label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} className="mt-1" />Move selected facilities and revoke previous access</label></div>}
          {linkedIds.length > 0 && <p role="status" className="text-sm text-green-700">{linkedIds.length} {linkedIds.length === 1 ? "facility linked" : "facilities linked"}.</p>}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex justify-end gap-2"><Dialog.Close asChild><button type="button" disabled={busy} className="rounded-lg border px-4 py-2 text-sm">{linkedIds.length ? "Close" : "Cancel"}</button></Dialog.Close><button type="submit" disabled={loading || busy || !selected.length || !clientId || (moving.length > 0 && !confirmed)} className="rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Linking…" : `Link ${selected.length} ${selected.length === 1 ? "facility" : "facilities"}`}</button></div>
        </form>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}