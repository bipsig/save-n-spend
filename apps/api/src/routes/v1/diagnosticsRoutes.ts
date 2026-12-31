import { Router } from "express";
import { protect } from "../../middleware/authMiddleware";
import { clientErrorLimiter } from "../../middleware/rateLimiter";
import { validate } from "../../middleware/validate";
import { recentRequests, reportClientError } from "../../controllers/diagnosticsController";
import { clientErrorSchemas } from "../../schemas/diagnosticsSchema";

const router = Router();

router.post("/client-errors", clientErrorLimiter, validate(clientErrorSchemas), reportClientError);
router.get("/requests", protect, recentRequests);

export default router;
