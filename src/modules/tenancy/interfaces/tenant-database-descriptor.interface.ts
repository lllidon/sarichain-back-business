/**
 * This descriptor must be produced by the trusted Core Tenant Registry
 * integration. Never populate it directly from untrusted request fields.
 */
export interface TenantDatabaseDescriptor {
  tenantId: string;
  businessId: string;
  businessCode?: string;
  clusterId: string;
  databaseName: string;
  schemaVersion?: number;
  business?: { coreMemberId: string; name?: string; phone?: string; email?: string; code?: string };
}
