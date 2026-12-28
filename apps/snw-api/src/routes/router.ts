import { Router } from "express";
import { snwGate } from "../middleware/snwGate";
import v1 from "./v1";

const router = Router();

// Every API route waits behind the gate: 503 `paused` until snw-api's database is open.
router.use("/v1", snwGate, v1);

export default router;
