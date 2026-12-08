"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { useRouter } from "next/navigation";

export default function FacilityManagerShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  return <div className="min-h-screen bg-slate-50 text-slate-900">
    <header className="flex items-center justify-between border-b bg-white px-6 py-4">
      <nav aria-label="Facility Manager navigation"><Link href="/admin_recruiter/my-facilities" className="font-semibold">My Facilities</Link></nav>
      <button type="button" className="text-sm underline" onClick={async () => { await supabaseBrowser.auth.signOut(); router.replace("/admin"); router.refresh(); }}>Sign out</button>
    </header>{children}
  </div>;
}
