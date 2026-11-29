import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { DecodedToken } from '../../../application/types/auth.types';
import { ResolveActorUseCase } from '../../../application/auth/ResolveActor.use-case';
import { Permission } from '../../../domain/types/role.types';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { REQUIRED_PERMISSION_KEY } from '../decorators/require-permission.decorator';

/** Team routes live under these prefixes: there, a route that declares no permission is refused. */
const TEAM_ROUTE = /^\/(moderation|admin)(\/|$)/;

/**
 * Runs after AuthGuard on every route. Reads the role from the database on each protected request
 * (never from the JWT), so a removed role takes effect at once. Ordinary routes cost no query.
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly resolveActor: ResolveActorUseCase,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const required = this.reflector.getAllAndOverride<Permission | undefined>(
      REQUIRED_PERMISSION_KEY,
      targets,
    );

    if (!required) {
      if (TEAM_ROUTE.test(request.path)) throw new ForbiddenException();
      return true;
    }

    const user = request.user as DecodedToken | undefined;
    if (!user) throw new ForbiddenException();
    const actor = await this.resolveActor.execute({ userId: user.userId });
    if (!actor.can(required)) throw new ForbiddenException();

    request.actor = actor;
    return true;
  }
}
