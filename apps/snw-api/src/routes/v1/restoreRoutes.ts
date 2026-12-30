import express, { Router } from "express";
import { postRestore } from "../../controllers/restoreController";
import { protect } from "../../middleware/authMiddleware";
import { withIdempotency } from "../../middleware/idempotency";
import { restoreLimiter } from "../../middleware/rateLimiter";
import { requireConsent } from "../../middleware/requireConsent";
import { validate } from "../../middleware/validate";
import { restoreSchemas } from "../../schemas/restoreSchema";

// The body is a whole export, so up to 10 MB (a heavy year is about 1 MB). It is read here,
// once the sign-in, the notice and the hourly allowance have passed; app.ts leaves it unread.
const restoreJson = express.json({ limit: "10mb" });
const router = Router();

router.post("/", protect, requireConsent, restoreLimiter, restoreJson, validate(restoreSchemas), withIdempotency(), postRestore);

export default router;
