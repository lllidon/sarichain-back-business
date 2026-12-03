import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnvironment } from './config/environment';
import { AccountingModule } from './modules/accounting/accounting.module';
import { AuthModule } from './modules/auth/auth.module';
import { AuditModule } from './modules/audit/audit.module';
import { BusinessProfileModule } from './modules/business-profile/business-profile.module';
import { BusinessUsersModule } from './modules/users/users.module';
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
import { UnitsModule } from './modules/units/units.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnvironment,
    }),
    CoreIntegrationModule,
    TenancyModule,
    AuthModule,
    HealthModule,
    BusinessProfileModule,
    CustomersModule,
    CatalogModule,
    UnitsModule,
    InventoryModule,
    SalesModule,
    AccountingModule,
    BusinessUsersModule,
    // Reserved domain modules; controllers/services will be added with their
    // workflows rather than exposing placeholder endpoints.
    SuppliersModule,
    ProcurementModule,
    SettingsModule,
    AuditModule,
    IntegrationsModule,
    ReportsModule,
  ],
})
export class AppModule {}
