import { Router } from 'express';
import { changePassword, login, logout, me, refresh, register } from '../../controllers/authController';
import { protect } from '../../middleware/authMiddleware';
import { authIpLimiter, authLimiter, changePasswordLimiter, refreshLimiter } from '../../middleware/rateLimiter';
import { validate } from '../../middleware/validate';
import { changePasswordSchemas, loginSchemas, logoutSchemas, refreshSchemas, registerSchemas } from '../../schemas/authSchema';

const router = Router();

router.post ('/register', authIpLimiter, authLimiter, validate(registerSchemas), register);
router.post ('/login', authIpLimiter, authLimiter, validate(loginSchemas), login);
// No access token on refresh and logout: the one the phone holds may have run out.
router.post ('/refresh', refreshLimiter, validate(refreshSchemas), refresh);
router.post ('/logout', refreshLimiter, validate(logoutSchemas), logout);
router.get ('/me', protect, me);
router.post ('/change-password', protect, changePasswordLimiter, validate(changePasswordSchemas), changePassword);

export default router;
