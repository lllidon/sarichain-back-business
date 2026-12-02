import { Connection } from 'mongoose';
import { TenantDatabaseDescriptor } from '../modules/tenancy/interfaces/tenant-database-descriptor.interface';
import { BusinessRole } from '../modules/auth/access';

export interface BusinessActor {
  id: string;
  name: string;
  username: string;
  role: BusinessRole;
  permissions: readonly string[];
  sessionId: string;
}

export interface TenantRequest {
  headers: { authorization?: string };
  tenant: TenantDatabaseDescriptor;
  tenantConnection: Connection;
  actor: BusinessActor;
  body: unknown;
  params: Record<string, string>;
  query: Record<string, string | undefined>;
}
