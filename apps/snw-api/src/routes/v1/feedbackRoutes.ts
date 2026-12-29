import { Router } from "express";
import { createFeedback, getFeedback, listFeedback } from "../../controllers/feedbackController";
import { protect } from "../../middleware/authMiddleware";
import { withIdempotency } from "../../middleware/idempotency";
import { feedbackLimiter, userLimiter } from "../../middleware/rateLimiter";
import { requireConsent } from "../../middleware/requireConsent";
import { refuseBlockedReporter } from "../../middleware/userLists";
import { validate } from "../../middleware/validate";
import { createFeedbackSchemas, feedbackIdSchemas, listFeedbackSchemas } from "../../schemas/feedbackSchema";

// Behind the notice (ruling Q7): a report is data kept for a purpose the notice names.
const router = Router();

// The limiter after the key: a replay of a stored report gets its 201 back without using the allowance.
router.post("/", protect, requireConsent, refuseBlockedReporter, validate(createFeedbackSchemas), withIdempotency(), feedbackLimiter, createFeedback);
router.get("/", protect, requireConsent, userLimiter, validate(listFeedbackSchemas), listFeedback);
router.get("/:id", protect, requireConsent, userLimiter, validate(feedbackIdSchemas), getFeedback);

export default router;
