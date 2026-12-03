import { Module } from '@nestjs/common';
import { CoreIntegrationModule } from '../core-integration/core-integration.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import { BusinessUsersController } from './users.controller';
import { BusinessUsersService } from './users.service';

@Module({
  imports: [CoreIntegrationModule, TenancyModule],
  controllers: [BusinessUsersController],
  providers: [BusinessUsersService],
})
export class BusinessUsersModule {}
