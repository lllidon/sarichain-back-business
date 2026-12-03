import { Module } from '@nestjs/common';
import { CoreIntegrationModule } from '../core-integration/core-integration.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { MarketplaceSyncScheduler } from './marketplace-sync.scheduler';

@Module({
  imports: [CoreIntegrationModule, TenancyModule],
  controllers: [InventoryController],
  providers: [InventoryService, MarketplaceSyncScheduler],
  exports: [InventoryService],
})
export class InventoryModule {}
