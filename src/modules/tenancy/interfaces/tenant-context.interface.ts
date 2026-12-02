import { TenantDatabaseDescriptor } from './tenant-database-descriptor.interface';

export interface TenantContext {
  tenantId: string;
  businessId: string;
  actorId: string;
  permissions: readonly string[];
  database: TenantDatabaseDescriptor;
}
