import {
  createParamDecorator,
  ExecutionContext,
  InternalServerErrorException,
} from '@nestjs/common';
import { Request } from 'express';
import { ActorVO } from '../../../domain/value-objects/Actor.vo';

/** The actor resolved by PermissionGuard: only on routes that declare @RequirePermission. */
export const CurrentActor = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ActorVO => {
    const { actor } = ctx.switchToHttp().getRequest<Request>();
    if (!actor) {
      throw new InternalServerErrorException(
        '@CurrentActor() used on a route without @RequirePermission',
      );
    }

    return actor;
  },
);
