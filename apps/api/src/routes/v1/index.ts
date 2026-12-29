import { Router } from 'express';
import authRoutes from './authRoutes';
import userRoutes from './userRoutes'
import accountRoutes from "./accountRoutes";
import categoryRoutes from "./categoryRoutes";
import transactionRoutes from "./transactionRoutes";
import dashboardRoutes from "./dashboardRoutes";
import budgetRoutes from "./budgetRoutes";
import billRoutes from "./billRoutes";
import goalRoutes from "./goalRoutes";
import insightsRoutes from "./insightsRoutes";
import notificationRoutes from "./notificationRoutes";
import highlightRoutes from "./highlightRoutes";
import backupRoutes from "./backupRoutes";
import reviewRoutes from "./reviewRoutes";
import investmentRoutes from "./investmentRoutes";
import recurringRoutes from "./recurringRoutes";
import cashFlowRoutes from "./cashFlowRoutes";
import diagnosticsRoutes from "./diagnosticsRoutes";
import tripRoutes from "./tripRoutes";
import coverRoutes from "./coverRoutes";
import feedbackRoutes from "./feedbackRoutes";

const router = Router();

router.use ('/auth', authRoutes);
router.use ('/users', userRoutes);
router.use ('/accounts', accountRoutes);
router.use ('/categories', categoryRoutes);
router.use ('/transactions', transactionRoutes);
router.use ('/dashboard', dashboardRoutes);
router.use ('/budgets', budgetRoutes);
router.use ('/bills', billRoutes);
router.use ('/goals', goalRoutes);
router.use ('/insights', insightsRoutes);
router.use ('/notifications', notificationRoutes);
router.use ('/highlights', highlightRoutes);
router.use ('/backup', backupRoutes);
router.use ('/reviews', reviewRoutes);
router.use ('/investments', investmentRoutes);
router.use ('/recurring', recurringRoutes);
router.use ('/cash-flow', cashFlowRoutes);
router.use ('/diagnostics', diagnosticsRoutes);
router.use ('/trips', tripRoutes);
router.use ('/cover', coverRoutes);
router.use ('/feedback', feedbackRoutes);

export default router;