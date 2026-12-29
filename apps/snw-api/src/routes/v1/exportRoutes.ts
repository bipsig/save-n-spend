import { Router } from "express";
import { getExport, getReport } from "../../controllers/exportController";
import { protect } from "../../middleware/authMiddleware";
import { exportLimiter, userLimiter } from "../../middleware/rateLimiter";
import { validate } from "../../middleware/validate";
import { exportSchemas, reportSchemas } from "../../schemas/exportSchema";

// dataRoute without requireConsent: a copy of your data stays open while a newer notice waits,
// like reading and deleting the account (SNW-31).
const router = Router();

router.get("/", protect, userLimiter, exportLimiter, validate(exportSchemas), getExport);
// The PDF report's figures (SNW-60): the same chain and the same hourly allowance as the file.
router.get("/report", protect, userLimiter, exportLimiter, validate(reportSchemas), getReport);

export default router;
