import { Router } from "express";
import { protect } from "../../middleware/authMiddleware";
import { validate } from "../../middleware/validate";
import { withIdempotency } from "../../middleware/idempotency";
import { createBudget, deleteBudget, listBudgets, updateBudget } from "../../controllers/budgetController";
import { createBudgetSchemas, deleteBudgetSchemas, listBudgetsSchemas, updateBudgetSchemas } from "../../schemas/budgetSchema";

const router = Router();

router.get("/", protect, validate(listBudgetsSchemas), listBudgets);
router.post("/", protect, validate(createBudgetSchemas), withIdempotency(), createBudget);
router.patch("/:id", protect, validate(updateBudgetSchemas), withIdempotency(), updateBudget);
router.delete("/:id", protect, validate(deleteBudgetSchemas), withIdempotency(), deleteBudget);

export default router;
