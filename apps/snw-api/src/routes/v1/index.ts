import { Router } from "express";
import authRoutes from "./authRoutes";
import meRoutes from "./meRoutes";

// `/snw/api/v1/...`: one line per area, each area's routes in its own file.
const router = Router();

router.use("/auth", authRoutes);
router.use("/me", meRoutes);

export default router;
