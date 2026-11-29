import { SetMetadata } from '@nestjs/common';
import { Permission } from '../../../domain/types/role.types';

export const REQUIRED_PERMISSION_KEY = 'requiredPermission';
export const RequirePermission = (permission: Permission) =>
  SetMetadata(REQUIRED_PERMISSION_KEY, permission);
