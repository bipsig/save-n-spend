import { Router } from "express";
import { getTriage, listTriage, markFixed, updateTriage } from "../../controllers/triageController";
import { protect } from "../../middleware/authMiddleware";
import { requireTriage } from "../../middleware/userLists";
import { validate } from "../../middleware/validate";
import { triageFixedSchemas, triageIdSchemas, triageListSchemas, triageUpdateSchemas } from "../../schemas/triageSchema";

const router = Router();

router.get("/feedback", protect, requireTriage, validate(triageListSchemas), listTriage);
// Before "/feedback/:id", so "fixed" is never read as an id.
router.post("/feedback/fixed", protect, requireTriage, validate(triageFixedSchemas), markFixed);
router.get("/feedback/:id", protect, requireTriage, validate(triageIdSchemas), getTriage);
router.patch("/feedback/:id", protect, requireTriage, validate(triageUpdateSchemas), updateTriage);

export default router;
