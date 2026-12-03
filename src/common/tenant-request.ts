import { Connection } from 'mongoose';
import { TenantDatabaseDescriptor } from '../modules/tenancy/interfaces/tenant-database-descriptor.interface';

export interface BusinessActor {
  id: string;
  name: string;
  username: string;
  role: string;
  roleName?: string;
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
