"use client";
import { useCallback, useEffect, useState } from "react";
import { staffFetchInit } from "@/lib/staff-auth-headers";
type Message = {
  id: string;
  channel: string;
  body: string;
  direction: string;
  created_at: string;
};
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
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not load messages",
      );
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
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not send message",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-3 rounded-xl border bg-white p-5">
      <div className="flex justify-between">
        <h2 className="font-semibold">Client messages</h2>
        <button
          type="button"
          className="text-sm underline"
          onClick={() => void load()}
        >
          Refresh messages
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <ul
        aria-label="Client conversation"
        className="max-h-72 space-y-2 overflow-auto"
      >
        {messages.map((m) => (
          <li key={m.channel + m.id} className="rounded border p-3 text-sm">
            <p className="text-xs text-slate-500">
              {m.direction === "inbound" ? "Client" : "Team"} · {m.channel} ·{" "}
              {new Date(m.created_at).toLocaleString()}
            </p>
            <p className="whitespace-pre-wrap">{m.body}</p>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        className="space-y-2"
      >
        <label className="block text-sm">
          Message channel
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
            className="ml-2 rounded border p-2"
          >
            <option value="chat">Chat</option>
            <option value="email">Email</option>
          </select>
        </label>
        <label className="block text-sm">
          Message
          <textarea
            required
            maxLength={5000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="mt-1 block w-full rounded border p-2"
          />
        </label>
        <button
          type="submit"
          disabled={busy || !body.trim()}
          className="rounded border px-3 py-2"
        >
          {busy ? "Sending…" : "Send message"}
        </button>
      </form>
    </section>
  );
}
