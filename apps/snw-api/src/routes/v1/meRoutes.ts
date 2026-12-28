import { Router } from "express";
import { getMe } from "../../controllers/authController";
import { deleteMe, patchMe } from "../../controllers/accountController";
import { protect } from "../../middleware/authMiddleware";
import { withIdempotency } from "../../middleware/idempotency";
import { authLimiter } from "../../middleware/rateLimiter";
import { requireConsent } from "../../middleware/requireConsent";
import { validate } from "../../middleware/validate";
import { deleteMeSchemas, mePatchSchemas } from "../../schemas/accountSchema";

// GET and DELETE stay open while a newer notice waits, so the person can read the account or leave.
const router = Router();

router.get("/", protect, getMe);
router.patch("/", protect, requireConsent, validate(mePatchSchemas), withIdempotency(), patchMe);
router.delete("/", authLimiter, protect, validate(deleteMeSchemas), deleteMe);

export default router;
