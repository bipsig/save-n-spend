import { Router } from 'express';
import { changePassword, login, logout, me, refresh, register, startSessionFromToken } from '../../controllers/authController';
import { protect } from '../../middleware/authMiddleware';
import { authLimiter, refreshLimiter } from '../../middleware/rateLimiter';
import { validate } from '../../middleware/validate';
import { changePasswordSchemas, loginSchemas, logoutSchemas, refreshSchemas, registerSchemas, startSessionSchemas } from '../../schemas/authSchema';

const router = Router();

router.post ('/register', authLimiter, validate(registerSchemas), register);
router.post ('/login', authLimiter, validate(loginSchemas), login);
// No access token on refresh and logout: the one the phone holds may have run out.
router.post ('/refresh', refreshLimiter, validate(refreshSchemas), refresh);
router.post ('/logout', refreshLimiter, validate(logoutSchemas), logout);
router.post ('/session', refreshLimiter, protect, validate(startSessionSchemas), startSessionFromToken);
router.get ('/me', protect, me);
// Rate-limited like login: it takes the current password, so it is one more
// place a wrong guess can be tried.
router.post ('/change-password', authLimiter, protect, validate(changePasswordSchemas), changePassword);

export default router;
