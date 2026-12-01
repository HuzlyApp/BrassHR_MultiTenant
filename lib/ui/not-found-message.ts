/**
 * Canonical "{Entity} not found" copy for detail-page empty states (BUG-470).
 * Use this instead of ad-hoc strings like "This record could not be found."
 * so Jobs / Clients / Workers / Candidates detail pages read consistently.
 */
export function notFoundMessage(entity: string): string {
  return `${entity} not found`;
}
