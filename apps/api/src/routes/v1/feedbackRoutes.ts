import { Router } from "express";
import { protect } from "../../middleware/authMiddleware";
import { validate } from "../../middleware/validate";
import { withIdempotency } from "../../middleware/idempotency";
import { feedbackLimiter } from "../../middleware/rateLimiter";
import { refuseBlockedReporter } from "../../middleware/userLists";
import { createFeedback, getFeedback, listFeedback } from "../../controllers/feedbackController";
import { createFeedbackSchemas, feedbackIdSchemas, listFeedbackSchemas } from "../../schemas/feedbackSchema";

const router = Router();

// The limiter after the key: a replay of a stored report gets its 201 back without using the allowance.
router.post("/", protect, refuseBlockedReporter, validate(createFeedbackSchemas), withIdempotency(), feedbackLimiter, createFeedback);
router.get("/", protect, validate(listFeedbackSchemas), listFeedback);
router.get("/:id", protect, validate(feedbackIdSchemas), getFeedback);

export default router;
