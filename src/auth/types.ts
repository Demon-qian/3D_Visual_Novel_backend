import type { Request } from 'express';
import type { SessionUser } from './auth.service';

export interface AuthenticatedRequest extends Request {
  user?: SessionUser;
}
