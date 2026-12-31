"use client";

import Image from "next/image";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Bell, ChevronDown, CircleHelp, MessageSquare, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useWorkerNotifications, WorkerNotificationList } from "./WorkerNotifications";
import { HeaderIconCountBadge } from "@/app/components/HeaderIconCountBadge";
import { applicationPath, withTenant } from "@/lib/tenant/with-tenant";
import { signOutPortalAuth } from "@/lib/supabase-applicant-browser";
import { useApplicantPortal } from "./ApplicantPortalProvider";
import { WorkerPortalUserAvatar } from "./WorkerPortalUserAvatar";
import { searchWorkerPortal, type WorkerPortalSearchItem } from "./worker-portal-search";
import { isCandidatePortalPath } from "./worker-sidebar-config";

const SIDEBAR_TOGGLE_ICON = "/icons/sidebar-on-off-icon.svg";

type Props = {
  applicantName: string;
  mobileNavOpen?: boolean;
  onMenuClick?: () => void;
  onSidebarToggle?: () => void;
  sidebarCollapsed?: boolean;
  onOpenMessages?: () => void;
};

export function ApplicantPortalHeader({
  applicantName,
  mobileNavOpen = false,
  onMenuClick,
  onSidebarToggle,
  sidebarCollapsed = false,
  onOpenMessages,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const candidatePortal = isCandidatePortalPath(pathname);
  const roleLabel = candidatePortal ? "Candidate" : "Worker";
  const tenantQuery = searchParams?.get("tenant");
  const { profilePhotoUrl } = useApplicantPortal();
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const { unreadMessages, unreadNotifications } = useWorkerNotifications();
  const [loggingOut, setLoggingOut] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const profileAreaRef = useRef<HTMLDivElement>(null);
  const actionsAreaRef = useRef<HTMLDivElement>(null);
  const searchAreaRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const notificationsButtonRef = useRef<HTMLButtonElement>(null);

  const searchResults = useMemo(
    () => searchWorkerPortal(searchQuery, 10, candidatePortal),
    [searchQuery, candidatePortal],
  );
  const flatResults = useMemo(() => {
    const items = [...searchResults.pages];
    if (searchQuery.trim() && searchResults.jobsShortcut) {
      items.push(searchResults.jobsShortcut);
    }
    return items;
  }, [searchQuery, searchResults]);

  useEffect(() => {
    setActiveIndex(0);
  }, [searchQuery, searchOpen]);

  useEffect(() => {
    if (!profileOpen && !notificationsOpen && !searchOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (profileAreaRef.current && !profileAreaRef.current.contains(target)) {
        setProfileOpen(false);
      }
      if (actionsAreaRef.current && !actionsAreaRef.current.contains(target)) {
        if (notificationsOpen) {
          setNotificationsOpen(false);
          notificationsButtonRef.current?.focus();
        }
      }
      if (searchAreaRef.current && !searchAreaRef.current.contains(target)) {
        setSearchOpen(false);
      }
    };

    const handleEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (notificationsOpen) {
        setNotificationsOpen(false);
        notificationsButtonRef.current?.focus();
      }
      if (profileOpen) setProfileOpen(false);
      if (searchOpen) setSearchOpen(false);
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [profileOpen, notificationsOpen, searchOpen]);

  function navigateToSearchItem(item: WorkerPortalSearchItem) {
    const href = applicationPath(item.href, tenantQuery);
    setSearchOpen(false);
    setSearchQuery("");
    router.push(href);
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSearchOpen(true);
      setActiveIndex((current) => Math.min(current + 1, Math.max(flatResults.length - 1, 0)));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => Math.max(current - 1, 0));
      return;
    }
    if (event.key === "Escape") {
      setSearchOpen(false);
      searchInputRef.current?.blur();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const target =
        flatResults[activeIndex] ??
        (searchQuery.trim() ? searchResults.jobsShortcut : (flatResults[0] ?? null));
      if (target) navigateToSearchItem(target);
    }
  }

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/onboarding/continuation-session", {
        method: "DELETE",
        cache: "no-store",
      }).catch(() => undefined);
      const { clearApplicantDeviceIdentity } = await import("@/lib/onboarding/restart-public-apply-session");
      await clearApplicantDeviceIdentity().catch(() => undefined);
      await signOutPortalAuth();
      const tenant = tenantQuery ?? null;
      const signInPath = candidatePortal ? "/candidate-signin" : "/worker-signin";
      router.replace(withTenant(signInPath, tenant));
    } catch (error) {
      console.error("[ApplicantPortalHeader] logout failed", error);
      setLoggingOut(false);
    }
  }

  return (
    <header
      className={`worker-portal-topbar sticky top-0 shrink-0 bg-white shadow-[0_1px_0_rgba(15,23,42,0.06)] ${
        searchOpen ? "z-[60]" : "z-40"
      }`}
    >
      <div className="flex h-full items-center gap-1.5 px-2 min-[1000px]:gap-3 min-[1000px]:px-8 max-[999px]:px-2 max-[499px]:pl-2 max-[499px]:pr-1.5 max-[319px]:gap-1 max-[319px]:px-1.5">
        <div className="flex shrink-0 items-center gap-2">
          {onMenuClick ? (
            <button
              type="button"
              onClick={onMenuClick}
              className="inline-flex h-8 w-8 items-center justify-center bg-transparent text-[#64748B] transition hover:text-[#0F3B76] min-[1000px]:hidden"
              aria-label="Open navigation menu"
              aria-expanded={mobileNavOpen}
              title="Open menu"
            >
              <Image
                src={SIDEBAR_TOGGLE_ICON}
                alt=""
                width={20}
                height={20}
                className="h-5 w-5 shrink-0"
                aria-hidden
              />
            </button>
          ) : null}
          {onSidebarToggle ? (
            <button
              type="button"
              onClick={onSidebarToggle}
              className="hidden h-8 w-8 items-center justify-center bg-transparent text-[#64748B] transition hover:text-[#0F3B76] min-[1000px]:inline-flex"
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={sidebarCollapsed ? "Expand menu" : "Collapse menu"}
            >
              <Image
                src={SIDEBAR_TOGGLE_ICON}
                alt=""
                width={20}
                height={20}
                className="h-5 w-5 shrink-0"
                aria-hidden
              />
            </button>
          ) : null}
        </div>

        <div className="min-w-0 flex-1 justify-center px-1 max-[319px]:px-0.5">
          {candidatePortal ? null : (
            <div ref={searchAreaRef} className="relative mx-auto w-full max-w-[520px]">
              <label className="relative block w-full">
                <span className="sr-only">Search anything</span>
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8] min-[1000px]:left-3 min-[1000px]:h-4 min-[1000px]:w-4" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onChange={(event) => {
                    setSearchQuery(event.target.value);
                    setSearchOpen(true);
                  }}
                  onFocus={() => setSearchOpen(true)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Search anything"
                  autoComplete="off"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-activedescendant={
                    searchOpen && flatResults[activeIndex] ? "worker-search-" + activeIndex : undefined
                  }
                  aria-expanded={searchOpen}
                  aria-controls="worker-portal-search-results"
                  className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-white pl-8 pr-2.5 text-[13px] text-[#012352] outline-none placeholder:text-[#94A3B8] focus:border-[color:var(--brand-primary)] min-[1000px]:h-10 min-[1000px]:pl-10 min-[1000px]:pr-4 min-[1000px]:text-[14px]"
                />
              </label>

              {searchOpen ? (
                <div
                  id="worker-portal-search-results"
                  role="listbox"
                  className="worker-portal-search-results fixed inset-x-2 top-[68px] sm:absolute sm:inset-x-0 sm:top-[calc(100%+6px)] z-[130] max-h-[min(360px,70vh)] overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-xl"
                >
                  <div className="max-h-[min(360px,70vh)] overflow-y-auto py-1">
                    {flatResults.length === 0 ? (
                      <p className="px-3 py-3 text-sm text-[#64748B] min-[1000px]:px-4">No matches found.</p>
                    ) : (
                      flatResults.map((item, index) => {
                        const active = index === activeIndex;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            role="option"
                            id={"worker-search-" + index}
                            aria-selected={active}
                            onMouseEnter={() => setActiveIndex(index)}
                            onClick={() => navigateToSearchItem(item)}
                            className={`flex w-full min-w-0 flex-col gap-0.5 px-3 py-2.5 text-left transition min-[1000px]:px-4 ${
                              active ? "bg-[#F8FAFC]" : "bg-white hover:bg-[#F8FAFC]"
                            }`}
                          >
                            <span className="truncate text-sm font-semibold text-[#0F172A]">
                              {item.label}
                            </span>
                            <span className="truncate text-xs text-[#64748B]">{item.description}</span>
                          </button>
                        );
                      })
                    )}
                  </div>
                  <div className="border-t border-[#F1F5F9] px-3 py-2 text-[11px] text-[#94A3B8] min-[1000px]:px-4">
                    Enter to open · Esc to close
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>

        <div className="ml-0 flex shrink-0 items-center gap-1 sm:gap-3">
          <div
            ref={actionsAreaRef}
            className={`relative items-center gap-0 ${candidatePortal ? "hidden" : "flex"}`}
          >
            <button
              type="button"
              onClick={() => {
                setNotificationsOpen(false);
                onOpenMessages?.();
              }}
              className="relative inline-flex h-11 w-11 items-center justify-center rounded-md transition hover:bg-[#F8FAFC]"
              title="Messages"
              aria-current={pathname?.endsWith("/group-chat") ? "page" : undefined}
              aria-label={unreadMessages > 0 ? `Messages, ${unreadMessages} unread` : "Open messages"}
            >
              <MessageSquare
                size={21}
                strokeWidth={1.8}
                className="text-[#4B5877]"
                aria-hidden
              />
              <HeaderIconCountBadge count={unreadMessages} />
            </button>
            <button
              ref={notificationsButtonRef}
              type="button"
              onClick={() => {
                setProfileOpen(false);
                setNotificationsOpen((prev) => !prev);
              }}
              className="relative inline-flex h-11 w-11 items-center justify-center rounded-md transition hover:bg-[#F8FAFC]"
              aria-label={
                unreadNotifications > 0 ? `Notifications, ${unreadNotifications} unread` : "Notifications"
              }
              aria-expanded={notificationsOpen}
              title={
                unreadNotifications > 0 ? `Notifications, ${unreadNotifications} unread` : "Notifications"
              }
            >
              <Bell size={21} strokeWidth={1.8} className="text-[#4B5877]" aria-hidden />
              <HeaderIconCountBadge count={unreadNotifications} />
            </button>

            <button
              type="button"
              title="Help"
              aria-label="Help"
              className="hidden size-11 items-center justify-center rounded-lg text-[#4B5877] hover:bg-slate-50 sm:inline-flex"
              onClick={() => {
                setNotificationsOpen(false);
                router.push(applicationPath("/application/applicant-dashboard/help", tenantQuery));
              }}
            >
              <CircleHelp size={20} strokeWidth={1.8} aria-hidden />
            </button>
            {notificationsOpen ? (
              <div
                role="dialog"
                aria-label="Notifications"
                className="fixed inset-x-2 top-[68px] z-[120] max-h-[calc(100dvh-80px)] overflow-y-auto rounded-xl shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-[380px]"
              >
                <WorkerNotificationList close={() => setNotificationsOpen(false)} />
              </div>
            ) : null}
          </div>

          <div ref={profileAreaRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setNotificationsOpen(false);
                setProfileOpen((prev) => !prev);
              }}
              className={`flex max-w-full items-center gap-1 rounded-xl border ${candidatePortal ? "border-transparent" : "border-[#E5E7EB]"} bg-white px-1.5 py-1 transition hover:bg-[#F8FAFC] max-[319px]:gap-0.5 max-[319px]:px-1 sm:gap-2 sm:px-2.5 sm:py-1.5`}
              aria-label="Open profile menu"
              aria-expanded={profileOpen}
            >
              <span className="relative inline-flex shrink-0">
                <WorkerPortalUserAvatar name={applicantName} photoUrl={profilePhotoUrl} size={30} />
                {candidatePortal ? (
                  <span className="absolute right-[3px] bottom-0">
                    <Image src="/icons/candidate-portal/online.svg" alt="" width={6} height={6} />
                  </span>
                ) : null}
              </span>
              <div className="hidden min-w-0 leading-tight text-left sm:block">
                <p className="max-w-[88px] truncate text-sm font-semibold text-[#0F172A] md:max-w-[140px]">
                  {applicantName}
                </p>
                <p className="max-w-[88px] truncate text-[11px] text-[#64748B] md:max-w-[140px]">
                  {roleLabel}
                </p>
              </div>
              {candidatePortal ? (
                <Image src="/icons/candidate-portal/profile-chevron.svg" alt="" width={12} height={12} />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-[#94A3B8]" aria-hidden />
              )}
            </button>

            {profileOpen ? (
              <div className="absolute right-0 top-full z-50 mt-1 max-h-[calc(100dvh-80px)] w-52 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-lg border border-[#E2E8F0] bg-white p-2 shadow-lg">
                <p className="break-words px-2 py-1 text-[12px] font-semibold text-[#012352]">{applicantName}</p>
                <p className="px-2 pb-2 text-[11px] text-[#64748B]">{roleLabel}</p>
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    router.push(
                      applicationPath(
                        candidatePortal
                          ? "/application/candidate/profile"
                          : "/application/applicant-dashboard/settings/profile",
                        tenantQuery,
                      ),
                    );
                  }}
                  className="block w-full rounded-md px-2 py-1.5 text-left text-xs text-[#0F172A] hover:bg-[#f2f8f7]"
                >
                  {candidatePortal ? "Profile & Account" : "Profile"}
                </button>
                {candidatePortal ? null : (
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      router.push(
                        applicationPath("/application/applicant-dashboard/settings/account", tenantQuery),
                      );
                    }}
                    className="block w-full rounded-md px-2 py-1.5 text-left text-xs text-[#0F172A] hover:bg-[#f2f8f7]"
                  >
                    Account
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    router.push(applicationPath("/application/applicant-dashboard/help", tenantQuery));
                  }}
                  className="block w-full rounded-md px-2 py-1.5 text-left text-xs text-[#0F172A] hover:bg-[#f2f8f7]"
                >
                  {candidatePortal ? "Help & Support" : "Help"}
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  disabled={loggingOut}
                  className="mt-1 block w-full rounded-md px-2 py-1.5 text-left text-xs text-[#0F172A] hover:bg-[#f2f8f7] disabled:opacity-60"
                >
                  {loggingOut ? "Logging out..." : "Logout"}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
