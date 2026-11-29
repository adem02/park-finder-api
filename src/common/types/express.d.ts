import { DecodedToken } from '../../application/types/auth.types';
import { ActorVO } from '../../domain/value-objects/Actor.vo';

declare global {
  namespace Express {
    interface Request {
      user?: DecodedToken;
      /** Set by the request logging middleware, also sent back in X-Request-Id. */
      requestId?: string;
      /** Set by PermissionGuard on routes that declare @RequirePermission. */
      actor?: ActorVO;
    }
  }
}
