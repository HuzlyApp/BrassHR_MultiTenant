"use client";

import { withScreenCache, useScreenState, useScreenFetch } from "@/lib/caching/screen-cache";

import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import toast from "react-hot-toast";
import { DIALPAD_CTI_SRC, dialpadCtiCommand, parseDialpadCtiEvent, postDialpadCti } from "@/lib/dialpad/cti";
import { formatPhoneDisplay, toE164 } from "@/lib/dialpad/phone";
import type { DialpadCallLog } from "@/lib/dialpad/client";
import type { DialpadEvent } from "@/lib/dialpad/events";
import type { DialpadPerson } from "@/lib/dialpad/contacts";

const buttonClass = "inline-flex h-9 items-center rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm font-medium text-[#111827] disabled:opacity-60";

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function when(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString();
}

  function CallSettingsPanel() {
  const screenFetch = useScreenFetch();
  const [search, setSearch] = useScreenState("CallSettingsPanel.search", "");
  const [people, setPeople] = useState<DialpadPerson[]>([]);
  const [person, setPerson] = useState<DialpadPerson | null>(null);
  const [personError, setPersonError] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [separateWindow, setSeparateWindow] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [authenticated, setAuthenticated] = useState(false);
  const [dialerVersion, setDialerVersion] = useState(0);
  const [signedInName, setSignedInName] = useState("");
  const [calls, setCalls] = useState<DialpadCallLog[]>([]);
  const [events, setEvents] = useScreenState<DialpadEvent[]>("CallSettingsPanel.events", [], true);
  const [error, setError] = useState<string | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedCall, setSelectedCall] = useState<string | null>(null);
  const [aiEvents, setAiEvents] = useState<DialpadEvent[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [transcriptError, setTranscriptError] = useState<string | null>(null);
  const callersRef = useRef<{ id: string; name: string }[]>([]);
  const aiRequest = useRef<AbortController | null>(null);

  async function refresh(signal?: AbortSignal, sync = false) {
    setLoading(true);
    setError(null);
    try {
      const response = await screenFetch(`/api/admin/dialpad${sync ? "?sync=1" : ""}`, {
        cache: "no-store", signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load Dialpad logs.");
      callersRef.current = body.callers ?? [];
      setCalls(body.calls ?? []);
      setEvents(body.events ?? []);
      setError(body.callsError ?? null);
      setCaptureError(body.configured === false ? "Saved activity is available. Configure this company's Dialpad connection to sync new calls and capture messages and AI logs." : body.captureError ?? null);
    } catch (cause) {
      if (signal?.aborted) return;
      setError(cause instanceof Error && ["TimeoutError", "AbortError"].includes(cause.name)
        ? "Dialpad timed out. Try refreshing call logs."
        : cause instanceof Error ? cause.message : "Could not load Dialpad logs.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    function onMessage(event: MessageEvent) {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const parsed = parseDialpadCtiEvent(event.data, event.origin);
      if (parsed?.method === "user_authentication") {
        setAuthenticated(parsed.authenticated);
        setSignedInName(parsed.authenticated ? callersRef.current.find((caller) => caller.id === parsed.userId)?.name ?? "" : "");
      }
    }
    window.addEventListener("message", onMessage);
    return () => {
      controller.abort();
      window.removeEventListener("message", onMessage);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    if (search.trim().length < 2) { setPeople([]); return; }
    const timer = setTimeout(async () => {
      try {
        const response = await screenFetch(`/api/admin/dialpad?q=${encodeURIComponent(search)}`, { signal: controller.signal });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Search failed");
        setPeople(body.people ?? []);
        setPersonError(null);
      } catch (error) {
        if (!controller.signal.aborted) setPersonError(error instanceof Error ? error.message : "Search failed");
      }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [screenFetch, search]);

  async function choosePerson(value: DialpadPerson) {
    setLinking(true);
    setPersonError(null);
    try {
      const response = await screenFetch("/api/admin/dialpad", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ personId: value.id }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not link person");
      setPerson(value);
      setPhoneNumber(body.phone);
      setSearch("");
      setPeople([]);
      setSelectedCall(null);
      await refresh();
    } catch (error) { setPersonError(error instanceof Error ? error.message : "Could not link person"); }
    finally { setLinking(false); }
  }

  function viewAi(event: MouseEvent<HTMLButtonElement>) {
    const callId = event.currentTarget.dataset.callId;
    if (callId) void loadAi(callId);
  }

  function placeCall(event: FormEvent) {
    event.preventDefault();
    const e164 = toE164(phoneNumber);
    if (!e164) return void toast.error("Enter a phone number, including the country code for numbers outside the US.");
    if (!authenticated) return void toast.error("Sign in using the Dialpad panel to place a call.");
    const target = iframeRef.current?.contentWindow;
    postDialpadCti(target, dialpadCtiCommand("enable_current_tab"));
    postDialpadCti(target, dialpadCtiCommand("initiate_call", { phone_number: e164, enable_current_tab: true }));
  }

  const loadAi = useCallback(async (callId: string, sync = false) => {
    aiRequest.current?.abort();
    const controller = new AbortController();
    aiRequest.current = controller;
    setSelectedCall(callId);
    setAiEvents([]);
    setAiError(null);
    setTranscriptError(null);
    setAiLoading(true);
    try {
      const response = await screenFetch(`/api/admin/dialpad?callId=${encodeURIComponent(callId)}${sync ? "&sync=1" : ""}`, {
        cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load AI call log.");
      if (!controller.signal.aborted) {
        setAiEvents(body.events ?? []);
        setTranscriptError(body.transcriptError ?? null);
      }
    } catch (cause) {
      if (!controller.signal.aborted) setAiError(cause instanceof Error ? cause.message : "Could not load AI call log.");
    } finally {
      if (!controller.signal.aborted) setAiLoading(false);
    }
  }, [screenFetch]);

  const visibleEvents = person ? events.filter((event) => event.person_ids?.includes(person.id)) : events;
  const visibleCalls = person ? calls.filter((call) => visibleEvents.some((event) => event.kind === "call" && event.external_id === call.id)) : calls;
  const capturedCalls = [...new Set(visibleEvents.filter((event) => event.kind === "call").map((event) => event.external_id))];
  const messages = visibleEvents.filter((event) => event.kind === "sms").sort((a, b) =>
    Number(b.payload.event_timestamp ?? b.payload.created_date ?? 0) - Number(a.payload.event_timestamp ?? a.payload.created_date ?? 0));
  const latestMessages = messages.filter((event, index) => messages.findIndex((item) => item.external_id === event.external_id) === index);
  const recapFields = ["recap_summary", "recap_outcome", "recap_purposes", "recap_action_items"] as const;
  const transcript = aiEvents.find((event) => event.kind === "transcript")?.payload;

  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="space-y-4">
          <p className="text-sm text-[#6B7280]">Use the Dialpad panel to make and receive calls, send texts, and read replies. Keep this page open to receive calls here. Sign in to the Dialpad account for your company.</p>
          <p role="status" className="text-sm">{separateWindow ? "Sign in in the separate Dialpad window." : authenticated ? `Signed in${signedInName ? ` as ${signedInName}` : " to Dialpad"}.` : "Sign in using the Dialpad panel."}</p>
          <div className="space-y-3 rounded-xl border border-[#E5E7EB] bg-white p-5">
            <label className="block space-y-1.5"><span className="text-sm font-medium">Search applicant or worker</span>
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, email, or phone" className="h-10 w-full rounded-lg border border-[#E5E7EB] px-3 text-sm" />
            </label>
            <p className="text-xs text-[#6B7280]">Select a person to link their phone number to saved calls, messages, and AI logs, including future activity.</p>
            {people.length ? <ul>{people.map((item) => <li key={item.id}><button type="button" disabled={linking} onClick={() => void choosePerson(item)} className="w-full rounded-lg p-2 text-left text-sm hover:bg-gray-50">{item.name} · {item.type} · {item.phone || "No phone"}<span className="block text-xs text-[#6B7280]">{item.email}</span></button></li>)}</ul> : search.trim().length >= 2 ? <p className="text-sm">No matching people.</p> : null}
            {person ? <div className="flex items-center gap-3 text-sm"><span>{person.name} · Linked activity</span><button type="button" className={buttonClass} onClick={() => { setPerson(null); setSelectedCall(null); }}>Show all activity</button></div> : null}
            {personError ? <p role="alert" className="text-sm text-red-700">{personError}</p> : null}
          </div>
          <form onSubmit={placeCall} className="space-y-3 rounded-xl border border-[#E5E7EB] bg-white p-5">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Phone number</span>
              <input type="tel" autoComplete="tel" placeholder="(415) 555-0134" required value={phoneNumber} onChange={(event) => setPhoneNumber(event.target.value)} className="h-10 w-full rounded-lg border border-[#E5E7EB] px-3 text-sm" />
            </label>
            {separateWindow ? <a className={buttonClass} href={toE164(phoneNumber) ? `dialpad://${toE164(phoneNumber)}?confirmPhone=1` : undefined}>Call in Dialpad app</a> : <button type="submit" disabled={!phoneNumber.trim()} className={buttonClass}>Call</button>}
            <p className="text-xs text-[#6B7280]">Answer, mute, select audio devices, and end calls in the Dialpad panel. Open Messages there to send and receive texts.</p>
          </form>
        </div>
        <div className="w-full max-w-[400px] space-y-3">
        <div className="flex flex-wrap gap-2">
          <a href="https://dialpad.com/login" target="_blank" rel="noopener noreferrer" className={buttonClass}>Sign in to Dialpad</a>
          <button type="button" className={buttonClass} onClick={() => {
            setAuthenticated(false);
            setSignedInName("");
            setDialerVersion((version) => version + 1);
          }}>Reload dialer</button>
        </div>
        <p className="text-xs text-[#6B7280]">If the panel is blank or blocked, sign in using the link above, then reload the dialer. Allow third-party cookies for Dialpad. In Brave, check Shields for this site, or open this page in Chrome.</p>
        <button type="button" className={buttonClass} onClick={() => { setSeparateWindow((value) => !value); setAuthenticated(false); }}>{separateWindow ? "Use embedded dialer" : "Use separate Dialpad window"}</button>
        {separateWindow ? <div className="rounded-xl border bg-white p-5 text-sm space-y-3"><p>Sign in, receive calls, and send messages in Dialpad directly. Saved activity remains available here.</p><a href="https://dialpad.com/app" target="_blank" rel="noopener noreferrer" className={buttonClass}>Open Dialpad</a><p>Use the installed Dialpad app for the call button above.</p></div> : <iframe key={dialerVersion} ref={iframeRef} title="Dialpad" src={process.env.NODE_ENV === "test" ? "about:blank" : DIALPAD_CTI_SRC}
          allow="microphone; speaker-selection; autoplay; camera; display-capture; hid"
          sandbox="allow-popups allow-popups-to-escape-sandbox allow-scripts allow-same-origin allow-forms allow-storage-access-by-user-activation"
          onLoad={() => postDialpadCti(iframeRef.current?.contentWindow, dialpadCtiCommand("enable_current_tab"))}
          className="h-[520px] w-full max-w-[400px] rounded-xl border border-[#E5E7EB] bg-white" />}
        </div>
      </div>
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Call logs</h2>
        <button type="button" onClick={() => void refresh(undefined, true)} disabled={loading} className={buttonClass}>{loading ? "Refreshing" : "Sync Dialpad"}</button>
      </div>
      <p className="text-xs text-[#6B7280]">Activity loads from the database. Sync Dialpad imports recent calls; messages and AI logs are saved as they arrive.</p>
      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
      {captureError ? <p role="alert" className="text-sm text-red-700">{captureError}</p> : null}
      {loading ? <p aria-busy="true">Loading call logs…</p> : visibleCalls.length === 0 ? <p className="text-sm text-[#6B7280]">No recent calls.</p> : (
        <ul className="divide-y rounded-xl border border-[#E5E7EB] bg-white">
          {visibleCalls.map((call) => <li key={call.id} className="flex flex-wrap justify-between gap-3 p-4 text-sm">
            <div><p>{call.contactName || (call.externalNumber ? formatPhoneDisplay(call.externalNumber) : "Unknown number")}</p><p className="text-xs text-[#6B7280]">{call.direction === "inbound" ? "Inbound" : "Outbound"} · {call.targetName || "Dialpad"}</p></div>
            <div><p>{when(call.startedAt)}</p><p className="text-xs text-[#6B7280]">{call.durationSeconds == null ? "No connected talk time" : `${call.durationSeconds}s`} · {call.state}</p></div>
          </li>)}
        </ul>
      )}
      <section className="space-y-3" aria-labelledby="ai-call-logs">
        <h2 id="ai-call-logs" className="text-sm font-semibold">Captured AI call logs</h2>
        <p className="text-xs text-[#6B7280]">Summaries, outcomes, action items, and transcripts arrive after Dialpad finishes processing. AI must be enabled during the call.</p>
        {capturedCalls.length === 0 ? <p className="text-sm text-[#6B7280]">No captured calls yet. Call-event subscriptions must be configured to capture AI logs.</p> : capturedCalls.map((id) => {
          const call = calls.find((item) => item.id === id);
          const payload = events.find((item) => item.kind === "call" && item.external_id === id)?.payload;
          return <button key={id} type="button" data-call-id={id} onClick={viewAi} className={`${buttonClass} mr-2 mb-2`}>View AI log: {call?.contactName || call?.externalNumber || text(payload?.external_number) || id}</button>;
        })}
        {selectedCall ? <div className="space-y-3 rounded-xl border border-[#E5E7EB] bg-white p-4" aria-live="polite">
          <p className="text-sm font-medium">Call {selectedCall}</p>
          {aiLoading ? <p>Loading AI call log…</p> : aiError ? <p role="alert">{aiError} <button type="button" onClick={() => void loadAi(selectedCall)} className={buttonClass}>Retry AI log</button></p> : <>
            {transcriptError ? <p role="alert" className="text-sm text-red-700">{transcriptError}</p> : null}
            {recapFields.map((field) => {
              const value = aiEvents.find((event) => event.payload[field] != null)?.payload[field];
              const content = Array.isArray(value) ? value.filter((item) => typeof item === "string").join("\n") : text(value);
              return content ? <div key={field}><h3 className="text-sm font-medium">{field.replace("recap_", "").replaceAll("_", " ")}</h3><p className="whitespace-pre-wrap text-sm">{content}</p></div> : null;
            })}
            {Array.isArray(transcript?.lines) ? <div><h3 className="text-sm font-medium">Transcript</h3><div className="max-h-80 overflow-auto">{transcript.lines.map((line: Record<string, unknown>, index: number) => <p key={index} className="text-sm"><strong>{text(line.name)}</strong>{text(line.name) ? ": " : ""}{text(line.content)}</p>)}</div></div> : <p className="text-sm text-[#6B7280]">Transcript not available yet. Refresh this AI log after Dialpad finishes processing.</p>}
            <button type="button" onClick={() => void loadAi(selectedCall, true)} className={buttonClass}>Refresh AI log</button>
          </>}
        </div> : null}
      </section>
      <section className="space-y-3" aria-labelledby="captured-texts">
        <h2 id="captured-texts" className="text-sm font-semibold">Captured texts</h2>
        <p className="text-xs text-[#6B7280]">Send and reply in the Dialpad panel. Refresh to load captured messages and delivery updates.</p>
        {latestMessages.length === 0 ? <p className="text-sm text-[#6B7280]">No captured texts yet. SMS-event subscriptions are required for this history.</p> : <ul className="divide-y rounded-xl border border-[#E5E7EB] bg-white">{latestMessages.map((event) => <li key={event.external_id} className="space-y-1 p-4 text-sm">
          <p>{text(event.payload.direction)} · {text(event.payload.from_number)} → {Array.isArray(event.payload.to_number) ? event.payload.to_number.filter((number) => typeof number === "string").join(", ") : ""}</p>
          <p className="whitespace-pre-wrap">{text(messages.find((item) => item.external_id === event.external_id && (text(item.payload.text_content) || text(item.payload.text)))?.payload.text_content) || text(messages.find((item) => item.external_id === event.external_id && text(item.payload.text))?.payload.text) || "Message content not included by Dialpad. Check content-export permissions."}</p>
          <p className="text-xs text-[#6B7280]">{text(event.payload.message_status)} · {event.received_at ? when(event.received_at) : ""}</p>
        </li>)}</ul>}
      </section>
    </div>
  );
}

export default withScreenCache("settings", CallSettingsPanel, null);
