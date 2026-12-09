import { Router } from "express";
import { protect } from "../../middleware/authMiddleware";
import { listCover } from "../../controllers/coverController";

const router = Router();

router.get("/", protect, listCover);

export default router;
