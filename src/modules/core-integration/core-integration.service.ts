import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException, UnauthorizedException, ForbiddenException, NotFoundException } from '@nestjs/common';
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

  async resolveTenant(input: { businessId?: string; businessName?: string; coreAccessToken?: string } = {}): Promise<TenantDatabaseDescriptor> {
    const { businessId, businessName, coreAccessToken } = input;
    if (businessId && businessName) throw new ServiceUnavailableException('شناسه و نام کسب‌وکار را هم‌زمان ارسال نکنید.');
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
      response = await fetch(baseUrl + '/internal/business-tenants/resolve', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-internal-service-token': serviceToken,
          ...(coreAccessToken ? { authorization: 'Bearer ' + coreAccessToken } : {}),
        },
        body: JSON.stringify({ ...(businessId ? { businessId } : {}), ...(businessName ? { businessName } : {}) }),
        signal: AbortSignal.timeout(7000),
      });
    } catch {
      throw new ServiceUnavailableException('هسته دهات در دسترس نیست.');
    }

    if (response.status === 400) throw new BadRequestException('شناسه یا نام کسب‌وکار معتبر نیست.');
    if (response.status === 401) throw new UnauthorizedException('اعتبار دسترسی کسب‌وکار تأیید نشد.');
    if (response.status === 403) throw new ForbiddenException('کسب‌وکار تأییدشده‌ای با این مشخصات پیدا نشد یا دسترسی آن فعال نیست.');
    if (response.status === 409) throw new ConflictException('نام کسب‌وکار یکتا نیست؛ از شناسه ۲۴ کاراکتری استفاده کنید.');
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

  async authenticateMarketplaceAccount(username: string, password: string): Promise<string> {
    const baseUrl = this.config.get<string>('CORE_API_URL')?.replace(/\/+$/, '');
    if (!baseUrl) throw new ServiceUnavailableException('اتصال به حساب دهات پیکربندی نشده است.');

    let response: Response;
    try {
      response = await fetch(baseUrl + '/marketplace/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone: username.trim(), password }),
        signal: AbortSignal.timeout(7000),
      });
    } catch {
      throw new ServiceUnavailableException('سرویس ورود دهات در دسترس نیست.');
    }

    if (response.status === 401) throw new UnauthorizedException('نام کاربری یا رمز عبور دهات صحیح نیست.');
    if (response.status === 403) throw new ForbiddenException('دسترسی این حساب دهات فعال نیست.');
    if (response.status === 400) throw new UnauthorizedException('نام کاربری حساب دهات باید شماره موبایل ثبت‌شده باشد.');
    if (!response.ok) throw new ServiceUnavailableException('ورود به حساب دهات ناموفق بود.');

    let payload: { accessToken?: string };
    try {
      payload = await response.json() as { accessToken?: string };
    } catch {
      throw new ServiceUnavailableException('پاسخ سرویس ورود دهات معتبر نیست.');
    }
    if (typeof payload.accessToken !== 'string' || !payload.accessToken) {
      throw new ServiceUnavailableException('توکن نشست از دهات دریافت نشد.');
    }
    return payload.accessToken;
  }
  async listCoreCatalog(collection: CoreCatalogCollection, page = 1, limit = 25, search?: string) {
    return this.requestCatalog(collection, undefined, { page, limit, search });
  }

  async getCoreCatalogItem(collection: CoreCatalogCollection, id: string) {
    return this.requestCatalog(collection, id);
  }

  async syncBusinessMarketplaceOffer(input: {
    businessId: string;
    businessProductId: string;
    coreProductId: string;
    priceMinor: number;
    currencyCode: string;
    stock: number;
    unit: string;
    isActive?: boolean;
  }) {
    const baseUrl = this.config.get<string>('CORE_API_URL')?.replace(/\\/+$/, '');
    const serviceToken = this.config.get<string>('CORE_SERVICE_TOKEN');
    if (!baseUrl || !serviceToken) {
      throw new ServiceUnavailableException('اتصال امن به بازارگاه دهات پیکربندی نشده است.');
    }

    let response: Response;
    try {
      response = await fetch(baseUrl + '/internal/business-catalog/business-offers/sync', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-internal-service-token': serviceToken,
        },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(7000),
      });
    } catch {
      throw new ServiceUnavailableException('همگام‌سازی موجودی با هسته دهات انجام نشد.');
    }

    let payload: any = {};
    try {
      payload = await response.json();
    } catch {
      payload = {};
    }
    const message = typeof payload.message === 'string'
      ? payload.message
      : 'همگام‌سازی محصول با بازارگاه دهات ناموفق بود.';

    if (response.status === 400) throw new BadRequestException(message);
    if (response.status === 403) throw new ForbiddenException(message);
    if (response.status === 404) throw new NotFoundException(message);
    if (response.status === 409) throw new ConflictException(message);
    if (!response.ok) throw new ServiceUnavailableException(message);
    return payload;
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

    const path = '/internal/business-catalog/' + collection + (id ? '/' + encodeURIComponent(id) : '');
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
