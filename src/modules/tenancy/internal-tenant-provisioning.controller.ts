import { BadRequestException, Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { TenantConnectionManager } from './services/tenant-connection.manager';
import { TenantBootstrapService } from './tenant-bootstrap.service';
import { CoreProvisioningGuard } from './core-provisioning.guard';
import { ProvisionTenantDto } from './provision-tenant.dto';

@ApiExcludeController()
@Controller('internal/tenants')
@UseGuards(CoreProvisioningGuard)
export class InternalTenantProvisioningController {
  constructor(
    private readonly connections: TenantConnectionManager,
    private readonly bootstrap: TenantBootstrapService,
  ) {}

  @Post('provision')
  async provision(@Body() input: ProvisionTenantDto) {
    if (input.tenantId !== input.businessId || input.databaseName !== 'dehaat_' + input.businessCode) {
      throw new BadRequestException('Tenant database descriptor is inconsistent.');
    }
    const connection = await this.connections.getTenantConnection({
      tenantId: input.tenantId,
      businessId: input.businessId,
      clusterId: input.clusterId,
      databaseName: input.databaseName,
      schemaVersion: input.schemaVersion ?? 1,
      businessCode: input.businessCode,
    });
    await this.bootstrap.ensure(connection, input.business.name, input.businessCode);
    return { success: true, tenantId: input.tenantId, businessCode: input.businessCode, databaseName: input.databaseName };
  }
}
