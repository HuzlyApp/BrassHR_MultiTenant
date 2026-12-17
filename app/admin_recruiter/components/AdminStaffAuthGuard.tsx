"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import AuthenticatorChallengeCard from "@/app/components/auth/AuthenticatorChallengeCard";
import {
  AUTHENTICATOR_ISSUER_FALLBACK,
  enrollAuthenticator,
  listAuthenticatorFactors,
  readAuthenticatorChallengeState,
  verifyAuthenticatorCode,
} from "@/lib/auth/authenticator-mfa";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { getBrowserSession, isAuthLockContentionError } from "@/lib/auth/browser-session";
import { recruiterLogoutLoginHref } from "@/lib/auth/recruiter-sign-in";

type StaffGate = "checking" | "ready" | "challenge" | "enroll_external_mfa" | "unavailable";

/**
 * Sends anonymous sessions back to sign-in, and holds the admin app until a
 * verified authenticator code has been accepted for this session.
 */
export function AdminStaffAuthGuard({ children, initialAccess, initialAccessUserId }: {
  children: ReactNode;
  initialAccess?: { externalMfaRequired?: boolean } | null;
  initialAccessUserId?: string;
}) {
  const router = useRouter();
  const [gate, setGate] = useState<StaffGate>("checking");
  const [checkAttempt, setCheckAttempt] = useState(0);
  const [enrollData, setEnrollData] = useState<{ factorId: string; qrSrc: string; secret: string } | null>(null);
  const [enrollCode, setEnrollCode] = useState("");
  const [enrollError, setEnrollError] = useState<string | null>(null);
  const [enrollBusy, setEnrollBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let request = 0;
    let seededSessionToken: string | null = null;

    const verify = async () => {
      const requestId = ++request;
      let session: Session | null;
      try {
        session = await getBrowserSession();
      } catch (error) {
        if (cancelled || requestId !== request) return;
        if (!isAuthLockContentionError(error)) {
          console.warn("[admin-staff-auth-guard] could not read session", error);
        }
        setTimeout(() => void verify(), 2000);
        return;
      }
      if (cancelled || requestId !== request) return;
      const user = session?.user;

      if (!user?.id || user.is_anonymous === true) {
        router.replace(recruiterLogoutLoginHref());
        return;
      }

      try {
        const challengeState = await readAuthenticatorChallengeState(supabaseBrowser);
        if (cancelled || requestId !== request) return;
        if (challengeState === "challenge") {
          setGate("challenge");
          return;
        }
        if (challengeState === "unavailable") {
          setGate("unavailable");
          return;
        }
        // Mandatory MFA check for external / third-party users who have not yet enrolled TOTP.
        try {
          // The server seed is valid only for the identity and session that hydrated this layout.
          if (!seededSessionToken) {
            seededSessionToken = session!.access_token;
          }
          let access: { externalMfaRequired?: boolean } | null = null;
          if (initialAccess && user.id === initialAccessUserId && session!.access_token === seededSessionToken) {
            access = initialAccess;
          } else {
            const accessRes = await fetch("/api/admin/access", { cache: "no-store" });
            if (accessRes.ok) access = await accessRes.json();
          }
          if (access) {
            if (access?.externalMfaRequired === true) {
              const factors = await listAuthenticatorFactors(supabaseBrowser);
              const hasVerified = factors.some((f) => f.status === "verified");
              if (!hasVerified) {
                const enrolled = await enrollAuthenticator(supabaseBrowser, AUTHENTICATOR_ISSUER_FALLBACK);
                if (cancelled || requestId !== request) return;
                setEnrollData(enrolled);
                setGate("enroll_external_mfa");
                return;
              }
            }
          }
        } catch (mfaCheckError) {
          if (cancelled || requestId !== request) return;
          if (mfaCheckError instanceof Error && /authenticator/i.test(mfaCheckError.message)) {
            setEnrollError(mfaCheckError.message);
            setGate("enroll_external_mfa");
            return;
          }
        }
        setGate("ready");
      } catch (error) {
        if (cancelled || requestId !== request) return;
        if (isAuthLockContentionError(error)) {
          setTimeout(() => void verify(), 2000);
          return;
        }
        setGate("unavailable");
      }
    };

    void verify();

    const {
      data: { subscription },
    } = supabaseBrowser.auth.onAuthStateChange(() => {
      // Defer: auth-js runs this callback while holding its session lock.
      setTimeout(() => void verify(), 0);
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [router, checkAttempt, initialAccess, initialAccessUserId]);

  if (gate === "checking") {
    return <div className="min-h-screen bg-[#F4F4F4]" aria-busy="true" />;
  }

  if (gate === "unavailable") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F4F4] px-4">
        <div className="w-full max-w-md rounded-xl border border-[#E5E7EB] bg-white p-6 text-center">
          <p className="text-sm text-[#374151]">Could not confirm your authenticator. Try again.</p>
          <button
            type="button"
            onClick={() => {
              setGate("checking");
              setCheckAttempt((attempt) => attempt + 1);
            }}
            className="mt-4 h-9 rounded-lg bg-[#012352] px-3 text-sm font-medium text-white"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (gate === "challenge") {
    return (
      <AuthenticatorChallengeCard
        layout="page"
        onVerified={() => setGate("ready")}
        onCancel={async () => {
          await supabaseBrowser.auth.signOut();
          router.replace(recruiterLogoutLoginHref());
        }}
      />
    );
  }

  if (gate === "enroll_external_mfa") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F4F4] px-4 py-8">
        <div className="w-full max-w-md rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-[#111827]">Multi-Factor Authentication Required</h2>
          <p className="mt-1 text-sm text-[#4B5563]">
            External partner accounts must set up an authenticator app before accessing organization data.
          </p>
          {enrollData ? (
            <div className="mt-4 space-y-4">
              <div className="flex justify-center rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={enrollData.qrSrc} alt="Authenticator QR Code" className="h-40 w-40" />
              </div>
              <div className="rounded-lg bg-[#F9FAFB] px-3 py-2 text-xs text-[#374151]">
                Setup key: <code className="font-mono font-semibold select-all">{enrollData.secret}</code>
              </div>
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!enrollData || enrollBusy) return;
                  setEnrollError(null);
                  setEnrollBusy(true);
                  try {
                    await verifyAuthenticatorCode(supabaseBrowser, enrollData.factorId, enrollCode);
                    setGate("ready");
                  } catch (err) {
                    setEnrollError(err instanceof Error ? err.message : "Verification failed.");
                  } finally {
                    setEnrollBusy(false);
                  }
                }}
              >
                <label className="block text-xs font-medium text-[#374151]">
                  6-digit code
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={enrollCode}
                    onChange={(e) => setEnrollCode(e.target.value)}
                    placeholder="123456"
                    className="mt-1 w-full rounded-lg border border-[#D1D5DB] px-3 py-2 text-sm tracking-widest"
                  />
                </label>
                {enrollError && <p className="text-xs text-red-600">{enrollError}</p>}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      await supabaseBrowser.auth.signOut();
                      router.replace(recruiterLogoutLoginHref());
                    }}
                    className="h-9 rounded-lg border border-[#D1D5DB] px-3 text-sm font-medium text-[#374151]"
                  >
                    Sign out
                  </button>
                  <button
                    type="submit"
                    disabled={enrollBusy}
                    className="h-9 rounded-lg bg-[#012352] px-4 text-sm font-medium text-white disabled:opacity-60"
                  >
                    {enrollBusy ? "Verifying..." : "Verify & Continue"}
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {enrollError && <p className="text-sm text-red-600">{enrollError}</p>}
              <button
                type="button"
                onClick={() => {
                  setGate("checking");
                  setCheckAttempt((a) => a + 1);
                }}
                className="h-9 rounded-lg bg-[#012352] px-4 text-sm font-medium text-white"
              >
                Retry Setup
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return children;
}
