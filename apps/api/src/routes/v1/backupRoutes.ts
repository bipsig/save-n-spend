import express, { Router } from "express";
import { protect } from "../../middleware/authMiddleware";
import { gzipJson } from "../../middleware/compress";
import { backupLimiter, restoreLimiter } from "../../middleware/rateLimiter";
import { validate } from "../../middleware/validate";
import { withIdempotency } from "../../middleware/idempotency";
import { getBackup, restoreBackup } from "../../controllers/backupController";
import { restoreSchemas } from "../../schemas/backupSchema";

// The body is a whole export, so up to 25 MB. It is read here, once the sign-in and the
// hourly allowance have passed; app.ts leaves it unread.
const restoreJson = express.json({ limit: "25mb" });
const router = Router();

router.get("/", protect, backupLimiter, gzipJson, getBackup);
// The limiter after protect, so requests without a valid session don't use up the hour's
// restores.
router.post("/restore", protect, restoreLimiter, restoreJson, validate(restoreSchemas), withIdempotency({ money: true }), restoreBackup);

export default router;
