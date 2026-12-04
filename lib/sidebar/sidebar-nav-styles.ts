/** Inactive sidebar menu/submenu text — fixed black, not tenant-brandable. */
export const SIDEBAR_NAV_INACTIVE_HEX = "#111827";

export const SIDEBAR_NAV_INACTIVE_TEXT_CLASS = "text-[#111827]";

export const SIDEBAR_NAV_ACTIVE_TEXT_CLASS = "text-[color:var(--brand-primary)]";

/**
 * Nav label size follows tenant branding base font size (`--brand-font-size`).
 * Large (18px) branding → 18px labels; Medium (16px) → 16px, etc.
 */
export const SIDEBAR_NAV_LABEL_CLASS =
  "text-[length:var(--brand-font-size,16px)] leading-[1.25] tracking-normal";

/** Section group headers stay slightly smaller than the branding base size. */
export const SIDEBAR_NAV_GROUP_LABEL_CLASS =
  "text-[length:calc(var(--brand-font-size,16px)*0.75)] font-semibold uppercase leading-[1.25]";

/** Top-level sidebar row text (parent items). */
export function sidebarNavTextClass(active: boolean): string {
  return active
    ? SIDEBAR_NAV_ACTIVE_TEXT_CLASS
    : `${SIDEBAR_NAV_INACTIVE_TEXT_CLASS} hover:text-[color:var(--brand-primary)]`;
}

/** Submenu link text. */
export function sidebarSubmenuTextClass(active: boolean, disabled = false): string {
  const color = active ? SIDEBAR_NAV_ACTIVE_TEXT_CLASS : SIDEBAR_NAV_INACTIVE_TEXT_CLASS;
  const hover = !active && !disabled ? " hover:text-[color:var(--brand-primary)]" : "";
  return `${color}${hover}${disabled ? " opacity-60" : ""}`;
}
