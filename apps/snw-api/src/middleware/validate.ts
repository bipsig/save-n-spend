import type { NextFunction, Request, RequestHandler, Response } from "express";
import { parseOptions, z } from "../schemas/z";
import { AppError } from "../utils/AppError";
import { notFound } from "../utils/messages";
import { thingInPath } from "./errorHandler";

type Schemas = { params?: z.ZodType; query?: z.ZodType; body?: z.ZodType };

/** What `validate(schemas)` puts on `req.valid`: `const { body } = req.valid as Valid<typeof s>`. */
export type Valid<S extends Schemas> = {
    params: S["params"] extends z.ZodType ? z.output<S["params"]> : undefined;
    query: S["query"] extends z.ZodType ? z.output<S["query"]> : undefined;
    body: S["body"] extends z.ZodType ? z.output<S["body"]> : undefined;
};

const isDefaultObject = (s: z.ZodType): s is z.ZodObject => s instanceof z.ZodObject && s._zod.def.catchall === undefined;

const invalid = (error: z.ZodError): AppError => {
    const issues = error.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message }));
    return new AppError(400, issues[0]?.message ?? "A value isn't valid", { code: "invalid_input", issues });
};

/**
 * Checks the path, query and body before the handler runs (so before any database read). Put it
 * after `protect`. Parsed values go on `req.valid`.
 *
 * - Path: any failure answers 404 `not_found` (a malformed id is the same as a missing one).
 * - Query: unknown parameters are dropped.
 * - Body: a missing body is `{}`; a plain object schema is made strict, so unknown fields are refused.
 */
export const validate = <S extends Schemas>(schemas: S): RequestHandler => {
    const query = schemas.query instanceof z.ZodObject ? schemas.query.strip() : schemas.query;
    const body = schemas.body && isDefaultObject(schemas.body) ? schemas.body.strict() : schemas.body;
    return (req: Request, _res: Response, next: NextFunction) => {
        const valid: Record<string, unknown> = {};
        if (schemas.params) {
            const r = schemas.params.safeParse(req.params, parseOptions);
            if (!r.success) return next(AppError.notFound(notFound(thingInPath(req.originalUrl))));
            valid.params = r.data;
        }
        if (query) {
            const r = query.safeParse(req.query, parseOptions);
            if (!r.success) return next(invalid(r.error));
            valid.query = r.data;
        }
        if (body) {
            const r = body.safeParse(req.body ?? {}, parseOptions);
            if (!r.success) return next(invalid(r.error));
            valid.body = r.data;
        }
        req.valid = valid as Request["valid"];
        next();
    };
};
