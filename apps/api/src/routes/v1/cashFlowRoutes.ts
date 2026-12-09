import { Router } from "express";
import { protect } from "../../middleware/authMiddleware";
import { validate } from "../../middleware/validate";
import { withIdempotency } from "../../middleware/idempotency";
import { cashFlow, createIncome, deleteIncome, listIncome, updateIncome } from "../../controllers/cashFlowController";
import { cashFlowSchemas, createIncomeSchemas, incomeIdSchemas, updateIncomeSchemas } from "../../schemas/cashFlowSchema";

const router = Router();

router.get("/", protect, validate(cashFlowSchemas), cashFlow);
router.get("/income", protect, listIncome);
router.post("/income", protect, validate(createIncomeSchemas), withIdempotency(), createIncome);
router.patch("/income/:id", protect, validate(updateIncomeSchemas), withIdempotency(), updateIncome);
router.delete("/income/:id", protect, validate(incomeIdSchemas), withIdempotency(), deleteIncome);

export default router;
