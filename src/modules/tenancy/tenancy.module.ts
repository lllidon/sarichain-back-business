import { Module } from '@nestjs/common';
import { CoreProvisioningGuard } from './core-provisioning.guard';
import { InternalTenantProvisioningController } from './internal-tenant-provisioning.controller';
import { TenantClusterCredentialsProvider } from './services/tenant-cluster-credentials.provider';
import { TenantConnectionManager } from './services/tenant-connection.manager';
import { TenantContextService } from './services/tenant-context.service';
import { TenantBootstrapService } from './tenant-bootstrap.service';

@Module({
  controllers: [InternalTenantProvisioningController],
  providers: [
    CoreProvisioningGuard,
    TenantBootstrapService,
    TenantClusterCredentialsProvider,
    TenantConnectionManager,
    TenantContextService,
  ],
  exports: [TenantConnectionManager, TenantContextService],
})
export class TenancyModule {}
