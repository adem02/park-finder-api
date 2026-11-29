import { RoleVO } from '../../domain/value-objects/Role.vo';

export interface UserRoleRepository {
  findRoleOf(userId: string): Promise<RoleVO>;
}
