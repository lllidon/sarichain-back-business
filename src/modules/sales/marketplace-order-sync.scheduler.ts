import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { CoreIntegrationService } from '../core-integration/core-integration.service';
import { TenantConnectionManager } from '../tenancy/services/tenant-connection.manager';
import { TenantRequest } from '../../common/tenant-request';
import { SalesService } from './sales.service';

const SYNC_INTERVAL_MS = 30_000;

@Injectable()
export class MarketplaceOrderSyncScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MarketplaceOrderSyncScheduler.name);
  private readonly indexedBusinesses = new Set<string>();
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

  private async recordState(request: TenantRequest, fields: Record<string, unknown>) {
    const db = request.tenantConnection.db;
    if (!db) return;
    try {
      await db.collection<any>('marketplaceOrderSyncState').updateOne(
        { _id: 'default' },
        { $set: { ...fields, updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } },
        { upsert: true },
      );
    } catch (error) {
      this.logger.warn('Marketplace order sync state could not be saved for business ' +
        request.tenant.businessId + ': ' + (error instanceof Error ? error.message : 'Unknown error'));
    }
  }

  private async recordOrderEvent(
    request: TenantRequest,
    order: any,
    stage: string,
    status: 'succeeded' | 'failed',
    error?: unknown,
    details?: Record<string, unknown>,
  ) {
    const db = request.tenantConnection.db;
    if (!db) return;
    const collection = db.collection<any>('marketplaceOrderSyncLogs');
    const businessId = String(request.tenant.businessId);
    try {
      if (!this.indexedBusinesses.has(businessId)) {
        await collection.createIndex({ orderNumber: 1, occurredAt: -1 }, { name: 'ix_marketplace_order_sync_number_time' });
        await collection.createIndex({ occurredAt: 1 }, { name: 'ttl_marketplace_order_sync_logs_30d', expireAfterSeconds: 2_592_000 });
        this.indexedBusinesses.add(businessId);
      }
      await collection.insertOne({
        businessId,
        orderId: String(order?.orderId ?? ''),
        orderNumber: String(order?.orderNumber ?? order?.orderId ?? 'unknown'),
        stage,
        status,
        ...(error ? { error: (error instanceof Error ? error.message : String(error)).slice(0, 1000) } : {}),
        ...(details && { details }),
        occurredAt: new Date(),
      });
    } catch (writeError) {
      this.logger.warn('Marketplace order sync event could not be saved for business ' +
        businessId + ': ' + (writeError instanceof Error ? writeError.message : 'Unknown error'));
    }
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
          let tenantProcessed = 0;
          let tenantFailed = 0;
          let request: TenantRequest | undefined;
          try {
            const tenantConnection = await this.connections.getTenantConnection(tenant);
            request = {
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
            await this.recordState(request, {
              status: 'running',
              lastStartedAt: new Date(),
              lastError: null,
            });
            const orders = await this.core.listBusinessMarketplaceOrders(tenant.businessId);
            await this.recordState(request, {
              lastFetchedAt: new Date(),
              lastFetchedCount: orders.length,
            });
            for (const order of orders) {
              let stage = 'invoice.prepare';
              try {
                const draft = await this.sales.prepareMarketplaceOrder(request, order);
                await this.recordOrderEvent(request, order, 'invoice.prepared', 'succeeded', undefined, {
                  invoiceId: String(draft._id),
                  invoiceNumber: String(draft.number ?? ''),
                  invoiceStatus: String(draft.status ?? ''),
                });

                stage = 'inventory.reserve';
                await this.core.reserveBusinessMarketplaceOrder(tenant.businessId, String(order.orderId));
                await this.recordOrderEvent(request, order, 'inventory.reserved', 'succeeded');

                stage = 'invoice.issue';
                const invoice = await this.sales.issueMarketplaceOrderInvoice(request, String(draft._id));
                await this.recordOrderEvent(request, order, 'invoice.issued', 'succeeded', undefined, {
                  invoiceId: String(invoice._id),
                  invoiceNumber: String(invoice.number ?? ''),
                  invoiceStatus: String(invoice.status ?? ''),
                });

                stage = 'order.acknowledge';
                await this.core.acknowledgeBusinessMarketplaceOrder(
                  tenant.businessId,
                  String(order.orderId),
                  String(invoice._id),
                );
                await this.recordOrderEvent(request, order, 'order.acknowledged', 'succeeded', undefined, {
                  invoiceNumber: String(invoice.number ?? ''),
                });
                processed += 1;
                tenantProcessed += 1;
              } catch (error) {
                tenantFailed += 1;
                await this.recordOrderEvent(request, order, stage, 'failed', error);
                this.logger.warn(
                  'Marketplace order ' + String(order?.orderNumber ?? order?.orderId ?? 'unknown') +
                  ' could not be imported for business ' + tenant.businessId + ': ' +
                  (error instanceof Error ? error.message : 'Unknown error'),
                );
              }
            }
            await this.recordState(request, {
              status: tenantFailed ? 'partial_failure' : 'success',
              lastCompletedAt: new Date(),
              lastFetchedCount: orders.length,
              lastImportedCount: tenantProcessed,
              lastFailedCount: tenantFailed,
              lastError: null,
            });
          } catch (error) {
            if (request) {
              await this.recordState(request, {
                status: 'failed',
                lastCompletedAt: new Date(),
                lastError: (error instanceof Error ? error.message : 'Unknown error').slice(0, 1000),
              });
            }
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
