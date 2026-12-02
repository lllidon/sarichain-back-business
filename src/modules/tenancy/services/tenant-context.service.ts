import { Injectable } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { TenantContext } from '../interfaces/tenant-context.interface';

@Injectable()
export class TenantContextService {
  private readonly storage = new AsyncLocalStorage<TenantContext>();

  run<T>(context: TenantContext, callback: () => T): T {
    return this.storage.run(context, callback);
  }

  getCurrent(): TenantContext {
    const context = this.storage.getStore();
    if (!context) {
      throw new Error('Tenant Context is not available in this execution.');
    }
    return context;
  }

  getOptional(): TenantContext | undefined {
    return this.storage.getStore();
  }
}
