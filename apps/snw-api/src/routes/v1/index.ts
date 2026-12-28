import { Router } from "express";
import authRoutes from "./authRoutes";
import consentRoutes from "./consentRoutes";
import meRoutes from "./meRoutes";

// `/snw/api/v1/...`: one line per area, each area's routes in its own file.
const router = Router();

router.use("/auth", authRoutes);
router.use("/me", meRoutes);
router.use("/consent", consentRoutes);

export default router;
