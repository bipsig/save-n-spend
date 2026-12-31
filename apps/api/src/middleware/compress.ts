import { gzip } from "node:zlib";
import type { Request, Response, NextFunction } from "express";

/** Below this a gzip header costs about what it saves. */
const MIN_BYTES = 1024;

/**
 * Gzips this route's JSON reply when the client asks for gzip in Accept-Encoding. For the few
 * big replies (the backup export, the investments report); the rest stay as they are.
 */
export const gzipJson = (req: Request, res: Response, next: NextFunction): void => {
    // Without the header, acceptsEncodings would take any encoding as acceptable.
    if (!req.headers["accept-encoding"] || req.acceptsEncodings("gzip", "identity") !== "gzip") return next();
    const json = res.json.bind(res);
    res.json = (body: unknown) => {
        const text = JSON.stringify(body);
        if (Buffer.byteLength(text) < MIN_BYTES) return json(body);
        gzip(text, (err, zipped) => {
            if (err) { json(body); return; }
            res.setHeader("Content-Encoding", "gzip");
            res.type("application/json").send(zipped);
        });
        return res;
    };
    res.vary("Accept-Encoding");
    next();
};
