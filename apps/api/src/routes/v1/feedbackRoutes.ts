import { Router } from "express";
import { protect } from "../../middleware/authMiddleware";
import { validate } from "../../middleware/validate";
import { withIdempotency } from "../../middleware/idempotency";
import { feedbackLimiter } from "../../middleware/rateLimiter";
import { refuseBlockedReporter } from "../../middleware/userLists";
import { createFeedback, getFeedback, listFeedback } from "../../controllers/feedbackController";
import { createFeedbackSchemas, feedbackIdSchemas, listFeedbackSchemas } from "../../schemas/feedbackSchema";

const router = Router();

router.post("/", protect, refuseBlockedReporter, feedbackLimiter, validate(createFeedbackSchemas), withIdempotency(), createFeedback);
router.get("/", protect, validate(listFeedbackSchemas), listFeedback);
router.get("/:id", protect, validate(feedbackIdSchemas), getFeedback);

export default router;
