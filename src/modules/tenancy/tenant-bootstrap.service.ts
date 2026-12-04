import { Injectable } from '@nestjs/common';
import { Connection } from 'mongoose';
import { ConfigService } from '@nestjs/config';
import type { TenantBusinessSettings } from '../../common/tenant-settings';
import { systemRoleDefinitions } from '../auth/access';

const defaultUnits = [
  { code: 'piece', name: 'عدد', dimension: 'count' },
  { code: 'kg', name: 'کیلوگرم', dimension: 'mass' },
  { code: 'g', name: 'گرم', dimension: 'mass' },
  { code: 'ton', name: 'تن', dimension: 'mass' },
  { code: 'liter', name: 'لیتر', dimension: 'volume' },
  { code: 'ml', name: 'میلی‌لیتر', dimension: 'volume' },
  { code: 'box', name: 'کارتن', dimension: 'package' },
  { code: 'pack', name: 'بسته', dimension: 'package' },
  { code: 'meter', name: 'متر', dimension: 'length' },
];

const defaultProductAttributes = [
  { code: 'size', name: 'سایز', type: 'text', options: [], isRequired: false, isSystem: true, sort: 10 },
  { code: 'quality', name: 'کیفیت', type: 'select', options: ['ممتاز', 'درجه یک', 'درجه دو', 'درجه سه'], isRequired: false, isSystem: true, sort: 20 },
  { code: 'color', name: 'رنگ', type: 'text', options: [], isRequired: false, isSystem: true, sort: 30 },
  { code: 'weight', name: 'وزن', type: 'number', options: [], unit: 'کیلوگرم', isRequired: false, isSystem: true, sort: 40 },
  { code: 'origin', name: 'محل تولید', type: 'text', options: [], isRequired: false, isSystem: true, sort: 50 },
  { code: 'packaging', name: 'نوع بسته‌بندی', type: 'select', options: ['فله', 'بسته', 'کارتن', 'کیسه', 'جعبه'], isRequired: false, isSystem: true, sort: 60 },
];

const defaultAccounts = [
  { code: '1100', name: 'صندوق و بانک', type: 'asset' },
  { code: '1110', name: 'کیف پول ریالی دهات', type: 'asset' },
  { code: '1200', name: 'حساب‌های دریافتنی', type: 'asset' },
  { code: '1300', name: 'موجودی کالا', type: 'asset' },
  { code: '2100', name: 'مالیات پرداختنی', type: 'liability' },
  { code: '2200', name: 'حساب‌های پرداختنی', type: 'liability' },
  { code: '3000', name: 'سرمایه', type: 'equity' },
  { code: '4100', name: 'فروش کالا', type: 'income' },
  { code: '5100', name: 'بهای تمام‌شده کالای فروش‌رفته', type: 'expense' },
  { code: '5200', name: 'تخفیفات فروش', type: 'expense' },
  { code: '5300', name: 'هزینه پورسانت بازارگاه دهات', type: 'expense' },
];

@Injectable()
export class TenantBootstrapService {
  constructor(private readonly config: ConfigService) {}

  async ensure(connection: Connection, businessName: string, businessCode?: string): Promise<void> {
    const db = connection.db;
    if (!db) throw new Error('Tenant database connection is not ready.');

    const units = db.collection('units');
    const warehouses = db.collection('warehouses');
    const accounts = db.collection('chart_of_accounts');
    const attributes = db.collection('product_attribute_definitions');
    const settings = db.collection<TenantBusinessSettings>('business_settings');
    const roles = db.collection('business_roles');

    await Promise.all([
      units.createIndex({ code: 1 }, { unique: true }),
      warehouses.createIndex({ code: 1 }, { unique: true }),
      accounts.createIndex({ code: 1 }, { unique: true }),
      attributes.createIndex({ code: 1 }, { unique: true }),
      roles.createIndex({ code: 1 }, { unique: true }),
    ]);

    await Promise.all(defaultUnits.map(unit =>
      units.updateOne(
        { code: unit.code },
        { $set: { name: unit.name, dimension: unit.dimension, isSystem: true, isActive: true },
          $setOnInsert: { code: unit.code, createdAt: new Date() } },
        { upsert: true },
      ),
    ));
    await warehouses.updateOne(
      { code: 'MAIN' },
      { $setOnInsert: { code: 'MAIN', name: 'انبار اصلی', description: 'انبار پیش‌فرض کسب‌وکار', isDefault: true, isActive: true, createdAt: new Date() } },
      { upsert: true },
    );
    await Promise.all(defaultAccounts.map(account =>
      accounts.updateOne({ code: account.code }, { $setOnInsert: { ...account, isSystem: true, isActive: true, createdAt: new Date() } }, { upsert: true }),
    ));
    await Promise.all(defaultProductAttributes.map(attribute =>
      attributes.updateOne(
        { code: attribute.code },
        { $setOnInsert: { ...attribute, isActive: true, archivedAt: null, createdAt: new Date() } },
        { upsert: true },
      ),
    ));
    await Promise.all(systemRoleDefinitions.map(role =>
      roles.updateOne(
        { code: role.code },
        { $set: { name: role.name, description: role.description, permissions: [...role.permissions], isSystem: true, isActive: true },
          $setOnInsert: { code: role.code, createdAt: new Date() } },
        { upsert: true },
      ),
    ));

    const storeCode = businessCode && /^[A-Z]{3}$/.test(businessCode)
      ? businessCode : this.defaultStoreCode(businessName);
    await settings.updateOne(
      { _id: 'default' },
      { $setOnInsert: {
        businessName,
        storeCode,
        currencyCode: this.config.get<string>('BUSINESS_DEFAULT_CURRENCY', 'IRR'),
        currencyScale: 1,
        taxRateBps: 0,
        priceTiers: [
          { code: 'retail', name: 'خرده‌فروشی', sort: 1 },
          { code: 'wholesale', name: 'عمده‌فروشی', sort: 2 },
          { code: 'contract', name: 'قراردادی', sort: 3 },
        ],
        createdAt: new Date(),
      } },
      { upsert: true },
    );
    await settings.updateOne(
      { _id: 'default', $or: [{ storeCode: { $exists: false } }, { storeCode: '' }] },
      { $set: { storeCode, updatedAt: new Date() } },
    );
  }

  private defaultStoreCode(businessName: string): string {
    const latin = String(businessName ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return latin.length >= 2 ? latin.slice(0, 3) : 'DEK';
  }
}
