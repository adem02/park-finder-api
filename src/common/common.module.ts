import { Global, Module } from '@nestjs/common';
import { AppLogger } from './logger/app-logger.service';
import { CatchEverythingFilter } from './filters/CatchEverything.filter';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { DomainExceptionFilter } from './filters/DomainException.filter';
import { AuthGuard } from '../modules/auth/guards/JwtAuth.guard';
import { AuthModule } from '../modules/auth/auth.module';
import {
  APP_LOGGER,
  CAPABILITY_REPOSITORY,
  TRANSACTION_RUNNER,
  USER_ROLE_REPOSITORY,
} from './constants/injection-tokens.constants';
import { DrizzleTransactionRunner } from '../infrastructure/orm/drizzle/DrizzleTransactionRunner';
import { PermissionGuard } from '../modules/auth/guards/Permission.guard';
import { ResolveActorUseCase } from '../application/auth/ResolveActor.use-case';
import { DrizzleCapabilityRepository } from '../infrastructure/orm/repositories/DrizzleCapability.repository';
import { DrizzleUserRoleRepository } from '../infrastructure/orm/repositories/DrizzleUserRole.repository';
import { ThrottlerGuard } from '@nestjs/throttler';

@Global()
@Module({
  imports: [AuthModule],
  providers: [
    AppLogger,
    { provide: APP_LOGGER, useClass: AppLogger },
    { provide: USER_ROLE_REPOSITORY, useClass: DrizzleUserRoleRepository },
    { provide: CAPABILITY_REPOSITORY, useClass: DrizzleCapabilityRepository },
    { provide: TRANSACTION_RUNNER, useClass: DrizzleTransactionRunner },
    ResolveActorUseCase,
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PermissionGuard,
    },
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_FILTER,
      useClass: CatchEverythingFilter,
    },
    {
      provide: APP_FILTER,
      useClass: DomainExceptionFilter,
    },
  ],
  exports: [
    AppLogger,
    APP_LOGGER,
    ResolveActorUseCase,
    USER_ROLE_REPOSITORY,
    CAPABILITY_REPOSITORY,
    TRANSACTION_RUNNER,
  ],
})
export class CommonModule {}
