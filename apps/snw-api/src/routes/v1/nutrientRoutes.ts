import { Router } from "express";
import { getNutrientDays } from "../../controllers/nutrientController";
import { dataRoute } from "../../middleware/dataRoute";
import { validate } from "../../middleware/validate";
import { nutrientDaysSchemas } from "../../schemas/nutrientSchema";

const router = Router();
router.use(dataRoute);
router.get("/days", validate(nutrientDaysSchemas), getNutrientDays);

export default router;
