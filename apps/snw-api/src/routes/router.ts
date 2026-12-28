import { Router } from "express";
import { getStatus } from "../controllers/dayController";
import { snwGate } from "../middleware/snwGate";
import v1 from "./v1";

const router = Router();

// The one route outside the gate: it says whether the rest is available.
router.get("/v1/status", getStatus);
// Everything else waits behind the gate: 503 `paused` until snw-api's database is open.
router.use("/v1", snwGate, v1);

export default router;
