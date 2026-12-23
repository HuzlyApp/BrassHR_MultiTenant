/** Bridge existing feature invalidators to the shared query cache; never carries data. */
export const RESOURCE_INVALIDATED_EVENT = "brasshr:resource-invalidated";

export function publishResourceInvalidation(resource: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(RESOURCE_INVALIDATED_EVENT, { detail: { resource } }),
  );
}
