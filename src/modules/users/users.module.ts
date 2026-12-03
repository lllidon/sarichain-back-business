import { Module } from '@nestjs/common';
import { CoreIntegrationModule } from '../core-integration/core-integration.module';
import { BusinessUsersController } from './users.controller';
import { BusinessUsersService } from './users.service';

@Module({
  imports: [CoreIntegrationModule],
  controllers: [BusinessUsersController],
  providers: [BusinessUsersService],
})
export class BusinessUsersModule {}
