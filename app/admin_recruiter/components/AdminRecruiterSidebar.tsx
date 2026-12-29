"use client";

/* eslint-disable react-hooks/static-components */

import NextLink, { useLinkStatus } from "next/link";
import type { ComponentProps } from "react";
import { usePathname, useRouter } from "next/navigation";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { PanelLeftClose, X } from "lucide-react";

/** Avoid fetching every protected destination while the current page is loading. */
function Link(props: ComponentProps<typeof NextLink>) {
  const router = useRouter();
  const pathname = usePathname();
  const prefetchDestination = () => {
    if (props.prefetch !== false && typeof props.href === "string" && props.href.split("?")[0] !== pathname) router.prefetch(props.href);
  };
  return <NextLink {...props} prefetch={false}
    onMouseEnter={(event) => { props.onMouseEnter?.(event); prefetchDestination(); }}
    onFocus={(event) => { props.onFocus?.(event); prefetchDestination(); }} />;
}

import { SidebarSubmenuToggleIcon } from "@/app/components/sidebar/SidebarSubmenuToggleIcon";
import { useTenantBranding } from "@/app/components/tenant/TenantBrandingContext";
import { adminChromeLogoUrl, BRAAS_PLATFORM_FAVICON } from "@/lib/tenant/tenant-branding";
import { useAdminHeaderData } from "@/lib/admin/hooks/use-admin-header-data";
import { useAccountData } from "@/app/admin_recruiter/hooks/useAccountData";
import {
  ADMIN_RECRUITER_HOME_ROUTE,
  clientSidebarSectionsForEdition,
  GOD_ADMIN_SIDEBAR_SECTIONS,
  SIDEBAR_ICON_TYPES,
  type SidebarLink,
  type SidebarSection,
} from "@/app/admin_recruiter/components/sidebar-config";
import {
  SIDEBAR_ICON_SIZE_CLASS,
  sidebarIconSizeClass,
} from "@/app/admin_recruiter/components/sidebar-icons";
import {
  SETTINGS_NAV_GROUPS,
  isSettingsMiniSidebarPath,
  isSettingsNavItemActive,
  resolveSettingsLandingHref,
  visibleSettingsNavGroups,
} from "@/app/admin_recruiter/settings/settings-nav";
import {
  isLaunchPadFullyComplete,
  LAUNCH_PAD_PROGRESS_EVENT,
  syncLaunchPadProgress,
} from "@/app/admin_recruiter/launch-pad/progress";
import { CLIENT_PORTAL_SIDEBAR_SECTIONS, CLIENT_TIME_SIDEBAR_SECTION } from "@/lib/facilities/client-portal-nav";
import { visibleSidebarSections } from "@/lib/auth/sidebar-access";
import SidebarNavIcon from "@/app/admin_recruiter/components/SidebarNavIcon";
import { StaffProfileAvatar } from "@/app/admin_recruiter/components/StaffProfileAvatar";
import {
  getAccountDisplayName,
  getOrganizationDisplayName,
} from "@/lib/account/display-name";
import { useEffectiveBranding } from "@/lib/admin/hooks/use-effective-branding";
import { clearStaffAccessCache, useStaffModuleAccess } from "@/lib/admin/hooks/use-staff-module-access";
import { sidebarLinkIsActive } from "@/lib/admin/sidebar-nav-state";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { recruiterLogoutLoginHref } from "@/lib/auth/recruiter-sign-in";
import { SIDEBAR_NAV_ACTIVE_TEXT_CLASS } from "@/lib/sidebar/sidebar-nav-styles";

/** Figma `text/text-brass-navy` — inactive admin sidebar labels. */
const ADMIN_SIDEBAR_INACTIVE_TEXT_CLASS = "text-[#012352]";
/** Figma `border/border-lite` — sidebar footer divider. */
const ADMIN_SIDEBAR_DIVIDER_CLASS = "border-[#ECF1F9]";

function adminNavTextClass(active: boolean): string {
  return active
    ? SIDEBAR_NAV_ACTIVE_TEXT_CLASS
    : `${ADMIN_SIDEBAR_INACTIVE_TEXT_CLASS} hover:text-[color:var(--brand-primary)]`;
}

/** Disabled (route not built yet) rows keep the Figma navy label, just without hover. */
function adminSubmenuTextClass(active: boolean, disabled = false): string {
  const color = active ? SIDEBAR_NAV_ACTIVE_TEXT_CLASS : ADMIN_SIDEBAR_INACTIVE_TEXT_CLASS;
  const hover = !active && !disabled ? " hover:text-[color:var(--brand-primary)]" : "";
  return `${color}${hover}`;
}

const SIDEBAR_EXPANDED_WIDTH = 272;
const SIDEBAR_COLLAPSED_WIDTH = 80;
const SIDEBAR_COLLAPSED_WIDTH_NARROW = Math.round(SIDEBAR_COLLAPSED_WIDTH * 0.8);
/** Extra-narrow mobile rail — 25% slimmer than narrow rail, only below 430px */
const SIDEBAR_COLLAPSED_WIDTH_MOBILE = Math.round(SIDEBAR_COLLAPSED_WIDTH_NARROW * 0.75);

type AdminRecruiterSidebarProps = {
  facilityManager?: boolean;
  clientPortal?: boolean;
  clientAdmin?: boolean;
  isMobileOpen?: boolean;
  onMobileClose?: () => void;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  /** When true, collapsed/mobile rail shows Settings icons in the first rail slot. */
  settingsRailActive?: boolean;
  /** Restore main sidebar icons in the first rail (collapse/back from Settings). */
  onExitSettingsRail?: () => void;
  /** Show Settings icons in the first rail (open Settings). */
  onEnterSettingsRail?: () => void;
  /** Open main sidebar so the user can navigate to any other page. */
  onOpenMainSidebar?: () => void;
};

/** First enabled child link for collapsed-rail navigation. */
function getFirstNavigableChildHref(children: SidebarLink[]): string | null {
  for (const child of children) {
    if (child.disabled) continue;
    if (child.children?.length) {
      const nested = getFirstNavigableChildHref(child.children);
      if (nested) return nested;
      continue;
    }
    const href = child.href?.trim();
    if (href && href !== "#") return href;
  }
  return null;
}

/** `href="#"` is a placeholder. A Next.js Link with that href swallows the click. */
function isNavigableHref(href: string | null | undefined): href is string {
  const value = href?.trim() ?? "";
  return value.length > 0 && value !== "#";
}

function linkOrNestedIsActive(
  link: SidebarLink,
  isActive: (link: Pick<SidebarLink, "href" | "matchPrefixes" | "matchExact" | "matchExcludePrefixes">) => boolean
): boolean {
  if (isActive(link)) return true;
  return link.children?.some((child) => linkOrNestedIsActive(child, isActive)) ?? false;
}

type RenderedSidebarLink = SidebarLink & {
  active: boolean;
  children?: RenderedSidebarLink[];
};

function decorateSidebarLink(
  link: SidebarLink,
  isActive: (link: Pick<SidebarLink, "href" | "matchPrefixes" | "matchExact" | "matchExcludePrefixes">) => boolean
): RenderedSidebarLink {
  const children = link.children?.map((child) => decorateSidebarLink(child, isActive));
  return {
    ...link,
    active: isActive(link) || Boolean(children?.some((child) => child.active)),
    children,
  };
}

const DEFAULT_TENANT_LOGO = BRAAS_PLATFORM_FAVICON;
const DASHBOARD_HOME_HREF = ADMIN_RECRUITER_HOME_ROUTE;

function NavPendingCue() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return <span className="sr-only">Loading</span>;
}

export const AdminRecruiterSidebar = memo(function AdminRecruiterSidebar({
  facilityManager = false,
  clientPortal = false,
  clientAdmin = false,
  isMobileOpen = false,
  onMobileClose,
  collapsed = false,
  onToggleCollapsed,
  settingsRailActive = false,
  onExitSettingsRail,
  onEnterSettingsRail,
  onOpenMainSidebar,
}: AdminRecruiterSidebarProps) {
  const branding = useTenantBranding();
  const { user, profile, organization } = useAccountData();
  const [logoSrc, setLogoSrc] = useState(adminChromeLogoUrl(branding) || DEFAULT_TENANT_LOGO);
  const pathname = usePathname() ?? "";
  const inSettingsArea = isSettingsMiniSidebarPath(pathname);
  const router = useRouter();
  const queryClient = useQueryClient();
  const [openSectionLabels, setOpenSectionLabels] = useState<string[]>([]);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const { viewer } = useEffectiveBranding(!facilityManager);
  const isGodAdmin = !facilityManager && viewer?.godAdmin === true;
  const { viewKeySet, godAdmin: accessGodAdmin, edition } = useStaffModuleAccess();
  const headerData = useAdminHeaderData(!facilityManager);
  const [sidebarHovered, setSidebarHovered] = useState(false);
  const [settingsMiniOpen, setSettingsMiniOpen] = useState(false);
  const [launchPadComplete, setLaunchPadComplete] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const unrestrictedAccess = isGodAdmin || accessGodAdmin || viewKeySet.has("*");
  // Launch Pad APIs require tenant admin (or god admin) — hide the nav for other roles.
  const canAccessLaunchPad =
    !facilityManager && (isGodAdmin || accessGodAdmin || headerData.role === "admin");

  useEffect(() => {
    if (!settingsRailActive) setSettingsMiniOpen(false);
  }, [settingsRailActive]);

  useEffect(() => {
    if (!settingsMiniOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSettingsMiniOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settingsMiniOpen]);

  useEffect(() => {
    if (!canAccessLaunchPad) {
      setLaunchPadComplete(true);
      return;
    }
    let active = true;
    const syncLaunchPadVisibility = () => {
      setLaunchPadComplete(isLaunchPadFullyComplete(organization?.id));
    };
    setLaunchPadComplete(false);
    if (organization?.id) {
      void syncLaunchPadProgress(organization.id).then(() => {
        if (active) syncLaunchPadVisibility();
      }).catch(() => {
        // Keep the setup entry available when server progress cannot be verified.
        if (active) setLaunchPadComplete(false);
      });
    }
    window.addEventListener(LAUNCH_PAD_PROGRESS_EVENT, syncLaunchPadVisibility);
    window.addEventListener("storage", syncLaunchPadVisibility);
    return () => {
      active = false;
      window.removeEventListener(LAUNCH_PAD_PROGRESS_EVENT, syncLaunchPadVisibility);
      window.removeEventListener("storage", syncLaunchPadVisibility);
    };
  }, [canAccessLaunchPad, organization?.id]);

  const sidebarSections = useMemo(() => {
    if (facilityManager && clientPortal) {
      const sections = clientAdmin ? visibleSidebarSections(CLIENT_PORTAL_SIDEBAR_SECTIONS, viewKeySet, false) : CLIENT_PORTAL_SIDEBAR_SECTIONS;
      return sections.map(section => section.children?.length ? { ...section, href:section.children[0].href } : section);
    }
    if (facilityManager) return [{ label: "Facilities", href: "/admin_recruiter/facilities", iconType: "Clients", matchPrefixes: ["/admin_recruiter/facilities", "/admin_recruiter/my-facilities"] }, CLIENT_TIME_SIDEBAR_SECTION] satisfies SidebarSection[];
    const clientSections = clientSidebarSectionsForEdition(edition);
    const base = unrestrictedAccess
      ? isGodAdmin || accessGodAdmin
        ? edition === "smb"
          ? clientSections
          : GOD_ADMIN_SIDEBAR_SECTIONS
        : clientSections
      : visibleSidebarSections(clientSections, viewKeySet, false);
    // Launch Pad is tenant-admin only; also hide after onboarding is complete.
    if (canAccessLaunchPad && !launchPadComplete) return base;
    return base.filter((section) => section.label !== "Launch Pad");
  }, [
    clientPortal,
    clientAdmin,
    facilityManager,
    accessGodAdmin,
    canAccessLaunchPad,
    edition,
    isGodAdmin,
    launchPadComplete,
    unrestrictedAccess,
    viewKeySet,
  ]);

  const settingsNavGroups = useMemo(
    () => visibleSettingsNavGroups(SETTINGS_NAV_GROUPS, viewKeySet, unrestrictedAccess),
    [unrestrictedAccess, viewKeySet]
  );

  const settingsNavItems = useMemo(
    () => settingsNavGroups.flatMap((group) => group.items),
    [settingsNavGroups]
  );

  const settingsLandingHref = useMemo(
    () => resolveSettingsLandingHref(viewKeySet, unrestrictedAccess),
    [unrestrictedAccess, viewKeySet]
  );

  const handleNavClick = useCallback(
    (href?: string) => {
      if (href) setPendingHref(href);
      onMobileClose?.();
    },
    [onMobileClose]
  );

  useEffect(() => {
    setLogoSrc(adminChromeLogoUrl(branding) || DEFAULT_TENANT_LOGO);
  }, [branding]);

  const handleLogout = async () => {
    clearStaffAccessCache(queryClient);
    const { error } = await supabaseBrowser.auth.signOut();
    if (error) return;
    onMobileClose?.();
    router.push(
      recruiterLogoutLoginHref({
        brandingSlug: branding.slug,
        organizationSubdomain: organization?.subdomain,
      })
    );
  };

  const profileHref = facilityManager ? (clientPortal ? "/admin_recruiter/clients" : "/admin_recruiter/facilities") : "/admin_recruiter/account/personal";
  const profileName = getAccountDisplayName(profile, user);
  const profileRole = (() => {
    if (facilityManager) return clientAdmin ? "Client Admin" : clientPortal ? "Client" : "Facility Manager";
    const fromHeader = headerData.roleLabel?.trim() || null;
    const fromProfile = profile?.role_label?.trim() || null;
  const trustedHeader = Boolean(user?.id && headerData.userId === user.id);
    if (trustedHeader) return fromHeader || "—";
    if (fromHeader) return fromHeader;
    if (fromProfile) return fromProfile;
    if (headerData.isLoading && !headerData.isError) return "Loading role…";
    return "Role unavailable";
  })();

  const sidebarCompanyName = facilityManager ? branding.companyName : getOrganizationDisplayName(organization, profile, user);
  const profilePhoto = profile?.avatar_url ?? null;

  const isLinkActive = (link: Pick<SidebarLink, "href" | "matchPrefixes" | "matchExact" | "matchExcludePrefixes">) =>
    sidebarLinkIsActive(link, pathname, pendingHref);

  const activePath = pendingHref ?? pathname;
  const isPathActive = (prefixes: string[]) => prefixes.some((prefix) => activePath.startsWith(prefix));

  const renderedSections = useMemo(
    () =>
      sidebarSections.map((section) => {
        const childActive =
          section.children?.some((child) => linkOrNestedIsActive(child, isLinkActive)) ?? false;
        const sectionPathActive = clientPortal
          ? sidebarLinkIsActive({ ...section, matchExact: true }, pathname, pendingHref)
          : isPathActive(section.matchPrefixes);
        const sectionActive =
          section.controlsActiveState === false
            ? false
            : sectionPathActive || childActive || pendingHref === section.href;

        return {
          ...section,
          active: sectionActive,
          childActive,
          children: section.children?.map((child) => decorateSidebarLink(child, isLinkActive)) ?? [],
        };
      }),
    [pathname, pendingHref, sidebarSections, clientPortal]
  );

  useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

  useEffect(() => {
    if (!isMobileOpen) {
      restoreFocusRef.current?.focus();
      restoreFocusRef.current = null;
      return;
    }
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    drawerRef.current?.querySelector<HTMLElement>("[data-sidebar-drawer-close]")?.focus();
  }, [isMobileOpen]);

  useEffect(() => {
    if (!isMobileOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onMobileClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isMobileOpen, onMobileClose]);

  useEffect(() => {
    const labels: string[] = [];
    for (const section of sidebarSections) {
      const sectionOpen =
        section.children?.some((child) => linkOrNestedIsActive(child, isLinkActive)) ||
        (section.matchPrefixes.length > 0 && isPathActive(section.matchPrefixes));
      if (sectionOpen) labels.push(section.label);
      for (const child of section.children ?? []) {
        if (child.children?.some((nested) => isLinkActive(nested))) labels.push(child.label);
      }
    }
    if (labels.length === 0) return;
    setOpenSectionLabels((prev) => {
      if (labels.every((label) => prev.includes(label))) return prev;
      return Array.from(new Set([...prev, ...labels]));
    });
  }, [pathname, pendingHref, sidebarSections, clientPortal]);

  /** Leaving Settings routes closes the Settings accordion in the main sidebar. */
  useEffect(() => {
    if (isSettingsMiniSidebarPath(pathname)) return;
    setOpenSectionLabels((prev) => {
      if (!prev.includes("Settings")) return prev;
      return prev.filter((label) => label !== "Settings");
    });
  }, [pathname]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const active = nav.ownerDocument.activeElement;
    if (active instanceof HTMLElement && nav.contains(active)) {
      active.blur();
    }
    setSidebarHovered(false);
  }, [pathname]);

  useEffect(() => {
    if (!isMobileOpen) setSidebarHovered(false);
  }, [isMobileOpen]);

  const isSectionOpen = (section: SidebarSection) => openSectionLabels.includes(section.label);

  const toggleSectionOpen = (sectionLabel: string, nav: HTMLElement | null) => {
    const scrollTop = nav?.scrollTop ?? 0;
    setOpenSectionLabels((prev) =>
      prev.includes(sectionLabel) ? prev.filter((label) => label !== sectionLabel) : [...prev, sectionLabel]
    );
    requestAnimationFrame(() => {
      if (nav) nav.scrollTop = scrollTop;
    });
  };

  const handleSectionToggleClick = (
    sectionLabel: string,
    event: MouseEvent<HTMLButtonElement>
  ) => {
    event.preventDefault();
    const nav = event.currentTarget.closest("nav");
    toggleSectionOpen(sectionLabel, nav);
  };

  const sidebarHoverProps = {
    onMouseEnter: () => setSidebarHovered(true),
    onMouseLeave: () => setSidebarHovered(false),
  };

  const sidebarHoverClass = sidebarHovered ? "is-hovered" : "";

  const sidebarWidth = collapsed ? SIDEBAR_COLLAPSED_WIDTH : SIDEBAR_EXPANDED_WIDTH;

  /** Figma rows: 20px content + 24px gap → 44px pitch when expanded. */
  const collapsedRowClass = (isCollapsed: boolean, isMobileRail: boolean) =>
    isCollapsed
      ? isMobileRail
        ? "min-h-[36px] w-full justify-center px-0 py-1.5"
        : "min-h-[36px] w-full justify-center px-0 py-2"
      : "min-h-[44px] gap-3 pl-0 pr-3";

  const navTextClass = adminNavTextClass;

  const submenuTextClass = adminSubmenuTextClass;

  const iconTintHex = branding.primaryHex;

  const renderSidebarContent = (
    isCollapsed: boolean,
    options?: { isMobileRail?: boolean; showMobileClose?: boolean }
  ) => {
    const isMobileRail = options?.isMobileRail ?? false;
    const showMobileClose = options?.showMobileClose ?? false;
    const railIconSizeClass = sidebarIconSizeClass(isCollapsed || isMobileRail);

    return (
    <div className={`flex h-full min-h-0 flex-col bg-white ${showMobileClose ? "overflow-y-auto overscroll-y-contain" : "overflow-hidden"}`}>
      <div
        className={`admin-recruiter-sidebar-brand shrink-0 ${
          isMobileRail
            ? "flex items-center justify-center px-0"
            : isCollapsed
              ? "px-2"
              : "px-5"
        }`}
      >
        <div
          className={`flex w-full items-center ${
            isCollapsed && !isMobileRail
              ? "justify-center"
              : showMobileClose
                ? "justify-between gap-3"
                : isMobileRail
                  ? "justify-center"
                  : "gap-2.5"
          }`}
        >
          <Link
            href={DASHBOARD_HOME_HREF}
            onClick={() => handleNavClick(DASHBOARD_HOME_HREF)}
            aria-current={pathname === DASHBOARD_HOME_HREF || pendingHref === DASHBOARD_HOME_HREF ? "page" : undefined}
            aria-label="Go to home"
            title="Home"
            className={`flex min-w-0 items-center transition hover:opacity-90 ${
              isCollapsed && !isMobileRail ? "justify-center" : isMobileRail ? "justify-center" : "gap-2.5"
            }`}
          >
            <div
              className={`admin-recruiter-sidebar-logo-frame flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[color:var(--brand-primary)] bg-white ${
                isMobileRail ? "h-9 w-9" : "h-10 w-10"
              }`}
            >
              <img
                src={logoSrc}
                alt={branding.companyName}
                className={`object-contain ${isMobileRail ? "max-h-[26px] max-w-[26px]" : "max-h-[28px] max-w-[28px]"}`}
                width={28}
                height={28}
                onError={() => setLogoSrc(DEFAULT_TENANT_LOGO)}
              />
            </div>
            {!isCollapsed ? (
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="truncate text-[18px] leading-5 font-semibold text-[#012352]">
                  {sidebarCompanyName || branding.companyName}
                </p>
                <p className="text-[10px] leading-[12px] font-light uppercase tracking-normal text-[color:var(--brand-primary)]">
                  {clientPortal ? "Client Portal" : "Dashboard"}
                </p>
              </div>
            ) : null}
              <NavPendingCue />
            </Link>
          {showMobileClose ? (
            <button
              type="button"
              data-sidebar-drawer-close=""
              onClick={onMobileClose}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#64748B] transition hover:bg-white hover:text-[#0F3B76]"
              aria-label="Close menu"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          ) : null}
        </div>
      </div>

      <nav
        ref={navRef}
        className={`admin-recruiter-sidebar-nav ${showMobileClose ? "shrink-0" : "min-h-0 flex-1 overflow-y-auto"} overflow-x-hidden ${
          isMobileRail
            ? "flex flex-col items-center py-2 px-0"
            : isCollapsed
              ? "py-3 px-0"
              : "pt-2 pb-7 pl-5 pr-0"
        }`}
      >
        {settingsRailActive && (isCollapsed || isMobileRail) ? (
          <>
            <div className="mb-1 w-full">
              <button
                type="button"
                onClick={() => setSettingsMiniOpen(true)}
                title="Open settings mini sidebar"
                aria-label="Open settings mini sidebar"
                aria-expanded={settingsMiniOpen}
                className={`group relative flex w-full cursor-pointer items-center justify-center overflow-hidden rounded-md border-0 bg-transparent text-left transition hover:bg-white ${collapsedRowClass(
                  isCollapsed,
                  isMobileRail
                )} text-[#94A3B8] hover:text-[#64748B]`}
              >
                <PanelLeftClose
                  className={`${railIconSizeClass} shrink-0`}
                  strokeWidth={1.5}
                  aria-hidden
                />
              </button>
            </div>
            {settingsNavItems.map((item) => {
              const Icon = item.icon;
              const active =
                pendingHref !== null
                  ? item.href === pendingHref
                  : isSettingsNavItemActive(item, pathname);
              return (
                <div key={item.id} className="mb-1 w-full">
                  <Link
                    href={item.href}
                    onClick={() => handleNavClick(item.href)}
                    aria-current={active ? "page" : undefined}
                    title={item.label}
                    className={`group relative flex w-full cursor-pointer items-center justify-center overflow-hidden rounded-md transition hover:bg-white ${collapsedRowClass(
                      isCollapsed,
                      isMobileRail
                    )} ${navTextClass(active)}`}
                  >
                    <Icon
                      className={`${railIconSizeClass} shrink-0`}
                      strokeWidth={1.5}
                      aria-hidden
                      style={{ color: "var(--brand-primary)" }}
                    />
                    {active ? (
                      <span aria-hidden className="admin-recruiter-sidebar-active-indicator" />
                    ) : null}
                    <NavPendingCue />
                  </Link>
                </div>
              );
            })}
          </>
        ) : null}
        {settingsRailActive && (isCollapsed || isMobileRail)
          ? null
          : renderedSections.map((section) => {
          const collapsedNavHref =
            (isCollapsed || isMobileRail) && section.children?.length
              ? getFirstNavigableChildHref(section.children)
              : null;
          /** Settings children live in the mini-sidebar — never expand them in the main rail. */
          const sectionExpandedOpen =
            !isCollapsed &&
            !isMobileRail &&
            section.label !== "Settings" &&
            isSectionOpen(section);
          /** Figma: open parent uses selected icon + brand label; Settings highlights when a child route is active. */
          const parentHighlighted =
            section.label === "Settings"
              ? Boolean(section.childActive || section.active)
              : Boolean(section.childActive || sectionExpandedOpen);

          return (
          <div key={section.label} className={isMobileRail || isCollapsed ? "mb-1 w-full" : ""}>
            {section.children?.length ? (
              section.label === "Settings" && (isCollapsed || isMobileRail) ? (
                <Link
                  href={settingsLandingHref}
                  onClick={() => {
                    handleNavClick(settingsLandingHref);
                    onEnterSettingsRail?.();
                  }}
                  aria-current={inSettingsArea ? "page" : undefined}
                  title="Settings"
                  className={`group relative flex w-full cursor-pointer items-center overflow-hidden rounded-md transition hover:bg-white ${collapsedRowClass(
                    isCollapsed,
                    isMobileRail
                  )} ${navTextClass(inSettingsArea || section.childActive || section.active)}`}
                >
                  <SidebarNavIcon
                    iconType={section.iconType}
                    active={inSettingsArea || section.childActive || section.active}
                    colorHex={iconTintHex}
                    sizeClass={railIconSizeClass}
                  />
                  {inSettingsArea || section.childActive || section.active ? (
                    <span aria-hidden className="admin-recruiter-sidebar-active-indicator" />
                  ) : null}
                  <NavPendingCue />
                </Link>
              ) : collapsedNavHref ? (
                <Link
                  href={collapsedNavHref}
                  onClick={() => handleNavClick(collapsedNavHref)}
                  aria-current={section.childActive ? "page" : undefined}
                  title={section.label}
                  className={`group relative flex w-full cursor-pointer items-center overflow-hidden rounded-md transition hover:bg-white ${collapsedRowClass(
                    isCollapsed,
                    isMobileRail
                  )} ${navTextClass(section.childActive)}`}
                >
                  <SidebarNavIcon
                    iconType={section.iconType}
                    active={section.childActive}
                    colorHex={iconTintHex}
                    sizeClass={railIconSizeClass}
                  />
                  {section.childActive ? (
                    <span aria-hidden className="admin-recruiter-sidebar-active-indicator" />
                  ) : null}
                  <NavPendingCue />
                </Link>
              ) : (
              <>
                <button
                  type="button"
                  title={section.disabled ? `${section.label} (Coming soon)` : section.label}
                  onClick={(event) => {
                    if (isCollapsed || isMobileRail) return;
                    // Settings submenus live in the mini-sidebar: open Settings landing + collapse main rail.
                    if (section.label === "Settings") {
                      event.preventDefault();
                      router.push(settingsLandingHref);
                      handleNavClick(settingsLandingHref);
                      onEnterSettingsRail?.();
                      return;
                    }
                    handleSectionToggleClick(section.label, event);
                  }}
                  onMouseDown={(event) => event.preventDefault()}
                  disabled={isCollapsed || isMobileRail}
                  className={`group relative flex w-full cursor-pointer items-center gap-3 overflow-hidden rounded-md border-0 bg-transparent text-left transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-60 ${navTextClass(parentHighlighted)} ${
                    isCollapsed || isMobileRail
                      ? collapsedRowClass(isCollapsed, isMobileRail)
                      : "min-h-[44px] pl-0 pr-[6px]"
                  }`}
                  aria-expanded={section.label === "Settings" ? false : isSectionOpen(section)}
                  aria-label={
                    section.label === "Settings"
                      ? "Open Settings"
                      : `${isSectionOpen(section) ? "Collapse" : "Expand"} ${section.label}`
                  }
                >
                  <div
                    className={`flex min-w-0 flex-1 items-center gap-3 ${
                      isCollapsed || isMobileRail ? "justify-center" : ""
                    }`}
                  >
                    <SidebarNavIcon
                      iconType={section.iconType}
                      active={parentHighlighted}
                      colorHex={iconTintHex}
                      sizeClass={railIconSizeClass}
                    />
                    {!isCollapsed && !isMobileRail ? (
                      <span className="truncate font-normal text-[14px] leading-5 tracking-normal">
                        {section.label}
                      </span>
                    ) : null}
                  </div>
                  {!isCollapsed && !isMobileRail && section.label !== "Settings" ? (
                    <span className="ml-auto flex h-5 w-5 shrink-0 items-center justify-center" aria-hidden>
                      <SidebarSubmenuToggleIcon
                        open={isSectionOpen(section)}
                        size={20}
                        openDirection="up"
                      />
                    </span>
                  ) : null}
                </button>

                {sectionExpandedOpen ? (
                  <div className="admin-recruiter-sidebar-submenu">
                    {section.children.map((child) => {
                      if (child.children?.length) {
                        const groupOpen = openSectionLabels.includes(child.label);
                        return (
                          <div key={`${section.label}-${child.label}`}>
                            <button
                              type="button"
                              onClick={(event) => handleSectionToggleClick(child.label, event)}
                              className={`admin-recruiter-sidebar-submenu-item flex w-full cursor-pointer items-center gap-2 border-0 bg-transparent text-left font-normal text-[14px] leading-5 tracking-normal ${submenuTextClass(child.active)}`}
                              aria-expanded={groupOpen}
                              aria-label={`${groupOpen ? "Collapse" : "Expand"} ${child.label}`}
                            >
                              <span className="min-w-0 flex-1 truncate">{child.label}</span>
                              <SidebarSubmenuToggleIcon open={groupOpen} size={16} openDirection="up" />
                            </button>
                            {groupOpen ? (
                              <div className="admin-recruiter-sidebar-submenu-nested">
                                {(child.children as RenderedSidebarLink[]).map((nested) =>
                                  nested.disabled || !isNavigableHref(nested.href) ? (
                                    <div
                                      key={`${child.label}-${nested.label}`}
                                      title={nested.disabled ? `${nested.label} (Coming soon)` : nested.label}
                                      className={`admin-recruiter-sidebar-submenu-item group relative block cursor-default overflow-hidden rounded-md font-normal text-[14px] leading-5 tracking-normal ${submenuTextClass(false, true)}`}
                                      aria-disabled
                                    >
                                      <span>{nested.label}</span>
                                    </div>
                                  ) : (
                                    <Link
                                      key={`${child.label}-${nested.label}`}
                                      href={nested.href}
                                      onClick={() => handleNavClick(nested.href)}
                                      aria-current={nested.active ? "page" : undefined}
                                      className={`admin-recruiter-sidebar-submenu-item group relative block overflow-hidden rounded-md font-normal text-[14px] leading-5 tracking-normal transition-colors hover:text-[color:var(--brand-primary)] ${submenuTextClass(nested.active)}`}
                                    >
                                      <span>{nested.label}</span>
                                      {nested.active ? (
                                        <span aria-hidden className="admin-recruiter-sidebar-active-indicator" />
                                      ) : null}
                                      <NavPendingCue />
                                    </Link>
                                  )
                                )}
                              </div>
                            ) : null}
                          </div>
                        );
                      }

                      return child.disabled || !isNavigableHref(child.href) ? (
                        <div
                          key={`${section.label}-${child.label}`}
                          title={child.disabled ? `${child.label} (Coming soon)` : child.label}
                          className={`admin-recruiter-sidebar-submenu-item group relative block cursor-default overflow-hidden rounded-md font-normal text-[14px] leading-5 tracking-normal ${submenuTextClass(false, true)}`}
                          aria-disabled
                        >
                          <span>{child.label}</span>
                        </div>
                      ) : (
                        <Link
                          key={`${section.label}-${child.label}`}
                          href={child.href}
                          onClick={() => handleNavClick(child.href)}
                          aria-current={child.active ? "page" : undefined}
                          className={`admin-recruiter-sidebar-submenu-item group relative block overflow-hidden rounded-md font-normal text-[14px] leading-5 tracking-normal transition-colors hover:text-[color:var(--brand-primary)] ${submenuTextClass(child.active)}`}
                        >
                          <span>{child.label}</span>
                          {child.active ? (
                            <span aria-hidden className="admin-recruiter-sidebar-active-indicator" />
                          ) : null}
                          <NavPendingCue />
                        </Link>
                      );
                    })}
                  </div>
                ) : null}
              </>
              )
            ) : section.disabled || !isNavigableHref(section.href) ? (
              <div
                title={`${section.label} (Coming soon)`}
                className={`group relative flex items-center overflow-hidden rounded-md ${
                  collapsedRowClass(isCollapsed, isMobileRail)
                } ${ADMIN_SIDEBAR_INACTIVE_TEXT_CLASS} opacity-60`}
                aria-disabled
              >
                <SidebarNavIcon
                  iconType={section.iconType}
                  active={!section.disabled && section.active}
                  colorHex={iconTintHex}
                  sizeClass={railIconSizeClass}
                />
                {!isCollapsed ? (
                  <span className="font-normal text-[14px] leading-5 tracking-normal transition-colors">{section.label}</span>
                ) : null}
              </div>
            ) : (
              <Link
                href={section.href}
                prefetch={clientPortal ? false : undefined}
                onClick={() => handleNavClick(section.href)}
                aria-current={section.active ? "page" : undefined}
                title={isCollapsed ? section.label : undefined}
                className={`group relative flex items-center overflow-hidden rounded-md transition hover:bg-white ${collapsedRowClass(
                  isCollapsed,
                  isMobileRail
                )} ${navTextClass(section.active)}`}
              >
                <SidebarNavIcon
                  iconType={section.iconType}
                  active={!section.disabled && section.active}
                  colorHex={iconTintHex}
                  sizeClass={railIconSizeClass}
                />
                {!isCollapsed ? (
                  <span className="font-normal text-[14px] leading-5 tracking-normal transition-colors">
                    {section.label}
                  </span>
                ) : null}
                {section.active ? (
                  <span aria-hidden className="admin-recruiter-sidebar-active-indicator" />
                ) : null}
                <NavPendingCue />
              </Link>
            )}
          </div>
          );
        })}
      </nav>

      <div
        className={`border-t ${ADMIN_SIDEBAR_DIVIDER_CLASS} ${
          isMobileRail || isCollapsed
            ? "flex justify-center px-0 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]"
            : "p-5"
        }`}
      >
        <div
          className={`flex items-center ${
            isCollapsed || isMobileRail
              ? "flex-col items-center justify-center gap-2"
              : "gap-2"
          }`}
        >
          {!isCollapsed || isMobileRail ? (
            <Link
              href={profileHref}
              onClick={() => handleNavClick(profileHref)}
              title="Profile"
              aria-label="Open profile"
              className="shrink-0 rounded-full transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--brand-primary)]"
            >
              <StaffProfileAvatar
                name={profileName}
                photoUrl={profilePhoto}
                size="sm"
                className="text-[14px]!"
              />
              <NavPendingCue />
            </Link>
          ) : null}
          {!isCollapsed ? (
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] leading-5 font-semibold text-[#012352]">{profileName}</p>
              <p className="truncate text-[10px] leading-[15px] font-normal text-[#94A3B8]">{profileRole}</p>
            </div>
          ) : null}
          <button
            type="button"
            onClick={handleLogout}
            title="Logout"
            aria-label="Logout"
            className={`rounded-md p-1 hover:bg-[#F8FAFC] ${
              isCollapsed || isMobileRail ? "" : "-mr-1 ml-auto"
            }`}
          >
            <SidebarNavIcon
              iconType={SIDEBAR_ICON_TYPES.logout}
              active
              colorHex={iconTintHex}
              sizeClass={railIconSizeClass}
            />
          </button>
        </div>
      </div>
    </div>
    );
  };

  const asideStyle = {
    width: sidebarWidth,
    maxWidth: sidebarWidth,
    minWidth: SIDEBAR_COLLAPSED_WIDTH,
  };

  return (
    <>
      <aside
        className={`admin-recruiter-sidebar fixed inset-y-0 left-0 z-40 hidden h-screen overflow-hidden border-r border-[#ECF1F9] admin-recruiter-chrome-border-r bg-white transition-[width] duration-200 ease-in-out min-[1000px]:block ${sidebarHoverClass}`}
        style={asideStyle}
        data-collapsed={collapsed ? "true" : "false"}
        {...sidebarHoverProps}
      >
        {renderSidebarContent(collapsed)}
      </aside>

      <aside
        className={`admin-recruiter-sidebar admin-recruiter-sidebar-mobile-rail fixed inset-y-0 left-0 z-40 h-dvh overflow-hidden border-r border-[#ECF1F9] admin-recruiter-chrome-border-r bg-white max-[499px]:!hidden min-[1000px]:hidden ${sidebarHoverClass} ${
          isMobileOpen ? "hidden" : "block"
        }`}
        data-collapsed="true"
        {...sidebarHoverProps}
      >
        {renderSidebarContent(true, { isMobileRail: true })}
      </aside>

      {isMobileOpen ? <div
        className={`fixed inset-0 z-50 bg-black/30 transition-opacity min-[1000px]:hidden ${
          isMobileOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={onMobileClose}
        aria-hidden={!isMobileOpen}
      >
        <aside
          ref={drawerRef}
          role="dialog"
          aria-modal={isMobileOpen}
          aria-label="Navigation"
          className={`admin-recruiter-sidebar h-full border-r border-[#ECF1F9] bg-white transition-transform duration-200 ease-in-out motion-reduce:transition-none ${sidebarHoverClass} ${
            isMobileOpen ? "translate-x-0" : "-translate-x-full"
          }`}
          style={{
            width: SIDEBAR_EXPANDED_WIDTH,
            maxWidth: "min(90vw, 272px)",
          }}
          onClick={(event) => event.stopPropagation()}
          {...sidebarHoverProps}
        >
          {renderSidebarContent(false, { showMobileClose: true })}
        </aside>
      </div> : null}

      {/* Settings mini-sidebar overlay (labels) — opened from the gray rail toggle */}
      <div
        className={`fixed inset-0 z-[60] transition-opacity ${
          settingsMiniOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
        }`}
        aria-hidden={!settingsMiniOpen}
      >
        <button
          type="button"
          className="absolute inset-0 bg-black/30"
          aria-label="Close settings mini sidebar"
          onClick={() => setSettingsMiniOpen(false)}
        />
        <aside
          role="dialog"
          aria-modal="true"
          aria-label="Settings mini sidebar"
          className={`absolute inset-y-0 left-0 flex h-full w-[min(195px,85vw)] flex-col overflow-hidden border-r border-[#E5E7EB] bg-white px-3.5 py-4 shadow-xl transition-transform duration-200 ease-in-out motion-reduce:transition-none ${
            settingsMiniOpen ? "translate-x-0" : "-translate-x-full"
          }`}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-[#012352]">Settings</p>
            <button
              type="button"
              onClick={() => setSettingsMiniOpen(false)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#94A3B8] transition hover:bg-[#F8FAFC] hover:text-[#64748B]"
              aria-label="Close settings mini sidebar"
              title="Close"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setSettingsMiniOpen(false);
              onOpenMainSidebar?.();
            }}
            className="mb-3 w-full text-left text-xs font-medium text-[color:var(--brand-primary)] underline-offset-2 hover:underline"
          >
            Open main sidebar
          </button>
          <nav className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-y-contain">
            {settingsNavGroups.map((group, groupIndex) => (
              <div key={group.id} className="flex flex-col gap-3">
                {groupIndex > 0 ? <div className="h-px w-full bg-[#E5E7EB]" role="separator" /> : null}
                {group.label ? (
                  <p className="text-xs font-semibold uppercase leading-[18px] text-[#4B5563]">
                    {group.label}
                  </p>
                ) : null}
                <div className="flex flex-col gap-1">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active =
                      pendingHref !== null
                        ? item.href === pendingHref
                        : isSettingsNavItemActive(item, pathname);
                    return (
                      <Link
                        key={item.id}
                        href={item.href}
                        onClick={() => {
                          handleNavClick(item.href);
                          setSettingsMiniOpen(false);
                        }}
                        aria-current={active ? "page" : undefined}
                        className={`flex w-full items-center gap-1.5 overflow-hidden rounded px-2 py-1.5 text-xs leading-4 transition-colors ${
                          active
                            ? "border border-[color:var(--brand-primary)] bg-white text-[color:var(--brand-primary)]"
                            : "border border-transparent text-[#012352] hover:bg-[#F8FAFC]"
                        }`}
                      >
                        <Icon
                          className={`${SIDEBAR_ICON_SIZE_CLASS} shrink-0`}
                          strokeWidth={1.5}
                          aria-hidden
                          style={{ color: "var(--brand-primary)" }}
                        />
                        <span className="truncate font-normal">{item.label}</span>
                        <NavPendingCue />
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </aside>
      </div>
    </>
  );
});

export {
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_COLLAPSED_WIDTH_NARROW,
  SIDEBAR_COLLAPSED_WIDTH_MOBILE,
  SIDEBAR_EXPANDED_WIDTH,
};
