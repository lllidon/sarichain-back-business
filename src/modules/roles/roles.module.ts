import { Module } from '@nestjs/common';
import { CoreIntegrationModule } from '../core-integration/core-integration.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import { BusinessRolesController } from './roles.controller';
import { BusinessRolesService } from './roles.service';

@Module({
  imports: [CoreIntegrationModule, TenancyModule],
  controllers: [BusinessRolesController],
  providers: [BusinessRolesService],
})
export class BusinessRolesModule {}
