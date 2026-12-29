import { Router } from "express";
import { recentRequests, reportClientError } from "../../controllers/diagnosticsController";
import { protect } from "../../middleware/authMiddleware";
import { clientErrorLimiter, userLimiter } from "../../middleware/rateLimiter";
import { validate } from "../../middleware/validate";
import { clientErrorSchemas } from "../../schemas/diagnosticsSchema";

// Neither route waits on the notice: one is the app's own fault log, the other the user's own
// log rows. The error report needs no token.
const router = Router();

router.post("/client-errors", clientErrorLimiter, validate(clientErrorSchemas), reportClientError);
router.get("/requests", protect, userLimiter, recentRequests);

export default router;
