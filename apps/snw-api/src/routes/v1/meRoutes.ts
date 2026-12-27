import { Router } from "express";
import { getMe } from "../../controllers/authController";
import { protect } from "../../middleware/authMiddleware";

const router = Router();

router.get("/", protect, getMe);

export default router;
