import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { CoreIntegrationService } from '../core-integration/core-integration.service';
import { TenantConnectionManager } from '../tenancy/services/tenant-connection.manager';
import { TenantRequest } from '../../common/tenant-request';
import { SalesService } from './sales.service';

const SYNC_INTERVAL_MS = 30_000;

@Injectable()
export class MarketplaceOrderSyncScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MarketplaceOrderSyncScheduler.name);
  private timer?: ReturnType<typeof setTimeout>;
  private running = false;

  constructor(
    private readonly core: CoreIntegrationService,
    private readonly connections: TenantConnectionManager,
    private readonly sales: SalesService,
  ) {}

  onModuleInit() {
    void this.run().finally(() => this.scheduleNextRun());
  }

  onModuleDestroy() {
    if (this.timer) clearTimeout(this.timer);
  }

  private scheduleNextRun() {
    this.timer = setTimeout(() => {
      void this.run().finally(() => this.scheduleNextRun());
    }, SYNC_INTERVAL_MS);
    this.timer.unref?.();
  }

  async run() {
    if (this.running) return;
    this.running = true;
    let processed = 0;
    try {
      let afterId: string | undefined;
      do {
        const page = await this.core.listActiveBusinessTenants(afterId, 100);
        for (const tenant of page.items) {
          try {
            const tenantConnection = await this.connections.getTenantConnection(tenant);
            const request: TenantRequest = {
              headers: {},
              tenant,
              tenantConnection,
              actor: {
                id: 'system',
                name: 'Dehaat Marketplace Order Sync',
                username: 'system',
                role: 'system',
                permissions: [],
                sessionId: 'marketplace-order-sync',
              },
              body: undefined,
              params: {},
              query: {},
            };
            const orders = await this.core.listBusinessMarketplaceOrders(tenant.businessId);
            for (const order of orders) {
              try {
                const draft = await this.sales.prepareMarketplaceOrder(request, order);
                await this.core.reserveBusinessMarketplaceOrder(tenant.businessId, String(order.orderId));
                const invoice = await this.sales.issueMarketplaceOrderInvoice(request, String(draft._id));
                await this.core.acknowledgeBusinessMarketplaceOrder(
                  tenant.businessId,
                  String(order.orderId),
                  String(invoice._id),
                );
                processed += 1;
              } catch (error) {
                this.logger.warn(
                  'Marketplace order ' + String(order?.orderNumber ?? order?.orderId ?? 'unknown') +
                  ' could not be imported for business ' + tenant.businessId + ': ' +
                  (error instanceof Error ? error.message : 'Unknown error'),
                );
              }
            }
          } catch (error) {
            this.logger.warn(
              'Marketplace order sync could not run for business ' + tenant.businessId + ': ' +
              (error instanceof Error ? error.message : 'Unknown error'),
            );
          }
        }
        afterId = page.nextCursor ?? undefined;
      } while (afterId);
      if (processed) this.logger.log('Imported and acknowledged ' + processed + ' marketplace order invoice(s).');
    } catch (error) {
      this.logger.error(
        'Marketplace order synchronization failed: ' +
        (error instanceof Error ? error.message : 'Unknown error'),
      );
    } finally {
      this.running = false;
    }
  }
}
