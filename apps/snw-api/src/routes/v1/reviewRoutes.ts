import { Router } from "express";
import { getWeek } from "../../controllers/reviewController";
import { dataRoute } from "../../middleware/dataRoute";
import { validate } from "../../middleware/validate";
import { weekReviewSchemas } from "../../schemas/reviewSchema";

// GET /day's chain: it reads entries, so it waits on the current notice. A read: no idempotency.
const router = Router();
router.use(dataRoute);
router.get("/week", validate(weekReviewSchemas), getWeek);

export default router;
