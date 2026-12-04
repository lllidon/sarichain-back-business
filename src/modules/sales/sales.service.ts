import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Types, isObjectIdOrHexString } from 'mongoose';
import { tenantModel } from '../../common/tenant-model';
import type { TenantBusinessSettings } from '../../common/tenant-settings';
import { TenantRequest } from '../../common/tenant-request';
import { AccountingService } from '../accounting/accounting.service';
import { BusinessProductSchema } from '../catalog/catalog.schemas';
import { CustomerSchema } from '../customers/customer.schema';
import { InventoryService } from '../inventory/inventory.service';
import { CoreIntegrationService } from '../core-integration/core-integration.service';
import { InventoryBalanceSchema, WarehouseSchema } from '../inventory/inventory.schemas';
import { CartItemDto, CreateCartDto, InvoicePaymentDto, UpdateCartItemDto } from './sales.dto';
import { CartSchema, InvoiceSchema } from './sales.schemas';

@Injectable()
export class SalesService {
  constructor(
    private readonly inventory: InventoryService,
    private readonly accounting: AccountingService,
    private readonly core: CoreIntegrationService,
  ) {}

  async createCart(request: TenantRequest, input: CreateCartDto) {
    const customers = tenantModel<any>(request.tenantConnection, 'BusinessCustomer', CustomerSchema, 'customers');
    const warehouses = tenantModel<any>(request.tenantConnection, 'BusinessWarehouse', WarehouseSchema, 'warehouses');
    const carts = tenantModel<any>(request.tenantConnection, 'BusinessCart', CartSchema, 'carts');
    const customer = await customers.findOne({ _id: input.customerId, isActive: true, archivedAt: null }).lean().exec();
    if (!customer) throw new BadRequestException('مشتری فعال پیدا نشد.');
    const warehouse = await warehouses.findOne({ _id: input.warehouseId, isActive: true, archivedAt: null }).lean().exec();
    if (!warehouse) throw new BadRequestException('انبار فعال پیدا نشد.');
    const existing = await carts.findOne({ customerId: input.customerId, status: 'open' }).exec();
    if (existing) {
      if (
        String(existing.warehouseId) === String(input.warehouseId) &&
        input.taxRateBps !== undefined &&
        Number(existing.taxRateBps) !== input.taxRateBps
      ) {
        this.applyCartTaxRate(existing, input.taxRateBps);
        await existing.save();
      }
      return existing;
    }
    const settings = await request.tenantConnection.collection<TenantBusinessSettings>('business_settings').findOne({ _id: 'default' });
    const taxRateBps = Number(input.taxRateBps ?? settings?.taxRateBps ?? 0);
    this.assertTaxRateBps(taxRateBps);
    try {
      return await carts.create({
        customerId: input.customerId,
        warehouseId: input.warehouseId,
        status: 'open',
        taxRateBps,
        items: [],
        currencyCode: settings?.currencyCode ?? 'IRR',
        createdBy: request.actor.id,
      });
    } catch (error) {
      if (this.isDuplicateKey(error)) {
        const duplicate = await carts.findOne({ customerId: input.customerId, status: 'open' }).exec();
        if (duplicate) {
          if (
            String(duplicate.warehouseId) === String(input.warehouseId) &&
            input.taxRateBps !== undefined &&
            Number(duplicate.taxRateBps) !== input.taxRateBps
          ) {
            this.applyCartTaxRate(duplicate, input.taxRateBps);
            await duplicate.save();
          }
          return duplicate;
        }
      }
      throw error;
    }
  }

  async getCart(request: TenantRequest, id: string) {
    if (!isObjectIdOrHexString(id)) throw new NotFoundException('سبد خرید پیدا نشد.');
    const carts = tenantModel<any>(request.tenantConnection, 'BusinessCart', CartSchema, 'carts');
    const cart = await carts.findById(id).lean().exec();
    if (!cart) throw new NotFoundException('سبد خرید پیدا نشد.');
    return cart;
  }

  async addCartItem(request: TenantRequest, cartId: string, input: CartItemDto) {
    const cart = await this.getCartDocument(request, cartId);
    this.assertOpenCart(cart);
    const products = tenantModel<any>(request.tenantConnection, 'BusinessProduct', BusinessProductSchema, 'business_products');
    const product = await products.findOne({ _id: input.productId, isActive: true, archivedAt: null }).lean().exec();
    if (!product) throw new NotFoundException('محصول فعال پیدا نشد.');
    const quantity = Number(input.quantity);
    const baseQuantity = this.inventory.toBaseQuantity(product, quantity, input.unitCode);
    const tierCode = input.priceTierCode ?? 'retail';
    const tier = (product.prices ?? []).find((price: any) => price.tierCode === tierCode);
    if (!tier) throw new BadRequestException('برای این محصول در سطح قیمت انتخاب‌شده قیمت تعریف نشده است.');
    const factor = baseQuantity / quantity;
    const unitPriceMinor = Math.round(Number(tier.amountMinor) * factor);
    const grossMinor = Math.round(quantity * unitPriceMinor);
    const discountMinor = Number(input.discountMinor ?? 0);
    if (!Number.isSafeInteger(discountMinor) || discountMinor < 0 || discountMinor > grossMinor) {
      throw new BadRequestException('مبلغ تخفیف از مبلغ ردیف بیشتر است یا معتبر نیست.');
    }
    const settings = cart.taxRateBps == null && !cart.items?.length
      ? await request.tenantConnection.collection<TenantBusinessSettings>('business_settings').findOne({ _id: 'default' })
      : null;
    const taxRateBps = Number(cart.taxRateBps ?? cart.items?.[0]?.taxRateBps ?? settings?.taxRateBps ?? 0);
    this.assertTaxRateBps(taxRateBps);
    cart.taxRateBps = taxRateBps;
    const taxMinor = Math.round((grossMinor - discountMinor) * taxRateBps / 10_000);
    const conversionNumerator = input.unitCode === product.baseUnitCode ? 1 : Number(product.secondaryToBaseNumerator);
    const conversionDenominator = input.unitCode === product.baseUnitCode ? 1 : Number(product.secondaryToBaseDenominator);

    cart.items.push({
      productId: product._id,
      name: product.name,
      sku: product.sku,
      imageUrl: product.imageUrl,
      quantity,
      unitCode: input.unitCode,
      baseUnitCode: product.baseUnitCode,
      baseQuantity,
      conversionNumerator,
      conversionDenominator,
      priceTierCode: tierCode,
      unitPriceMinor,
      grossMinor,
      discountMinor,
      taxRateBps,
      taxMinor,
      totalMinor: grossMinor - discountMinor + taxMinor,
      currencyCode: product.currencyCode,
    });
    this.recalculateCart(cart);
    cart.markModified('items');
    await cart.save();
    return cart;
  }

  async updateCartItem(request: TenantRequest, cartId: string, itemId: string, input: UpdateCartItemDto) {
    const cart = await this.getCartDocument(request, cartId);
    this.assertOpenCart(cart);
    const item = cart.items.id(itemId);
    if (!item) throw new NotFoundException('ردیف سبد خرید پیدا نشد.');
    const products = tenantModel<any>(request.tenantConnection, 'BusinessProduct', BusinessProductSchema, 'business_products');
    const product = await products.findOne({ _id: item.productId, isActive: true, archivedAt: null }).lean().exec();
    if (!product) throw new NotFoundException('محصول فعال پیدا نشد.');
    const quantity = input.quantity ?? Number(item.quantity);
    const unitCode = input.unitCode ?? item.unitCode;
    const tierCode = input.priceTierCode ?? item.priceTierCode;
    const discountMinor = input.discountMinor ?? Number(item.discountMinor);
    const baseQuantity = this.inventory.toBaseQuantity(product, quantity, unitCode);
    const tier = (product.prices ?? []).find((price: any) => price.tierCode === tierCode);
    if (!tier) throw new BadRequestException('قیمت انتخاب‌شده برای محصول تعریف نشده است.');
    const factor = baseQuantity / quantity;
    const unitPriceMinor = Math.round(Number(tier.amountMinor) * factor);
    const grossMinor = Math.round(quantity * unitPriceMinor);
    if (!Number.isSafeInteger(discountMinor) || discountMinor < 0 || discountMinor > grossMinor) {
      throw new BadRequestException('مبلغ تخفیف ردیف معتبر نیست.');
    }
    const taxRateBps = Number(cart.taxRateBps ?? item.taxRateBps ?? 0);
    this.assertTaxRateBps(taxRateBps);
    const taxMinor = Math.round((grossMinor - discountMinor) * taxRateBps / 10_000);
    item.taxRateBps = taxRateBps;
    item.quantity = quantity;
    item.unitCode = unitCode;
    item.baseQuantity = baseQuantity;
    item.conversionNumerator = unitCode === product.baseUnitCode ? 1 : Number(product.secondaryToBaseNumerator);
    item.conversionDenominator = unitCode === product.baseUnitCode ? 1 : Number(product.secondaryToBaseDenominator);
    item.priceTierCode = tierCode;
    item.unitPriceMinor = unitPriceMinor;
    item.grossMinor = grossMinor;
    item.discountMinor = discountMinor;
    item.taxMinor = taxMinor;
    item.totalMinor = grossMinor - discountMinor + taxMinor;
    this.recalculateCart(cart);
    cart.markModified('items');
    await cart.save();
    return cart;
  }

  async removeCartItem(request: TenantRequest, cartId: string, itemId: string) {
    const cart = await this.getCartDocument(request, cartId);
    this.assertOpenCart(cart);
    const item = cart.items.id(itemId);
    if (!item) throw new NotFoundException('ردیف سبد خرید پیدا نشد.');
    item.deleteOne();
    this.recalculateCart(cart);
    await cart.save();
    return cart;
  }

  async convertCart(request: TenantRequest, cartId: string, idempotencyKey: string) {
    if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 180) {
      throw new BadRequestException('هدر Idempotency-Key الزامی و باید بین ۸ تا ۱۸۰ کاراکتر باشد.');
    }
    const cart = await this.getCartDocument(request, cartId);
    const invoices = tenantModel<any>(request.tenantConnection, 'BusinessInvoice', InvoiceSchema, 'invoices');
    const existing = await invoices.findOne({ $or: [{ sourceCartId: cart._id }, { idempotencyKey }] }).lean().exec();
    if (existing) return existing;
    this.assertOpenCart(cart);
    if (!cart.items?.length) throw new BadRequestException('سبد خرید خالی است.');

    const customers = tenantModel<any>(request.tenantConnection, 'BusinessCustomer', CustomerSchema, 'customers');
    const customer = await customers.findById(cart.customerId).lean().exec();
    if (!customer) throw new NotFoundException('مشتری فاکتور پیدا نشد.');
    await invoices.init();
    const settings = await request.tenantConnection.collection<TenantBusinessSettings>('business_settings').findOne({ _id: 'default' });
    const storeCode = String(settings?.storeCode ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{2,6}$/.test(storeCode)) {
      throw new BadRequestException('کد اختصاری فروشگاه را ابتدا در تنظیمات کسب‌وکار ثبت کنید.');
    }
    const yearCode = this.persianYearCode(new Date());
    const prefix = storeCode + yearCode;
    const latest = await invoices.findOne({ number: new RegExp('^' + prefix + '\\d{6}$') }).sort({ number: -1 }).lean().exec();
    const initialSequence = Number(String(latest?.number ?? '').slice(prefix.length)) || 0;
    const sequence = await this.nextSequence(request, 'invoice:' + prefix, initialSequence);
    if (sequence > 999999) throw new BadRequestException('ظرفیت شمارنده شش‌رقمی فاکتور برای سال جاری تکمیل شده است.');
    const number = prefix + String(sequence).padStart(6, '0');
    try {
      const invoice = await invoices.create({
        number,
        idempotencyKey,
        sourceCartId: cart._id,
        customerId: cart.customerId,
        customerSnapshot: {
          displayName: customer.displayName,
          phone: customer.phone ?? customer.mobile,
          email: customer.email,
          address: customer.address,
          nationalId: customer.nationalId,
          economicCode: customer.economicCode,
        },
        warehouseId: cart.warehouseId,
        status: 'draft',
        items: cart.items.map((item: any) => item.toObject ? item.toObject() : item),
        subtotalMinor: cart.subtotalMinor,
        discountMinor: cart.discountMinor,
        taxMinor: cart.taxMinor,
        taxRateBps: Number(cart.taxRateBps ?? cart.items?.[0]?.taxRateBps ?? 0),
        totalMinor: cart.totalMinor,
        paidMinor: 0,
        dueMinor: cart.totalMinor,
        currencyCode: cart.currencyCode,
        createdBy: request.actor.id,
      });
      cart.status = 'converted';
      cart.convertedAt = new Date();
      cart.invoiceId = invoice._id;
      await cart.save();
      return invoice;
    } catch (error) {
      if (this.isDuplicateKey(error)) {
        const duplicate = await invoices.findOne({ $or: [{ sourceCartId: cart._id }, { idempotencyKey }] }).lean().exec();
        if (duplicate) return duplicate;
        throw new ConflictException('تبدیل سبد خرید هم‌زمان انجام شده است.');
      }
      throw error;
    }
  }


  async marketplaceOrderDiagnostics(request: TenantRequest, orderNumber?: string) {
    const db = request.tenantConnection.db;
    if (!db) throw new ConflictException('پایگاه داده کسب‌وکار آماده نیست.');
    const filter = orderNumber ? { orderNumber } : {};
    const [state, logs, invoices] = await Promise.all([
      db.collection<any>('marketplaceOrderSyncState').findOne({ _id: 'default' }),
      db.collection<any>('marketplaceOrderSyncLogs')
        .find(filter).sort({ occurredAt: -1, _id: -1 }).limit(30).toArray(),
      db.collection<any>('invoices')
        .find({
          'marketplaceSource.provider': 'dehaat',
          ...(orderNumber ? { 'marketplaceSource.orderNumber': orderNumber } : {}),
        }, { projection: { number: 1, status: 1, createdAt: 1, totalMinor: 1, currencyCode: 1, marketplaceSource: 1 } })
        .sort({ createdAt: -1, _id: -1 }).limit(orderNumber ? 3 : 10).toArray(),
    ]);

    let core: any = null;
    if (orderNumber) {
      try {
        core = await this.core.diagnoseBusinessMarketplaceOrder(
          String(request.tenant.businessId), orderNumber,
        );
      } catch (error) {
        core = {
          available: false,
          errorMessage: error instanceof Error ? error.message : 'دریافت گزارش از هسته دهات ناموفق بود.',
        };
      }
    }

    const localInvoice = orderNumber
      ? invoices.find(invoice => String(invoice.marketplaceSource?.orderNumber ?? '') === orderNumber) ?? null
      : null;
    return {
      state: state ? {
        status: state.status ?? 'unknown',
        lastStartedAt: state.lastStartedAt ?? null,
        lastCompletedAt: state.lastCompletedAt ?? null,
        lastFetchedAt: state.lastFetchedAt ?? null,
        lastFetchedCount: Number(state.lastFetchedCount ?? 0),
        lastImportedCount: Number(state.lastImportedCount ?? 0),
        lastSettledCount: Number(state.lastSettledCount ?? 0),
        pendingSettlementCount: Number(state.pendingSettlementCount ?? 0),
        lastFailedCount: Number(state.lastFailedCount ?? 0),
        lastError: state.lastError ?? null,
        updatedAt: state.updatedAt ?? null,
      } : null,
      logs: logs.map(log => ({
        orderNumber: log.orderNumber ?? null,
        stage: log.stage ?? 'unknown',
        status: log.status ?? 'unknown',
        error: log.error ?? null,
        details: log.details ?? null,
        occurredAt: log.occurredAt ?? null,
      })),
      invoices: invoices.map(invoice => ({
        id: String(invoice._id),
        number: invoice.number ?? null,
        status: invoice.status ?? 'unknown',
        createdAt: invoice.createdAt ?? null,
        totalMinor: invoice.totalMinor ?? null,
        currencyCode: invoice.currencyCode ?? 'IRR',
        orderNumber: invoice.marketplaceSource?.orderNumber ?? null,
      })),
      targetOrder: orderNumber ? {
        orderNumber,
        core,
        localInvoice: localInvoice ? {
          id: String(localInvoice._id),
          number: localInvoice.number ?? null,
          status: localInvoice.status ?? 'unknown',
          fulfillmentStatus: localInvoice.marketplaceSource?.fulfillmentStatus ?? 'pending',
          settlementStatus: localInvoice.marketplaceSource?.settlementStatus ?? 'pending',
          commissionAmountMinor: localInvoice.marketplaceSource?.commissionAmountMinor ?? null,
          payoutAmountMinor: localInvoice.marketplaceSource?.payoutAmountMinor ?? null,
          createdAt: localInvoice.createdAt ?? null,
        } : null,
      } : null,
    };
  }

  private async recordMarketplaceOrderEvent(
    request: TenantRequest, orderId: string, orderNumber: string, stage: string,
    status: 'succeeded' | 'failed', details?: Record<string, unknown>, error?: unknown,
  ) {
    const db = request.tenantConnection.db;
    if (!db) return;
    await db.collection<any>('marketplaceOrderSyncLogs').insertOne({
      _id: randomUUID(), orderId, orderNumber, stage, status,
      ...(details && { details }),
      ...(error !== undefined ? { error: error instanceof Error ? error.message : String(error) } : {}),
      occurredAt: new Date(), schemaVersion: 1,
    }).catch(() => undefined);
  }

  async findMarketplaceOrderInvoice(request: TenantRequest, orderId: string) {
    if (!/^[a-f0-9]{64}$/i.test(orderId)) throw new BadRequestException('شناسه سفارش بازارگاه معتبر نیست.');
    const invoices = tenantModel<any>(request.tenantConnection, 'BusinessInvoice', InvoiceSchema, 'invoices');
    return invoices.findOne({ 'marketplaceSource.orderId': orderId }).lean().exec();
  }

  private async ensureMarketplaceOrderIssued(request: TenantRequest, invoice: any) {
    const businessId = String(request.tenant.businessId);
    const orderId = String(invoice?.marketplaceSource?.orderId ?? '');
    if (invoice?.marketplaceSource?.provider !== 'dehaat' || !/^[a-f0-9]{64}$/i.test(orderId)) {
      throw new ConflictException('فاکتور سفارش بازارگاه برای صدور معتبر نیست.');
    }
    await this.core.reserveBusinessMarketplaceOrder(businessId, orderId);
    const issued = await this.issueMarketplaceOrderInvoice(request, String(invoice._id));
    await this.core.acknowledgeBusinessMarketplaceOrder(businessId, orderId, String(issued.number ?? issued._id));
    return issued;
  }

  async syncMarketplaceOrderProgress(request: TenantRequest, order: any) {
    const orderId = String(order?.orderId ?? '');
    const invoice = await this.findMarketplaceOrderInvoice(request, orderId);
    if (!invoice) return null;
    const sourceStatus = String(order.fulfillmentStatus ?? 'pending');
    const status = ['pending', 'accepted', 'preparing', 'ready', 'handed_over', 'completed'].includes(sourceStatus)
      ? sourceStatus : 'pending';
    const customerDeliveryPreference = this.marketplaceDeliveryPreference(order.delivery);
    const businessLoadingSchedule = this.marketplaceBusinessLoadingSchedule(order.fulfillmentSchedule);
    const raw = request.tenantConnection.collection('invoices');
    await raw.updateOne(
      { _id: invoice._id, 'marketplaceSource.provider': 'dehaat' },
      { $set: {
        'marketplaceSource.fulfillmentStatus': status,
        'marketplaceSource.coreOrderStatus': String(order.status ?? 'unknown'),
        ...(customerDeliveryPreference ? { 'marketplaceSource.customerDeliveryPreference': customerDeliveryPreference } : {}),
        ...(businessLoadingSchedule ? { 'marketplaceSource.businessLoadingSchedule': businessLoadingSchedule } : {}),
        ...(status === 'handed_over' && !invoice.marketplaceSource?.handedOverAt ? { 'marketplaceSource.handedOverAt': new Date() } : {}),
        updatedAt: new Date(),
      } },
    );
    let updated = await this.findMarketplaceOrderInvoice(request, orderId);
    if (updated?.status === 'draft' && status !== 'pending') {
      await this.ensureMarketplaceOrderIssued(request, updated);
      updated = await this.findMarketplaceOrderInvoice(request, orderId);
    }
    if (updated && status !== 'pending' && updated.status !== 'draft' && order.businessSyncStatus !== 'synced') {
      await this.core.reserveBusinessMarketplaceOrder(String(request.tenant.businessId), orderId);
      await this.core.acknowledgeBusinessMarketplaceOrder(
        String(request.tenant.businessId), orderId, String(updated.number ?? updated._id),
      );
      await this.recordMarketplaceOrderEvent(
        request, orderId, String(updated.marketplaceSource?.orderNumber ?? orderId),
        'order.acknowledged', 'succeeded', { recoveredByScheduler: true },
      );
    }
    return updated;
  }

  async updateMarketplaceFulfillment(
    request: TenantRequest, orderId: string, target: 'accepted' | 'preparing' | 'ready',
    schedule?: { loadingDate: string; loadingSlot: string },
  ) {
    const businessId = String(request.tenant.businessId);
    if (target === 'accepted' && (!schedule ||
        !/^\d{4}-\d{2}-\d{2}$/.test(schedule.loadingDate) ||
        !['morning', 'afternoon', 'evening'].includes(schedule.loadingSlot))) {
      throw new BadRequestException('برای تأیید سفارش، تاریخ و بازه بارگیری را مشخص کنید.');
    }
    const invoice = await this.findMarketplaceOrderInvoice(request, orderId);
    if (!invoice || invoice.marketplaceSource?.provider !== 'dehaat' ||
        String(invoice.marketplaceSource?.businessId ?? '') !== businessId) {
      throw new NotFoundException('فاکتور سفارش بازارگاه برای این کسب‌وکار پیدا نشد.');
    }
    if (invoice.marketplaceSource?.settlementStatus === 'settled' || invoice.marketplaceSource?.fulfillmentStatus === 'completed') {
      throw new ConflictException('سفارش تحویل‌شده و تسویه‌شده قابل تغییر مرحله نیست.');
    }
    const current = String(invoice.marketplaceSource?.fulfillmentStatus ?? 'pending');
    const allowed: Record<string, string> = { pending: 'accepted', accepted: 'preparing', preparing: 'ready' };
    if (current !== target && allowed[current] !== target) {
      throw new ConflictException('ترتیب مراحل سفارش رعایت نشده است؛ ابتدا مرحله قبلی را تکمیل کنید.');
    }

    let stage = target === 'accepted' ? 'inventory.reserve' : 'fulfillment.' + target;
    const orderNumber = String(invoice.marketplaceSource?.orderNumber ?? orderId);
    try {
      if (target === 'accepted') {
        await this.core.reserveBusinessMarketplaceOrder(businessId, orderId);
        await this.recordMarketplaceOrderEvent(request, orderId, orderNumber, 'inventory.reserved', 'succeeded');
        stage = 'invoice.issue';
        const issued = await this.issueMarketplaceOrderInvoice(request, String(invoice._id));
        await this.recordMarketplaceOrderEvent(request, orderId, orderNumber, 'invoice.issued', 'succeeded', {
          invoiceNumber: String(issued.number ?? ''),
        });
        stage = 'fulfillment.accepted';
        await this.core.updateBusinessMarketplaceOrderFulfillment(businessId, orderId, 'accepted', schedule);
        await this.recordMarketplaceOrderEvent(request, orderId, orderNumber, 'fulfillment.accepted', 'succeeded', {
          loadingDate: schedule?.loadingDate, loadingSlot: schedule?.loadingSlot,
        });
        stage = 'order.acknowledge';
        await this.core.acknowledgeBusinessMarketplaceOrder(businessId, orderId, String(issued.number ?? issued._id));
        await this.recordMarketplaceOrderEvent(request, orderId, orderNumber, 'order.acknowledged', 'succeeded');
      } else {
        await this.core.updateBusinessMarketplaceOrderFulfillment(businessId, orderId, target);
        await this.recordMarketplaceOrderEvent(request, orderId, orderNumber, 'fulfillment.' + target, 'succeeded');
      }

      const now = new Date();
      const raw = request.tenantConnection.collection('invoices');
      await raw.updateOne(
        { _id: invoice._id, 'marketplaceSource.provider': 'dehaat' },
        { $set: {
          'marketplaceSource.fulfillmentStatus': target,
          ...(target === 'accepted' ? { 'marketplaceSource.acceptedAt': now } : {}),
          ...(target === 'preparing' ? { 'marketplaceSource.preparingAt': now } : {}),
          ...(target === 'ready' ? { 'marketplaceSource.readyAt': now } : {}),
          ...(target === 'accepted' && schedule ? { 'marketplaceSource.businessLoadingSchedule': {
            loadingDate: schedule.loadingDate,
            loadingSlot: schedule.loadingSlot,
            confirmedAt: now,
            confirmedBy: request.actor.id,
          } } : {}),
          updatedAt: now,
        } },
      );
      return this.findMarketplaceOrderInvoice(request, orderId);
    } catch (error) {
      await this.recordMarketplaceOrderEvent(request, orderId, orderNumber, stage, 'failed', undefined, error);
      throw error;
    }
  }

  async settleMarketplaceOrder(request: TenantRequest, settlement: any) {
    const businessId = String(request.tenant.businessId);
    const orderId = String(settlement?.orderId ?? '');
    const grossAmountMinor = Number(settlement?.grossAmountMinor);
    const commissionAmountMinor = Number(settlement?.commissionAmountMinor);
    const payoutAmountMinor = Number(settlement?.payoutAmountMinor);
    const exchangeRateTomanPerKarsha = Number(settlement?.exchangeRateTomanPerKarsha);
    if (!/^[a-f0-9]{64}$/i.test(orderId) || String(settlement?.businessId ?? '') !== businessId ||
        String(settlement?.currencyCode ?? '').toUpperCase() !== 'IRR' ||
        !Number.isSafeInteger(grossAmountMinor) || grossAmountMinor <= 0 ||
        !Number.isSafeInteger(commissionAmountMinor) || commissionAmountMinor < 0 ||
        !Number.isSafeInteger(payoutAmountMinor) || payoutAmountMinor < 0 ||
        commissionAmountMinor + payoutAmountMinor !== grossAmountMinor ||
        !Number.isFinite(exchangeRateTomanPerKarsha) || exchangeRateTomanPerKarsha <= 0) {
      throw new BadRequestException('اطلاعات تسویه ریالی سفارش دهات معتبر نیست.');
    }
    let invoice = await this.findMarketplaceOrderInvoice(request, orderId);
    if (!invoice || invoice.marketplaceSource?.provider !== 'dehaat' ||
        String(invoice.marketplaceSource?.businessId ?? '') !== businessId) {
      throw new NotFoundException('فاکتور متناظر با تسویه سفارش دهات پیدا نشد.');
    }
    if (invoice.status === 'void') throw new ConflictException('فاکتور باطل‌شده قابل تسویه نیست.');
    if (invoice.status === 'draft' || invoice.status === 'issuing') {
      await this.ensureMarketplaceOrderIssued(request, invoice);
      invoice = await this.findMarketplaceOrderInvoice(request, orderId);
    }
    if (!invoice || Number(invoice.totalMinor) !== grossAmountMinor || String(invoice.currencyCode).toUpperCase() !== 'IRR') {
      throw new ConflictException('مبلغ تسویه سفارش با فاکتور ریالی کسب‌وکار مطابقت ندارد.');
    }
    const sourceCommission = invoice.marketplaceSource?.commissionAmountMinor;
    const sourcePayout = invoice.marketplaceSource?.payoutAmountMinor;
    if ((sourceCommission != null && Number(sourceCommission) !== commissionAmountMinor) ||
        (sourcePayout != null && Number(sourcePayout) !== payoutAmountMinor)) {
      throw new ConflictException('پورسانت یا خالص تسویه با تصویر مالی ثبت‌شده در زمان سفارش مطابقت ندارد.');
    }
    const existingSettlementPayment = (invoice.payments ?? []).find((payment: any) => payment.idempotencyKey === 'dehaat-settlement:' + orderId);
    const manualPayments = (invoice.payments ?? []).filter((payment: any) => payment.method !== 'dehaat_escrow');
    if (manualPayments.length || (Number(invoice.paidMinor || 0) > 0 && !existingSettlementPayment)) {
      throw new ConflictException('برای این فاکتور دریافت وجه دستی ثبت شده است؛ تسویه خودکار بدون تطبیق مالی مجاز نیست.');
    }

    const journal = await this.accounting.postMarketplaceSettlement(request, invoice, settlement);
    const idempotencyKey = 'dehaat-settlement:' + orderId;
    const now = new Date();
    const payment = {
      _id: new Types.ObjectId(),
      idempotencyKey,
      amountMinor: grossAmountMinor,
      method: 'dehaat_escrow',
      reference: String(settlement.orderNumber ?? orderId),
      receivedAt: settlement.deliveredAt ? new Date(settlement.deliveredAt) : now,
      receivedBy: 'dehaat-marketplace',
    };
    const raw = request.tenantConnection.collection<any>('invoices');
    await raw.updateOne(
      { _id: invoice._id, 'payments.idempotencyKey': { $ne: idempotencyKey } },
      { $push: { payments: payment } } as any,
    );
    await raw.updateOne(
      { _id: invoice._id, 'marketplaceSource.orderId': orderId },
      { $set: {
        status: 'paid',
        paidMinor: grossAmountMinor,
        dueMinor: 0,
        'marketplaceSource.paymentStatus': 'settled',
        'marketplaceSource.settlementStatus': 'settled',
        'marketplaceSource.fulfillmentStatus': 'completed',
        'marketplaceSource.coreOrderStatus': 'completed',
        'marketplaceSource.grossAmountMinor': grossAmountMinor,
        'marketplaceSource.commissionAmountMinor': commissionAmountMinor,
        'marketplaceSource.payoutAmountMinor': payoutAmountMinor,
        'marketplaceSource.exchangeRateTomanPerKarsha': exchangeRateTomanPerKarsha,
        'marketplaceSource.exchangeRateSnapshots': Array.isArray(settlement.exchangeRateSnapshots) ? settlement.exchangeRateSnapshots : [exchangeRateTomanPerKarsha],
        'marketplaceSource.karshaPayoutMinor': Number(settlement.karshaPayoutMinor ?? 0),
        'marketplaceSource.categoryCommissions': Array.isArray(settlement.categories) ? settlement.categories : invoice.marketplaceSource?.categoryCommissions ?? [],
        'marketplaceSource.settlementJournalNumber': String(journal.journalNumber ?? journal._id),
        'marketplaceSource.deliveredAt': settlement.deliveredAt ? new Date(settlement.deliveredAt) : now,
        'marketplaceSource.settledAt': now,
        updatedAt: now,
      } },
    );
    const settledInvoice = await this.findMarketplaceOrderInvoice(request, orderId);
    return {
      invoice: settledInvoice,
      journalNumber: String(journal.journalNumber ?? journal._id),
      journalId: String(journal._id),
      idempotent: invoice.marketplaceSource?.settlementStatus === 'settled',
    };
  }

  async prepareMarketplaceOrder(request: TenantRequest, order: any) {
    const businessId = String(request.tenant.businessId);
    const orderId = String(order?.orderId ?? '');
    if (!/^[a-f0-9]{64}$/i.test(orderId) || String(order?.businessId ?? '') !== businessId ||
        !Array.isArray(order?.items) || !order.items.length || order.items.length > 50) {
      throw new BadRequestException('ساختار سفارش بازارگاه دهات یا شناسه کسب‌وکار معتبر نیست.');
    }

    const invoices = tenantModel<any>(request.tenantConnection, 'BusinessInvoice', InvoiceSchema, 'invoices');
    await invoices.init();
    const existing = await invoices.findOne({ 'marketplaceSource.orderId': orderId }).exec();
    if (existing) {
      if (String(existing.marketplaceSource?.businessId ?? '') !== businessId ||
          existing.marketplaceSource?.provider !== 'dehaat') {
        throw new ConflictException('شناسه سفارش بازارگاه قبلاً برای منبع دیگری ثبت شده است.');
      }
      if (existing.status === 'void') throw new ConflictException('فاکتور سفارش بازارگاه باطل شده و قابل همگام‌سازی نیست.');
      if (existing.status !== 'draft') return existing;
    }

    const products = tenantModel<any>(request.tenantConnection, 'BusinessProduct', BusinessProductSchema, 'business_products');
    const warehouses = tenantModel<any>(request.tenantConnection, 'BusinessWarehouse', WarehouseSchema, 'warehouses');
    const customers = tenantModel<any>(request.tenantConnection, 'BusinessCustomer', CustomerSchema, 'customers');
    const balances = tenantModel<any>(request.tenantConnection, 'InventoryBalance', InventoryBalanceSchema, 'inventory_balances');

    const normalizedItems: any[] = [];
    const requiredStock = new Map<string, number>();
    let commissionTotalMinor = 0;
    const exchangeRates = new Set<number>();
    const productIds = new Set<string>();
    const warehouseIds = new Set<string>();

    for (const line of order.items) {
      const businessProductId = String(line.businessProductId ?? '');
      const coreProductId = String(line.coreProductId ?? '');
      const warehouseId = String(line.pickupLocation?.id ?? '');
      if (!isObjectIdOrHexString(businessProductId) || !isObjectIdOrHexString(coreProductId) ||
          !isObjectIdOrHexString(warehouseId)) {
        throw new BadRequestException('شناسه محصول کسب‌وکار، محصول دهات یا انبار بارگیری معتبر نیست.');
      }
      const quantity = Math.round(Number(line.baseQuantity) * 1_000_000) / 1_000_000;
      const unitPriceMinor = Number(line.sourcePriceMinor);
      const currencyCode = String(line.sourceCurrencyCode ?? '').toUpperCase();
      if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000_000 ||
          !Number.isSafeInteger(unitPriceMinor) || unitPriceMinor <= 0 || currencyCode !== 'IRR') {
        throw new BadRequestException('مقدار یا قیمت ریالی یکی از اقلام سفارش بازارگاه معتبر نیست.');
      }
      const product = await products.findOne({
        _id: businessProductId, coreProductId, isActive: true, archivedAt: null,
      }).lean().exec();
      if (!product) throw new NotFoundException('محصول متصل به دهات در پنل کسب‌وکار پیدا نشد: ' + businessProductId);
      const warehouse = await warehouses.findOne({
        _id: warehouseId, isActive: true, archivedAt: null,
      }).lean().exec();
      if (!warehouse) throw new NotFoundException('انبار بارگیری سفارش در پنل کسب‌وکار پیدا نشد: ' + warehouseId);

      const grossMinor = Math.round(quantity * unitPriceMinor);
      const commissionRateBps = Number(line.commissionRateBps ?? 0);
      const exchangeRateTomanPerKarsha = Number(line.exchangeRateTomanPerKarsha);
      if (!Number.isSafeInteger(grossMinor) || grossMinor <= 0 ||
          !Number.isSafeInteger(commissionRateBps) || commissionRateBps < 0 || commissionRateBps > 10000 ||
          !Number.isFinite(exchangeRateTomanPerKarsha) || exchangeRateTomanPerKarsha <= 0) {
        throw new BadRequestException('مبلغ، پورسانت یا نرخ تبدیل یکی از اقلام سفارش معتبر نیست.');
      }
      const commissionMinor = Math.round(grossMinor * commissionRateBps / 10000);
      if (!Number.isSafeInteger(commissionMinor) || commissionMinor < 0 || commissionMinor > grossMinor) {
        throw new BadRequestException('مبلغ پورسانت یکی از اقلام سفارش معتبر نیست.');
      }
      commissionTotalMinor += commissionMinor;
      exchangeRates.add(exchangeRateTomanPerKarsha);
      const stockKey = businessProductId + ':' + warehouseId;
      requiredStock.set(stockKey, (requiredStock.get(stockKey) ?? 0) + quantity);
      productIds.add(businessProductId);
      warehouseIds.add(warehouseId);
      normalizedItems.push({
        productId: product._id,
        warehouseId: warehouse._id,
        name: product.name,
        sku: product.sku,
        imageUrl: product.imageUrl,
        quantity,
        unitCode: product.baseUnitCode,
        baseUnitCode: product.baseUnitCode,
        baseQuantity: quantity,
        conversionNumerator: 1,
        conversionDenominator: 1,
        priceTierCode: 'retail',
        unitPriceMinor,
        grossMinor,
        discountMinor: 0,
        taxRateBps: 0,
        taxMinor: 0,
        totalMinor: grossMinor,
        currencyCode: 'IRR',
        commissionRateBps,
        commissionMinor,
        exchangeRateTomanPerKarsha,
        commissionCategoryId: line.commissionCategoryId ? String(line.commissionCategoryId) : undefined,
        commissionCategoryName: String(line.commissionCategoryName || 'دسته‌بندی نامشخص'),
        commissionPolicyVersion: Number(line.commissionPolicyVersion ?? 0),
      });
    }

    const balanceRows = await balances.find({
      productId: { $in: [...productIds].map(id => new Types.ObjectId(id)) },
      warehouseId: { $in: [...warehouseIds].map(id => new Types.ObjectId(id)) },
    }).select('productId warehouseId quantityBase').lean().exec();
    const availableByKey = new Map(balanceRows.map(row => [
      String(row.productId) + ':' + String(row.warehouseId), Number(row.quantityBase ?? 0),
    ]));
    for (const [key, quantity] of requiredStock) {
      if ((availableByKey.get(key) ?? 0) + 0.000001 < quantity) {
        throw new ConflictException('موجودی انبار انتخاب‌شده برای سفارش بازارگاه کافی نیست: ' + key);
      }
    }

    const customerCode = 'DHT-MARKETPLACE';
    let marketplaceCustomer = await customers.findOne({ customerCode }).exec();
    if (!marketplaceCustomer) {
      try {
        marketplaceCustomer = await customers.create({
          customerCode,
          type: 'company',
          displayName: 'بازارگاه دهات',
          companyName: 'دهات',
          isActive: true,
        });
      } catch (error) {
        if (!this.isDuplicateKey(error)) throw error;
        marketplaceCustomer = await customers.findOne({ customerCode }).exec();
      }
    }
    if (!marketplaceCustomer) throw new ConflictException('حساب مشتری بازارگاه دهات ایجاد نشد.');

    const settings = await request.tenantConnection.collection<TenantBusinessSettings>('business_settings')
      .findOne({ _id: 'default' });
    const configuredStoreCode = String(settings?.storeCode ?? '').trim().toUpperCase();
    const storeCode = /^[A-Z0-9]{2,6}$/.test(configuredStoreCode) ? configuredStoreCode : 'DHT';
    const yearCode = this.persianYearCode(new Date());
    const prefix = storeCode + yearCode;
    let number = String(existing?.number ?? '');
    if (!number) {
      const latest = await invoices.findOne({ number: new RegExp('^' + prefix) })
        .sort({ number: -1 }).lean().exec();
      const initialSequence = Number(String(latest?.number ?? '').slice(prefix.length)) || 0;
      const sequence = await this.nextSequence(request, 'invoice:' + prefix, initialSequence);
      if (sequence > 999999) throw new BadRequestException('ظرفیت شمارنده شش‌رقمی فاکتور برای سال جاری تکمیل شده است.');
      number = prefix + String(sequence).padStart(6, '0');
    }
    const subtotalMinor = normalizedItems.reduce((sum: number, item: any) => sum + Number(item.grossMinor), 0);
    const categoryCommissionMap = new Map<string, {
      categoryId: string | null; categoryName: string; rateBps: number; policyVersion: number;
      grossAmountMinor: number; commissionAmountMinor: number;
    }>();
    for (const item of normalizedItems) {
      const key = [item.commissionCategoryId ?? 'uncategorized', item.commissionRateBps, item.commissionPolicyVersion].join(':');
      const current = categoryCommissionMap.get(key) ?? {
        categoryId: item.commissionCategoryId ?? null,
        categoryName: item.commissionCategoryName ?? 'دسته‌بندی نامشخص',
        rateBps: item.commissionRateBps,
        policyVersion: item.commissionPolicyVersion,
        grossAmountMinor: 0,
        commissionAmountMinor: 0,
      };
      current.grossAmountMinor += item.totalMinor;
      current.commissionAmountMinor += item.commissionMinor;
      categoryCommissionMap.set(key, current);
    }
    const categoryCommissions = [...categoryCommissionMap.values()];
    if (!Number.isSafeInteger(subtotalMinor) || subtotalMinor <= 0 ||
        !Number.isSafeInteger(commissionTotalMinor) || commissionTotalMinor < 0 || commissionTotalMinor > subtotalMinor) {
      throw new BadRequestException('جمع مبلغ سفارش بازارگاه معتبر نیست.');
    }

    const customerDeliveryPreference = this.marketplaceDeliveryPreference(order.delivery);
    const businessLoadingSchedule = this.marketplaceBusinessLoadingSchedule(order.fulfillmentSchedule);
    const invoiceData = {
      number,
      idempotencyKey: existing?.idempotencyKey ?? ('dehaat-order:' + orderId),
      marketplaceSource: {
        provider: 'dehaat',
        orderId,
        orderNumber: String(order.orderNumber ?? orderId),
        businessId,
        buyerMemberId: String(order.customer?.memberId ?? ''),
        buyerName: String(order.customer?.name ?? 'مشتری دهات'),
        ...(order.customer?.phone && { buyerPhone: String(order.customer.phone) }),
        ...(order.customer?.city && { buyerCity: String(order.customer.city) }),
        ...(order.customer?.province && { buyerProvince: String(order.customer.province) }),
        ...(customerDeliveryPreference ? { customerDeliveryPreference } : {}),
        ...(businessLoadingSchedule ? { businessLoadingSchedule } : {}),
        paymentMethod: 'karsha',
        paymentStatus: 'held',
        settlementStatus: 'pending',
        fulfillmentStatus: String(order.fulfillmentStatus ?? 'pending'),
        coreOrderStatus: String(order.status ?? 'pending'),
        grossAmountMinor: subtotalMinor,
        commissionAmountMinor: commissionTotalMinor,
        payoutAmountMinor: subtotalMinor - commissionTotalMinor,
        exchangeRateTomanPerKarsha: [...exchangeRates][0],
        exchangeRateSnapshots: [...exchangeRates].sort((a, b) => a - b),
        categoryCommissions,
      },
      customerId: marketplaceCustomer._id,
      customerSnapshot: { displayName: marketplaceCustomer.displayName },
      warehouseId: normalizedItems[0].warehouseId,
      status: 'draft',
      items: normalizedItems,
      subtotalMinor,
      discountMinor: 0,
      taxMinor: 0,
      taxRateBps: 0,
      totalMinor: subtotalMinor,
      paidMinor: 0,
      dueMinor: subtotalMinor,
      currencyCode: 'IRR',
      createdBy: 'dehaat-marketplace',
      notes: 'سفارش بازارگاه دهات ' + String(order.orderNumber ?? orderId) +
        '؛ پرداخت مشتری در حساب واسط دهات نگهداری می‌شود.',
    };

    if (existing) {
      existing.set(invoiceData);
      await existing.save();
      return existing;
    }
    try {
      return await invoices.create(invoiceData);
    } catch (error) {
      if (!this.isDuplicateKey(error)) throw error;
      const duplicate = await invoices.findOne({ 'marketplaceSource.orderId': orderId }).exec();
      if (duplicate) return duplicate;
      throw new ConflictException('ثبت فاکتور سفارش بازارگاه هم‌زمان انجام شده است.');
    }
  }

  async issueMarketplaceOrderInvoice(request: TenantRequest, invoiceId: string) {
    if (!isObjectIdOrHexString(invoiceId)) throw new NotFoundException('فاکتور سفارش بازارگاه پیدا نشد.');
    const invoices = tenantModel<any>(request.tenantConnection, 'BusinessInvoice', InvoiceSchema, 'invoices');
    const invoice = await invoices.findById(invoiceId).exec();
    if (!invoice || invoice.marketplaceSource?.provider !== 'dehaat') {
      throw new NotFoundException('فاکتور متعلق به سفارش بازارگاه دهات پیدا نشد.');
    }
    if (invoice.status === 'void') throw new ConflictException('فاکتور باطل‌شده قابل صدور نیست.');
    if (invoice.status === 'draft' || invoice.status === 'issuing') {
      return this.issueInvoice(request, invoiceId, true);
    }
    return invoice.toObject ? invoice.toObject() : invoice;
  }

  async listInvoices(request: TenantRequest, page = 1, limit = 25, status?: string, search?: string) {
    const invoices = tenantModel<any>(request.tenantConnection, 'BusinessInvoice', InvoiceSchema, 'invoices');
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const escaped = search?.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = escaped ? new RegExp(escaped, 'iu') : undefined;
    const filter = {
      ...(status && { status }),
      ...(pattern && { $or: [
        { number: pattern },
        { 'customerSnapshot.displayName': pattern },
        { 'marketplaceSource.orderNumber': pattern },
        { 'marketplaceSource.buyerName': pattern },
        { 'marketplaceSource.orderId': pattern },
      ] }),
    };
    const [items, total] = await Promise.all([
      invoices.find(filter).sort({ createdAt: -1 }).skip((safePage - 1) * safeLimit).limit(safeLimit).lean().exec(),
      invoices.countDocuments(filter).exec(),
    ]);
    return { items, total, page: safePage, limit: safeLimit };
  }

  async getInvoice(request: TenantRequest, id: string) {
    if (!isObjectIdOrHexString(id)) throw new NotFoundException('فاکتور پیدا نشد.');
    const invoices = tenantModel<any>(request.tenantConnection, 'BusinessInvoice', InvoiceSchema, 'invoices');
    const invoice = await invoices.findById(id).lean().exec();
    if (!invoice) throw new NotFoundException('فاکتور پیدا نشد.');
    return invoice;
  }

  async issueInvoice(request: TenantRequest, id: string, allowMarketplace = false) {
    const invoices = tenantModel<any>(request.tenantConnection, 'BusinessInvoice', InvoiceSchema, 'invoices');
    let invoice = await invoices.findById(id).exec();
    if (!invoice) throw new NotFoundException('فاکتور پیدا نشد.');
    if (invoice.marketplaceSource?.provider === 'dehaat' && !allowMarketplace) {
      throw new ConflictException('فاکتور سفارش دهات فقط پس از تأیید فروشنده و از مسیر پردازش سفارش صادر می‌شود.');
    }
    if (['issued', 'partially_paid', 'paid'].includes(invoice.status)) return invoice;
    if (invoice.status === 'void') throw new ConflictException('فاکتور باطل‌شده قابل صدور نیست.');
    if (invoice.status === 'draft') {
      const attemptId = randomUUID();
      await invoices.updateOne(
        { _id: invoice._id, status: 'draft' },
        { $set: { status: 'issuing', issueAttemptId: attemptId, issuedBy: request.actor.id } },
      );
      invoice = await invoices.findById(id).exec();
      if (!invoice) throw new NotFoundException('فاکتور پیدا نشد.');
    }
    if (invoice.status !== 'issuing' || !invoice.issueAttemptId) {
      throw new ConflictException('وضعیت فاکتور برای صدور معتبر نیست.');
    }

    let cogsMinor = 0;
    for (const item of invoice.items) {
      const movement = await this.inventory.postMovement(request, {
        productId: String(item.productId),
        warehouseId: String(item.warehouseId ?? invoice.warehouseId),
        type: 'sale',
        quantityDeltaBase: -Number(item.baseQuantity),
        unitCostMinor: 0,
        idempotencyKey: 'invoice:' + String(invoice._id) + ':' + invoice.issueAttemptId + ':' + String(item._id),
        referenceType: 'invoice',
        referenceId: invoice.number,
        reason: 'صدور فاکتور ' + invoice.number,
        actorId: request.actor.id,
      });
      cogsMinor += Math.round(Number(item.baseQuantity) * Number(movement.unitCostMinor ?? 0));
    }

    await this.accounting.postInvoiceIssue(request, invoice, cogsMinor);
    await invoices.updateOne(
      { _id: invoice._id, status: 'issuing', issueAttemptId: invoice.issueAttemptId },
      { $set: { status: invoice.totalMinor === 0 ? 'paid' : 'issued', issuedAt: new Date(), cogsMinor } },
    );
    return invoices.findById(id).lean().exec();
  }

  async addPayment(request: TenantRequest, id: string, input: InvoicePaymentDto) {
    const invoices = tenantModel<any>(request.tenantConnection, 'BusinessInvoice', InvoiceSchema, 'invoices');
    let invoice = await invoices.findById(id).exec();
    if (!invoice) throw new NotFoundException('فاکتور پیدا نشد.');
    if (invoice.marketplaceSource?.provider === 'dehaat') {
      throw new ConflictException('دریافت وجه سفارش دهات فقط پس از تحویل نهایی و از مسیر تسویه خودکار انجام می‌شود.');
    }
    if (!['issued', 'partially_paid', 'paid'].includes(invoice.status)) {
      throw new ConflictException('برای فاکتور پیش‌نویس یا در حال صدور نمی‌توان دریافت وجه ثبت کرد.');
    }
    const existing = invoice.payments.find((payment: any) => payment.idempotencyKey === input.idempotencyKey);
    if (existing) {
      if (Number(existing.amountMinor) !== input.amountMinor) throw new ConflictException('کلید تکراری پرداخت با مبلغ متفاوت ارسال شده است.');
      await this.accounting.postPayment(request, invoice, existing);
      return invoices.findById(id).lean().exec();
    }
    if (input.amountMinor > Number(invoice.dueMinor)) throw new BadRequestException('مبلغ دریافتی از مانده فاکتور بیشتر است.');

    const payment = {
      _id: new Types.ObjectId(),
      idempotencyKey: input.idempotencyKey,
      amountMinor: input.amountMinor,
      method: input.method,
      reference: input.reference,
      receivedAt: new Date(),
      receivedBy: request.actor.id,
    };
    const raw = request.tenantConnection.collection('invoices');
    const update = await raw.updateOne(
      {
        _id: invoice._id,
        status: { $in: ['issued', 'partially_paid', 'paid'] },
        dueMinor: { $gte: input.amountMinor },
        'payments.idempotencyKey': { $ne: input.idempotencyKey },
      },
      [
        { $set: {
          payments: { $concatArrays: [{ $ifNull: ['$payments', []] }, [payment]] },
          paidMinor: { $add: [{ $ifNull: ['$paidMinor', 0] }, input.amountMinor] },
          dueMinor: { $subtract: ['$dueMinor', input.amountMinor] },
          status: { $cond: [{ $eq: [{ $subtract: ['$dueMinor', input.amountMinor] }, 0] }, 'paid', 'partially_paid'] },
          updatedAt: new Date(),
        } },
      ],
    );
    if (update.modifiedCount !== 1) {
      invoice = await invoices.findById(id).exec();
      const duplicate = invoice?.payments.find((item: any) => item.idempotencyKey === input.idempotencyKey);
      if (!duplicate) throw new ConflictException('مانده فاکتور تغییر کرده است؛ اطلاعات را دوباره بارگذاری کنید.');
      if (Number(duplicate.amountMinor) !== input.amountMinor) throw new ConflictException('کلید تکراری پرداخت با مبلغ متفاوت ارسال شده است.');
    }
    invoice = await invoices.findById(id).exec();
    const savedPayment = invoice?.payments.find((item: any) => item.idempotencyKey === input.idempotencyKey);
    if (!invoice || !savedPayment) throw new ConflictException('ثبت پرداخت کامل نشد.');
    await this.accounting.postPayment(request, invoice, savedPayment);
    return invoices.findById(id).lean().exec();
  }

  async voidInvoice(request: TenantRequest, id: string) {
    const invoices = tenantModel<any>(request.tenantConnection, 'BusinessInvoice', InvoiceSchema, 'invoices');
    const marketplaceInvoice = await invoices.findOne({ _id: id, 'marketplaceSource.provider': 'dehaat' }).lean().exec();
    if (marketplaceInvoice) throw new ConflictException('فاکتور سفارش بازارگاه دهات از این مسیر قابل ابطال نیست.');
    const result = await invoices.updateOne(
      { _id: id, status: 'draft' },
      { $set: { status: 'void', voidedAt: new Date() } },
    );
    if (result.modifiedCount !== 1) throw new ConflictException('فقط فاکتور پیش‌نویس را می‌توان باطل کرد.');
    return { success: true };
  }

  private marketplaceDeliveryPreference(delivery: any) {
    if (!delivery || typeof delivery !== 'object') return undefined;
    const methods = ['economy', 'standard', 'express', 'urgent', 'pickup_at_farm'];
    const slots = ['morning', 'afternoon', 'evening'];
    const routeModes = ['direct', 'hub', 'self_pickup'];
    const rawMethod = String(delivery.method ?? '');
    const method = methods.includes(rawMethod) ? rawMethod : undefined;
    const rawSlot = String(delivery.slot ?? '');
    const slot = slots.includes(rawSlot) ? rawSlot : undefined;
    const dispatchDate = /^\d{4}-\d{2}-\d{2}$/.test(String(delivery.dispatchDate ?? ''))
      ? String(delivery.dispatchDate) : undefined;
    const rawRouteMode = String(delivery.routeMode ?? '');
    const routeMode = routeModes.includes(rawRouteMode) ? rawRouteMode : undefined;
    const priority = method === 'urgent' ? 'urgent' : method === 'express' ? 'high' : method === 'economy' ? 'low' : 'normal';
    return {
      ...(method ? { method } : {}),
      ...(dispatchDate ? { dispatchDate } : {}),
      ...(slot ? { slot } : {}),
      priority,
      ...(routeMode ? { routeMode } : {}),
    };
  }

  private marketplaceBusinessLoadingSchedule(schedule: any) {
    if (!schedule || typeof schedule !== 'object') return undefined;
    const loadingDate = String(schedule.loadingDate ?? '');
    const loadingSlot = String(schedule.loadingSlot ?? '');
    const parsedDate = new Date(loadingDate + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(loadingDate) ||
        Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== loadingDate ||
        !['morning', 'afternoon', 'evening'].includes(loadingSlot)) return undefined;
    const confirmedAt = schedule.acceptedAt ? new Date(schedule.acceptedAt) : null;
    return {
      loadingDate,
      loadingSlot,
      ...(confirmedAt && !Number.isNaN(confirmedAt.getTime()) ? { confirmedAt } : {}),
      ...(schedule.confirmedBy ? { confirmedBy: String(schedule.confirmedBy) } : {}),
    };
  }

  private async getCartDocument(request: TenantRequest, id: string) {
    if (!isObjectIdOrHexString(id)) throw new NotFoundException('سبد خرید پیدا نشد.');
    const carts = tenantModel<any>(request.tenantConnection, 'BusinessCart', CartSchema, 'carts');
    const cart = await carts.findById(id).exec();
    if (!cart) throw new NotFoundException('سبد خرید پیدا نشد.');
    return cart;
  }

  private assertOpenCart(cart: any) {
    if (cart.status !== 'open') throw new ConflictException('سبد خرید قبلاً به فاکتور تبدیل شده است.');
  }

  private assertTaxRateBps(taxRateBps: number) {
    if (!Number.isSafeInteger(taxRateBps) || taxRateBps < 0 || taxRateBps > 2000) {
      throw new BadRequestException('نرخ مالیات باید عدد صحیحی بین صفر تا ۲۰ درصد باشد.');
    }
  }

  private applyCartTaxRate(cart: any, taxRateBps: number) {
    this.assertTaxRateBps(taxRateBps);
    cart.taxRateBps = taxRateBps;
    for (const item of cart.items ?? []) {
      const taxableAmount = Number(item.grossMinor) - Number(item.discountMinor);
      item.taxRateBps = taxRateBps;
      item.taxMinor = Math.round(taxableAmount * taxRateBps / 10_000);
      item.totalMinor = taxableAmount + item.taxMinor;
    }
    this.recalculateCart(cart);
    cart.markModified('items');
  }

  private recalculateCart(cart: any) {
    cart.subtotalMinor = cart.items.reduce((sum: number, item: any) => sum + Number(item.grossMinor), 0);
    cart.discountMinor = cart.items.reduce((sum: number, item: any) => sum + Number(item.discountMinor), 0);
    cart.taxMinor = cart.items.reduce((sum: number, item: any) => sum + Number(item.taxMinor), 0);
    cart.totalMinor = cart.subtotalMinor - cart.discountMinor + cart.taxMinor;
  }

  private persianYearCode(date: Date): string {
    const year = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
      year: '2-digit',
      timeZone: 'Asia/Tehran',
    }).formatToParts(date).find(part => part.type === 'year')?.value;
    if (!year || !/^\d{2}$/.test(year)) throw new BadRequestException('تولید سال فاکتور ناموفق بود.');
    return year;
  }

  private async nextSequence(request: TenantRequest, key: string, initialValue = 0): Promise<number> {
    const db = request.tenantConnection.db;
    if (!db) throw new Error('Tenant database is not connected.');
    const collection = db.collection<{ _id: string; value: number; updatedAt?: Date }>('business_sequences');
    await collection.updateOne({ _id: key }, { $max: { value: initialValue } }, { upsert: true });
    const result: any = await collection.findOneAndUpdate(
      { _id: key },
      { $inc: { value: 1 }, $set: { updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    const document = result && typeof result === 'object' && result.value && typeof result.value === 'object'
      ? result.value
      : result;
    const value = Number(document?.value);
    if (!Number.isSafeInteger(value) || value < 1) throw new BadRequestException('تولید شماره ترتیبی فاکتور ناموفق بود.');
    return value;
  }

  private isDuplicateKey(error: unknown) {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
  }
}
