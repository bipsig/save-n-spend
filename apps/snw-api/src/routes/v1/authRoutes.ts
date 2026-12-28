import { Router } from "express";
import { login, logout, refresh, register } from "../../controllers/authController";
import { changePassword } from "../../controllers/accountController";
import { protect } from "../../middleware/authMiddleware";
import { authLimiter, refreshLimiter } from "../../middleware/rateLimiter";
import { validate } from "../../middleware/validate";
import { loginSchemas, logoutSchemas, refreshSchemas, registerSchemas } from "../../schemas/authSchema";
import { changePasswordSchemas } from "../../schemas/accountSchema";

// `/auth/*` needs no access token except change-password. None of it waits on consent.
const router = Router();

router.post("/register", authLimiter, validate(registerSchemas), register);
router.post("/login", authLimiter, validate(loginSchemas), login);
router.post("/refresh", refreshLimiter, validate(refreshSchemas), refresh);
router.post("/logout", refreshLimiter, validate(logoutSchemas), logout);
router.post("/change-password", authLimiter, protect, validate(changePasswordSchemas), changePassword);

export default router;
