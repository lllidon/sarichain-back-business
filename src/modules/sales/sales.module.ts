import { Module } from '@nestjs/common';
import { CoreIntegrationModule } from '../core-integration/core-integration.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import { AccountingModule } from '../accounting/accounting.module';
import { InventoryModule } from '../inventory/inventory.module';
import { SalesController } from './sales.controller';
import { SalesService } from './sales.service';
import { MarketplaceOrderSyncScheduler } from './marketplace-order-sync.scheduler';

@Module({
  imports: [CoreIntegrationModule, TenancyModule, InventoryModule, AccountingModule],
  controllers: [SalesController],
  providers: [SalesService, MarketplaceOrderSyncScheduler],
  exports: [SalesService],
})
export class SalesModule {}
