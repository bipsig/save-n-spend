// Every fetch the app makes to its own API, with a deadline. iOS gives up on a stalled request
// only after about a minute, which is a minute of spinner before the saved copy or the offline
// banner can take over. Imports only lib/apiBase, so the stores can use it without a cycle.
import { HEALTH_URL } from "@/lib/apiBase";

/** How long a request may take, body included, before it counts as no answer. Generous: a slow
 *  answer from a dev API or a busy server is still an answer. */
export const REQUEST_TIMEOUT_MS = 30_000;

/** `fetch` plus its body as text, aborted after `timeoutMs` or when `signal` aborts. Rejects
 *  either way, like a request that never reached the server. */
export const fetchText = async (
  url: string,
  init: RequestInit,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<{ res: Response; text: string }> => {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  const follow = () => abort.abort();
  if (signal?.aborted) abort.abort();
  else signal?.addEventListener("abort", follow);
  try {
    const res = await fetch(url, { ...init, signal: abort.signal });
    return { res, text: await res.text() };
  }
  finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", follow);
  }
};

/** One `GET /health` within `timeoutMs`. Any status counts: the question is whether a process
 *  is listening, not whether it is healthy. */
export const ping = async (timeoutMs: number): Promise<boolean> => {
  try {
    await fetchText(HEALTH_URL, { method: "GET" }, timeoutMs);
    return true;
  }
  catch {
    return false; // timed out, DNS failure, no route: the same answer here
  }
};
