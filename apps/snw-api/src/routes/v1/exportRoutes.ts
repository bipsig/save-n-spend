import { Router } from "express";
import { getExport } from "../../controllers/exportController";
import { dataRoute } from "../../middleware/dataRoute";
import { exportLimiter } from "../../middleware/rateLimiter";
import { validate } from "../../middleware/validate";
import { exportSchemas } from "../../schemas/exportSchema";

const router = Router();

router.get("/", dataRoute, exportLimiter, validate(exportSchemas), getExport);

export default router;
