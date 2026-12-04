import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException, UnauthorizedException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type CoreCatalogCollection = 'products' | 'categories' | 'brands';

export interface TenantDatabaseDescriptor {
  tenantId: string;
  businessId: string;
  businessCode?: string;
  clusterId: string;
  databaseName: string;
  schemaVersion?: number;
  business: { coreMemberId: string; name: string; phone?: string; email?: string; code?: string };
}

@Injectable()
export class CoreIntegrationService {
  private readonly tenantCache = new Map<string, { expiresAt: number; value: TenantDatabaseDescriptor }>();
  constructor(private readonly config: ConfigService) {}

  async resolveTenant(input: { businessId?: string; businessCode?: string; businessName?: string; coreAccessToken?: string } = {}): Promise<TenantDatabaseDescriptor> {
    const { businessId, businessName, coreAccessToken } = input;
    const businessCode = input.businessCode?.trim().toUpperCase();
    const selectors = [businessId, businessCode, businessName].filter(Boolean);
    if (selectors.length > 1) throw new BadRequestException('فقط یکی از کد، شناسه یا نام کسب‌وکار را ارسال کنید.');
    if (input.businessCode && !/^[A-Z]{3}$/.test(businessCode ?? '')) throw new BadRequestException('کد کسب‌وکار باید دقیقاً سه حرف انگلیسی باشد.');
    const cacheKey = businessId ? 'id:' + businessId : businessCode ? 'code:' + businessCode : undefined;
    if (cacheKey && !coreAccessToken) {
      const cached = this.tenantCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) return cached.value;
    }

    const baseUrl = this.config.get<string>('CORE_API_URL')?.replace(/\/+$/, '');
    const serviceToken = this.config.get<string>('CORE_SERVICE_TOKEN');
    if (!baseUrl || !serviceToken) throw new ServiceUnavailableException('اتصال امن به هسته دهات پیکربندی نشده است.');

    let response: Response;
    try {
      response = await fetch(baseUrl + '/internal/business-tenants/resolve', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-internal-service-token': serviceToken,
          ...(coreAccessToken ? { authorization: 'Bearer ' + coreAccessToken } : {}),
        },
        body: JSON.stringify({
          ...(businessId ? { businessId } : {}),
          ...(businessCode ? { businessCode } : {}),
          ...(businessName ? { businessName } : {}),
        }),
        signal: AbortSignal.timeout(7000),
      });
    } catch {
      throw new ServiceUnavailableException('هسته دهات در دسترس نیست.');
    }

    if (response.status === 400) throw new BadRequestException('کد، شناسه یا نام کسب‌وکار معتبر نیست.');
    if (response.status === 401) throw new UnauthorizedException('اعتبار دسترسی کسب‌وکار تأیید نشد.');
    if (response.status === 403) throw new ForbiddenException('کسب‌وکار تأییدشده‌ای با این مشخصات پیدا نشد یا دسترسی آن فعال نیست.');
    if (response.status === 409) throw new ConflictException('برای انتخاب کسب‌وکار، کد سه‌حرفی آن را وارد کنید.');
    if (response.status === 404) throw new NotFoundException('کسب‌وکار پیدا نشد.');
    if (!response.ok) throw new ServiceUnavailableException('دریافت اطلاعات کسب‌وکار از هسته ناموفق بود.');

    let descriptor: TenantDatabaseDescriptor;
    try { descriptor = await response.json() as TenantDatabaseDescriptor; }
    catch { throw new ServiceUnavailableException('پاسخ هسته دهات معتبر نیست.'); }

    const validBusinessId = /^[a-f\d]{24}$/i.test(descriptor.businessId ?? '');
    const legacyDatabase = descriptor.databaseName === 'business_' + descriptor.businessId;
    const codedDatabase = /^[A-Z]{3}$/.test(descriptor.businessCode ?? '') && descriptor.databaseName === 'dehaat_' + descriptor.businessCode;
    if (!validBusinessId || descriptor.tenantId !== descriptor.businessId || (!legacyDatabase && !codedDatabase) || !descriptor.clusterId) {
      throw new ServiceUnavailableException('مشخصات دیتابیس کسب‌وکار معتبر نیست.');
    }
    if (businessId && descriptor.businessId !== businessId) throw new ForbiddenException('شناسه کسب‌وکار با دسترسی تأییدشده مطابقت ندارد.');
    if (businessCode && descriptor.businessCode !== businessCode) throw new ForbiddenException('کد کسب‌وکار با دسترسی تأییدشده مطابقت ندارد.');

    if (cacheKey && !coreAccessToken) this.tenantCache.set(cacheKey, { expiresAt: Date.now() + 15_000, value: descriptor });
    return descriptor;
  }

  async listActiveBusinessTenants(afterId?: string, limit = 100): Promise<{
    items: TenantDatabaseDescriptor[];
    nextCursor: string | null;
  }> {
    const baseUrl = this.config.get<string>('CORE_API_URL')?.replace(/\/+$/, '');
    const serviceToken = this.config.get<string>('CORE_SERVICE_TOKEN');
    if (!baseUrl || !serviceToken) {
      throw new ServiceUnavailableException('اتصال امن به فهرست کسب‌وکارهای دهات پیکربندی نشده است.');
    }
    const url = new URL(baseUrl + '/internal/business-tenants/active');
    url.searchParams.set('limit', String(Math.min(500, Math.max(1, Math.trunc(limit) || 100))));
    if (afterId) url.searchParams.set('afterId', afterId);
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { 'x-internal-service-token': serviceToken },
        signal: AbortSignal.timeout(7000),
      });
    } catch {
      throw new ServiceUnavailableException('دریافت فهرست کسب‌وکارهای فعال از دهات ناموفق بود.');
    }
    if (!response.ok) {
      throw new ServiceUnavailableException('فهرست کسب‌وکارهای فعال دهات در دسترس نیست.');
    }
    let payload: { items?: TenantDatabaseDescriptor[]; nextCursor?: string | null };
    try {
      payload = await response.json() as { items?: TenantDatabaseDescriptor[]; nextCursor?: string | null };
    } catch {
      throw new ServiceUnavailableException('پاسخ فهرست کسب‌وکارهای دهات معتبر نیست.');
    }
    if (!Array.isArray(payload.items)) {
      throw new ServiceUnavailableException('ساختار فهرست کسب‌وکارهای دهات معتبر نیست.');
    }
    return { items: payload.items, nextCursor: payload.nextCursor ?? null };
  }

  async listProvinces() {
    return this.fetchCoreLocations('/locations/provinces');
  }

  async getCoreCity(code: string) {
    if (!/^\d{1,10}$/.test(code ?? '')) {
      throw new BadRequestException('کد شهر معتبر نیست.');
    }
    return this.fetchCoreLocations('/locations/cities/' + encodeURIComponent(code));
  }

  async listCities(provinceCode: string, page = 1, limit = 100) {
    if (!/^\d{1,10}$/.test(provinceCode ?? '')) {
      throw new BadRequestException('کد استان معتبر نیست.');
    }
    const url = this.coreLocationsUrl('/locations/cities');
    url.searchParams.set('provinceCode', provinceCode);
    url.searchParams.set('page', String(Math.max(1, Math.trunc(page) || 1)));
    url.searchParams.set('limit', String(Math.min(100, Math.max(1, Math.trunc(limit) || 100))));
    return this.fetchCoreLocations(url);
  }

  private coreLocationsUrl(path: string) {
    const baseUrl = this.config.get<string>('CORE_API_URL')?.replace(/\/+$/, '');
    if (!baseUrl) throw new ServiceUnavailableException('اتصال به فهرست موقعیت‌های دهات پیکربندی نشده است.');
    return new URL(baseUrl + path);
  }

  private async fetchCoreLocations(pathOrUrl: string | URL) {
    const url = pathOrUrl instanceof URL ? pathOrUrl : this.coreLocationsUrl(pathOrUrl);
    let response: Response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(7000) });
    } catch {
      throw new ServiceUnavailableException('دریافت اطلاعات استان و شهر از دهات ناموفق بود.');
    }
    if (response.status === 404) throw new BadRequestException('شهر انتخاب‌شده در فهرست دهات وجود ندارد.');
    if (!response.ok) {
      throw new ServiceUnavailableException('فهرست موقعیت‌های جغرافیایی دهات در دسترس نیست.');
    }
    try {
      return await response.json();
    } catch {
      throw new ServiceUnavailableException('پاسخ موقعیت‌های جغرافیایی دهات معتبر نیست.');
    }
  }

  async authenticateMarketplaceAccount(username: string, password: string): Promise<string> {
    const baseUrl = this.config.get<string>('CORE_API_URL')?.replace(/\/+$/, '');
    if (!baseUrl) throw new ServiceUnavailableException('اتصال به حساب دهات پیکربندی نشده است.');
    let response: Response;
    try {
      response = await fetch(baseUrl + '/marketplace/login', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone: username.trim(), password }), signal: AbortSignal.timeout(7000),
      });
    } catch { throw new ServiceUnavailableException('سرویس ورود دهات در دسترس نیست.'); }
    if (response.status === 401) throw new UnauthorizedException('نام کاربری یا رمز عبور دهات صحیح نیست.');
    if (response.status === 403) throw new ForbiddenException('دسترسی این حساب دهات فعال نیست.');
    if (response.status === 400) throw new UnauthorizedException('نام کاربری حساب دهات باید شماره موبایل ثبت‌شده باشد.');
    if (!response.ok) throw new ServiceUnavailableException('ورود به حساب دهات ناموفق بود.');
    let payload: { accessToken?: string };
    try { payload = await response.json() as { accessToken?: string }; }
    catch { throw new ServiceUnavailableException('پاسخ سرویس ورود دهات معتبر نیست.'); }
    if (typeof payload.accessToken !== 'string' || !payload.accessToken) throw new ServiceUnavailableException('توکن نشست از دهات دریافت نشد.');
    return payload.accessToken;
  }

  async listCoreCatalog(collection: CoreCatalogCollection, page = 1, limit = 25, search?: string) {
    return this.requestCatalog(collection, undefined, { page, limit, search });
  }
  async getCoreCatalogItem(collection: CoreCatalogCollection, id: string) {
    return this.requestCatalog(collection, id);
  }

  async syncBusinessMarketplaceOffer(input: {
    businessId: string; coreMemberId: string; businessProductId: string; coreProductId: string;
    priceMinor: number; currencyCode: string; stock: number; unit: string; isActive?: boolean;
    pickupLocation?: {
      id: string; title: string; details?: string; address?: string; city?: string; province?: string;
      latitude: number; longitude: number;
    } | null;
  }) {
    const baseUrl = this.config.get<string>('CORE_API_URL')?.replace(/\/+$/, '');
    const serviceToken = this.config.get<string>('CORE_SERVICE_TOKEN');
    if (!baseUrl || !serviceToken) throw new ServiceUnavailableException('اتصال امن به بازارگاه دهات پیکربندی نشده است.');
    let response: Response;
    try {
      response = await fetch(baseUrl + '/internal/business-catalog/business-offers/sync', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-internal-service-token': serviceToken },
        body: JSON.stringify(input), signal: AbortSignal.timeout(7000),
      });
    } catch { throw new ServiceUnavailableException('همگام‌سازی موجودی با هسته دهات انجام نشد.'); }
    let payload: any = {};
    try { payload = await response.json(); } catch { payload = {}; }
    const message = typeof payload.message === 'string' ? payload.message : 'همگام‌سازی محصول با بازارگاه دهات ناموفق بود.';
    if (response.status === 400) throw new BadRequestException(message);
    if (response.status === 403) throw new ForbiddenException(message);
    if (response.status === 404) throw new NotFoundException(message);
    if (response.status === 409) throw new ConflictException(message);
    if (!response.ok) throw new ServiceUnavailableException(message);
    return payload;
  }

  async listBusinessMarketplaceOrders(businessId: string): Promise<any[]> {
    if (!/^[a-f\d]{24}$/i.test(businessId ?? '')) throw new BadRequestException('شناسه کسب‌وکار برای دریافت سفارش‌ها معتبر نیست.');
    const baseUrl = this.config.get<string>('CORE_API_URL')?.replace(/\/+$/, '');
    const serviceToken = this.config.get<string>('CORE_SERVICE_TOKEN');
    if (!baseUrl || !serviceToken) throw new ServiceUnavailableException('اتصال امن به سفارش‌های بازارگاه دهات پیکربندی نشده است.');
    let response: Response;
    try {
      response = await fetch(baseUrl + '/internal/business-orders/' + encodeURIComponent(businessId) + '?limit=100', {
        headers: { 'x-internal-service-token': serviceToken },
        signal: AbortSignal.timeout(12_000),
      });
    } catch {
      throw new ServiceUnavailableException('دریافت سفارش‌های بازارگاه دهات ناموفق بود.');
    }
    if (!response.ok) {
      const message = 'دریافت سفارش‌های بازارگاه دهات ناموفق بود.';
      if (response.status === 400) throw new BadRequestException(message);
      if (response.status === 401) throw new UnauthorizedException(message);
      if (response.status === 403) throw new ForbiddenException(message);
      if (response.status === 404) throw new NotFoundException(message);
      if (response.status === 409) throw new ConflictException(message);
      throw new ServiceUnavailableException(message);
    }
    let payload: { items?: any[] };
    try { payload = await response.json() as { items?: any[] }; }
    catch { throw new ServiceUnavailableException('پاسخ سفارش‌های بازارگاه دهات معتبر نیست.'); }
    if (!Array.isArray(payload.items)) throw new ServiceUnavailableException('ساختار سفارش‌های بازارگاه دهات معتبر نیست.');
    return payload.items;
  }

  async listPendingBusinessMarketplaceSettlements(businessId: string): Promise<any[]> {
    if (!/^[a-f\d]{24}$/i.test(businessId ?? '')) throw new BadRequestException('شناسه کسب‌وکار برای دریافت تسویه‌ها معتبر نیست.');
    const baseUrl = this.config.get<string>('CORE_API_URL')?.replace(/\/+$/, '');
    const serviceToken = this.config.get<string>('CORE_SERVICE_TOKEN');
    if (!baseUrl || !serviceToken) throw new ServiceUnavailableException('اتصال امن به تسویه‌های بازارگاه دهات پیکربندی نشده است.');
    let response: Response;
    try {
      response = await fetch(baseUrl + '/internal/business-orders/' + encodeURIComponent(businessId) + '/settlements/pending?limit=100', {
        headers: { 'x-internal-service-token': serviceToken },
        signal: AbortSignal.timeout(12_000),
      });
    } catch { throw new ServiceUnavailableException('دریافت تسویه‌های بازارگاه دهات ناموفق بود.'); }
    let payload: any = {};
    try { payload = await response.json(); } catch { payload = {}; }
    if (!response.ok) throw new ServiceUnavailableException(
      typeof payload.message === 'string' ? payload.message : 'دریافت تسویه‌های بازارگاه دهات ناموفق بود.',
    );
    if (!Array.isArray(payload.items)) throw new ServiceUnavailableException('ساختار تسویه‌های بازارگاه دهات معتبر نیست.');
    return payload.items;
  }

  async diagnoseBusinessMarketplaceOrder(businessId: string, orderNumber: string) {
    if (!/^[a-f\d]{24}$/i.test(businessId ?? '') || !/^[a-zA-Z0-9-]{1,80}$/.test(orderNumber ?? '')) {
      throw new BadRequestException('شناسه کسب‌وکار یا شماره سفارش برای ردیابی معتبر نیست.');
    }
    const baseUrl = this.config.get<string>('CORE_API_URL')?.replace(/\/+$/, '');
    const serviceToken = this.config.get<string>('CORE_SERVICE_TOKEN');
    if (!baseUrl || !serviceToken) throw new ServiceUnavailableException('اتصال امن به ردیابی سفارش‌های دهات پیکربندی نشده است.');
    const url = new URL(baseUrl + '/internal/business-orders/' + encodeURIComponent(businessId) + '/diagnostics');
    url.searchParams.set('orderNumber', orderNumber);
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { 'x-internal-service-token': serviceToken },
        signal: AbortSignal.timeout(12_000),
      });
    } catch {
      throw new ServiceUnavailableException('ردیابی سفارش در هسته دهات ناموفق بود.');
    }
    let payload: any = {};
    try { payload = await response.json(); } catch { payload = {}; }
    const message = typeof payload.message === 'string' ? payload.message : 'ردیابی سفارش در هسته دهات ناموفق بود.';
    if (response.status === 400) throw new BadRequestException(message);
    if (response.status === 401) throw new UnauthorizedException(message);
    if (response.status === 403) throw new ForbiddenException(message);
    if (response.status === 404) throw new NotFoundException(message);
    if (response.status === 409) throw new ConflictException(message);
    if (!response.ok) throw new ServiceUnavailableException(message);
    return payload;
  }

  async reserveBusinessMarketplaceOrder(businessId: string, orderId: string) {
    if (!/^[a-f\d]{24}$/i.test(businessId ?? '') || !/^[a-f\d]{64}$/i.test(orderId ?? '')) {
      throw new BadRequestException('شناسه کسب‌وکار یا سفارش برای رزرو موجودی معتبر نیست.');
    }
    return this.postBusinessOrderAction(
      '/internal/business-orders/' + encodeURIComponent(businessId) + '/' + encodeURIComponent(orderId) + '/reserve',
      {},
      'رزرو موجودی سفارش در دهات ناموفق بود.',
    );
  }

  async updateBusinessMarketplaceOrderFulfillment(
    businessId: string, orderId: string, status: 'accepted' | 'preparing' | 'ready',
    schedule?: { loadingDate: string; loadingSlot: string },
  ) {
    if (!/^[a-f\d]{24}$/i.test(businessId ?? '') || !/^[a-f\d]{64}$/i.test(orderId ?? '') ||
        !['accepted', 'preparing', 'ready'].includes(status)) {
      throw new BadRequestException('شناسه یا مرحله پردازش سفارش بازارگاه معتبر نیست.');
    }
    if (status === 'accepted' && (!schedule ||
        !/^\d{4}-\d{2}-\d{2}$/.test(schedule.loadingDate) ||
        !['morning', 'afternoon', 'evening'].includes(schedule.loadingSlot))) {
      throw new BadRequestException('زمان بارگیری برای تأیید سفارش الزامی و معتبر است.');
    }
    const baseUrl = this.config.get<string>('CORE_API_URL')?.replace(/\/+$/, '');
    const serviceToken = this.config.get<string>('CORE_SERVICE_TOKEN');
    if (!baseUrl || !serviceToken) throw new ServiceUnavailableException('اتصال امن به پردازش سفارش‌های دهات پیکربندی نشده است.');
    let response: Response;
    try {
      response = await fetch(baseUrl + '/internal/business-orders/' + encodeURIComponent(businessId) + '/' + encodeURIComponent(orderId) + '/fulfillment', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', 'x-internal-service-token': serviceToken },
        body: JSON.stringify({ status, ...(status === 'accepted' && schedule ? schedule : {}) }),
        signal: AbortSignal.timeout(12_000),
      });
    } catch { throw new ServiceUnavailableException('به‌روزرسانی مرحله سفارش در دهات ناموفق بود.'); }
    let payload: any = {};
    try { payload = await response.json(); } catch { payload = {}; }
    const message = typeof payload.message === 'string' ? payload.message : 'به‌روزرسانی مرحله سفارش در دهات ناموفق بود.';
    if (response.status === 400) throw new BadRequestException(message);
    if (response.status === 401) throw new UnauthorizedException(message);
    if (response.status === 403) throw new ForbiddenException(message);
    if (response.status === 404) throw new NotFoundException(message);
    if (response.status === 409) throw new ConflictException(message);
    if (!response.ok) throw new ServiceUnavailableException(message);
    return payload;
  }

  async acknowledgeBusinessMarketplaceSettlement(
    businessId: string, orderId: string, externalDocumentId: string, walletTransactionId: string,
  ) {
    if (!/^[a-f\d]{24}$/i.test(businessId ?? '') || !/^[a-f\d]{64}$/i.test(orderId ?? '') ||
        !externalDocumentId?.trim() || externalDocumentId.length > 120 ||
        !walletTransactionId?.trim() || walletTransactionId.length > 180) {
      throw new BadRequestException('اطلاعات تأیید تسویه کسب‌وکار معتبر نیست.');
    }
    return this.postBusinessOrderAction(
      '/internal/business-orders/' + encodeURIComponent(businessId) + '/' + encodeURIComponent(orderId) + '/settlements/ack',
      { externalDocumentId, walletTransactionId },
      'تأیید تسویه ریالی کسب‌وکار در دهات ناموفق بود.',
    );
  }

  async acknowledgeBusinessMarketplaceOrder(businessId: string, orderId: string, externalDocumentId: string) {
    if (!/^[a-f\d]{24}$/i.test(businessId ?? '') || !/^[a-f\d]{64}$/i.test(orderId ?? '') ||
        !externalDocumentId?.trim() || externalDocumentId.length > 120) {
      throw new BadRequestException('اطلاعات تأیید فاکتور سفارش بازارگاه معتبر نیست.');
    }
    return this.postBusinessOrderAction(
      '/internal/business-orders/' + encodeURIComponent(businessId) + '/' + encodeURIComponent(orderId) + '/ack',
      { externalDocumentId },
      'تأیید ثبت فاکتور کسب‌وکار در دهات ناموفق بود.',
    );
  }

  private async postBusinessOrderAction(path: string, body: Record<string, unknown>, fallbackMessage: string) {
    const baseUrl = this.config.get<string>('CORE_API_URL')?.replace(/\/+$/, '');
    const serviceToken = this.config.get<string>('CORE_SERVICE_TOKEN');
    if (!baseUrl || !serviceToken) throw new ServiceUnavailableException('اتصال امن به سفارش‌های بازارگاه دهات پیکربندی نشده است.');
    let response: Response;
    try {
      response = await fetch(baseUrl + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-internal-service-token': serviceToken },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(12_000),
      });
    } catch {
      throw new ServiceUnavailableException(fallbackMessage);
    }
    let payload: any = {};
    try { payload = await response.json(); } catch { payload = {}; }
    const message = typeof payload.message === 'string' ? payload.message : fallbackMessage;
    if (response.status === 400) throw new BadRequestException(message);
    if (response.status === 401) throw new UnauthorizedException(message);
    if (response.status === 403) throw new ForbiddenException(message);
    if (response.status === 404) throw new NotFoundException(message);
    if (response.status === 409) throw new ConflictException(message);
    if (!response.ok) throw new ServiceUnavailableException(message);
    return payload;
  }

  private async requestCatalog(collection: CoreCatalogCollection, id?: string, query?: { page: number; limit: number; search?: string }) {
    const baseUrl = this.config.get<string>('CORE_API_URL')?.replace(/\/+$/, '');
    const serviceToken = this.config.get<string>('CORE_SERVICE_TOKEN');
    if (!baseUrl || !serviceToken) throw new ServiceUnavailableException('اتصال امن به کاتالوگ دهات پیکربندی نشده است.');
    const path = '/internal/business-catalog/' + collection + (id ? '/' + encodeURIComponent(id) : '');
    const url = new URL(baseUrl + path);
    if (query) {
      url.searchParams.set('page', String(query.page));
      url.searchParams.set('limit', String(query.limit));
      if (query.search) url.searchParams.set('search', query.search);
    }
    let response: Response;
    try { response = await fetch(url, { headers: { 'x-internal-service-token': serviceToken }, signal: AbortSignal.timeout(7000) }); }
    catch { throw new ServiceUnavailableException('دریافت کاتالوگ دهات ناموفق بود.'); }
    if (response.status === 404) throw new ForbiddenException('رکورد کاتالوگ دهات پیدا نشد یا غیرفعال است.');
    if (!response.ok) throw new ServiceUnavailableException('کاتالوگ دهات در دسترس نیست.');
    return response.json();
  }
}
