import { Router } from "express";
import { login, logout, refresh, register } from "../../controllers/authController";
import { authLimiter, refreshLimiter } from "../../middleware/rateLimiter";
import { validate } from "../../middleware/validate";
import { loginSchemas, logoutSchemas, refreshSchemas, registerSchemas } from "../../schemas/authSchema";

// `/auth/*` needs no access token. Sign-up and sign-in share the per-IP auth limiter.
const router = Router();

router.post("/register", authLimiter, validate(registerSchemas), register);
router.post("/login", authLimiter, validate(loginSchemas), login);
router.post("/refresh", refreshLimiter, validate(refreshSchemas), refresh);
router.post("/logout", refreshLimiter, validate(logoutSchemas), logout);

export default router;
