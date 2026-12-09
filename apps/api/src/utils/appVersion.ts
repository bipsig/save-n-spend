import type { Request } from "express";

/** The app's version from `X-App-Version` ("2.8.9"), as numbers, or null when it sent none. */
const versionOf = (req: Request): number[] | null => {
    const raw = req.header("x-app-version");
    const m = raw ? /^(\d+)\.(\d+)\.(\d+)/.exec(raw) : null;
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};

/** Whether the request comes from an app at `min` or later. No header counts as older: it is
 *  the safe reading for a client that may not know what's new. */
export const appAtLeast = (req: Request, min: [number, number, number]): boolean => {
    const v = versionOf(req);
    if (!v) return false;
    for (let i = 0; i < 3; i++) if (v[i] !== min[i]) return v[i] > min[i];
    return true;
};
