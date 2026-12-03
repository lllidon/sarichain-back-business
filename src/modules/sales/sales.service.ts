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
import { WarehouseSchema } from '../inventory/inventory.schemas';
import { CartItemDto, CreateCartDto, InvoicePaymentDto, UpdateCartItemDto } from './sales.dto';
import { CartSchema, InvoiceSchema } from './sales.schemas';

@Injectable()
export class SalesService {
  constructor(
    private readonly inventory: InventoryService,
    private readonly accounting: AccountingService,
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
    const latest = await invoices.findOne({ number: new RegExp('^' + prefix + '\\\\d{6}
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

  async listInvoices(request: TenantRequest, page = 1, limit = 25, status?: string, search?: string) {
    const invoices = tenantModel<any>(request.tenantConnection, 'BusinessInvoice', InvoiceSchema, 'invoices');
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const escaped = search?.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = escaped ? new RegExp(escaped, 'iu') : undefined;
    const filter = {
      ...(status && { status }),
      ...(pattern && { $or: [{ number: pattern }, { 'customerSnapshot.displayName': pattern }] }),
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

  async issueInvoice(request: TenantRequest, id: string) {
    const invoices = tenantModel<any>(request.tenantConnection, 'BusinessInvoice', InvoiceSchema, 'invoices');
    let invoice = await invoices.findById(id).exec();
    if (!invoice) throw new NotFoundException('فاکتور پیدا نشد.');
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
        warehouseId: String(invoice.warehouseId),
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
    const result = await invoices.updateOne(
      { _id: id, status: 'draft' },
      { $set: { status: 'void', voidedAt: new Date() } },
    );
    if (result.modifiedCount !== 1) throw new ConflictException('فقط فاکتور پیش‌نویس را می‌توان باطل کرد.');
    return { success: true };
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
    if (!year || !/^\\d{2}$/.test(year)) throw new BadRequestException('تولید سال فاکتور ناموفق بود.');
    return year;
  }

  private async nextSequence(request: TenantRequest, key: string, initialValue = 0): Promise<number> {
    const db = request.tenantConnection.db;
    if (!db) throw new Error('Tenant database is not connected.');
    const collection = db.collection('business_sequences');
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
) }).sort({ number: -1 }).lean().exec();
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

  async listInvoices(request: TenantRequest, page = 1, limit = 25, status?: string, search?: string) {
    const invoices = tenantModel<any>(request.tenantConnection, 'BusinessInvoice', InvoiceSchema, 'invoices');
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const escaped = search?.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = escaped ? new RegExp(escaped, 'iu') : undefined;
    const filter = {
      ...(status && { status }),
      ...(pattern && { $or: [{ number: pattern }, { 'customerSnapshot.displayName': pattern }] }),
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

  async issueInvoice(request: TenantRequest, id: string) {
    const invoices = tenantModel<any>(request.tenantConnection, 'BusinessInvoice', InvoiceSchema, 'invoices');
    let invoice = await invoices.findById(id).exec();
    if (!invoice) throw new NotFoundException('فاکتور پیدا نشد.');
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
        warehouseId: String(invoice.warehouseId),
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
    const result = await invoices.updateOne(
      { _id: id, status: 'draft' },
      { $set: { status: 'void', voidedAt: new Date() } },
    );
    if (result.modifiedCount !== 1) throw new ConflictException('فقط فاکتور پیش‌نویس را می‌توان باطل کرد.');
    return { success: true };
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

  private isDuplicateKey(error: unknown) {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
  }
}
