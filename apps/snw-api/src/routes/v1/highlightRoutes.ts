import { Router } from "express";
import { listHighlights } from "../../controllers/highlightController";
import { dataRoute } from "../../middleware/dataRoute";

// GET /day's chain: it reads entries, so it waits on the current notice. No query, no idempotency.
const router = Router();
router.use(dataRoute);
router.get("/", listHighlights);

export default router;
