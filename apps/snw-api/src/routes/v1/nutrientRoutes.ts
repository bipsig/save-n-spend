import { Router } from "express";
import { getNutrientDays, getNutrientTop, putTargets } from "../../controllers/nutrientController";
import { dataRoute } from "../../middleware/dataRoute";
import { withIdempotency } from "../../middleware/idempotency";
import { validate } from "../../middleware/validate";
import { nutrientDaysSchemas, nutrientTopSchemas, putNutrientTargetsSchemas } from "../../schemas/nutrientSchema";

const router = Router();
router.use(dataRoute);
router.get("/days", validate(nutrientDaysSchemas), getNutrientDays);
router.get("/top", validate(nutrientTopSchemas), getNutrientTop);

export default router;

/** PUT /nutrient-targets: apart from /goals, so an older app's goal save can't wipe them (design 6). */
export const nutrientTargetRoutes = Router();
nutrientTargetRoutes.use(dataRoute);
nutrientTargetRoutes.put("/", validate(putNutrientTargetsSchemas), withIdempotency(), putTargets);
