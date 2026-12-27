import { Router } from "express";
import foodRoutes from "./foodRoutes";

// `/snw/api/v1/...`: one line per area, each area's routes in its own file.
const router = Router();

router.use("/foods", foodRoutes);

export default router;
