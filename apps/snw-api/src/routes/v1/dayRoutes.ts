import { Router } from "express";
import * as c from "../../controllers/dayController";
import { dataRoute } from "../../middleware/dataRoute";
import { withIdempotency } from "../../middleware/idempotency";
import { validate } from "../../middleware/validate";
import { daySchemas, listWeightSchemas, monthSchemas, putGoalsSchemas, putWaterSchemas, putWeightSchemas, weightDaySchemas } from "../../schemas/daySchema";

export const dayRoutes = Router();
dayRoutes.use(dataRoute);
dayRoutes.get("/", validate(daySchemas), c.getDay);
dayRoutes.get("/month", validate(monthSchemas), c.getMonth);

export const weightRoutes = Router();
weightRoutes.use(dataRoute);
weightRoutes.get("/", validate(listWeightSchemas), c.listWeights);
weightRoutes.put("/:day", validate(putWeightSchemas), withIdempotency(), c.putWeight);
weightRoutes.delete("/:day", validate(weightDaySchemas), c.deleteWeight);

export const waterRoutes = Router();
waterRoutes.use(dataRoute);
waterRoutes.put("/:day", validate(putWaterSchemas), withIdempotency(), c.putWater);

export const goalRoutes = Router();
goalRoutes.use(dataRoute);
goalRoutes.put("/", validate(putGoalsSchemas), withIdempotency(), c.putGoals);
