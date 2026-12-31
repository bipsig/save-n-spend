// Every fetch the app makes to its own API, with a deadline. iOS gives up on a stalled request
// only after about a minute, which is a minute of spinner before the saved copy or the offline
// banner can take over. Imports only lib/apiBase, so the stores can use it without a cycle.
import { HEALTH_URL } from "@/lib/apiBase";

/** How long a request may take, body included, before it counts as no answer. Generous: a slow
 *  answer from a dev API or a busy server is still an answer. */
export const REQUEST_TIMEOUT_MS = 30_000;

/** For an upload as large as the server takes: a restore (25 MB) or a trip import (10 MB). Past
 *  30 s a slow link could give up on a restore the server goes on to commit. */
export const UPLOAD_TIMEOUT_MS = 120_000;

/** An Error with a DOMException's name: Hermes has no DOMException, and building one in the
 *  timer threw instead of rejecting (gaps row 337). Callers read `.name`. */
const named = (message: string, name: string): Error => Object.assign(new Error(message), { name });

/** `fetch` plus its body as text, aborted after `timeoutMs` or when `signal` aborts. Rejects
 *  either way, like a request that never reached the server, even if the fetch itself ignores
 *  the abort. */
export const fetchText = async (
  url: string,
  init: RequestInit,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<{ res: Response; text: string }> => {
  const abort = new AbortController();
  let stop: (reason: unknown) => void = () => {};
  const stopped = new Promise<never>((_resolve, reject) => { stop = reject; });
  stopped.catch(() => {});
  const end = (reason: unknown) => {
    abort.abort(reason);
    stop(reason);
  };
  const timer = setTimeout(() => end(named("The request timed out.", "TimeoutError")), timeoutMs);
  const follow = () => end(signal?.reason ?? named("The operation was aborted.", "AbortError"));
  if (signal?.aborted) follow();
  else signal?.addEventListener("abort", follow);
  const work = (async () => {
    const res = await fetch(url, { ...init, signal: abort.signal });
    return { res, text: await res.text() };
  })();
  work.catch(() => {}); // settles after the deadline won, with no one waiting
  try {
    return await Promise.race([work, stopped]);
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
