import { Module } from '@nestjs/common';
import { TenantClusterCredentialsProvider } from './services/tenant-cluster-credentials.provider';
import { TenantConnectionManager } from './services/tenant-connection.manager';
import { TenantContextService } from './services/tenant-context.service';

@Module({
  providers: [
    TenantClusterCredentialsProvider,
    TenantConnectionManager,
    TenantContextService,
  ],
  exports: [TenantConnectionManager, TenantContextService],
})
export class TenancyModule {}
