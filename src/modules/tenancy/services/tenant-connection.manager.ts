import {
  Injectable,
  Logger,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Connection, createConnection } from 'mongoose';
import { TenantDatabaseDescriptor } from '../interfaces/tenant-database-descriptor.interface';
import { TenantClusterCredentialsProvider } from './tenant-cluster-credentials.provider';

const DATABASE_NAME_PATTERN = /^[a-zA-Z0-9_-]{1,63}$/;

@Injectable()
export class TenantConnectionManager implements OnModuleDestroy {
  private readonly logger = new Logger(TenantConnectionManager.name);
  private readonly clusterConnections = new Map<string, Promise<Connection>>();

  constructor(
    private readonly credentials: TenantClusterCredentialsProvider,
  ) {}

  async getTenantConnection(
    descriptor: TenantDatabaseDescriptor,
  ): Promise<Connection> {
    this.assertValidDescriptor(descriptor);

    const cluster = await this.getClusterConnection(descriptor.clusterId);
    return cluster.useDb(descriptor.databaseName, { useCache: true });
  }

  private async getClusterConnection(clusterId: string): Promise<Connection> {
    const existing = this.clusterConnections.get(clusterId);
    if (existing) return existing;

    const pending = this.openClusterConnection(clusterId);
    this.clusterConnections.set(clusterId, pending);

    try {
      return await pending;
    } catch (error) {
      if (this.clusterConnections.get(clusterId) === pending) {
        this.clusterConnections.delete(clusterId);
      }
      throw error;
    }
  }

  private async openClusterConnection(clusterId: string): Promise<Connection> {
    const uri = await this.credentials.getMongoUri(clusterId);
    const connection = createConnection(uri, {
      maxPoolSize: 20,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 5_000,
      appName: 'sarichain-back-business',
    });

    try {
      await connection.asPromise();
      this.logger.log(
        'Connected to tenant MongoDB cluster "' + clusterId + '".',
      );
      return connection;
    } catch (error) {
      await connection.close().catch(() => undefined);
      throw new ServiceUnavailableException(
        'Could not connect to tenant MongoDB cluster "' + clusterId + '".',
        { cause: error },
      );
    }
  }

  private assertValidDescriptor(
    descriptor: TenantDatabaseDescriptor,
  ): void {
    if (
      !descriptor.tenantId ||
      !descriptor.businessId ||
      !descriptor.clusterId ||
      !DATABASE_NAME_PATTERN.test(descriptor.databaseName)
    ) {
      throw new ServiceUnavailableException(
        'Invalid or incomplete tenant database descriptor.',
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    const results = await Promise.allSettled(
      [...this.clusterConnections.values()],
    );

    await Promise.all(
      results
        .filter(
          (result): result is PromiseFulfilledResult<Connection> =>
            result.status === 'fulfilled',
        )
        .map((result) => result.value.close()),
    );
  }
}
