import {
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Initial provider: tenant databases live on one configured MongoDB cluster.
 * A secret-manager / multi-cluster provider can replace this class later
 * without changing domain modules or TenantConnectionManager.
 */
@Injectable()
export class TenantClusterCredentialsProvider {
  constructor(private readonly config: ConfigService) {}

  async getMongoUri(clusterId: string): Promise<string> {
    const defaultClusterId = this.config.get<string>(
      'TENANT_DEFAULT_CLUSTER_ID',
      'default',
    );

    if (clusterId !== defaultClusterId) {
      throw new ServiceUnavailableException(
        'Tenant cluster "' + clusterId + '" is not configured.',
      );
    }

    const uri = this.config.get<string>('TENANT_MONGODB_URI');
    if (!uri) {
      throw new ServiceUnavailableException(
        'TENANT_MONGODB_URI is not configured.',
      );
    }

    return uri;
  }
}
