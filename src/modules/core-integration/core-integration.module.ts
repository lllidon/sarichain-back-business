import { Module } from '@nestjs/common';
import { CoreIntegrationService } from './core-integration.service';
import { CoreLocationsController } from './locations.controller';

@Module({
  controllers: [CoreLocationsController],
  providers: [CoreIntegrationService],
  exports: [CoreIntegrationService],
})
export class CoreIntegrationModule {}
