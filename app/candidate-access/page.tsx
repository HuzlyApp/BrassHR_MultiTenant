"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  evaluatePasswordPolicy,
  isPasswordPolicySatisfied,
  passwordPolicyValidationError,
} from "@/lib/auth/password-policy";
import { Check } from "lucide-react";

export default function CandidateAccessPage() {
  const [link, setLink] = useState<{ tokenHash: string; type: string; tenant: string; setup: boolean; email?: string } | null>(null);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const search = new URLSearchParams(window.location.search);
    setLink({
      tokenHash: fragment.get("token_hash") || "",
      type: fragment.get("type") || "email",
      setup: fragment.get("setup") === "1",
      tenant: search.get("tenant") || "",
      email: fragment.get("email") || search.get("email") || "",
    });
  }, []);

  const signup = link?.type === "invite" || link?.setup;
  const policy = useMemo(() => evaluatePasswordPolicy(password, confirmation), [password, confirmation]);
  const isSatisfied = isPasswordPolicySatisfied(policy);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!link?.tokenHash || !link.tenant) {
      setError("This access link is incomplete. Open the newest email link.");
      return;
    }
    if (signup) {
      const valError = passwordPolicyValidationError(password, confirmation);
      if (valError) {
        setError(valError);
        return;
      }
    }
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/applicant-portal/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...link, ...(password ? { password } : {}) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not open your portal.");
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      window.location.assign(result.redirectTo);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open your portal.");
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <form onSubmit={submit} className="w-full max-w-md space-y-5 rounded-2xl border bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-semibold">
          {signup ? "Set up your applicant portal" : "Open your applicant portal"}
        </h1>
        <p className="text-sm text-slate-600">
          {link?.email
            ? `Setting up account for ${link.email}. View your applications and track progress.`
            : "View your applications and track their progress."}
        </p>

        {signup && (
          <div className="space-y-4">
            <label className="block text-sm font-medium text-slate-700">
              Password
              <input
                className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600"
                type="password"
                autoComplete="new-password"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError("");
                }}
              />
            </label>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 space-y-1.5">
              <p className="font-semibold text-slate-700">Password requirements:</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <span className={`flex items-center gap-1.5 ${policy.minLength ? "text-emerald-700 font-medium" : "text-slate-500"}`}>
                  {policy.minLength ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <span className="h-1.5 w-1.5 rounded-full bg-slate-400 mx-1" />}
                  At least 8 characters
                </span>
                <span className={`flex items-center gap-1.5 ${policy.hasUpper ? "text-emerald-700 font-medium" : "text-slate-500"}`}>
                  {policy.hasUpper ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <span className="h-1.5 w-1.5 rounded-full bg-slate-400 mx-1" />}
                  1 uppercase letter (A-Z)
                </span>
                <span className={`flex items-center gap-1.5 ${policy.hasLower ? "text-emerald-700 font-medium" : "text-slate-500"}`}>
                  {policy.hasLower ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <span className="h-1.5 w-1.5 rounded-full bg-slate-400 mx-1" />}
                  1 lowercase letter (a-z)
                </span>
                <span className={`flex items-center gap-1.5 ${policy.hasNumber ? "text-emerald-700 font-medium" : "text-slate-500"}`}>
                  {policy.hasNumber ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <span className="h-1.5 w-1.5 rounded-full bg-slate-400 mx-1" />}
                  1 number (0-9)
                </span>
                <span className={`flex items-center gap-1.5 ${policy.hasSpecial ? "text-emerald-700 font-medium" : "text-slate-500"}`}>
                  {policy.hasSpecial ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <span className="h-1.5 w-1.5 rounded-full bg-slate-400 mx-1" />}
                  1 special character (!@#$)
                </span>
              </div>
            </div>

            <label className="block text-sm font-medium text-slate-700">
              Confirm password
              <input
                className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600"
                type="password"
                autoComplete="new-password"
                required
                value={confirmation}
                onChange={(e) => {
                  setConfirmation(e.target.value);
                  setError("");
                }}
              />
            </label>
            {confirmation && !policy.passwordsMatch && (
              <p className="text-xs text-rose-600">Passwords do not match.</p>
            )}
            {confirmation && policy.passwordsMatch && (
              <p className="flex items-center gap-1 text-xs text-emerald-600 font-medium">
                <Check className="h-3.5 w-3.5" /> Passwords match
              </p>
            )}
          </div>
        )}

        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

        <button
          disabled={!link || loading || (signup && !isSatisfied)}
          className="w-full rounded-lg bg-teal-600 p-3 font-semibold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "Opening portal…" : signup ? "Create password and continue" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
