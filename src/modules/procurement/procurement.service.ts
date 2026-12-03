import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import { tenantModel } from '../../common/tenant-model';
import type { TenantBusinessSettings } from '../../common/tenant-settings';
import { TenantRequest } from '../../common/tenant-request';
import { BusinessProductSchema } from '../catalog/catalog.schemas';
import { InventoryService } from '../inventory/inventory.service';
import { WarehouseSchema } from '../inventory/inventory.schemas';
import { CreatePurchaseInvoiceDto } from './procurement.dto';
import { PurchaseInvoiceSchema } from './procurement.schemas';

@Injectable()
export class ProcurementService {
  constructor(private readonly inventory: InventoryService) {}

  async createPurchaseInvoice(request: TenantRequest, input: CreatePurchaseInvoiceDto) {
    if (!input.idempotencyKey || input.idempotencyKey.length < 8 || input.idempotencyKey.length > 180) {
      throw new BadRequestException('کلید یکتای ثبت فاکتور خرید معتبر نیست.');
    }

    const invoices = tenantModel<any>(request.tenantConnection, 'BusinessPurchaseInvoice', PurchaseInvoiceSchema, 'purchase_invoices');
    await invoices.init();
    const existing = await invoices.findOne({ idempotencyKey: input.idempotencyKey }).lean().exec();
    if (existing) return existing;

    const warehouses = tenantModel<any>(request.tenantConnection, 'BusinessWarehouse', WarehouseSchema, 'warehouses');
    const warehouse = await warehouses.findOne({
      _id: input.warehouseId,
      isActive: true,
      archivedAt: null,
    }).lean().exec();
    if (!warehouse) throw new BadRequestException('انبار فعال پیدا نشد.');

    const products = tenantModel<any>(request.tenantConnection, 'BusinessProduct', BusinessProductSchema, 'business_products');
    const items: Array<Record<string, any>> = [];
    let pricedSubtotalMinor = 0;
    let pricedItemCount = 0;
    let unpricedItemCount = 0;

    for (const line of input.items) {
      const product = await products.findOne({
        _id: line.productId,
        isActive: true,
        archivedAt: null,
      }).lean().exec();
      if (!product) throw new BadRequestException('یکی از کالاهای فاکتور خرید فعال نیست یا پیدا نشد.');

      const baseQuantity = this.inventory.toBaseQuantity(product, Number(line.quantity), line.unitCode);
      let conversionNumerator = 1;
      let conversionDenominator = 1;
      if (line.unitCode === product.secondaryUnitCode) {
        conversionNumerator = Number(product.secondaryToBaseNumerator);
        conversionDenominator = Number(product.secondaryToBaseDenominator);
      }

      const unitCostMinor = line.unitCostMinor === undefined ? undefined : Number(line.unitCostMinor);
      const lineTotalMinor = unitCostMinor === undefined ? undefined : Math.round(Number(line.quantity) * unitCostMinor);
      if (lineTotalMinor !== undefined) {
        if (!Number.isSafeInteger(lineTotalMinor)) throw new BadRequestException('مبلغ یکی از ردیف‌های فاکتور از محدوده مجاز بیشتر است.');
        pricedSubtotalMinor += lineTotalMinor;
        pricedItemCount += 1;
      } else {
        unpricedItemCount += 1;
      }

      items.push({
        productId: product._id,
        name: product.name,
        sku: product.sku,
        imageUrl: product.imageUrl,
        quantity: Number(line.quantity),
        unitCode: line.unitCode,
        baseUnitCode: product.baseUnitCode,
        baseQuantity,
        conversionNumerator,
        conversionDenominator,
        ...(unitCostMinor !== undefined ? { unitCostMinor, lineTotalMinor } : {}),
      });
    }

    if (!Number.isSafeInteger(pricedSubtotalMinor)) throw new BadRequestException('جمع مبلغ اقلام قیمت‌دار از محدوده مجاز بیشتر است.');

    const settings = await request.tenantConnection.collection<TenantBusinessSettings>('business_settings')
      .findOne({ _id: 'default' });
    const storeCode = String(settings?.storeCode ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{2,6}$/.test(storeCode)) {
      throw new BadRequestException('کد اختصاری کسب‌وکار را ابتدا در تنظیمات ثبت کنید.');
    }

    const yearCode = this.persianYearCode(new Date());
    const prefix = 'PUR' + storeCode + yearCode;
    const latest = await invoices.findOne({ number: new RegExp('^' + prefix + '\\d{6}$') })
      .sort({ number: -1 }).lean().exec();
    const initialSequence = Number(String(latest?.number ?? '').slice(prefix.length)) || 0;
    const sequence = await this.nextSequence(request, 'purchase-invoice:' + prefix, initialSequence);
    if (sequence > 999999) throw new BadRequestException('ظرفیت شماره‌گذاری فاکتور خرید تکمیل شده است.');

    try {
      return await invoices.create({
        number: prefix + String(sequence).padStart(6, '0'),
        idempotencyKey: input.idempotencyKey,
        supplierName: input.supplierName.trim(),
        supplierInvoiceNumber: input.supplierInvoiceNumber?.trim() || undefined,
        warehouseId: warehouse._id,
        status: 'draft',
        items,
        pricedSubtotalMinor,
        pricedItemCount,
        unpricedItemCount,
        currencyCode: String(settings?.currencyCode || 'IRR').trim().toUpperCase(),
        notes: input.notes?.trim() || undefined,
        createdBy: request.actor.id,
      });
    } catch (error) {
      if (this.isDuplicateKey(error)) {
        const duplicate = await invoices.findOne({ idempotencyKey: input.idempotencyKey }).lean().exec();
        if (duplicate) return duplicate;
        throw new ConflictException('ثبت فاکتور خرید هم‌زمان انجام شده است؛ دوباره فهرست را بررسی کنید.');
      }
      throw error;
    }
  }

  async receivePurchaseInvoice(request: TenantRequest, id: string) {
    if (!isObjectIdOrHexString(id)) throw new NotFoundException('فاکتور خرید پیدا نشد.');
    const invoices = tenantModel<any>(request.tenantConnection, 'BusinessPurchaseInvoice', PurchaseInvoiceSchema, 'purchase_invoices');
    let invoice = await invoices.findById(id).exec();
    if (!invoice) throw new NotFoundException('فاکتور خرید پیدا نشد.');
    if (invoice.status === 'received') return invoice;
    if (invoice.status === 'draft') {
      await invoices.updateOne(
        { _id: invoice._id, status: 'draft' },
        { $set: { status: 'receiving' } },
      );
      invoice = await invoices.findById(id).exec();
      if (!invoice) throw new NotFoundException('فاکتور خرید پیدا نشد.');
    }
    if (invoice.status !== 'receiving') {
      throw new ConflictException('وضعیت فاکتور خرید برای ورود به انبار معتبر نیست.');
    }

    for (const item of invoice.items) {
      await this.inventory.receive(request, {
        productId: String(item.productId),
        warehouseId: String(invoice.warehouseId),
        quantity: Number(item.quantity),
        unitCode: String(item.unitCode),
        unitCostMinor: Number(item.unitCostMinor ?? 0),
        idempotencyKey: 'purchase-invoice:' + String(invoice._id) + ':' + String(item._id),
        reason: 'ورود کالا از فاکتور خرید ' + invoice.number,
      });
    }

    await invoices.updateOne(
      { _id: invoice._id, status: 'receiving' },
      { $set: { status: 'received', receivedAt: new Date(), receivedBy: request.actor.id } },
    );
    return invoices.findById(id).lean().exec();
  }

  async getPurchaseInvoice(request: TenantRequest, id: string) {
    if (!isObjectIdOrHexString(id)) throw new NotFoundException('فاکتور خرید پیدا نشد.');
    const invoices = tenantModel<any>(request.tenantConnection, 'BusinessPurchaseInvoice', PurchaseInvoiceSchema, 'purchase_invoices');
    const invoice = await invoices.findById(id).lean().exec();
    if (!invoice) throw new NotFoundException('فاکتور خرید پیدا نشد.');
    return invoice;
  }

  async listPurchaseInvoices(request: TenantRequest, page = 1, limit = 25, status?: string, search?: string) {
    const invoices = tenantModel<any>(request.tenantConnection, 'BusinessPurchaseInvoice', PurchaseInvoiceSchema, 'purchase_invoices');
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const allowedStatuses = new Set(['draft', 'receiving', 'received']);
    if (status && !allowedStatuses.has(status)) throw new BadRequestException('فیلتر وضعیت فاکتور خرید معتبر نیست.');
    const escaped = search?.trim().replace(/[.*+?^$()|[\]\\]/g, '\\$&');
    const pattern = escaped ? new RegExp(escaped, 'iu') : undefined;
    const filter = {
      ...(status && { status }),
      ...(pattern && { $or: [{ number: pattern }, { supplierName: pattern }, { supplierInvoiceNumber: pattern }] }),
    };
    const [items, total] = await Promise.all([
      invoices.find(filter).sort({ createdAt: -1, _id: -1 }).skip((safePage - 1) * safeLimit).limit(safeLimit).lean().exec(),
      invoices.countDocuments(filter).exec(),
    ]);
    return { items, total, page: safePage, limit: safeLimit };
  }

  private persianYearCode(date: Date): string {
    const year = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
      year: '2-digit',
      timeZone: 'Asia/Tehran',
    }).formatToParts(date).find(part => part.type === 'year')?.value;
    if (!year || !/^\d{2}$/.test(year)) throw new BadRequestException('تولید سال فاکتور خرید ناموفق بود.');
    return year;
  }

  private async nextSequence(request: TenantRequest, key: string, initialValue = 0): Promise<number> {
    const db = request.tenantConnection.db;
    if (!db) throw new ConflictException('اتصال پایگاه داده کسب‌وکار آماده نیست.');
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
    if (!Number.isSafeInteger(value) || value < 1) throw new BadRequestException('تولید شماره ترتیبی فاکتور خرید ناموفق بود.');
    return value;
  }

  private isDuplicateKey(error: unknown) {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
  }
}
