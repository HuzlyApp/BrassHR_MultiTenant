"use client";

import { useCallback, useEffect, useState } from "react";
import { MessageSquare, RefreshCw, Send } from "lucide-react";
import { staffFetchInit } from "@/lib/staff-auth-headers";

type Message = {
  id: string;
  channel: string;
  body: string;
  direction: string;
  created_at: string;
};

const PRIMARY_BUTTON =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-semibold text-white shadow-sm transition hover:brightness-95 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60";
const SECONDARY_BUTTON =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm font-medium text-[#334155] transition hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-60";
const INPUT_CLASS =
  "mt-1.5 block w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] outline-none transition focus:border-[color:var(--brand-primary)]";

export default function ClientMessages({ clientId }: { clientId: string }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [body, setBody] = useState("");
  const [channel, setChannel] = useState("chat");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch(
        `/api/admin/clients/${encodeURIComponent(clientId)}/messages`,
        { ...(await staffFetchInit()), cache: "no-store" },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setMessages(data.messages ?? []);
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load messages");
    }
  }, [clientId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function send() {
    if (busy || !body.trim()) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/admin/clients/${encodeURIComponent(clientId)}/messages`,
        {
          ...(await staffFetchInit({ "Content-Type": "application/json" })),
          method: "POST",
          body: JSON.stringify({ channel, body }),
        },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setBody("");
      await load();
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Could not send message");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FEF3C7] text-[#B45309]">
            <MessageSquare className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">Client messages</h2>
            <p className="mt-1 text-sm text-[#64748B]">Chat and email history for this client.</p>
          </div>
        </div>
        <button type="button" className={SECONDARY_BUTTON} onClick={() => void load()}>
          <RefreshCw className="h-4 w-4" />
          Refresh messages
        </button>
      </div>

      {error ? (
        <p role="alert" className="mt-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-sm text-[#B91C1C]">
          {error}
        </p>
      ) : null}

      <ul
        aria-label="Client conversation"
        className="mt-5 max-h-72 space-y-2 overflow-auto rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3"
      >
        {messages.length ? (
          messages.map((message) => (
            <li
              key={message.channel + message.id}
              className={`rounded-lg border px-3 py-2.5 text-sm ${
                message.direction === "inbound"
                  ? "border-[#E2E8F0] bg-white"
                  : "border-[color:color-mix(in_srgb,var(--brand-primary,#BC8B41)_25%,white)] bg-[color:color-mix(in_srgb,var(--brand-primary,#BC8B41)_8%,white)]"
              }`}
            >
              <p className="text-xs font-medium text-[#64748B]">
                {message.direction === "inbound" ? "Client" : "Team"} · {message.channel} ·{" "}
                {new Date(message.created_at).toLocaleString()}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-[#0F172A]">{message.body}</p>
            </li>
          ))
        ) : (
          <li className="px-2 py-6 text-center text-sm text-[#94A3B8]">No messages yet.</li>
        )}
      </ul>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
        className="mt-5 space-y-3"
      >
        <label className="block text-sm font-medium text-[#334155]">
          Message channel
          <select
            value={channel}
            onChange={(event) => setChannel(event.target.value)}
            className={`${INPUT_CLASS} h-10 max-w-xs`}
          >
            <option value="chat">Chat</option>
            <option value="email">Email</option>
          </select>
        </label>
        <label className="block text-sm font-medium text-[#334155]">
          Message
          <textarea
            required
            maxLength={5000}
            rows={4}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            className={INPUT_CLASS}
            placeholder="Write a message to this client…"
          />
        </label>
        <button
          type="submit"
          disabled={busy || !body.trim()}
          className={PRIMARY_BUTTON}
          style={{ backgroundColor: "var(--brand-primary, #BC8B41)" }}
        >
          <Send className="h-4 w-4" />
          {busy ? "Sending…" : "Send message"}
        </button>
      </form>
    </section>
  );
}
