import { Router } from "express";
import { getExport } from "../../controllers/exportController";
import { protect } from "../../middleware/authMiddleware";
import { exportLimiter, userLimiter } from "../../middleware/rateLimiter";
import { validate } from "../../middleware/validate";
import { exportSchemas } from "../../schemas/exportSchema";

// dataRoute without requireConsent: a copy of your data stays open while a newer notice waits,
// like reading and deleting the account (SNW-31).
const router = Router();

router.get("/", protect, userLimiter, exportLimiter, validate(exportSchemas), getExport);

export default router;
