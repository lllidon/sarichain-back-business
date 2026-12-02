import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnvironment } from './config/environment';
import { AccountingModule } from './modules/accounting/accounting.module';
import { AuditModule } from './modules/audit/audit.module';
import { BranchesModule } from './modules/branches/branches.module';
import { BusinessProfileModule } from './modules/business-profile/business-profile.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { CoreIntegrationModule } from './modules/core-integration/core-integration.module';
import { CustomersModule } from './modules/customers/customers.module';
import { HealthModule } from './modules/health/health.module';
import { IntegrationsModule } from './modules/integrations/integrations.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { ProcurementModule } from './modules/procurement/procurement.module';
import { ReportsModule } from './modules/reports/reports.module';
import { SalesModule } from './modules/sales/sales.module';
import { SettingsModule } from './modules/settings/settings.module';
import { SuppliersModule } from './modules/suppliers/suppliers.module';
import { TenancyModule } from './modules/tenancy/tenancy.module';
import { WarehousesModule } from './modules/warehouses/warehouses.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnvironment,
    }),
    HealthModule,
    CoreIntegrationModule,
    TenancyModule,
    BusinessProfileModule,
    BranchesModule,
    CustomersModule,
    SuppliersModule,
    CatalogModule,
    WarehousesModule,
    InventoryModule,
    ProcurementModule,
    SalesModule,
    AccountingModule,
    SettingsModule,
    AuditModule,
    IntegrationsModule,
    ReportsModule,
  ],
})
export class AppModule {}
