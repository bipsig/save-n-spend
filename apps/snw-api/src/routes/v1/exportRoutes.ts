import { Router } from "express";
import { getExport, getReport, getReportSize } from "../../controllers/exportController";
import { protect } from "../../middleware/authMiddleware";
import { exportLimiter, userLimiter } from "../../middleware/rateLimiter";
import { validate } from "../../middleware/validate";
import { exportSchemas, reportSchemas, reportSizeSchemas } from "../../schemas/exportSchema";

// dataRoute without requireConsent: a copy of your data stays open while a newer notice waits,
// like reading and deleting the account (SNW-31).
const router = Router();

router.get("/", protect, userLimiter, exportLimiter, validate(exportSchemas), getExport);
// The PDF report's figures (SNW-60): the same chain and the same hourly allowance as the file.
router.get("/report", protect, userLimiter, exportLimiter, validate(reportSchemas), getReport);
// The sheet's page line: counts only, so it takes the ordinary read allowance, not the export's.
router.get("/report/size", protect, userLimiter, validate(reportSizeSchemas), getReportSize);

export default router;
