import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { CoreIntegrationService } from '../core-integration/core-integration.service';
import { TenantConnectionManager } from '../tenancy/services/tenant-connection.manager';
import { TenantRequest } from '../../common/tenant-request';
import { InventoryService } from './inventory.service';

const HOUR_MS = 60 * 60 * 1000;

@Injectable()
export class MarketplaceSyncScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MarketplaceSyncScheduler.name);
  private timer?: ReturnType<typeof setTimeout>;
  private running = false;

  constructor(
    private readonly core: CoreIntegrationService,
    private readonly connections: TenantConnectionManager,
    private readonly inventory: InventoryService,
  ) {}

  onModuleInit() {
    this.scheduleNextRun();
  }

  onModuleDestroy() {
    if (this.timer) clearTimeout(this.timer);
  }

  private scheduleNextRun() {
    const delay = HOUR_MS - (Date.now() % HOUR_MS);
    this.timer = setTimeout(() => {
      void this.run().finally(() => this.scheduleNextRun());
    }, delay);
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
                name: 'Marketplace Sync Scheduler',
                username: 'system',
                role: 'system',
                permissions: [],
                sessionId: 'system',
              },
              body: undefined,
              params: {},
              query: {},
            };
            await this.inventory.ensureMarketplaceSync(request, 'scheduled', true);
            processed += 1;
          } catch (error) {
            this.logger.warn(
              'Hourly marketplace sync could not run for tenant ' + tenant.businessId + ': ' +
              (error instanceof Error ? error.message : 'Unknown error'),
            );
          }
        }
        afterId = page.nextCursor ?? undefined;
      } while (afterId);
      this.logger.log('Hourly marketplace sync checked ' + processed + ' active tenant(s).');
    } catch (error) {
      this.logger.error(
        'Hourly marketplace sync failed: ' +
        (error instanceof Error ? error.message : 'Unknown error'),
      );
    } finally {
      this.running = false;
    }
  }
}
