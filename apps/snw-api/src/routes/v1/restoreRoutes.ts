import { Router } from "express";
import { postRestore } from "../../controllers/restoreController";
import { protect } from "../../middleware/authMiddleware";
import { withIdempotency } from "../../middleware/idempotency";
import { restoreLimiter } from "../../middleware/rateLimiter";
import { requireConsent } from "../../middleware/requireConsent";
import { validate } from "../../middleware/validate";
import { restoreSchemas } from "../../schemas/restoreSchema";

// The body may be up to 10 MB: app.ts parses this path with its own limit (RESTORE_PATH).
const router = Router();

router.post("/", protect, requireConsent, restoreLimiter, validate(restoreSchemas), withIdempotency(), postRestore);

export default router;
