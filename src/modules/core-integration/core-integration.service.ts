import { Injectable, ServiceUnavailableException, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type CoreCatalogCollection = 'products' | 'categories' | 'brands';

export interface TenantDatabaseDescriptor {
  tenantId: string;
  businessId: string;
  clusterId: string;
  databaseName: string;
  business: {
    coreMemberId: string;
    name: string;
    phone?: string;
    email?: string;
  };
}

@Injectable()
export class CoreIntegrationService {
  private readonly tenantCache = new Map<string, { expiresAt: number; value: TenantDatabaseDescriptor }>();

  constructor(private readonly config: ConfigService) {}

  async resolveTenant(businessId?: string, coreAccessToken?: string): Promise<TenantDatabaseDescriptor> {
    if (businessId && !coreAccessToken) {
      const cached = this.tenantCache.get(businessId);
      if (cached && cached.expiresAt > Date.now()) return cached.value;
    }

    const baseUrl = this.config.get<string>('CORE_API_URL')?.replace(/\/+$/, '');
    const serviceToken = this.config.get<string>('CORE_SERVICE_TOKEN');
    if (!baseUrl || !serviceToken) {
      throw new ServiceUnavailableException('اتصال امن به هسته دهات پیکربندی نشده است.');
    }

    let response: Response;
    try {
      response = await fetch(baseUrl + '/api/internal/business-tenants/resolve', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-internal-service-token': serviceToken,
          ...(coreAccessToken ? { authorization: 'Bearer ' + coreAccessToken } : {}),
        },
        body: JSON.stringify(businessId ? { businessId } : {}),
        signal: AbortSignal.timeout(7000),
      });
    } catch {
      throw new ServiceUnavailableException('هسته دهات در دسترس نیست.');
    }

    if (response.status === 401) throw new UnauthorizedException('اعتبار دسترسی کسب‌وکار تأیید نشد.');
    if (response.status === 403) throw new ForbiddenException('این حساب مجوز استفاده از پنل کسب‌وکار را ندارد.');
    if (!response.ok) throw new ServiceUnavailableException('دریافت اطلاعات کسب‌وکار از هسته ناموفق بود.');

    let descriptor: TenantDatabaseDescriptor;
    try {
      descriptor = await response.json() as TenantDatabaseDescriptor;
    } catch {
      throw new ServiceUnavailableException('پاسخ هسته دهات معتبر نیست.');
    }

    if (
      !/^[a-f\d]{24}$/i.test(descriptor.businessId ?? '') ||
      descriptor.tenantId !== descriptor.businessId ||
      descriptor.databaseName !== 'business_' + descriptor.businessId ||
      !descriptor.clusterId
    ) {
      throw new ServiceUnavailableException('مشخصات دیتابیس کسب‌وکار معتبر نیست.');
    }

    if (businessId && descriptor.businessId !== businessId) {
      throw new ForbiddenException('شناسه کسب‌وکار با دسترسی تأییدشده مطابقت ندارد.');
    }

    if (businessId && !coreAccessToken) {
      this.tenantCache.set(businessId, { expiresAt: Date.now() + 15_000, value: descriptor });
    }
    return descriptor;
  }

  async listCoreCatalog(collection: CoreCatalogCollection, page = 1, limit = 25, search?: string) {
    return this.requestCatalog(collection, undefined, { page, limit, search });
  }

  async getCoreCatalogItem(collection: CoreCatalogCollection, id: string) {
    return this.requestCatalog(collection, id);
  }

  private async requestCatalog(
    collection: CoreCatalogCollection,
    id?: string,
    query?: { page: number; limit: number; search?: string },
  ) {
    const baseUrl = this.config.get<string>('CORE_API_URL')?.replace(/\/+$/, '');
    const serviceToken = this.config.get<string>('CORE_SERVICE_TOKEN');
    if (!baseUrl || !serviceToken) {
      throw new ServiceUnavailableException('اتصال امن به کاتالوگ دهات پیکربندی نشده است.');
    }

    const path = '/api/internal/business-catalog/' + collection + (id ? '/' + encodeURIComponent(id) : '');
    const url = new URL(baseUrl + path);
    if (query) {
      url.searchParams.set('page', String(query.page));
      url.searchParams.set('limit', String(query.limit));
      if (query.search) url.searchParams.set('search', query.search);
    }

    let response: Response;
    try {
      response = await fetch(url, {
        headers: { 'x-internal-service-token': serviceToken },
        signal: AbortSignal.timeout(7000),
      });
    } catch {
      throw new ServiceUnavailableException('دریافت کاتالوگ دهات ناموفق بود.');
    }
    if (response.status === 404) throw new ForbiddenException('رکورد کاتالوگ دهات پیدا نشد یا غیرفعال است.');
    if (!response.ok) throw new ServiceUnavailableException('کاتالوگ دهات در دسترس نیست.');
    return response.json();
  }
}
