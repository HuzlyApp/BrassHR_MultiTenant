export const DEFAULT_MUTATION_FETCH_TIMEOUT_MS = 18_000;

/** Bound client mutation fetches with AbortController so Saving states never hang indefinitely. */
export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init?: RequestInit,
  options?: { timeoutMs?: number; timeoutMessage?: string }
): Promise<Response> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_MUTATION_FETCH_TIMEOUT_MS;
  const controller = new AbortController();
  const externalSignal = init?.signal;
  const onExternalAbort = () => controller.abort();

  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    const aborted =
      timedOut ||
      (typeof error === "object" &&
        error !== null &&
        "name" in error &&
        (error as { name?: unknown }).name === "AbortError");
    if (aborted) {
      throw new Error(
        options?.timeoutMessage ?? "Saving timed out. Please reload and check whether your change was saved."
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}
