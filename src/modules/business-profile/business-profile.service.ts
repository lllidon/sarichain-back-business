import { BadRequestException, Injectable } from '@nestjs/common';
import { TenantRequest } from '../../common/tenant-request';
import type { TenantBusinessSettings } from '../../common/tenant-settings';
import { UpdateBusinessProfileDto } from './business-profile.dto';

@Injectable()
export class BusinessProfileService {
  async get(request: TenantRequest) {
    const db = request.tenantConnection.db;
    if (!db) throw new Error('Tenant database is not connected.');
    const settings = await db.collection<TenantBusinessSettings>('business_settings').findOne(
      { _id: 'default' },
      { projection: { businessName: 1, storeCode: 1 } },
    );
    return {
      businessName: settings?.businessName ?? '',
      storeCode: settings?.storeCode ?? '',
    };
  }

  async update(request: TenantRequest, input: UpdateBusinessProfileDto) {
    const db = request.tenantConnection.db;
    if (!db) throw new Error('Tenant database is not connected.');
    const storeCode = String(input.storeCode ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{2,6}$/.test(storeCode)) {
      throw new BadRequestException('کد اختصاری فروشگاه باید ۲ تا ۶ حرف یا رقم لاتین باشد.');
    }
    await db.collection<TenantBusinessSettings>('business_settings').updateOne(
      { _id: 'default' },
      { $set: { storeCode, updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } },
      { upsert: true },
    );
    return this.get(request);
  }
}
