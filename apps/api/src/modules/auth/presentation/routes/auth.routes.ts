import { Router } from 'express';
import { container } from 'tsyringe';
import { AuthController } from '../controllers/AuthController';
import { validate } from '../../../../presentation/middleware/validate';
import { authGuard } from '../../../../presentation/middleware/authGuard';
import { loginSchema, refreshSchema, changePasswordSchema } from '@pos-final/validation';
import { loginRateLimiter, refreshRateLimiter } from '../../../../presentation/middleware/rateLimit';

const router = Router();
const controller = container.resolve(AuthController);

router.post('/login', loginRateLimiter, validate(loginSchema), controller.login);
router.post('/refresh', refreshRateLimiter, validate(refreshSchema), controller.refresh);
router.put('/password', authGuard, validate(changePasswordSchema), controller.changePassword);
router.post('/logout', authGuard, controller.logout);
router.get('/me', authGuard, controller.me);

export { router as authRouter };
