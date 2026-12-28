import { Router } from "express";
import { putConsent } from "../../controllers/accountController";
import { protect } from "../../middleware/authMiddleware";
import { withIdempotency } from "../../middleware/idempotency";
import { validate } from "../../middleware/validate";
import { consentSchemas } from "../../schemas/accountSchema";

const router = Router();

router.put("/", protect, validate(consentSchemas), withIdempotency(), putConsent);

export default router;
